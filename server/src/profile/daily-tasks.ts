import { EntityManager } from 'typeorm';

export interface DailyTask {
  id: number;
  day: string;
  progress: number;
  target: number;
  reward_coins: number;
  claimed: boolean;
}

/** Each accepted run is stored once. Run goals use its peak, day goals sum distinct finishes. */
export function dailyTasks(em: EntityManager, playerId: string, excludeRun?: string, excludeMatch?: string): Promise<DailyTask[]> {
  return em.query(`
    WITH tasks AS MATERIALIZED (
      SELECT * FROM daily_task_assignments($1)
    ), accounts AS MATERIALIZED (
      SELECT p.id, stats.progress_reset_at AS reset_at
      FROM player p LEFT JOIN player_stats stats ON stats.player_id=p.id
      WHERE p.id=$1 OR p.merged_into=$1
    ), bounds AS (
      SELECT DISTINCT GREATEST(task_day::timestamp AT TIME ZONE 'Europe/Moscow',
        (SELECT reset_at FROM accounts WHERE id=$1)) AS since,
        (task_day+1)::timestamp AT TIME ZONE 'Europe/Moscow' AS until FROM tasks
    ), runs AS MATERIALIZED (
      SELECT DISTINCT ON (r.run_id) r.* FROM accounts a JOIN player_run r ON r.player_id=a.id, bounds b
      WHERE r.finished_at>=GREATEST(b.since,a.reset_at) AND r.finished_at<b.until
        AND (r.player_id<>$1 OR r.run_id IS DISTINCT FROM $2)
      ORDER BY r.run_id, r.finished_at, r.player_id
    ), boosters AS MATERIALIZED (
      SELECT bool_or(s.second_life_used) AS second_life_used,
        bool_or(s.start_height_m>0) AS start_boost_used, bool_or(s.coolant_used) AS coolant_used
      FROM accounts a JOIN run_start s ON s.player_id=a.id, bounds b
      WHERE s.started_at>=GREATEST(b.since,a.reset_at) AND s.started_at<b.until
        AND (s.player_id<>$1 OR s.run_id IS DISTINCT FROM $2)
      GROUP BY s.run_id
    ), receipts AS (
      SELECT DISTINCT c.task_day, c.task_id FROM accounts a JOIN daily_task_claim c ON c.player_id=a.id
      JOIN tasks t ON t.task_day=c.task_day AND t.task_id=c.task_id
    )
    SELECT t.task_id AS id, t.task_day::text AS day, t.title_ru, t.objective, t.scope,
      t.map_id, t.hero_id, t.mob_id, t.booster_key, t.target, t.reward_coins, t.difficulty,
      receipt.task_id IS NOT NULL AS claimed,
      least(t.target, CASE
        WHEN receipt.task_id IS NOT NULL THEN t.target
        WHEN t.objective = 'ranked_runs' THEN (
          SELECT count(DISTINCT m.id) FROM accounts a JOIN ranked_match_player p ON p.player_id=a.id
          JOIN ranked_match m ON m.id=p.match_id, bounds b
          WHERE p.place IS NOT NULL AND m.closed_at>=GREATEST(b.since,a.reset_at) AND m.closed_at<b.until
            AND (p.player_id<>$1 OR m.id IS DISTINCT FROM $3::uuid))
        WHEN t.objective = 'use_booster' THEN (
          SELECT coalesce(sum(
            CASE WHEN s.second_life_used AND (t.booster_key IS NULL OR t.booster_key='item:second-life') THEN 1 ELSE 0 END +
            CASE WHEN s.start_boost_used AND (t.booster_key IS NULL OR t.booster_key='item:start-boost') THEN 1 ELSE 0 END +
            CASE WHEN s.coolant_used AND (t.booster_key IS NULL OR t.booster_key='item:coolant') THEN 1 ELSE 0 END
          ),0) FROM boosters s)
        ELSE (SELECT coalesce(CASE WHEN t.scope='run' THEN max(amount) ELSE sum(amount) END,0)
          FROM (SELECT CASE t.objective
            WHEN 'height' THEN r.height_m WHEN 'hero_runs' THEN 1
            WHEN 'collect_coins' THEN (r.daily_events->>'coins')::int
            WHEN 'kill_mobs' THEN (r.daily_events->>'kills')::int
            WHEN 'kill_mob' THEN (r.daily_events->'mobs'->>t.mob_id)::int
            WHEN 'ability_kills' THEN (r.daily_events->>'abilityKills')::int END AS amount
            FROM runs r WHERE (t.map_id IS NULL OR t.map_id=r.map)
            AND (t.hero_id IS NULL OR t.hero_id=(ARRAY['pilot','pirate','ninja','robot','mage','knight'])[1+r.hero])
          ) eligible)
        END)::int AS progress
    FROM tasks t LEFT JOIN receipts receipt USING(task_day,task_id)
    ORDER BY t.task_id
  `, [playerId, excludeRun ?? null, excludeMatch ?? null]);
}

export async function dailyProgressForRun(em: EntityManager, playerId: string, runId: string, matchId?: string) {
  const before = new Map((await dailyTasks(em, playerId, runId, matchId)).map(task => [task.day + ':' + task.id, task.progress]));
  const tasks = await dailyTasks(em, playerId);
  return tasks.flatMap(task => {
    const gained = Math.max(0, task.progress - (before.get(task.day + ':' + task.id) ?? task.progress));
    return task.progress < task.target || gained > 0 ? [{ ...task, gained }] : [];
  });
}

export function dailyRunEvents(coins: number, raw: unknown, duration: number, allowed: Set<string>) {
  const mobs: Record<string, number> = {};
  let kills = 0;
  if (raw && typeof raw === 'object' && 'mobs' in raw && raw.mobs && typeof raw.mobs === 'object') {
    for (const [kind, count] of Object.entries(raw.mobs)) {
      if (!allowed.has(kind) || !Number.isSafeInteger(count) || count < 0) continue;
      mobs[kind] = count;
      kills += count;
    }
  }
  if (kills > Math.min(10000, 8 + Math.ceil(duration * 4))) return {coins, mobs: {}, kills: 0, abilityKills: 0};
  const ability = raw && typeof raw === 'object' && 'abilityKills' in raw ? raw.abilityKills : 0;
  const abilityKills = typeof ability === 'number' && Number.isSafeInteger(ability) ? Math.max(0, Math.min(kills, ability)) : 0;
  return {coins, mobs, kills, abilityKills};
}
