import type { EntityManager } from 'typeorm';

export const HERO_IDS = ['pilot', 'pirate', 'ninja', 'robot', 'mage', 'knight'] as const;
export const HERO_STAR_COSTS = [
  { fragments: 10, coins: 1000 },
  { fragments: 30, coins: 5000 },
  { fragments: 100, coins: 10000 },
] as const;
const HERO_TIER_LIMITS = { pilot: 3, pirate: 3, ninja: 3, robot: 2, mage: 2, knight: 1 } as const;

export type HeroId = typeof HERO_IDS[number];
export type HeroStars = Partial<Record<HeroId, number>>;
export type HeroUpgrades = Partial<Record<HeroId, { stars: number; spent: number }>>;
export type HeroUpgradeRequest = { owner?: unknown; hero?: unknown; star?: unknown; expectedCoins?: unknown; progressResetAt?: unknown };

export function isHeroId(value: unknown): value is HeroId {
  return (HERO_IDS as readonly unknown[]).includes(value);
}

export function heroStars(upgrades: HeroUpgrades = {}): HeroStars {
  const stars: HeroStars = {};
  for (const hero of HERO_IDS) {
    if (upgrades[hero]?.stars) stars[hero] = upgrades[hero].stars;
  }
  return stars;
}

export function mergeHeroUpgrades(target: HeroUpgrades = {}, guest: HeroUpgrades = {}): HeroUpgrades {
  const merged = { ...target };
  for (const hero of HERO_IDS) {
    const incoming = guest[hero];
    if (!incoming) continue;
    merged[hero] = {
      stars: Math.max(target[hero]?.stars ?? 0, incoming.stars),
      spent: (target[hero]?.spent ?? 0) + incoming.spent,
    };
  }
  return merged;
}

export async function availableHeroFragments(em: EntityManager, id: string, upgrades: HeroUpgrades = {}) {
  const earned: { hero: unknown; count: number }[] = await em.query(`
    SELECT reward->>'hero' AS hero, sum((reward->>'fragments')::int)::int AS count
    FROM player_chest_opening
    WHERE player_id IN (SELECT $1::uuid UNION ALL SELECT id FROM player WHERE merged_into = $1)
      AND claimed_at IS NOT NULL
    GROUP BY reward->>'hero'
  `, [id]);
  const fragments: Partial<Record<HeroId, number>> = {};
  for (const { hero, count } of earned) {
    if (isHeroId(hero)) fragments[hero] = Math.max(0, count - (upgrades[hero]?.spent ?? 0));
  }
  return fragments;
}

export async function readHeroUpgradeState(em: EntityManager, account: { id: string; coins: number; heroUpgrades: HeroUpgrades }) {
  return {
    stars: heroStars(account.heroUpgrades),
    fragments: await availableHeroFragments(em, account.id, account.heroUpgrades),
    costs: HERO_STAR_COSTS.map(tier => tier.fragments),
    coinCosts: HERO_STAR_COSTS.map(tier => tier.coins),
    coins: account.coins,
    tierLimits: HERO_TIER_LIMITS,
  };
}
