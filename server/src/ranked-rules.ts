export type RankedFinishEntry = { id: string; place: number; map?: string; cause?: string; durationMs?: number };

export const RANKED_TIERS = ['wood', 'stone', 'copper', 'silver', 'gold', 'diamond'] as const;
export const RANKED_MINIMUMS = [1000, 1500, 2000, 3000, 5000, 7000] as const;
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
const RANKED_PROMOTION_PLACES = [30, 25, 20, 15, 10, 0] as const;
const RANKED_DEMOTION_PLACES = [0, 20, 25, 30, 40, 50] as const;

export function rankedPoints(tier: number, place: number) {
  if (place === 1) return tier < 2 ? 25 : tier < 4 ? 20 : 15;
  if (place === 2) return tier === 0 ? 10 : tier < 4 ? 5 : -5;
  return place === 3 ? -5 : -10;
}

export function rankedMovementZones(tier: number, count: number) {
  const promotionPlaces = Math.min(count, RANKED_PROMOTION_PLACES[tier]);
  const demotionPlaces = Math.min(count - promotionPlaces, RANKED_DEMOTION_PLACES[tier]);
  return { promotionPlaces, demotionPlaces };
}

export function rankedMovement(tier: number, index: number, count: number, rating: number) {
  const { promotionPlaces, demotionPlaces } = rankedMovementZones(tier, count);
  if (index < promotionPlaces && rating >= RANKED_MINIMUMS[tier + 1]) return tier + 1;
  if (demotionPlaces > 0 && index >= count - demotionPlaces) return tier - 1;
  return tier;
}
