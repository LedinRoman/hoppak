import { createHash, randomInt } from 'node:crypto';
import { HERO_COUNT } from './protocol';
import { RANKED_GROUP_CAP, RANKED_MINIMUMS, RANKED_POINT_STEP } from './ranked-rules';

const NAMES = [
  'Макс В', 'Лёха', 'SilverRex', 'mochi', 'Лера', 'Федот', 'Rafik', 'nami7', 'Илья С',
  'iggy', 'Valera', 'Мотя', 'Sashko', 'Анютка', 'GreyFox', 'Vlad 17', 'juno', 'Сёмка',
  'Костя', 'Rainroom', 'Бродяга', 'Tori', 'Лисов', 'mira', 'MilaK', 'Гоша П',
  'Лада', 'Boris K', 'aleko', 'Zed', 'Ванёк', 'MintChip', 'Тёма Г', 'Noxx',
  'Гриша', 'potato', 'Kira 02', 'Паша Я', 'Yokka', 'Аня Ли', 'glitch', 'Данька',
  'Rudy', 'Умка', 'Dima West', 'Лиза В', 'lofi', 'Шнырь', 'kirik', 'Nadya T',
  'Соня', 'Gorec', 'LimeDash', 'Рыжий', 'Frostbyte', 'mikha', 'Юрец', 'Vita S',
  'Даша Н', 'Fox 404', 'vinnie', 'Мартын', 'Rolo', 'Никита Л', 'DriftCat', 'Злата',
  'avel', 'Птичкин', 'Sant', 'Nin0', 'Васёк', 'Tess', 'Денис Б', 'LowKey',
  'NeoSam', 'Лёня', 'Sova V', 'Глеб', 'cherry', 'Makar', 'Катя Ш', 'Kveld',
  'Серёга М', 'Kolya 4', 'Arsen', 'Бублик', 'Nellie', 'Вика К', 'Loft', 'Монах',
  'NoelK', 'Alenka', 'Женя Х', 'Коралина', 'Tundra', 'andrik', 'Рифыч', 'Валек',
  'kivvi', 'Vika 13', 'Altair', 'Даня П', 'Yasha', 'Марс', 'Polly', 'Дед Мазай',
  'zephyr', 'Sofi G', 'Олег К', 'Kettu', 'Ромыч', 'Maru', 'Zolt', 'Петя Р',
  'Keksik', 'Beken', 'Марья', 'Ecko', 'Timo', 'Витёк', 'Rivka', 'Taha',
  'havok', 'Лиска', 'Samir', 'Ната', 'moxie', 'Morr', 'Рустам', 'Rina V',
  'tangerine', 'Ян Б', 'roki', 'Ирка', 'bonson', 'Jax', 'Кузьма', 'Lenny',
  'dex88', 'Феликс', 'Silva', 'Нюра', 'Moza', 'Виталя', 'Finch', 'Савва А',
  'Lenok', 'Dosik', 'Al V', 'Жужа', 'renzo', 'Zhen', 'Игорёк', 'Motte',
  'Кари', 'Oskar P', 'havva', 'Maki 9', 'Стася', 'Nico R', 'Arda', 'Yorik',
];
export type RankedBot = { name: string; kind: number; rating: number; id?: number };
export type RankedBotResult = { id: number; place: number };

// Stronger leagues favor heroes whose normal abilities help them sustain a faster climb.
// The roster keeps each bot's name, rating and chosen hero.
export const RANKED_BOT_HERO_WEIGHTS = [
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 2, 2],
  [1, 1, 1, 2, 3, 2],
  [0, 0, 0, 1, 2, 0],
  [0, 0, 0, 1, 2, 0],
] as const;

export function rankedBotRoster(seed: number, tier: number, group: number): RankedBot[] {
  // Each league group has its own stable random roster.
  let state = createHash('sha256').update(`${seed}:${tier}:${group}`).digest().readUInt32LE();
  function next(max: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * max);
  }
  const minimum = RANKED_MINIMUMS[tier];
  const low = minimum - 75;
  const high = RANKED_MINIMUMS[tier + 1] ?? minimum + 450;
  const steps = (high - low) / RANKED_POINT_STEP;
  const names = [...NAMES];
  return Array.from({ length: RANKED_GROUP_CAP }, (_, i) => {
    const pick = i + next(names.length - i);
    [names[i], names[pick]] = [names[pick], names[i]];
    return { name: names[i], kind: next(HERO_COUNT), rating: low + next(steps) * RANKED_POINT_STEP };
  });
}

export function rankedBotCount(seed: number, tier: number, group: number, players: number) {
  // Reserve 89–96 bots in a one-player Wood group, then trade one bot for each new player.
  const size = createHash('sha256').update(`${seed}:size:${group}`).digest();
  let slots = 90 + size[0] % 8;
  for (let i = 1; i <= tier; i++) slots -= 3 + size[i] % 3;
  return Math.max(0, slots - players);
}

export function pickRankedBots(primary: RankedBot[], extra: RankedBot[], count: number, tier = 0) {
  const picks: RankedBot[] = [];
  const names = new Set<string>();
  const weights = RANKED_BOT_HERO_WEIGHTS[tier] ?? RANKED_BOT_HERO_WEIGHTS[0];
  for (const candidates of [primary.slice(), extra.slice()]) {
    while (picks.length < count && candidates.length) {
      const total = candidates.reduce((sum, bot) => sum + (weights[bot.kind] || 0), 0);
      let index = 0;
      if (total) {
        let roll = randomInt(total);
        index = candidates.findIndex(bot => (roll -= weights[bot.kind] || 0) < 0);
      } else {
        index = randomInt(candidates.length);
      }
      const [bot] = candidates.splice(index, 1);
      if (names.has(bot.name)) continue;
      names.add(bot.name);
      picks.push(bot);
    }
  }
  return picks;
}
