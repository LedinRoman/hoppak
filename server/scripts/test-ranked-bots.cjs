/* Run after npm run build, using the same simulation as ranked rooms. */
const assert = require('node:assert/strict');
const { MAPS, NET_LW, HERO_COUNT } = require('../dist/protocol');
const { RANKED_SEATS, RANKED_TIERS } = require('../dist/ranked-rules');
const { rankedBots } = require('../dist/ranked-sim');

const minimum = 1000 * 8;
let checked = 0;
let totalReached = 0;
const rates = [];
let collisionDeaths = 0;
for (const [tier, league] of RANKED_TIERS.entries()) {
  let leagueReached = 0;
  let leagueRuns = 0;
  for (const [mapIndex, map] of MAPS.entries()) {
    for (let run = 0; run < 20; run++) {
      const seed = 448 + mapIndex * 123421 + run * 911;
      const human = seed % RANKED_SEATS;
      const seats = Array.from({ length: RANKED_SEATS }, (_, slot) => ({
        pid: slot, slot, kind: (seed + slot) % HERO_COUNT, bot: slot !== human,
      }));
      const sim = rankedBots(seed, map, NET_LW, tier, seats);
      const states = seats.map(() => null);
      const dead = seats.map(() => false);
      const reached = new Set();
      const eliminated = new Set();
      const previousFlags = new Map();
      for (let tick = 0; tick < 120 * 50 && eliminated.size < RANKED_SEATS - 1; tick++) {
        const samples = sim.step(states, dead);
        const bonusCollectors = new Set(sim.takeWorldEvents().filter(event => event.e === 'item').map(event => event.pid));
        sim.takePlatformBreaks();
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
        }
      }
      leagueReached += reached.size;
      leagueRuns += RANKED_SEATS - 1;
    }
  }
  const rate = leagueReached / leagueRuns;
  rates.push(rate);
  console.log(`${league}: ${(rate * 100).toFixed(1)}% (${leagueReached}/${leagueRuns})`);
  checked += leagueRuns;
  totalReached += leagueReached;
}
assert.ok(rates.at(-1) > rates[0], 'diamond bots should climb better than wood bots in aggregate');
assert.ok(collisionDeaths > 0, 'unguarded mob collisions must eliminate bots');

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
