import { HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { MAP_IDS } from './limits';
import { displayName } from './display-name';
import { pickRankedBots, RankedBot, rankedBotRoster } from '../ranked-bots';
import {
  RANKED_BOARD_PLACES, RANKED_CYCLE_MIN_MATCHES, RANKED_CYCLE_MS, RANKED_GROUP_CAP,
  RANKED_SEATS, RANKED_TICKETS, RANKED_THRESHOLDS, RANKED_TIERS, rankedMovement, rankedPoints,
} from '../ranked-rules';

type Member = {
  player_id: string;
  tier: number;
  group_no: number;
  rating: number;
  active_match: string | null;
  ticket_day: string;
  tickets_used: number;
};

type LeagueClock = { cycle: number; current: number; day: string; next_day: string };
const REQUIRED_MAPS = Object.fromEntries(MAP_IDS.slice(1).map(map => [`map:${map}`, 1]));
const STANDINGS_ORDER = 'rating DESC, cycle_wins DESC, cycle_places::float / NULLIF(cycle_matches, 0) NULLS LAST, member.player_id';

function rankedError(error: string, status = HttpStatus.CONFLICT): never {
  throw new HttpException({ ok: false, error }, status);
}

@Injectable()
export class RankedService {
  constructor(@Optional() @InjectDataSource() private readonly db?: DataSource) {}

  get enabled() { return !!this.db; }

  private transact<T>(fn: (em: EntityManager) => Promise<T>) {
    if (!this.db) rankedError('RANKED_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.db.transaction(async em => {
      await em.query('SELECT pg_advisory_xact_lock(179575, 1)');
      return fn(em);
    });
  }

  private async counts(em: EntityManager, excluding: string[] = []) {
    const rows: { tier: number; group_no: number; count: number }[] = await em.query(
      'SELECT tier, group_no, count(*)::int AS count FROM ranked_player WHERE NOT (player_id = ANY($1::uuid[])) GROUP BY tier, group_no',
      [excluding],
    );
    return new Map(rows.map(row => [`${row.tier}:${row.group_no}`, row.count]));
  }

  private takeGroup(counts: Map<string, number>, tier: number) {
    for (let group = 1; ; group++) {
      const key = `${tier}:${group}`;
      const n = counts.get(key) || 0;
      if (n >= RANKED_GROUP_CAP) continue;
      counts.set(key, n + 1);
      return group;
    }
  }

  private async clock(em: EntityManager): Promise<LeagueClock> {
    const [time] = await em.query(`SELECT floor(extract(epoch FROM now()) * 1000 / $1)::int AS current,
      to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
      to_char((now() AT TIME ZONE 'UTC') + interval '1 day', 'YYYY-MM-DD') AS next_day`, [RANKED_CYCLE_MS]);
    await em.query('INSERT INTO ranked_cycle (number) VALUES ($1) ON CONFLICT DO NOTHING', [time.current]);
    const [cycle] = await em.query('SELECT number FROM ranked_cycle WHERE singleton');
    return { ...time, cycle: cycle.number };
  }

  /** A match whose room process disappeared expires and releases its ticket reservations. */
  private async voidOpen(em: EntityManager, id: string | null) {
    await em.query(`WITH closed AS (
      UPDATE ranked_match SET closed_at = now()
      WHERE closed_at IS NULL AND (($1::uuid IS NULL AND expires_at <= now()) OR id = $1)
      RETURNING id, ticket_day
    ) UPDATE ranked_player member SET active_match = NULL,
      tickets_used = CASE WHEN member.ticket_day = closed.ticket_day THEN GREATEST(0, tickets_used - 1) ELSE tickets_used END
      FROM closed WHERE member.active_match = closed.id`, [id]);
  }

  private async prepare(em: EntityManager) {
    await this.voidOpen(em, null);
    const time = await this.clock(em);
    if (time.cycle === time.current) return time;
    const contenders: { player_id: string; tier: number; rating: number; position: number; total: number }[] = await em.query(`
      SELECT member.player_id, tier, rating,
        (row_number() OVER (PARTITION BY tier, group_no ORDER BY ${STANDINGS_ORDER}) - 1)::int AS position,
        count(*) OVER (PARTITION BY tier, group_no)::int AS total
      FROM ranked_player member JOIN player p ON p.id = member.player_id
      WHERE cycle_matches >= $1 AND p.merged_into IS NULL`, [RANKED_CYCLE_MIN_MATCHES]);
    const movers = contenders.map(row => ({ ...row, next: rankedMovement(row.tier, row.position, row.total, row.rating) }))
      .filter(row => row.next !== row.tier);
    if (movers.length) {
      const ids = movers.map(row => row.player_id);
      const capacity = await this.counts(em, ids);
      const groups = movers.map(row => this.takeGroup(capacity, row.next));
      await em.query(`UPDATE ranked_player member SET tier = move.tier, group_no = move.group_no
        FROM unnest($1::uuid[], $2::smallint[], $3::int[]) AS move(id, tier, group_no)
        WHERE member.player_id = move.id`, [ids, movers.map(row => row.next), groups]);
    }
    await em.query('UPDATE ranked_player SET cycle_matches = 0, cycle_wins = 0, cycle_places = 0 WHERE cycle_matches > 0');
    await em.query('UPDATE ranked_cycle SET number = $1 WHERE singleton', [time.current]);
    return { ...time, cycle: time.current };
  }

  private async member(em: EntityManager, id: string, day: string) {
    const [account] = await em.query('SELECT purchases FROM player WHERE id = $1 AND merged_into IS NULL', [id]);
    if (!account || Object.keys(REQUIRED_MAPS).some(key => !account.purchases[key])) {
      rankedError('RANKED_CAMPAIGN', HttpStatus.FORBIDDEN);
    }
    const memberships: Member[] = await em.query(`SELECT member.*, to_char(member.ticket_day, 'YYYY-MM-DD') AS ticket_day
      FROM ranked_player member JOIN player p ON p.id = member.player_id
      WHERE member.player_id = $1 OR p.merged_into = $1
      ORDER BY tier DESC, rating DESC, (member.player_id = $1) DESC, member.player_id`, [id]);
    let existing = memberships.find(row => row.player_id === id);
    const merged = memberships.filter(row => row.player_id !== id);
    if (merged.some(row => row.active_match)) rankedError('RANKED_ACTIVE');

    if (merged.length && !existing?.active_match) {
      const best = memberships[0];
      const spent = Math.min(RANKED_TICKETS, memberships.reduce((n, row) => n + (row.ticket_day === day ? row.tickets_used : 0), 0));
      await em.query('DELETE FROM ranked_player WHERE player_id = ANY($1::uuid[]) AND player_id <> $2',
        [memberships.map(row => row.player_id).filter(playerId => playerId !== best.player_id), best.player_id]);
      const [row] = await em.query(`UPDATE ranked_player
        SET player_id = $1, ticket_day = $2, tickets_used = $3 WHERE player_id = $4
        RETURNING *, to_char(ticket_day, 'YYYY-MM-DD') AS ticket_day`, [id, day, spent, best.player_id]);
      // TypeORM uses [rows, affected] for UPDATE ... RETURNING in PostgreSQL.
      existing = Array.isArray(row) ? row[0] : row;
    }
    if (!existing) {
      const group = this.takeGroup(await this.counts(em), 0);
      [existing] = await em.query(`INSERT INTO ranked_player (player_id, group_no, ticket_day)
        VALUES ($1, $2, $3) RETURNING *, to_char(ticket_day, 'YYYY-MM-DD') AS ticket_day`, [id, group, day]);
    }
    return { member: existing!, purchases: account.purchases };
  }

  private tickets(member: Member, day: string) {
    return RANKED_TICKETS - (member.ticket_day === day ? member.tickets_used : 0);
  }

  registerUnlocked(id: string, purchases: Record<string, number>) {
    if (!this.enabled || Object.keys(REQUIRED_MAPS).some(key => !purchases[key])) return Promise.resolve();
    return this.transact(async em => {
      await this.member(em, id, (await this.clock(em)).day);
    });
  }

  private async botSeed(em: EntityManager) {
    const [setting] = await em.query("SELECT value FROM game_settings WHERE key = 'ranked_stage_bots'");
    return Number.isSafeInteger(setting?.value?.seed) ? Number(setting.value.seed) : null;
  }

  status(id: string) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      const { member } = await this.member(em, id, time.day);
      const rows: { player_id: string; rating: number; cycle_matches: number; place: number; first_name: string | null; username: string | null }[] = await em.query(`
        SELECT member.player_id, rating, cycle_matches, first_name, username,
          row_number() OVER (ORDER BY ${STANDINGS_ORDER})::int AS place
        FROM ranked_player member JOIN player p ON p.id = member.player_id
        LEFT JOIN player_telegram tg ON tg.player_id = member.player_id
        WHERE tier = $1 AND group_no = $2 AND p.merged_into IS NULL
        ORDER BY place`, [member.tier, member.group_no]);
      const eligible = rows.filter(row => row.cycle_matches >= RANKED_CYCLE_MIN_MATCHES);
      const movements = new Map(eligible.map((row, i) => [
        row.player_id, rankedMovement(member.tier, i, eligible.length, row.rating) - member.tier,
      ]));
      const entries = rows.map(row => ({ place: row.place, rating: row.rating, matches: row.cycle_matches,
        name: displayName(row.first_name, row.username, row.player_id), me: row.player_id === id, bot: false,
        movement: movements.get(row.player_id) ?? 0 }));
      const seed = await this.botSeed(em);
      if (seed !== null) {
        const bots = rankedBotRoster(seed, member.tier, member.group_no).slice(0, Math.max(0, RANKED_GROUP_CAP - entries.length));
        for (const bot of bots) entries.push({ place: 0, rating: bot.rating, matches: 0, name: bot.name, me: false, bot: true, movement: 0 });
        entries.sort((a, b) => b.rating - a.rating || Number(a.bot) - Number(b.bot) || a.place - b.place);
        entries.forEach((entry, index) => { entry.place = index + 1; });
      }
      const demotions = entries.filter(entry => entry.movement < 0).slice(-RANKED_BOARD_PLACES);
      const bottom = member.tier === 0 ? entries.slice(-RANKED_BOARD_PLACES) : undefined;
      const leaderCount = bottom || demotions.length ? RANKED_BOARD_PLACES : 10;
      return {
        tier: RANKED_TIERS[member.tier], group: member.group_no, rating: member.rating,
        tickets: this.tickets(member, time.day), ticketLimit: RANKED_TICKETS,
        ticketsResetAt: Date.parse(time.next_day + 'T00:00:00Z'), cycleEndsAt: (time.cycle + 1) * RANKED_CYCLE_MS,
        minimums: RANKED_THRESHOLDS,
        entries: entries.filter(entry => entry.place <= leaderCount || entry.me),
        demotions,
        bottom,
      };
    });
  }

  queueMember(id: string, hero: number) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      const { member, purchases } = await this.member(em, id, time.day);
      if (member.active_match) rankedError('RANKED_ACTIVE');
      if (!this.tickets(member, time.day)) rankedError('RANKED_NO_TICKETS');
      if (hero !== 0 && !purchases[`char:${hero}`]) rankedError('RANKED_HERO');
      return member.tier;
    });
  }

  reserve(ids: string[], tier: number) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      if (!ids.length || ids.length > RANKED_SEATS || new Set(ids).size !== ids.length) rankedError('RANKED_UNAVAILABLE');
      let group: number | undefined;
      for (const id of ids) {
        const { member } = await this.member(em, id, time.day);
        if (member.active_match) rankedError('RANKED_ACTIVE');
        if (!this.tickets(member, time.day)) rankedError('RANKED_NO_TICKETS');
        if (member.tier !== tier) rankedError('RANKED_ROLLOVER');
        group ??= member.group_no;
      }
      let bots: RankedBot[] = [];
      if (ids.length < RANKED_SEATS) {
        const seed = await this.botSeed(em);
        const roster = rankedBotRoster(seed ?? 0, tier, group!);
        let primary = roster;
        if (seed !== null) {
          const [row] = await em.query(`SELECT count(*)::int AS count FROM ranked_player member
            JOIN player p ON p.id = member.player_id
            WHERE tier = $1 AND group_no = $2 AND p.merged_into IS NULL`, [tier, group]);
          primary = roster.slice(0, Math.max(0, RANKED_GROUP_CAP - row.count));
        }
        bots = pickRankedBots(primary, rankedBotRoster(seed ?? 0, tier, group! + 1), RANKED_SEATS - ids.length);
      }
      const matchId = randomUUID();
      await em.query(`INSERT INTO ranked_match (id, tier, ticket_day, expires_at) VALUES ($1, $2, $3, now() + interval '5 minutes')`, [matchId, tier, time.day]);
      await em.query(`INSERT INTO ranked_match_player (match_id, player_id) SELECT $1, id FROM unnest($2::uuid[]) AS entrant(id)`, [matchId, ids]);
      await em.query(`UPDATE ranked_player SET active_match = $1,
        tickets_used = (CASE WHEN ticket_day = $2 THEN tickets_used ELSE 0 END) + 1, ticket_day = $2
        WHERE player_id = ANY($3::uuid[])`, [matchId, time.day, ids]);
      return { id: matchId, bots };
    });
  }

  cancel(matchId: string) { return this.transact(em => this.voidOpen(em, matchId)); }

  maintain() {
    return this.transact(async em => {
      const time = await this.prepare(em);
      // Backfill players who had already unlocked the last map or received maps outside the shop.
      const accounts: { id: string }[] = await em.query(`SELECT p.id FROM player p
        WHERE p.merged_into IS NULL AND p.purchases @> $1::jsonb
          AND NOT EXISTS (SELECT 1 FROM ranked_player r WHERE r.player_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM player old JOIN ranked_player r ON r.player_id = old.id WHERE old.merged_into = p.id)
        ORDER BY p.created_at, p.id LIMIT 1000`, [REQUIRED_MAPS]);
      if (!accounts.length) return time;
      const counts = await this.counts(em);
      await em.query(`INSERT INTO ranked_player (player_id, group_no, ticket_day)
        SELECT id, group_no, $3 FROM unnest($1::uuid[], $2::int[]) AS new_players(id, group_no)
        ON CONFLICT DO NOTHING`, [accounts.map(row => row.id), accounts.map(() => this.takeGroup(counts, 0)), time.day]);
      return time;
    });
  }

  finish(matchId: string, entries: { id: string; place: number }[], complete = true) {
    return this.transact(async em => {
      await this.prepare(em);
      const [match] = await em.query('SELECT tier, closed_at FROM ranked_match WHERE id = $1', [matchId]);
      const seats: { player_id: string; place: number | null; points: number | null }[] = await em.query(
        'SELECT player_id, place, points FROM ranked_match_player WHERE match_id = $1', [matchId]);
      const byId = new Map(seats.map(seat => [seat.player_id, seat]));
      if (!match || (complete && seats.length !== entries.length) ||
        new Set(entries.map(entry => entry.id)).size !== entries.length ||
        new Set(entries.map(entry => entry.place)).size !== entries.length ||
        entries.some(entry => !byId.has(entry.id) || !Number.isInteger(entry.place) || entry.place < 1 || entry.place > RANKED_SEATS ||
          seats.some(seat => seat.place !== null && (seat.player_id === entry.id ? seat.place !== entry.place : seat.place === entry.place)))) {
        rankedError('RANKED_UNAVAILABLE');
      }
      if (match.closed_at) return Object.fromEntries(seats.map(row => [row.player_id, row.points || 0]));
      const result: Record<string, number> = {};
      for (const entry of entries) {
        const settled = byId.get(entry.id)!.points;
        if (settled !== null) { result[entry.id] = settled; continue; }
        const points = rankedPoints(match.tier, entry.place);
        await em.query('UPDATE ranked_match_player SET place = $3, points = $4 WHERE match_id = $1 AND player_id = $2',
          [matchId, entry.id, entry.place, points]);
        const [updated, count] = await em.query(`UPDATE ranked_player SET active_match = NULL, rating = rating + $2, cycle_matches = cycle_matches + 1,
          cycle_places = cycle_places + $3, cycle_wins = cycle_wins + CASE WHEN $3 = 1 THEN 1 ELSE 0 END
          WHERE player_id = $1 AND active_match = $4 RETURNING player_id`, [entry.id, points, entry.place, matchId]);
        if (count !== 1 || updated.length !== 1) rankedError('RANKED_UNAVAILABLE');
        result[entry.id] = points;
      }
      if (complete) await em.query('UPDATE ranked_match SET closed_at = now() WHERE id = $1', [matchId]);
      return result;
    });
  }
}
