const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { compileFunction } = require('node:vm');
const { NET_LW, WORLD_GEN, STAGE_MOTION_GEN, PRE_VOLCANO_WORLD_GEN, PRE_VOLCANO_STAGE_GEN, supportsHeroStars, worldTickMs } =
  require('../dist/protocol');

const simulation = readFileSync(require.resolve('../dist/ranked-sim'), 'utf8');
const { createWorld, generateUntil, makeLook, mkMob, tickVolcanoMob, heatRingRadius, heatRingHits, salamanderFireHits, PX_PER_M, VOLCANO_BEATS } =
  compileFunction(simulation + `
    LW = ${NET_LW};
    return { createWorld, generateUntil, makeLook, mkMob, tickVolcanoMob, heatRingRadius, heatRingHits,
      salamanderFireHits, PX_PER_M, VOLCANO_BEATS };
  `, ['exports'])({});

for (const [generation, modern, step] of [
  [WORLD_GEN, true, 20],
  [STAGE_MOTION_GEN, true, 16],
  [PRE_VOLCANO_WORLD_GEN, false, 20],
  [PRE_VOLCANO_STAGE_GEN, false, 16],
]) {
  const world = createWorld(42, 'solo', 0, makeLook(0, 'base', 'none'), 'lava', generation, true);
  assert.equal(world.modernVolcano, modern);
  assert.equal(world.legacyHeroAbilities, false);
  assert.equal(supportsHeroStars(generation), true);
  assert.equal(worldTickMs(generation), step);
  generateUntil(world, -3500 * PX_PER_M);
  for (const kind of ['armadillo', 'salamander', 'ashray', 'cinderspirit']) {
    assert.ok(world.monsters.some(mob => mob.kind === kind), `${kind} must spawn in ${generation}`);
  }
  const ray = world.monsters.find(mob => mob.kind === 'ashray');
  assert.equal(ray.minX, modern ? 18 : 2);
  assert.ok(ray.x >= ray.minX && ray.x <= ray.maxX);

  const spirit = world.monsters.find(mob => mob.kind === 'cinderspirit');
  spirit.shootT = VOLCANO_BEATS.heat.attack;
  assert.equal(heatRingRadius(spirit), modern ? 10 : 9);
  const centerX = spirit.x + spirit.w / 2, centerY = spirit.y + spirit.h / 2;
  assert.equal(heatRingHits(spirit, centerX + 9.5, centerY - .05, .1, .1), modern);
  assert.equal(heatRingHits(spirit, centerX, centerY, .1, .1), false);
  assert.equal(heatRingHits(spirit, centerX + 10.5, centerY, .1, .1), false);

  for (const direction of [-1, 1]) {
    const salamander = mkMob('salamander', 70, -1000, 0, {st: 'warn', shootT: 1, dir: direction});
    tickVolcanoMob(world, salamander);
    const fire = world.bullets.at(-1);
    assert.equal(fire.sourceKind, 'salamander');
    assert.equal(fire.x, 70 + salamander.w / 2 + direction * (modern ? 16 : 8));
    assert.equal(fire.vx, direction * (modern ? .92 : 1.15));
    assert.equal(fire.vy, modern ? -2 : -2.5);
    assert.equal(fire.g, modern ? .0544 : .085);
    assert.equal(fire.life, modern ? 125 : 100);
    assert.equal(fire.hitRadius, modern ? 4.7 : 0);
  }
}

const fire = {x: 1, y: -100, hitRadius: 4.7};
assert.equal(salamanderFireHits(fire, NET_LW - 8, -103, 6, -97), true, 'fire hits across the wrap seam');
assert.equal(salamanderFireHits(fire, NET_LW - 12, -103, 6, -97), false, 'fire stops outside its radius');
console.log('PASS Volcano spawns, wave and projectile in current and previous worlds');
