/* Run after npm --prefix server run build. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { compileFunction } = require('node:vm');
const { NET_LW, WORLD_GEN, SHARED_DIFFICULTY_GEN, COIN_BOOST_WORLD_GEN, RESPAWN_WORLD_GEN } = require('../dist/protocol');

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
for (const kind of ['hole', 'whirl']) {
  const tunedRadius = pullRadius(kind, true);
  const oldRadius = pullRadius(kind, false);
  assert.ok(tunedRadius > oldRadius);
  const tuned = fixture(kind, -tunedRadius / 2, 0);
  const old = fixture(kind, -oldRadius / 2, 0, COIN_BOOST_WORLD_GEN);
  step(tuned.w);
  step(old.w);
  assert.ok(Math.abs(tuned.p.vx / old.p.vx - 0.75) < 1e-10, kind + ' pulls 25% less at the same relative depth');
  const wider = fixture(kind, -(oldRadius + tunedRadius) / 2, 0);
  const outside = fixture(kind, -tunedRadius, 0);
  step(wider.w);
  step(outside.w);
  assert.ok(wider.p.vx > 0 && outside.p.vx === 0, kind + ' reaches farther but stops at the field edge');
}

const edge = fixture('hole', -pullRadius('hole', true) + 3, 0);
const inner = fixture('hole', -10, 0);
step(edge.w, -1);
step(inner.w, -1);
assert.ok(edge.p.alive && edge.p.vx < 0, 'a held direction escapes at the edge');
assert.ok(inner.p.alive && inner.p.vx > 0 && inner.p.pullShrink > 0, 'inner pull wins against steering');
const doomed = fixture('hole', -8, 0);
for (let i = 0; i < 20 && doomed.p.alive; i++) step(doomed.w, -1);
assert.equal(doomed.p.why, 'hole', 'the close approach still reaches the core');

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
assert.ok(core.p.y + PH/2 > core.y + pullRadius('whirl', true), 'an ejected player clears the field');
const previous = fixture('whirl', 0, 0, RESPAWN_WORLD_GEN);
step(previous.w);
assert.equal(previous.p.why, 'whirl');
assert.ok(previous.w.netObjects, 'previous online worlds still synchronize object respawns');

const totals = { hole: 0, whirl: 0 };
for (const map of ['city', 'space', 'aqua']) {
  for (const seed of [1, 42, 2024, 31337]) {
    const w = createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map, SHARED_DIFFICULTY_GEN);
    const old = createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map, COIN_BOOST_WORLD_GEN);
    let lastCenter = Infinity;
    while (w.nextY > -4500 * PX_PER_M) {
      const start = w.platforms.length, before = w.monsters.length, oldBefore = old.monsters.length;
      genRow(w);
      genRow(old);
      const mob = w.monsters[before], oldMob = old.monsters[oldBefore];
      assert.equal(w.nextY, old.nextY, 'pull hazards do not change the terrain sequence');
      assert.deepEqual(w.platforms.slice(start), old.platforms.slice(start));
      assert.equal(w.coinSeq, old.coinSeq);
      assert.equal(w.itemSeq, old.itemSeq);
      if (mob?.b !== 'pull') {
        if (oldMob?.b !== 'pull') assert.deepEqual(mob, oldMob);
        continue;
      }
      assert.equal(mob.kind, oldMob?.kind);
      assert.equal(mob.x, oldMob.x);
      totals[mob.kind]++;
      const center = mob.y + mob.h / 2;
      assert.ok(lastCenter - center >= 600, 'one hole or whirlpool per screen');
      lastCenter = center;
      const landings = w.platforms.slice(start).filter(p => isPerm(p.type));
      assert.ok(landings.some(p => Math.abs(wrapDx(p.x + p.w / 2 - (mob.x + mob.w / 2))) >= pullRadius(mob.kind, true) + PW / 2));
    }
    assert.deepEqual(w.coins, old.coins);
    assert.deepEqual(w.items, old.items);
    if (map === 'city') assert.ok(w.monsters.every(mob => mob.kind !== 'hole'));
  }
}
assert.ok(totals.hole && totals.whirl, 'both hazards still spawn in seeded courses');
console.log('PASS weaker pull, wider fields, shield, ejection, spawn spacing and seeded courses', totals);
