/* Run after npm run build, using the same simulation as ranked rooms. */
const assert = require('node:assert/strict');
const { MAPS, NET_LW, HERO_COUNT } = require('../dist/protocol');
const { RANKED_SEATS, RANKED_TIERS } = require('../dist/ranked-rules');
const { rankedBots } = require('../dist/ranked-sim');

const minimum = 1000 * 8;
let checked = 0;
let totalReached = 0;
const targets = [0.45, 0.60, 0.70, 0.80, 0.95, 1];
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
      for (let tick = 0; tick < 90 * 50 && reached.size < RANKED_SEATS - 1; tick++) {
        for (const bot of sim.step(states, dead)) {
          if (bot.state[6] >= minimum) reached.add(bot.pid);
        }
      }
      leagueReached += reached.size;
      leagueRuns += RANKED_SEATS - 1;
    }
  }
  const rate = leagueReached / leagueRuns;
  const tolerance = tier === 0 ? 0.05 : tier === 5 ? 0 : 0.08;
  assert.ok(Math.abs(rate - targets[tier]) <= tolerance, `${league}: ${leagueReached}/${leagueRuns} reached 1000 m`);
  console.log(`${league}: ${(rate * 100).toFixed(1)}% (${leagueReached}/${leagueRuns})`);
  checked += leagueRuns;
  totalReached += leagueReached;
}
assert.ok(Math.abs(totalReached / checked - 0.75) <= 0.04);

const seats = Array.from({ length: RANKED_SEATS }, (_, slot) => ({ pid: slot, slot, kind: slot, bot: slot > 0 }));
const sim = rankedBots(449, 'city', NET_LW, 0, seats);
const states = seats.map(() => null);
const dead = seats.map(() => false);
sim.step(states, dead);
dead[1] = true;
for (let tick = 0; tick < 60; tick++) {
  assert.equal(sim.step(states, dead).find(bot => bot.pid === 1).alive, false);
}
console.log(`PASS ${totalReached}/${checked} bots climbed to 1000 m across six leagues and maps, and forced elimination`);
