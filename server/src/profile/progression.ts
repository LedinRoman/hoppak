import { EntityManager } from 'typeorm';
import { RANKED_TIERS } from '../ranked-rules';
import { COOLANT_KEY, SECOND_LIFE_KEY, START_BOOST_KEY } from './limits';

export const PROGRESSION_SETTING = 'player_progression_started';
export const DAILY_XP = 15;
const MAX_LEVEL = 20;
type XpSource = 'run' | 'daily';

const MILESTONES = {
  5: { coins: 50, item: COOLANT_KEY },
  10: { coins: 75, item: START_BOOST_KEY },
  15: { coins: 100, item: SECOND_LIFE_KEY },
  20: { coins: 125, item: null },
} as const;

function threshold(level: number): number {
  const steps = level - 1;
  return steps * 45 + 15 * steps * (steps - 1) / 2;
}

export const LEVEL_REWARDS = Array.from({ length: MAX_LEVEL - 1 }, (_, i) => {
  const level = i + 2;
  const reward = MILESTONES[level as keyof typeof MILESTONES] ?? { coins: 25, item: null };
  return { level, atXp: threshold(level), ...reward };
});

export function progressionSummary(xp: number) {
  const nextReward = LEVEL_REWARDS.find(reward => reward.atXp > xp) ?? null;
  const level = nextReward ? nextReward.level - 1 : MAX_LEVEL;
  const atLevel = threshold(level);
  return {
    level, xp, maxLevel: MAX_LEVEL, nextReward,
    xpInLevel: xp - atLevel,
    xpForNextLevel: nextReward ? nextReward.atXp - atLevel : null,
  };
}

export function runXp(climbed: number): number {
  return climbed >= 100 ? Math.min(40, Math.floor(climbed / 50)) : 0;
}

const ACCOUNTS = `WITH accounts AS (
  SELECT $1::uuid AS id UNION ALL SELECT id FROM player WHERE merged_into = $1
)`;
const HIGHEST_LEAGUE = `SELECT MAX(tier) FROM (
  SELECT tier FROM player_league_badge badge JOIN accounts ON accounts.id = badge.player_id
  UNION ALL
  SELECT tier FROM ranked_player ranked JOIN accounts ON accounts.id = ranked.player_id
) AS reached`;

export async function progressionStartedAt(em: EntityManager): Promise<number | null> {
  const [row] = await em.query(`SELECT updated_at FROM game_settings
    WHERE key = $1 AND value @> '{"enabled":true}'::jsonb`, [PROGRESSION_SETTING]);
  return row ? new Date(row.updated_at).getTime() : null;
}

// The caller holds the canonical player lock throughout the award and XP update.
export async function grantXp(em: EntityManager, playerId: string, source: XpSource, key: string, xp: number): Promise<number> {
  if (!xp) return 0;
  const [row] = await em.query(`${ACCOUNTS}
    INSERT INTO player_xp_award (player_id, source, source_key, xp)
    SELECT $1, $2::text, $3::varchar, $4::int
    WHERE NOT EXISTS (
      SELECT FROM player_xp_award award JOIN accounts ON accounts.id = award.player_id
      WHERE award.source = $2 AND award.source_key = $3::varchar
    )
    ON CONFLICT DO NOTHING RETURNING xp`, [playerId, source, key, xp]);
  return row?.xp ?? 0;
}

export async function runXpReceipt(em: EntityManager, playerId: string, runId: string): Promise<number> {
  const [row] = await em.query(`${ACCOUNTS}
    SELECT COALESCE(MAX(xp), 0) AS xp FROM player_xp_award award JOIN accounts ON accounts.id = award.player_id
    WHERE source = 'run' AND source_key = $2`, [playerId, runId]);
  return row.xp;
}

export async function mergedXpTotal(em: EntityManager, playerId: string): Promise<number> {
  const [row] = await em.query(`${ACCOUNTS}
    SELECT COALESCE(SUM(xp), 0)::int AS xp FROM (
      SELECT MAX(xp) AS xp FROM player_xp_award award JOIN accounts ON accounts.id = award.player_id
      LEFT JOIN player_stats stats ON stats.player_id = accounts.id
      WHERE award.awarded_at >= COALESCE(GREATEST(stats.progress_reset_at,
        (SELECT progress_reset_at FROM player_stats WHERE player_id = $1)), '-infinity')
      GROUP BY award.source, award.source_key
    ) awards`, [playerId]);
  return row.xp;
}

export async function readProgression(em: EntityManager, playerId: string) {
  const [row] = await em.query(`${ACCOUNTS}
    SELECT COALESCE((SELECT xp_total FROM player_stats WHERE player_id = $1), 0) AS xp,
      ARRAY(SELECT DISTINCT level FROM player_level_claim claim JOIN accounts ON accounts.id = claim.player_id) AS claimed,
      (${HIGHEST_LEAGUE}) AS highest_tier`, [playerId]);
  return {
    ...progressionSummary(row.xp),
    rewards: LEVEL_REWARDS.map(reward => ({
      ...reward,
      status: (row.claimed as number[]).includes(reward.level) ? 'claimed' : row.xp >= reward.atXp ? 'available' : 'locked',
    })),
    badges: RANKED_TIERS.slice(0, (row.highest_tier ?? -1) + 1),
  };
}

export async function readLeagueBadges(em: EntityManager, playerId: string) {
  const [row]: { tier: number | null }[] = await em.query(`${ACCOUNTS}
    SELECT (${HIGHEST_LEAGUE}) AS tier`, [playerId]);
  return RANKED_TIERS.slice(0, (row.tier ?? -1) + 1);
}

export async function awardLeagueBadges(em: EntityManager, badges: { id: string; tier: number }[]): Promise<void> {
  if (!badges.length) return;
  await em.query(`INSERT INTO player_league_badge (player_id, tier)
    SELECT badge.id, badge.tier FROM unnest($1::uuid[], $2::smallint[]) AS badge(id, tier)
    ON CONFLICT DO NOTHING`, [badges.map(badge => badge.id), badges.map(badge => badge.tier)]);
}
