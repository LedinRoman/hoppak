import { randomInt } from 'node:crypto';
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
export type HeroFragments = Partial<Record<HeroId, number>>;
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
    WITH accounts AS (
      SELECT $1::uuid AS id UNION ALL SELECT id FROM player WHERE merged_into = $1
    ), grants AS (
      SELECT CASE
        WHEN jsonb_typeof(reward->'heroFragments') = 'object' THEN reward->'heroFragments'
        WHEN reward->>'hero' IS NOT NULL THEN jsonb_build_object(reward->>'hero', reward->'fragments')
        ELSE '{}'::jsonb
      END AS fragments
      FROM player_chest_opening
      WHERE player_id IN (SELECT id FROM accounts) AND claimed_at IS NOT NULL
      UNION ALL
      SELECT fragments FROM duel_daily_reward WHERE player_id IN (SELECT id FROM accounts)
      UNION ALL
      SELECT reward FROM shop_fragment_pack WHERE player_id IN (SELECT id FROM accounts)
    )
    SELECT hero, sum(quantity::int)::int AS count
    FROM grants CROSS JOIN LATERAL jsonb_each_text(fragments) AS item(hero, quantity)
    GROUP BY hero
  `, [id]);
  const fragments: HeroFragments = {};
  for (const { hero, count } of earned) {
    if (isHeroId(hero)) fragments[hero] = Math.max(0, count - (upgrades[hero]?.spent ?? 0));
  }
  return fragments;
}

type FragmentAccount = { id: string; purchases?: Record<string, number> | null; heroUpgrades: HeroUpgrades };

export function heroFragmentNeeds(account: FragmentAccount, inventory: HeroFragments) {
  return HERO_IDS.flatMap((hero, index) => {
    if (index > 0 && !account.purchases?.['char:' + index]) return [];
    const stars = account.heroUpgrades[hero]?.stars ?? 0;
    const cost = HERO_STAR_COSTS.slice(stars, HERO_TIER_LIMITS[hero]).reduce((sum, tier) => sum + tier.fragments, 0);
    const missing = cost - (inventory[hero] ?? 0);
    return missing > 0 ? [{ hero, missing }] : [];
  });
}

export async function rollHeroFragments(em: EntityManager, account: FragmentAccount, count: number): Promise<HeroFragments> {
  const inventory = await availableHeroFragments(em, account.id, account.heroUpgrades);
  const eligible = heroFragmentNeeds(account, inventory);
  const reward: HeroFragments = {};
  for (let n = 0; n < count && eligible.length; n++) {
    const index = randomInt(eligible.length);
    const choice = eligible[index];
    reward[choice.hero] = (reward[choice.hero] ?? 0) + 1;
    if (--choice.missing === 0) eligible.splice(index, 1);
  }
  return reward;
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
