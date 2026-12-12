import { HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { DataSource, type EntityManager } from 'typeorm';
import type { DuelReplay } from '../duel-replay';
import { DUEL_AVATARS, DUEL_DAILY_REWARDS, DUEL_DAY_TIME_ZONE, DUEL_INITIAL_RATING, duelRatingDelta, type DuelDailyReward, type DuelFinish } from '../duel-rules';
import { displayName } from './display-name';
import { rollHeroFragments, type HeroUpgrades } from './hero-upgrades';
import { MAP_GOAL, MAP_IDS, WALLET_COINS_MAX } from './limits';

export const DUEL_UNLOCK_MAP = MAP_IDS[0];
export type RatedDuelFinish = DuelFinish & { rating: number; opponentRating: number };

const DUEL_HISTORY_LIMIT = 20;
const DUEL_MATCH_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const compressReplay = promisify(gzip);
const DUEL_OUTCOME = { '-1': 'loss', 0: 'draw', 1: 'win' } as const;
type HistoryRow = {
  match_id: string;
  outcome: keyof typeof DUEL_OUTCOME;
  finished_at: Date;
  opponent_id: string | null;
  first_name: string | null;
  username: string | null;
  height: number | null;
  opponent_height: number | null;
  replay_pid: number | null;
};

export async function readDuelWins(db: EntityManager, playerId: string) {
  const [{ wins }]: { wins: number }[] = await db.query(`
    SELECT count(*)::int AS wins
    FROM player p JOIN duel_result result ON result.player_id = p.id
    WHERE (p.id = $1 OR p.merged_into = $1) AND result.outcome = 1`, [playerId]);
  return wins;
}

function duelError(error: string, status: HttpStatus): never {
  throw new HttpException({ ok: false, error }, status);
}

@Injectable()
export class DuelService {
  constructor(@Optional() @InjectDataSource() private readonly db?: DataSource) {}

  private database() {
    if (!this.db) duelError('DUEL_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.db;
  }

  async rating(id: string, hero: number) {
    const [account]: { purchases: Record<string, number>; best: number | null; rating: number | null }[] =
      await this.database().query(`
        SELECT p.purchases, (stats.campaign -> 'best' ->> $2)::int AS best,
          (SELECT r.rating FROM duel_rating r JOIN player owner ON owner.id = r.player_id
           WHERE owner.id = p.id OR owner.merged_into = p.id
           ORDER BY (owner.id = p.id) DESC, r.rating DESC LIMIT 1) AS rating
        FROM player p JOIN player_stats stats ON stats.player_id = p.id
        WHERE p.id = $1 AND p.merged_into IS NULL`, [id, DUEL_UNLOCK_MAP]);
    if (!account || (account.best ?? 0) < MAP_GOAL[DUEL_UNLOCK_MAP]) duelError('DUEL_CAMPAIGN', HttpStatus.FORBIDDEN);
    if (hero !== 0 && !account.purchases[`char:${hero}`]) duelError('DUEL_HERO', HttpStatus.FORBIDDEN);
    return account.rating ?? DUEL_INITIAL_RATING;
  }

  async status(id: string) {
    const db = this.database();
    const [[totals], page] = await Promise.all([
      db.query<{ wins: number; total_duels: number; total_wins: number; resets_at: Date }[]>(`
        WITH clock AS (
          SELECT date_trunc('day', now() AT TIME ZONE $2) AS day
        )
        SELECT count(DISTINCT result.match_id)::int AS total_duels,
          count(DISTINCT result.match_id) FILTER (WHERE result.outcome = 1)::int AS total_wins,
          count(DISTINCT result.match_id) FILTER (WHERE result.outcome = 1
            AND result.finished_at >= (clock.day AT TIME ZONE $2)
            AND result.finished_at < ((clock.day + interval '1 day') AT TIME ZONE $2))::int AS wins,
          ((clock.day + interval '1 day') AT TIME ZONE $2) AS resets_at
        FROM clock
        LEFT JOIN player p ON p.id = $1 OR p.merged_into = $1
        LEFT JOIN duel_result result ON result.player_id = p.id
        GROUP BY clock.day`, [id, DUEL_DAY_TIME_ZONE]),
      this.history(id),
    ]);
    const { wins, total_duels, total_wins, resets_at } = totals;
    return {
      wins, resetsAt: resets_at.getTime(),
      totals: { duels: total_duels, wins: total_wins },
      avatarRewards: DUEL_AVATARS.map(avatar => ({ ...avatar, earned: total_wins >= avatar.goal })),
      milestones: DUEL_DAILY_REWARDS.map(milestone => ({ ...milestone, reached: wins >= milestone.goal })),
      ...page,
    };
  }

  async history(id: string, before?: unknown) {
    if (before !== undefined && (typeof before !== 'string' || !DUEL_MATCH_ID.test(before))) {
      duelError('DUEL_INVALID_MATCH', HttpStatus.BAD_REQUEST);
    }
    const matches = await this.database().query<HistoryRow[]>(`
        WITH cursor AS (
          SELECT result.finished_at, result.match_id
          FROM duel_result result JOIN player owner ON owner.id = result.player_id
          WHERE result.match_id = $3 AND (owner.id = $1 OR owner.merged_into = $1)
          ORDER BY (owner.id = $1) DESC, owner.id LIMIT 1
        ), per_match AS (
          SELECT DISTINCT ON (result.match_id) result.*, p.id AS player_id
          FROM player p
          CROSS JOIN LATERAL (
            SELECT match_id, outcome, finished_at, height, opponent_height, player_pid
            FROM duel_result WHERE player_id = p.id AND ($3::uuid IS NULL OR
              (finished_at, match_id) < (SELECT finished_at, match_id FROM cursor))
            ORDER BY finished_at DESC, match_id DESC LIMIT $2
          ) result
          WHERE p.id = $1 OR p.merged_into = $1
          ORDER BY result.match_id, (p.id = $1) DESC, p.id
        ), recent AS (
          SELECT * FROM per_match ORDER BY finished_at DESC, match_id DESC LIMIT $2
        )
        SELECT recent.match_id, recent.outcome, recent.finished_at, opponent.id AS opponent_id,
          recent.height, recent.opponent_height,
          CASE WHEN replay.match_id IS NOT NULL THEN recent.player_pid END AS replay_pid,
          tg.first_name, tg.username
        FROM recent
        LEFT JOIN duel_replay replay ON replay.match_id = recent.match_id
        LEFT JOIN duel_result rival ON rival.match_id = recent.match_id AND rival.player_id <> recent.player_id
        LEFT JOIN player peer ON peer.id = rival.player_id
        LEFT JOIN player opponent ON opponent.id = COALESCE(NULLIF(peer.merged_into, $1), rival.player_id)
        LEFT JOIN player_telegram tg ON tg.player_id = opponent.id
        ORDER BY recent.finished_at DESC, recent.match_id DESC`, [id, DUEL_HISTORY_LIMIT + 1, before ?? null]);
    const page = matches.slice(0, DUEL_HISTORY_LIMIT);
    return {
      historyCursor: matches.length > DUEL_HISTORY_LIMIT ? page[DUEL_HISTORY_LIMIT - 1].match_id : null,
      history: page.map(item => ({
        id: item.match_id,
        outcome: DUEL_OUTCOME[item.outcome],
        opponent: displayName(item.first_name, item.username, item.opponent_id ?? item.match_id),
        finishedAt: item.finished_at.getTime(),
        height: item.height,
        opponentHeight: item.opponent_height,
        replayPid: item.replay_pid,
      })),
    };
  }

  async replay(id: string, matchId: unknown) {
    if (typeof matchId !== 'string' || !DUEL_MATCH_ID.test(matchId)) {
      duelError('DUEL_INVALID_MATCH', HttpStatus.BAD_REQUEST);
    }
    const [row] = await this.database().query<{ recording: Buffer }[]>(`
      SELECT replay.recording FROM duel_replay replay
      WHERE replay.match_id = $2 AND EXISTS (
        SELECT 1 FROM duel_result result JOIN player p ON p.id = result.player_id
        WHERE result.match_id = replay.match_id AND (p.id = $1 OR p.merged_into = $1)
      )`, [id, matchId]);
    if (!row) duelError('DUEL_REPLAY_UNAVAILABLE', HttpStatus.NOT_FOUND);
    return row.recording;
  }

  private async awardDailyMilestones(em: EntityManager, winner: string, matchId: string, finishedAt: Date) {
    const [account] = await em.query<{
      id: string; coins: number; purchases: Record<string, number>; heroUpgrades: HeroUpgrades;
    }[]>(`
      SELECT target.id, target.coins, target.purchases, target.hero_upgrades AS "heroUpgrades"
      FROM player source JOIN player target ON target.id = COALESCE(source.merged_into, source.id)
      WHERE source.id = $1 AND target.merged_into IS NULL FOR NO KEY UPDATE OF target`, [winner]);
    if (!account) throw new Error('Duel winner account changed during settlement');

    const [progress] = await em.query<{ day: string; wins: number; claimed: number[] }[]>(`
      WITH clock AS (SELECT ($2::timestamptz AT TIME ZONE $3)::date AS day),
        accounts AS (SELECT $1::uuid AS id UNION ALL SELECT id FROM player WHERE merged_into = $1)
      SELECT day::text AS day,
        (SELECT count(DISTINCT match_id)::int FROM duel_result
          WHERE player_id IN (SELECT id FROM accounts) AND outcome = 1
            AND finished_at >= (day::timestamp AT TIME ZONE $3)
            AND finished_at < ((day + 1)::timestamp AT TIME ZONE $3)) AS wins,
        ARRAY(SELECT goal FROM duel_daily_reward
          WHERE player_id IN (SELECT id FROM accounts) AND reward_day = day) AS claimed
      FROM clock`, [account.id, finishedAt, DUEL_DAY_TIME_ZONE]);
    for (const { goal, reward } of DUEL_DAILY_REWARDS) {
      if (!reward || progress.wins < goal || progress.claimed.includes(goal)) continue;
      const coins = Math.min(reward.coins, WALLET_COINS_MAX - account.coins);
      const fragments = reward.fragments ? await rollHeroFragments(em, account, reward.fragments) : {};
      const inserted = await em.query<{ goal: number }[]>(`
        INSERT INTO duel_daily_reward (player_id, reward_day, goal, match_id, coins, fragments)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING goal`,
      [account.id, progress.day, goal, matchId, coins, fragments]);
      if (inserted.length && coins > 0) {
        await em.query('UPDATE player SET coins = coins + $2 WHERE id = $1', [account.id, coins]);
        account.coins += coins;
      }
    }
  }

  async finish(matchId: string, results: RatedDuelFinish[], finishedAt: number, replay?: DuelReplay): Promise<DuelDailyReward[]> {
    const ordered = results.slice().sort((a, b) => a.id.localeCompare(b.id));
    const finished = new Date(finishedAt);
    const recording = replay && ordered.length ? await compressReplay(JSON.stringify({ ok: true, replay })) : null;
    return this.database().transaction(async em => {
      let winner: string | null = null;
      for (const result of ordered) {
        const outcome = 2 * result.score - 1;
        const inserted: { player_id: string }[] = await em.query(`
          INSERT INTO duel_result (match_id, player_id, outcome, finished_at, height, opponent_height, player_pid)
          VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING player_id`,
        [matchId, result.id, outcome, finished, result.height, result.opponentHeight, result.pid]);
        if (!inserted.length) continue;
        if (result.score === 1) winner = result.id;
        const delta = duelRatingDelta(result.rating, result.opponentRating, result.score);
        await em.query(`
          INSERT INTO duel_rating (player_id, rating) VALUES ($1, GREATEST(0, $2::int + $3::int))
          ON CONFLICT (player_id) DO UPDATE SET rating = GREATEST(0, duel_rating.rating + $3::int)`,
        [result.id, result.rating, delta]);
      }
      if (winner) await this.awardDailyMilestones(em, winner, matchId, finished);
      if (recording) await em.query(`
        INSERT INTO duel_replay (match_id, recording) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [matchId, recording]);
      if (!results.some(result => result.score === 1)) return [];
      return em.query<DuelDailyReward[]>(`
        SELECT goal, coins, fragments FROM duel_daily_reward WHERE match_id = $1 ORDER BY goal`, [matchId]);
    });
  }
}
