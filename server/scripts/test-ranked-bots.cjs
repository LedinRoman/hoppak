/* Run after npm run build, using the same simulation as ranked rooms. */
const assert = require('node:assert/strict');
const { MAPS, NET_LW, HERO_COUNT } = require('../dist/protocol');
const { RANKED_SEATS, RANKED_TIERS } = require('../dist/ranked-rules');
const { rankedBots } = require('../dist/ranked-sim');

const minimum = 1000 * 8;
let checked = 0;
for (const [tier, league] of RANKED_TIERS.entries()) {
  for (const map of MAPS) {
    for (const seed of [448, 451]) {
      const seats = Array.from({ length: RANKED_SEATS }, (_, slot) => ({
        pid: slot, slot, kind: (seed + slot) % HERO_COUNT, bot: slot > 0,
      }));
      const sim = rankedBots(seed, map, NET_LW, tier, seats);
      const states = seats.map(() => null);
      const dead = seats.map(seat => seat.slot === 0 && seed === 451);
      const reached = new Set();
      for (let tick = 0; tick < 90 * 50 && reached.size < RANKED_SEATS - 1; tick++) {
        for (const bot of sim.step(states, dead)) {
          if (bot.state[6] >= minimum) reached.add(bot.pid);
        }
      }
      assert.equal(reached.size, RANKED_SEATS - 1, `${league}/${map}/${seed} must climb to 1000 m`);
      checked += reached.size;
    }
  }
}

const seats = Array.from({ length: RANKED_SEATS }, (_, slot) => ({ pid: slot, slot, kind: slot, bot: slot > 0 }));
const sim = rankedBots(449, 'city', NET_LW, 0, seats);
const states = seats.map(() => null);
const dead = seats.map(() => false);
sim.step(states, dead);
dead[1] = true;
for (let tick = 0; tick < 60; tick++) {
  assert.equal(sim.step(states, dead).find(bot => bot.pid === 1).alive, false);
}
console.log(`PASS ${checked} bot climbs to 1000 m across six leagues and maps, and forced elimination`);
