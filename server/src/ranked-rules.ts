export type RankedFinishEntry = { id: string; place: number; map?: string; cause?: string; durationMs?: number };

export const RANKED_TIERS = ['wood', 'stone', 'copper', 'silver', 'gold', 'diamond'] as const;
export const RANKED_MINIMUMS = [1000, 1150, 1350, 1600, 1900, 2250] as const;
export const RANKED_POINT_STEP = 5;
export const RANKED_TICKETS = 10;
export const RANKED_GROUP_CAP = 100;
export const RANKED_CYCLE_MS = 3 * 24 * 60 * 60_000;
export const RANKED_BOT_JOIN_MS = 4_000;
export const RANKED_START_DELAY_MS = 3_000;
export const RANKED_DURATION_MS = 120_000;
export const RANKED_CUT_MS = 30_000;
export const RANKED_SEATS = 4;
export const RANKED_SEARCH_MS = (RANKED_SEATS - 1) * RANKED_BOT_JOIN_MS;
export const RANKED_BOARD_PLACES = 5;
export const RANKED_THRESHOLDS = Object.fromEntries(RANKED_TIERS.map((tier, i) => [tier, RANKED_MINIMUMS[i]]));
export const RANKED_PROMOTION = [0.2, 0.2, 0.2, 0.2, 0.2, 0] as const;
export const RANKED_DEMOTION = [0, 0.2, 0.2, 0.2, 0.2, 0.2] as const;

export function rankedPoints(tier: number, place: number) {
  if (place === 1) return tier < 2 ? 25 : tier < 4 ? 20 : 15;
  if (place === 2) return tier === 0 ? 10 : tier < 4 ? 5 : -5;
  return place === 3 ? -5 : -10;
}

export function rankedMovement(tier: number, index: number, count: number, rating: number) {
  if (tier < RANKED_TIERS.length - 1 && index < Math.floor(count * RANKED_PROMOTION[tier]) &&
    rating >= RANKED_MINIMUMS[tier + 1]) return tier + 1;
  if (tier > 0 && index >= count - Math.floor(count * RANKED_DEMOTION[tier])) return tier - 1;
  return tier;
}
