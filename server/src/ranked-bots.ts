import { createHash, randomInt } from 'node:crypto';
import { HERO_COUNT } from './protocol';
import { RANKED_GROUP_CAP, RANKED_MINIMUMS } from './ranked-rules';

const NAMES = ['ЛИС', 'КИТ', 'ЛУЧ', 'ЛЁД', 'ДЫМ', 'ЯК', 'СОМ', 'КЕДР', 'КРОТ', 'БАРС', 'ЛИСТ', 'ИСКР', 'НЕОН', 'РИФ', 'ВИХР', 'МОРС'];
export type RankedBot = { name: string; kind: number; rating: number };

export function rankedBotRoster(seed: number, tier: number, group: number): RankedBot[] {
  // Each league group has its own stable random roster. The first N profiles fill the N vacant seats.
  let state = createHash('sha256').update(`${seed}:${tier}:${group}`).digest().readUInt32LE();
  function next(max: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * max);
  }
  const minimum = RANKED_MINIMUMS[tier];
  const high = RANKED_MINIMUMS[tier + 1] ?? minimum + 450;
  const suffix = next(100);
  return Array.from({ length: RANKED_GROUP_CAP }, (_, i) => ({
    name: NAMES[next(NAMES.length)] + String((suffix + i * 73) % 100).padStart(2, '0'),
    kind: next(HERO_COUNT),
    rating: minimum - 75 + next(high - minimum + 75),
  }));
}

export function pickRankedBots(primary: RankedBot[], extra: RankedBot[], count: number) {
  const picks: RankedBot[] = [];
  const names = new Set<string>();
  for (const candidates of [primary.slice(), extra.slice()]) {
    while (picks.length < count && candidates.length) {
      const [bot] = candidates.splice(randomInt(candidates.length), 1);
      if (names.has(bot.name)) continue;
      names.add(bot.name);
      picks.push(bot);
    }
  }
  return picks;
}
