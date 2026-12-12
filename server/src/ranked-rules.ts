export type RankedFinishEntry = { id: string; place: number; map?: string; cause?: string; durationMs?: number };

export const RANKED_TIERS = ['wood', 'stone', 'copper', 'silver', 'gold', 'diamond'] as const;
export const RANKED_MINIMUMS = [1000, 1500, 2000, 2500, 3500, 5000] as const;
export const RANKED_POINT_STEP = 5;
export const RANKED_TICKETS = 10;
export const RANKED_GROUP_CAP = 100;
export const RANKED_CYCLE_MS = 3 * 24 * 60 * 60_000;
export const RANKED_BOT_JOIN_MS = 4_000;
export const RANKED_START_DELAY_MS = 3_000;
export const RANKED_DURATION_MS = 120_000;
export const RANKED_CUT_MS = 30_000;
export const RANKED_SEATS = 4;
export const RANKED_UNLOCK_MAP = 'ice';
export const RANKED_SEARCH_MS = (RANKED_SEATS - 1) * RANKED_BOT_JOIN_MS;
export const RANKED_BOARD_PLACES = 5;
export const RANKED_THRESHOLDS = Object.fromEntries(RANKED_TIERS.map((tier, i) => [tier, RANKED_MINIMUMS[i]]));
export const RANKED_PROMOTION_PLACES = [30, 25, 20, 15, 10, 0] as const;
export const RANKED_DEMOTION_PLACES = [0, 25, 30, 35, 40, 50] as const;
const RANKED_MATCH_POINTS = [25, 10, -10, -25] as const;

export const RANKED_RULES = {
  groupSize: RANKED_GROUP_CAP,
  cycleDays: RANKED_CYCLE_MS / (24 * 60 * 60_000),
  matchPoints: RANKED_MATCH_POINTS,
  tiers: RANKED_TIERS.map((id, index) => ({
    id,
    minimum: RANKED_MINIMUMS[index],
    promotionPlaces: RANKED_PROMOTION_PLACES[index],
    demotionPlaces: RANKED_DEMOTION_PLACES[index],
  })),
};

export function rankedPoints(place: number) {
  return RANKED_MATCH_POINTS[place - 1];
}

export function rankedMovement(tier: number, index: number, rating: number) {
  if (tier < RANKED_TIERS.length - 1 && index < RANKED_PROMOTION_PLACES[tier] &&
    rating >= RANKED_MINIMUMS[tier + 1]) return tier + 1;
  if (tier > 0 && index >= RANKED_GROUP_CAP - RANKED_DEMOTION_PLACES[tier]) return tier - 1;
  return tier;
}
