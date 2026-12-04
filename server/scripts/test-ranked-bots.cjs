/* Run after npm run build, using the same simulation as ranked rooms. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const {
  MAPS, NET_LW, BREAK_RESTORE_MS, ROBOT_OVERLOAD_RESTORE_MS, MOB_RESTORE_MS, PICKUP_RESTORE_MS,
} = require('../dist/protocol');
const { RANKED_SEATS, RANKED_TIERS, RANKED_DURATION_MS, RANKED_CUT_MS } = require('../dist/ranked-rules');
const { RANKED_BOT_HERO_WEIGHTS, pickRankedBots } = require('../dist/ranked-bots');
const { rankedBots } = require('../dist/ranked-sim');

const minimum = 1000 * 8;
const requested = process.argv.slice(2);
const tickMs = 20;
const duration = RANKED_DURATION_MS / tickMs;
const firstCut = 2 * RANKED_CUT_MS / tickMs;
const restorePlatform = { break: BREAK_RESTORE_MS, overload: ROBOT_OVERLOAD_RESTORE_MS, bubble: 1500 };
let checked = 0;
let totalReached = 0;
const rates = new Map();
let collisionDeaths = 0;
for (const [tier, league] of RANKED_TIERS.entries()) {
  if (requested.length && !requested.includes(league)) continue;
  let leagueReached = 0;
  let leagueReached1200 = 0;
  let leagueRuns = 0;
  const leaders = [];
  const heroes = RANKED_BOT_HERO_WEIGHTS[tier].flatMap((weight, kind) => Array(weight).fill(kind));
  for (const [mapIndex, map] of MAPS.entries()) {
    for (let run = 0; run < 20; run++) {
      const seed = 448 + mapIndex * 123421 + run * 911;
      const human = seed % RANKED_SEATS;
      const seats = Array.from({ length: RANKED_SEATS }, (_, slot) => ({
        pid: slot, slot, kind: heroes[createHash('sha256').update(`${seed}:${slot}`).digest().readUInt32LE() % heroes.length],
        bot: slot !== human,
      }));
      const sim = rankedBots(seed, map, NET_LW, tier, seats);
      const states = seats.map(() => null);
      const dead = seats.map(() => false);
      const reached = new Set();
      const reached1200 = new Set();
      const eliminated = new Set();
      const previousFlags = new Map();
      const broken = new Map();
      const depleted = new Map();
      let leaderAt60 = 0;
      for (let tick = 0; tick < duration && eliminated.size < RANKED_SEATS - 1; tick++) {
        for (const [id, { kind, at }] of broken) {
          if (at > tick) continue;
          sim.applyPlatformEvent(id, 'rst', kind);
          broken.delete(id);
        }
        for (const [key, { event, at }] of depleted) {
          if (at > tick) continue;
          sim.applyWorldObject(event, true);
          depleted.delete(key);
        }
        const samples = sim.step(states, dead);
        const events = sim.takeWorldEvents();
        const bonusCollectors = new Set(events.filter(event => event.e === 'item').map(event => event.pid));
        for (const event of events) {
          const key = event.e + ':' + (event.e === 'mob' ? event.id : event.seq);
          if (depleted.has(key)) continue;
          sim.applyWorldObject(event, false);
          depleted.set(key, { event, at: tick + (event.e === 'mob' ? MOB_RESTORE_MS : PICKUP_RESTORE_MS) / tickMs });
        }
        for (const { id, kind } of sim.takePlatformBreaks()) {
          if (broken.has(id)) continue;
          sim.applyPlatformEvent(id, 'brk', kind);
          const ms = restorePlatform[kind];
          broken.set(id, { kind, at: ms ? tick + ms / tickMs : Infinity });
        }
        for (const bot of samples) {
          const flags = bot.state[7];
          const newPowers = flags & ~(previousFlags.get(bot.pid) || 0);
          const pickupPowers = seats[bot.pid].kind === 3 ? 16 : 8 | 16;
          if (newPowers & pickupPowers) {
            assert.ok(bonusCollectors.has(bot.pid), `${league}/${map}: bot got a shield or rocket without picking one up`);
          }
          previousFlags.set(bot.pid, flags);
          if (eliminated.has(bot.pid)) assert.equal(bot.alive, false, `${league}/${map}: bot respawned`);
          if (!bot.alive && !eliminated.has(bot.pid)) {
            if (bot.why.startsWith('mob:')) collisionDeaths++;
            eliminated.add(bot.pid);
          }
          if (bot.state[6] >= minimum) reached.add(bot.pid);
          if (bot.state[6] >= 1200 * 8) reached1200.add(bot.pid);
          if (tick < firstCut) leaderAt60 = Math.max(leaderAt60, Math.floor(bot.state[6] / 8));
        }
      }
      leagueReached += reached.size;
      leagueReached1200 += reached1200.size;
      leagueRuns += RANKED_SEATS - 1;
      leaders.push(leaderAt60);
    }
  }
  const rate = leagueReached / leagueRuns;
  const medianLeader = leaders.sort((a, b) => a - b)[Math.floor(leaders.length / 2)];
  rates.set(league, { rate, medianLeader });
  console.log(`${league}: 1000 m ${(rate * 100).toFixed(1)}% (${leagueReached}/${leagueRuns}), ` +
    `1200 m ${(leagueReached1200 * 100 / leagueRuns).toFixed(1)}%, median leader at 60 s ${medianLeader} m`);
  checked += leagueRuns;
  totalReached += leagueReached;
}
assert.ok(checked > 0, 'expected at least one known league');
if (rates.has('wood') && rates.has('diamond')) {
  assert.ok(rates.get('diamond').rate > rates.get('wood').rate, 'diamond bots should climb better than wood bots in aggregate');
  assert.ok(rates.get('diamond').medianLeader > rates.get('wood').medianLeader, 'diamond leaders should climb faster before the first cut');
}
if (rates.has('stone') && rates.has('diamond')) {
  assert.ok(rates.get('diamond').rate > rates.get('stone').rate, 'diamond bots should reach 1000 m more often than stone bots');
}
assert.ok(collisionDeaths > 0, 'unguarded mob collisions must eliminate bots');

const roster = [
  { name: 'Captain', kind: 0, rating: 2250 },
  { name: 'Robot', kind: 3, rating: 2250 },
  { name: 'Mage', kind: 4, rating: 2250 },
];
const opponents = pickRankedBots(roster, [], 2, 5);
assert.deepEqual(opponents.map(bot => bot.kind).sort(), [3, 4], 'Diamond prioritizes its race lineup');
assert.equal(pickRankedBots(roster, [], 3, 5).length, roster.length, 'the full roster can still fill missing seats');

const seats = Array.from({ length: RANKED_SEATS }, (_, slot) => ({ pid: slot, slot, kind: slot, bot: slot > 0 }));
const sim = rankedBots(449, 'city', NET_LW, 0, seats);
const states = seats.map(() => null);
const dead = seats.map(() => false);
sim.step(states, dead);
dead[1] = true;
for (let tick = 0; tick < 60; tick++) {
  assert.equal(sim.step(states, dead).find(bot => bot.pid === 1).alive, false);
}
console.log(`PASS ${totalReached}/${checked} climbed to 1000 m, earned pickups, ${collisionDeaths} mob deaths, no respawns`);
