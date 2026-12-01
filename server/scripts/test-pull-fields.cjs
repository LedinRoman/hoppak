/* Run after npm --prefix server run build. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { compileFunction } = require('node:vm');
const { NET_LW, WORLD_GEN, RESPAWN_WORLD_GEN } = require('../dist/protocol');

const source = readFileSync(join(__dirname, '../dist/ranked-sim.js'), 'utf8');
const { createWorld, makeLook, genRow, tickWorld, pullRadius, PW, PH, PX_PER_M, isPerm, wrapDx } =
  compileFunction(source + `
    LW = ${NET_LW};
    return { createWorld, makeLook, genRow, tickWorld, pullRadius, PW, PH, PX_PER_M, isPerm, wrapDx };
  `, ['exports'])({});

function fixture(kind, dx, dy, generation = WORLD_GEN) {
  const map = kind === 'hole' ? 'space' : 'aqua';
  const w = createWorld(1234, 'solo', 0, makeLook(0, 'base', 'none'), map, generation, true);
  const p = w.players[0];
  const x = NET_LW / 2, y = -100;
  const size = kind === 'hole' ? 17 : 14;
  w.monsters = [{ kind, b: 'pull', x: x-size/2, y: y-size/2, w: size, h: size, alive: true, t: 0 }];
  w.platforms = [];
  w.nextY = -10000;
  p.x = x + dx - PW/2;
  p.y = y + dy - PH/2;
  p.vx = p.vy = 0;
  return { w, p, x, y };
}
const step = (w, dir = 0) => tickWorld(w, [{ dir, ax: 0 }]);
const edge = fixture('hole', -pullRadius('hole') + 3, 0);
const inner = fixture('hole', -10, 0);
step(edge.w, -1);
step(inner.w, -1);
assert.ok(edge.p.alive && edge.p.vx < 0, 'a held direction escapes at the edge');
assert.ok(inner.p.alive && inner.p.vx > 0 && inner.p.pullShrink > 0, 'inner pull wins against steering');
for (let i = 0; i < 20 && inner.p.alive; i++) step(inner.w, -1);
assert.equal(inner.p.why, 'hole');

const shield = fixture('hole', 0, 0);
shield.p.shieldT = 20;
step(shield.w);
assert.ok(shield.p.alive && shield.p.invT > 0 && shield.p.vy < 0);
const frozen = fixture('hole', 0, 0);
frozen.w.freezeMobT = 10;
step(frozen.w);
assert.ok(frozen.p.alive);

const upper = fixture('whirl', 0, -13);
step(upper.w);
assert.ok(upper.p.vx > 0 && upper.p.vy > .19, 'upper approach curls clockwise and down');
const core = fixture('whirl', 0, 0);
step(core.w, 1);
assert.ok(core.p.alive && core.p.vx > 2 && core.p.vy > 3 && core.p.whirlReleaseUntil > core.w.tick);
for (let i = 0; i < 12; i++) step(core.w, 1);
assert.ok(core.p.y + PH/2 > core.y + pullRadius('whirl'), 'an ejected player clears the field');
const previous = fixture('whirl', 0, 0, RESPAWN_WORLD_GEN);
step(previous.w);
assert.equal(previous.p.why, 'whirl');
assert.ok(previous.w.netObjects, 'previous online worlds still synchronize object respawns');

const totals = { hole: 0, whirl: 0 };
for (const map of ['city', 'space', 'aqua']) {
  for (const seed of [1, 42, 2024, 31337]) {
    const w = createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map);
    while (w.nextY > -4500 * PX_PER_M) {
      const start = w.platforms.length, before = w.monsters.length;
      genRow(w);
      const mob = w.monsters[before];
      if (mob?.b !== 'pull') continue;
      totals[mob.kind]++;
      const landings = w.platforms.slice(start).filter(p => isPerm(p.type));
      assert.ok(landings.some(p => Math.abs(wrapDx(p.x+p.w/2-(mob.x+mob.w/2))) >= pullRadius(mob.kind)+PW/2));
    }
  }
}
assert.ok(totals.hole && totals.whirl, 'both hazards still spawn in seeded courses');
console.log('PASS steering, core, shield, freeze, ejection, legacy rooms and spawn clearance', totals);
