import { HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomInt, randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { MAP_GOAL, MAP_IDS, SINGLE_TICKET_COINS, sanitizeRunId, type Campaign } from './limits';
import { displayName } from './display-name';
import { awardLeagueBadges, readLeagueBadges } from './progression';
import { pickRankedBots, type RankedBot, type RankedBotResult, rankedBotCount, rankedBotRoster } from '../ranked-bots';
import { leagueBots, moveLeagueBots, type LeagueBot } from './ranked-bot-leagues';
import {
  RANKED_BOARD_PLACES, RANKED_CYCLE_MS, RANKED_DEMOTION, RANKED_GROUP_CAP,
  RANKED_MINIMUMS, RANKED_POINT_STEP, RANKED_PROMOTION,
  RANKED_SEATS, RANKED_TICKETS, RANKED_THRESHOLDS, RANKED_TIERS, RANKED_DURATION_MS,
  rankedMovement, rankedPoints, type RankedFinishEntry,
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

type LeagueGroup = Pick<Member, 'tier' | 'group_no'> & { departed?: number };
type LeagueClock = {
  cycle: number; current: number; day: string; next_day: string;
  seed: number | null;
  ticketRefills: boolean;
};
const REFILL_COINS = 500;
const REFILL_TICKETS = 3;
const SINGLE_TICKET_KEY = 'league-ticket';
const STANDINGS_ORDER = 'rating DESC, cycle_wins DESC, cycle_places::float / NULLIF(cycle_matches, 0) NULLS LAST, member.player_id';

function standings<T extends { rating: number }>(members: T[], bots: LeagueBot[], tier: number) {
  const slots: ({ member: T; rating: number } | { bot: LeagueBot; rating: number })[] =
    members.map(member => ({ member, rating: member.rating }));
  if (bots.length) {
    for (const bot of bots) slots.push({ bot, rating: bot.rating });
    // Stable sorting preserves the existing tie-breaks and puts players before bots at equal ratings.
    slots.sort((a, b) => b.rating - a.rating);
  }
  return slots.map((slot, i) => ({ ...slot, place: i + 1, nextTier: rankedMovement(tier, i, slots.length, slot.rating) }));
}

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
      `SELECT tier, group_no, count(*)::int AS count FROM ranked_player member JOIN player p ON p.id = member.player_id
       WHERE p.merged_into IS NULL AND NOT (member.player_id = ANY($1::uuid[])) GROUP BY tier, group_no`,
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
    const [time] = await em.query(`SELECT floor(extract(epoch FROM ts) * 1000 / $1)::int AS current,
      to_char(ts AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
      to_char((ts AT TIME ZONE 'UTC') + interval '1 day', 'YYYY-MM-DD') AS next_day
      FROM (SELECT statement_timestamp() AS ts) AS clock`, [RANKED_CYCLE_MS]);
    await em.query('INSERT INTO ranked_cycle (number) VALUES ($1) ON CONFLICT DO NOTHING', [time.current]);
    const [cycle] = await em.query(`SELECT number, (SELECT value FROM game_settings
      WHERE key IN ('ranked_bots', 'ranked_stage_bots') ORDER BY key LIMIT 1) AS value,
      EXISTS (SELECT FROM game_settings WHERE key = 'ranked_ticket_refill'
        AND value @> '{"enabled":true}'::jsonb) AS ticket_refills
      FROM ranked_cycle WHERE singleton`);
    return {
      ...time, cycle: cycle.number, ticketRefills: cycle.ticket_refills,
      seed: Number.isSafeInteger(cycle.value?.seed) ? cycle.value.seed : null,
    };
  }

  private async syncBotGroups(em: EntityManager, seed: number | null, groups: LeagueGroup[]) {
    if (seed === null || !groups.length) return;
    const counts = await this.counts(em);
    const seen = new Set<string>();
    for (const { tier, group_no, departed = 0 } of groups) {
      const key = `${tier}:${group_no}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const players = counts.get(key) ?? 0;
      await leagueBots(em, seed, tier, group_no, players, players + departed);
    }
  }

  private async groupStandings<T extends { rating: number }>(em: EntityManager, members: T[], bots: LeagueBot[], tier: number) {
    const slots = standings(members, bots, tier);
    const botSlots = slots.flatMap(slot => 'bot' in slot ? [slot] : []);
    if (!botSlots.length) return slots;

    const promotionPlaces = Math.floor(slots.length * RANKED_PROMOTION[tier]);
    const demotionPlaces = Math.floor(slots.length * RANKED_DEMOTION[tier]);
    const strongest = botSlots[0].bot;
    const weakest = botSlots[botSlots.length - 1].bot;
    const adjustments = new Map<number, number>();
    if (promotionPlaces && !botSlots.some(slot => slot.nextTier > tier)) {
      const cutoff = slots[promotionPlaces - 1].rating;
      const rating = cutoff + (strongest.rating === cutoff && botSlots[0].place <= promotionPlaces ? 0 : RANKED_POINT_STEP);
      adjustments.set(strongest.id, Math.max(RANKED_MINIMUMS[tier + 1], rating));
    }
    // A lone bot can only move in one direction. In intermediate leagues it fills the promotion zone first.
    if (demotionPlaces && (!promotionPlaces || weakest.id !== strongest.id) &&
      !botSlots.some(slot => slot.nextTier < tier)) {
      adjustments.set(weakest.id, slots[slots.length - demotionPlaces].rating - RANKED_POINT_STEP);
    }
    if (!adjustments.size) return slots;

    await em.query(`UPDATE ranked_bot bot SET rating = next.rating
      FROM unnest($1::int[], $2::int[]) AS next(id, rating) WHERE bot.id = next.id`,
    [[...adjustments.keys()], [...adjustments.values()]]);
    return standings(members, bots.map(bot => ({ ...bot, rating: adjustments.get(bot.id) ?? bot.rating })), tier);
  }

  private pruneInactive(em: EntityManager, id: string | null = null): Promise<LeagueGroup[]> {
    return em.query(`WITH inactive AS (
      SELECT member.player_id FROM ranked_player member JOIN player p ON p.id = member.player_id
      LEFT JOIN player_presence presence ON presence.player_id = COALESCE(p.merged_into, p.id)
      WHERE ($1::uuid IS NULL OR p.id = $1 OR p.merged_into = $1) AND member.active_match IS NULL
        AND (GREATEST(member.joined_at, COALESCE(presence.last_seen_at, p.created_at)) < now() - interval '360 hours'
          OR member.joined_at < presence.league_restart_after)
    ), departed AS (
      DELETE FROM ranked_player WHERE player_id IN (SELECT player_id FROM inactive) RETURNING player_id, tier, group_no
    ), remember_leagues AS (
      INSERT INTO player_league_badge (player_id, tier)
      SELECT player_id, tier FROM departed ON CONFLICT DO NOTHING
    ) SELECT tier, group_no, count(*)::int AS departed FROM departed GROUP BY tier, group_no`, [id]);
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
    return this.advanceCycle(em, await this.clock(em));
  }

  private async advanceCycle(em: EntityManager, time: LeagueClock) {
    if (time.cycle === time.current) return time;
    // The last completed match must be included in the cycle that admitted it.
    const [matches] = await em.query('SELECT EXISTS (SELECT 1 FROM ranked_match WHERE closed_at IS NULL) AS pending');
    if (matches.pending) return time;
    await this.syncBotGroups(em, time.seed, await this.pruneInactive(em));
    const contenders: Pick<Member, 'player_id' | 'tier' | 'group_no' | 'rating'>[] = await em.query(`
      SELECT member.player_id, tier, group_no, rating
      FROM ranked_player member JOIN player p ON p.id = member.player_id
      WHERE p.merged_into IS NULL ORDER BY tier, group_no, ${STANDINGS_ORDER}`);
    const groups = new Map<string, LeagueGroup & { members: typeof contenders }>();
    if (time.seed !== null) {
      const botGroups: LeagueGroup[] = await em.query('SELECT DISTINCT tier, group_no FROM ranked_bot ORDER BY tier, group_no');
      for (const group of botGroups) groups.set(`${group.tier}:${group.group_no}`, { ...group, members: [] });
    }
    for (const member of contenders) {
      const key = `${member.tier}:${member.group_no}`;
      const group = groups.get(key) ?? { tier: member.tier, group_no: member.group_no, members: [] };
      group.members.push(member);
      groups.set(key, group);
    }
    const movers: { id: string; tier: number; origin: LeagueGroup }[] = [];
    const botMoves: { bot: LeagueBot; tier: number }[] = [];
    const changed: LeagueGroup[] = [];
    for (const { tier, group_no, members } of groups.values()) {
      let bots: LeagueBot[] = [];
      if (time.seed !== null) bots = await leagueBots(em, time.seed, tier, group_no, members.length);
      for (const slot of await this.groupStandings(em, members, bots, tier)) {
        if (slot.nextTier === tier) continue;
        if ('member' in slot) movers.push({ id: slot.member.player_id, tier: slot.nextTier, origin: { tier, group_no } });
        else {
          botMoves.push({ bot: slot.bot, tier: slot.nextTier });
          changed.push({ tier, group_no });
        }
      }
    }
    if (movers.length) {
      const ids = movers.map(row => row.id);
      const capacity = await this.counts(em, ids);
      const destinations = movers.map(row => this.takeGroup(capacity, row.tier));
      for (const [i, row] of movers.entries()) changed.push(row.origin, { tier: row.tier, group_no: destinations[i] });
      await em.query(`UPDATE ranked_player member SET tier = move.tier, group_no = move.group_no
        FROM unnest($1::uuid[], $2::smallint[], $3::int[]) AS move(id, tier, group_no)
        WHERE member.player_id = move.id`, [ids, movers.map(row => row.tier), destinations]);
      await awardLeagueBadges(em, movers.map(row => ({ id: row.id, tier: Math.max(row.tier, row.origin.tier) })));
    }
    if (time.seed !== null && botMoves.length) {
      changed.push(...await moveLeagueBots(em, time.seed, botMoves, await this.counts(em)));
    }
    await this.syncBotGroups(em, time.seed, changed);
    await em.query('UPDATE ranked_player SET cycle_matches = 0, cycle_wins = 0, cycle_places = 0 WHERE cycle_matches > 0');
    await em.query('UPDATE ranked_cycle SET number = $1 WHERE singleton', [time.current]);
    return { ...time, cycle: time.current };
  }

  private async member(em: EntityManager, id: string, { day, seed }: LeagueClock) {
    const [account]: { purchases: Record<string, number> }[] = await em.query(
      `SELECT p.purchases FROM player p JOIN player_stats stats ON stats.player_id = p.id
       WHERE p.id = $1 AND p.merged_into IS NULL AND (stats.campaign #>> '{best,city}')::int >= $2`,
      [id, MAP_GOAL.city],
    );
    if (!account) {
      rankedError('RANKED_CAMPAIGN', HttpStatus.FORBIDDEN);
    }
    const vacancies = await this.pruneInactive(em, id);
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
      vacancies.push(...memberships);
    }
    if (!existing) {
      const group = this.takeGroup(await this.counts(em), 0);
      [existing] = await em.query(`INSERT INTO ranked_player (player_id, group_no, ticket_day)
        VALUES ($1, $2, $3) RETURNING *, to_char(ticket_day, 'YYYY-MM-DD') AS ticket_day`, [id, group, day]);
      await awardLeagueBadges(em, [{ id, tier: 0 }]);
      const vacancy = vacancies.find(row => row.tier === 0 && row.group_no === group && row.departed);
      if (vacancy?.departed) vacancy.departed--;
      vacancies.push(existing!);
    }
    await this.syncBotGroups(em, seed, vacancies);
    return { member: existing!, purchases: account.purchases };
  }

  private tickets(member: Member, day: string) {
    return RANKED_TICKETS - (member.ticket_day === day ? member.tickets_used : 0);
  }

  private async refillUsed(em: EntityManager, playerId: string, day: string): Promise<boolean> {
    const [row] = await em.query(`SELECT EXISTS (
      SELECT FROM ranked_ticket_refill refill JOIN player p ON p.id = refill.player_id
      WHERE refill.ticket_day = $2 AND (p.id = $1 OR p.merged_into = $1)
    ) AS used`, [playerId, day]);
    return row.used;
  }

  refill(id: string, expectedDay: unknown, expectedCoins: unknown, single = false, rawRequestId?: unknown) {
    const cost = single ? SINGLE_TICKET_COINS : REFILL_COINS;
    const count = single ? 1 : REFILL_TICKETS;
    const requestId = single ? sanitizeRunId(rawRequestId) : null;
    if (single && rawRequestId !== undefined && !requestId) rankedError('INVALID_PURCHASE', HttpStatus.BAD_REQUEST);
    return this.transact(async em => {
      const time = await this.prepare(em);
      if (!time.ticketRefills) rankedError('RANKED_REFILL_UNAVAILABLE', HttpStatus.NOT_FOUND);
      if (!requestId && time.day !== expectedDay) rankedError('RANKED_REFILL_DAY_CHANGED');
      const { member } = await this.member(em, id, time);
      // Use the same player-row lock as the wallet and Telegram-merge transactions.
      const [wallet] = await em.query('SELECT coins FROM player WHERE id = $1 AND merged_into IS NULL FOR NO KEY UPDATE', [id]);
      if (!wallet) rankedError('RANKED_UNAVAILABLE');
      const tickets = this.tickets(member, time.day);
      if (requestId) {
        const orders: { key: string }[] = await em.query(`SELECT purchase.key FROM consumable_purchase purchase
          JOIN player source ON source.id = purchase.player_id
          WHERE purchase.request_id = $2 AND (source.id = $1 OR source.merged_into = $1)`, [id, requestId]);
        if (orders.some(order => order.key !== SINGLE_TICKET_KEY)) rankedError('INVALID_PURCHASE', HttpStatus.BAD_REQUEST);
        if (orders.length) return { tickets, alreadyRefilled: true };
      } else if (await this.refillUsed(em, id, time.day)) {
        return { tickets, alreadyRefilled: true };
      }
      if (time.day !== expectedDay) rankedError('RANKED_REFILL_DAY_CHANGED');
      if (expectedCoins !== cost) rankedError('RANKED_REFILL_PRICE_CHANGED');
      if (time.current !== time.cycle) rankedError('RANKED_ROLLOVER');
      if (!requestId && member.active_match) rankedError('RANKED_ACTIVE');
      if (single ? tickets >= RANKED_TICKETS : tickets !== 0) rankedError('RANKED_REFILL_TICKETS_REMAIN');
      if (wallet.coins < cost) rankedError('NOT_ENOUGH_COINS');
      if (requestId) {
        await em.query(`INSERT INTO consumable_purchase (player_id, request_id, key, quantity)
          VALUES ($1, $2, $3, 1)`, [id, requestId, SINGLE_TICKET_KEY]);
      } else {
        await em.query(`INSERT INTO ranked_ticket_refill (player_id, ticket_day, coins, tickets)
          VALUES ($1, $2, $3, $4)`, [id, time.day, cost, count]);
      }
      await em.query('UPDATE player SET coins = coins - $2 WHERE id = $1', [id, cost]);
      await em.query('UPDATE ranked_player SET tickets_used = tickets_used - $2 WHERE player_id = $1', [id, count]);
      return { tickets: tickets + count, alreadyRefilled: false };
    });
  }

  withShopAdTicket<T>(id: string, operation: (em: EntityManager, grant: (() => Promise<void>) | null) => Promise<T>) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      const { member } = await this.member(em, id, time);
      const eligible = time.ticketRefills && time.current === time.cycle && this.tickets(member, time.day) < RANKED_TICKETS;
      const grant = eligible ? async () => {
        await em.query('UPDATE ranked_player SET tickets_used = tickets_used - 1 WHERE player_id = $1', [id]);
      } : null;
      return operation(em, grant);
    });
  }

  registerAfterCity(id: string, previous: Campaign, current: Campaign) {
    if (!this.enabled || (previous.best.city ?? 0) >= MAP_GOAL.city || (current.best.city ?? 0) < MAP_GOAL.city) {
      return Promise.resolve();
    }
    return this.transact(async em => {
      await this.member(em, id, await this.prepare(em));
    });
  }

  status(id: string) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      const { member } = await this.member(em, id, time);
      const rows: { player_id: string; rating: number; cycle_matches: number; first_name: string | null; username: string | null }[] = await em.query(`
        SELECT member.player_id, rating, cycle_matches, first_name, username
        FROM ranked_player member JOIN player p ON p.id = member.player_id
        LEFT JOIN player_telegram tg ON tg.player_id = member.player_id
        WHERE tier = $1 AND group_no = $2 AND p.merged_into IS NULL
        ORDER BY ${STANDINGS_ORDER}`, [member.tier, member.group_no]);
      const bots = time.seed === null ? [] : await leagueBots(em, time.seed, member.tier, member.group_no, rows.length);
      const entries = (await this.groupStandings(em, rows, bots, member.tier)).map(slot => {
        const entry = { place: slot.place, rating: slot.rating, movement: slot.nextTier - member.tier };
        if ('bot' in slot) return { ...entry, name: slot.bot.name, matches: 0, me: false, bot: true };
        const row = slot.member;
        return { ...entry, name: displayName(row.first_name, row.username, row.player_id),
          matches: row.cycle_matches, me: row.player_id === id, bot: false };
      });
      const demotions = entries.filter(entry => entry.movement < 0).slice(-RANKED_BOARD_PLACES);
      const bottom = entries.slice(-RANKED_BOARD_PLACES);
      const leaderCount = member.tier === 0 || demotions.length ? RANKED_BOARD_PLACES : 10;
      const tickets = this.tickets(member, time.day);
      const refill = time.ticketRefills && !tickets && !member.active_match &&
        !(await this.refillUsed(em, id, time.day)) ? { day: time.day, coins: REFILL_COINS, tickets: REFILL_TICKETS } : null;
      return {
        tier: RANKED_TIERS[member.tier], group: member.group_no, rating: member.rating,
        tickets, ticketLimit: RANKED_TICKETS, refill, activeMatch: Boolean(member.active_match),
        ticketOffer: time.ticketRefills && time.current === time.cycle && tickets < RANKED_TICKETS
          ? { day: time.day, coins: SINGLE_TICKET_COINS, tickets: 1 } : null,
        ticketsResetAt: Date.parse(time.next_day + 'T00:00:00Z'), cycleEndsAt: (time.cycle + 1) * RANKED_CYCLE_MS,
        cycleUpdating: time.cycle !== time.current,
        minimums: RANKED_THRESHOLDS,
        promotion: member.tier + 1 < RANKED_TIERS.length ? {
          tier: RANKED_TIERS[member.tier + 1],
          places: Math.floor(entries.length * RANKED_PROMOTION[member.tier]),
        } : null,
        entries: entries.filter(entry => entry.place <= leaderCount || entry.movement > 0 || entry.me),
        demotions,
        bottom,
        badges: await readLeagueBadges(em, id),
      };
    });
  }

  queueMember(id: string, hero: number) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      if (time.cycle !== time.current) rankedError('RANKED_ROLLOVER');
      const { member, purchases } = await this.member(em, id, time);
      if (member.active_match) rankedError('RANKED_ACTIVE');
      if (!this.tickets(member, time.day)) rankedError('RANKED_NO_TICKETS');
      if (hero !== 0 && !purchases[`char:${hero}`]) rankedError('RANKED_HERO');
      return { tier: member.tier, cycle: time.cycle, endsAt: (time.cycle + 1) * RANKED_CYCLE_MS };
    });
  }

  reserve(ids: string[], tier: number, expectedCycle?: number) {
    return this.transact(async em => {
      const time = await this.prepare(em);
      if (time.cycle !== time.current || (expectedCycle !== undefined && expectedCycle !== time.cycle)) rankedError('RANKED_ROLLOVER');
      if (!ids.length || ids.length > RANKED_SEATS || new Set(ids).size !== ids.length) rankedError('RANKED_UNAVAILABLE');
      // Keep campaign progress and ownership stable until the match reservation is committed.
      await em.query('SELECT id FROM player WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [ids]);
      let group: number | undefined;
      let maps: ReadonlyArray<(typeof MAP_IDS)[number]> = MAP_IDS;
      for (const id of ids) {
        const { member, purchases } = await this.member(em, id, time);
        if (member.active_match) rankedError('RANKED_ACTIVE');
        if (!this.tickets(member, time.day)) rankedError('RANKED_NO_TICKETS');
        if (member.tier !== tier) rankedError('RANKED_ROLLOVER');
        group ??= member.group_no;
        maps = maps.filter(map => map === 'city' || purchases[`map:${map}`]);
      }
      const map = maps[randomInt(maps.length)];
      let bots: RankedBot[] = [];
      if (ids.length < RANKED_SEATS) {
        const needed = RANKED_SEATS - ids.length;
        if (time.seed === null) bots = pickRankedBots(rankedBotRoster(0, tier, group!), [], needed);
        else {
          const counts = await this.counts(em);
          for (let next = group!; bots.length < needed; next++) {
            const roster = await leagueBots(em, time.seed, tier, next, counts.get(`${tier}:${next}`) ?? 0);
            bots = pickRankedBots(bots, roster, needed);
          }
        }
      }
      const matchId = randomUUID();
      const started: { id: string }[] = await em.query(`INSERT INTO ranked_match (id, tier, ticket_day, expires_at, bot_ids)
        SELECT $1::uuid, $2::smallint, $3::date, statement_timestamp() + interval '5 minutes', $4::int[]
        WHERE floor(extract(epoch FROM statement_timestamp()) * 1000 / $5)::int = $6 RETURNING id`,
      [matchId, tier, time.day, bots.flatMap(bot => bot.id ?? []), RANKED_CYCLE_MS, time.cycle]);
      if (!started.length) rankedError('RANKED_ROLLOVER');
      await em.query(`INSERT INTO ranked_match_player (match_id, player_id) SELECT $1, id FROM unnest($2::uuid[]) AS entrant(id)`, [matchId, ids]);
      await em.query(`UPDATE ranked_player SET active_match = $1,
        tickets_used = (CASE WHEN ticket_day = $2 THEN tickets_used ELSE 0 END) + 1, ticket_day = $2
        WHERE player_id = ANY($3::uuid[])`, [matchId, time.day, ids]);
      return { id: matchId, bots, map };
    });
  }

  cancel(matchId: string) {
    return this.transact(async em => {
      await this.voidOpen(em, matchId);
      await this.prepare(em);
    });
  }

  maintain() {
    return this.transact(async em => {
      const time = await this.prepare(em);
      await this.syncBotGroups(em, time.seed, await this.pruneInactive(em));
      // Backfill players who cleared City before their first visit to leagues.
      const accounts: { id: string }[] = await em.query(`SELECT p.id FROM player p
        JOIN player_stats stats ON stats.player_id = p.id
        LEFT JOIN player_presence presence ON presence.player_id = p.id
        WHERE p.merged_into IS NULL AND (stats.campaign #>> '{best,city}')::int >= $1
          AND COALESCE(presence.last_seen_at, p.created_at) >= now() - interval '360 hours'
          AND NOT EXISTS (SELECT 1 FROM ranked_player r WHERE r.player_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM player old JOIN ranked_player r ON r.player_id = old.id WHERE old.merged_into = p.id)
        ORDER BY p.created_at, p.id LIMIT 1000`, [MAP_GOAL.city]);
      if (accounts.length) {
        const counts = await this.counts(em);
        const groups = accounts.map(() => this.takeGroup(counts, 0));
        await em.query(`INSERT INTO ranked_player (player_id, group_no, ticket_day)
          SELECT id, group_no, $3 FROM unnest($1::uuid[], $2::int[]) AS new_players(id, group_no)
          ON CONFLICT DO NOTHING`, [accounts.map(row => row.id), groups, time.day]);
        await awardLeagueBadges(em, accounts.map(({ id }) => ({ id, tier: 0 })));
        await this.syncBotGroups(em, time.seed, [...new Set(groups)].map(group_no => ({ tier: 0, group_no })));
      }
      const seed = time.seed;
      if (seed !== null) {
        // Keep a group with both bot positions available even if the first group is full.
        const counts = await this.counts(em);
        const tiers = [...RANKED_TIERS.keys()];
        const groups = tiers.map(tier => {
          const needed = Number(RANKED_PROMOTION[tier] > 0) + Number(RANKED_DEMOTION[tier] > 0);
          let group = 1;
          while (rankedBotCount(seed, tier, group, counts.get(`${tier}:${group}`) ?? 0) < needed) group++;
          return group;
        });
        const members: { tier: number; rating: number }[] = await em.query(`
          SELECT member.tier, member.rating FROM ranked_player member JOIN player p ON p.id = member.player_id
          JOIN unnest($1::smallint[], $2::int[]) AS wanted(tier, group_no)
          ON member.tier = wanted.tier AND member.group_no = wanted.group_no
          WHERE p.merged_into IS NULL ORDER BY member.tier, ${STANDINGS_ORDER}`, [tiers, groups]);
        for (const tier of tiers) {
          const rows = members.filter(row => row.tier === tier);
          const bots = await leagueBots(em, seed, tier, groups[tier], rows.length);
          await this.groupStandings(em, rows, bots, tier);
        }
      }
      return time;
    });
  }

  finish(matchId: string, entries: RankedFinishEntry[], complete = true, bots: RankedBotResult[] = []) {
    return this.transact(async em => {
      await this.prepare(em);
      const [match] = await em.query('SELECT tier, closed_at, bot_ids FROM ranked_match WHERE id = $1', [matchId]);
      const seats: { player_id: string; place: number | null; points: number | null }[] = await em.query(
        'SELECT player_id, place, points FROM ranked_match_player WHERE match_id = $1', [matchId]);
      const byId = new Map(seats.map(seat => [seat.player_id, seat]));
      const places = [...entries, ...bots].map(entry => entry.place).sort((a, b) => a - b);
      // Untracked bots still occupy places in the room but have no result to persist.
      const invalidPlaces = complete
        ? places.length === RANKED_SEATS &&
          places.some((place, index) => place !== index + 1 && place !== places[index - 1])
        : new Set(places).size !== places.length;
      if (!match || (complete && (seats.length !== entries.length || match.bot_ids.length !== bots.length)) ||
        (!complete && bots.length) || new Set(bots.map(bot => bot.id)).size !== bots.length ||
        bots.some(bot => !match.bot_ids.includes(bot.id)) ||
        new Set(entries.map(entry => entry.id)).size !== entries.length ||
        invalidPlaces || places.some(place => !Number.isInteger(place) || place < 1 || place > RANKED_SEATS) ||
        entries.some(entry => {
          const recorded = byId.get(entry.id);
          return !recorded || (recorded.place !== null && recorded.place !== entry.place) ||
            (!complete && seats.some(seat => seat.player_id !== entry.id && seat.place === entry.place));
        })) {
        rankedError('RANKED_UNAVAILABLE');
      }
      if (match.closed_at) return Object.fromEntries(seats.map(row => [row.player_id, row.points || 0]));
      const result: Record<string, number> = {};
      for (const entry of entries) {
        const settled = byId.get(entry.id)!.points;
        if (settled !== null) { result[entry.id] = settled; continue; }
        const points = rankedPoints(match.tier, entry.place);
        const map = (MAP_IDS as readonly string[]).includes(entry.map ?? '') ? entry.map : null;
        const cause = typeof entry.cause === 'string' && /^[a-z0-9:_-]{1,32}$/.test(entry.cause) ? entry.cause : null;
        const duration = Number.isInteger(entry.durationMs) && entry.durationMs! >= 0 && entry.durationMs! <= RANKED_DURATION_MS
          ? entry.durationMs : null;
        await em.query(`UPDATE ranked_match_player SET place = $3, points = $4, map_id = $5,
          exit_cause = $6, active_duration_ms = $7 WHERE match_id = $1 AND player_id = $2`,
        [matchId, entry.id, entry.place, points, map, cause, duration]);
        const [updated, count] = await em.query(`UPDATE ranked_player SET active_match = NULL, rating = rating + $2, cycle_matches = cycle_matches + 1,
          cycle_places = cycle_places + $3, cycle_wins = cycle_wins + CASE WHEN $3 = 1 THEN 1 ELSE 0 END
          WHERE player_id = $1 AND active_match = $4 RETURNING player_id`, [entry.id, points, entry.place, matchId]);
        if (count !== 1 || updated.length !== 1) rankedError('RANKED_UNAVAILABLE');
        result[entry.id] = points;
      }
      if (bots.length) await em.query(`UPDATE ranked_bot bot SET rating = rating + result.points
        FROM unnest($1::int[], $2::int[]) AS result(id, points) WHERE bot.id = result.id`,
      [bots.map(bot => bot.id), bots.map(bot => rankedPoints(match.tier, bot.place))]);
      if (complete) {
        await em.query('UPDATE ranked_match SET closed_at = now() WHERE id = $1', [matchId]);
        await this.advanceCycle(em, await this.clock(em));
      }
      return result;
    });
  }
}
