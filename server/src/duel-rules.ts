import { randomInt } from 'node:crypto';
import type { HeroFragments } from './profile/hero-upgrades';
import { RANKED_TIERS } from './ranked-rules';

export const DUEL_SEATS = 2;
export const DUEL_SEARCH_MIN_MS = 5_000;
export const DUEL_SEARCH_MAX_MS = 15_000;
export const DUEL_INITIAL_RATING = 1000;
export const DUEL_MAX_RATING_GAP = 150;
export const DUEL_DAILY_REWARDS = [
  { goal: 5, icon: 'coin', reward: { coins: 150, fragments: 0 } },
  { goal: 10, icon: 'boost', reward: null },
  { goal: 20, icon: 'mystery', reward: { coins: 0, fragments: 5 } },
] as const;
export const DUEL_DAY_TIME_ZONE = 'Europe/Moscow';
export const DUEL_AVATARS = [1, 10, 50, 100, 250, 500, 1000].map(goal => ({ id: 'duel:' + goal, goal }));

const BOT_RATING_STEP = 150;
const ELO_FACTOR = 32;
const ELO_SCALE = 400;

export type DuelScore = 0 | 0.5 | 1;
export type DuelFinish = { id: string; pid: number; score: DuelScore; height: number; opponentHeight: number };
export type DuelDailyReward = { goal: number; coins: number; fragments: HeroFragments };

export function duelSearchDelay() {
  return randomInt(DUEL_SEARCH_MIN_MS, DUEL_SEARCH_MAX_MS + 1);
}

export function duelBotTier(rating: number) {
  return Math.max(0, Math.min(RANKED_TIERS.length - 1, Math.round((rating - DUEL_INITIAL_RATING) / BOT_RATING_STEP)));
}

export function duelBotRating(tier: number) {
  return DUEL_INITIAL_RATING + tier * BOT_RATING_STEP;
}

export function duelRatingDelta(rating: number, opponentRating: number, score: DuelScore) {
  const expected = 1 / (1 + 10 ** ((opponentRating - rating) / ELO_SCALE));
  return Math.round(ELO_FACTOR * (score - expected));
}

export function duelWinner(first: { pid: number; dead: boolean; m: number }, second: typeof first): number | null | undefined {
  if (!first.dead && !second.dead) return undefined;
  if (first.dead && second.dead) {
    if (first.m === second.m) return null;
    return first.m > second.m ? first.pid : second.pid;
  }
  const [alive, fallen] = first.dead ? [second, first] : [first, second];
  return alive.m >= fallen.m ? alive.pid : undefined;
}
