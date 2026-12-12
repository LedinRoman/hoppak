'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require(process.env.HOP_ESBUILD_MODULE || '/tmp/esb/node_modules/esbuild');

const files = ['01_core', '01f_slime_shapes', '01g_bat_hitboxes', '02_world'];
const src = files.map(name => fs.readFileSync(path.join(__dirname, '../src', name + '.tsx'), 'utf8')
  .replace(/^import .*\n/gm, ''));
const runtime = {};
vm.runInNewContext(esbuild.transformSync([
  'function t(key) { return key; }',
  ...src,
  `LW = FIELD_W;
  globalThis.course = (seed, stage, legacy = false) => {
    const generation = legacy ? (stage ? PRE_OCEAN_STAGE_GEN : PRE_OCEAN_WORLD_GEN)
      : (stage ? STAGE_MOTION_GEN : WORLD_GEN);
    const world = createWorld(seed, "solo", 0, makeLook(0, "base", "none"), "aqua",
      generation);
    generateUntil(world, -8000 * PX_PER_M);
    return world;
  };
  globalThis.rules = {width: LW, radius: TUNED_WHIRL_RADIUS, heroW: PW, heroH: PH,
    jump: -JUMP_V, gravity: GRAVITY, speed: MAX_VX};`,
  `globalThis.generationFeatures = (stage) => {
    const generations = stage
      ? [PRE_ROBOT_BOOST_STAGE_GEN, PRE_OCEAN_STAGE_GEN, OCEAN_ONLY_STAGE_GEN, STAGE_MOTION_GEN]
      : [PRE_ROBOT_BOOST_WORLD_GEN, PRE_OCEAN_WORLD_GEN, OCEAN_ONLY_WORLD_GEN, WORLD_GEN];
    return JSON.stringify(generations.map(generation => {
      const world = createWorld(1, "solo", 3, makeLook(3, "base", "none"), "aqua", generation);
      return [world.modernOcean, world.sixthRobotBounce];
    }));
  };`,
].join('\n'), {loader: 'ts'}).code, runtime);

const {width, radius, heroW, heroH, jump, gravity, speed} = runtime.rules;
const stable = new Set(['normal', 'ice', 'bounce', 'grav']);

function courseRows(world) {
  const groups = new Map();
  for (const platform of world.platforms) {
    const row = groups.get(platform.y) || [];
    if (platform.type === 'move') row.push({x: 2, w: width - 4});
    else if (stable.has(platform.type)) row.push(platform);
    groups.set(platform.y, row);
  }
  return [...groups].sort(([a], [b]) => b - a);
}

function safeJumpRoute(world, rows, mob) {
  const centerX = mob.x + mob.w / 2;
  const centerY = mob.y + mob.h / 2;
  const outerX = radius + heroW / 2;
  const bottom = centerY + radius + heroH;
  const top = centerY - radius;
  const reachable = [];
  for (const [y, platforms] of rows) {
    if (y > bottom + jump ** 2 / gravity) continue;
    const positions = [];
    for (let dx = outerX; dx <= width - outerX; dx++) {
      const x = (centerX + dx + width) % width;
      if (platforms.some(p => x >= p.x + heroW / 2 - 1 && x <= p.x + p.w - heroW / 2 + 1)) {
        positions.push(dx);
      }
    }
    const canLand = y >= bottom ? positions : positions.filter(x => reachable.some(from => {
      const vertical = from.y - y;
      const ascentSquared = (jump * world.jumpScale) ** 2 - 2 * gravity * world.jumpScale * vertical;
      if (ascentSquared < 0) return false;
      const reach = speed * (jump * world.jumpScale + Math.sqrt(ascentSquared)) / (gravity * world.jumpScale);
      return from.positions.some(prev => Math.abs(prev - x) <= reach);
    }));
    if (y <= top) return canLand.length > 0;
    if (canLand.length) reachable.push({y, positions: canLand});
  }
  return true;
}

const uncovered = [];
const counts = [];
for (const stage of [false, true]) {
  assert.deepEqual(JSON.parse(runtime.generationFeatures(stage)), [
    [false, false], [false, true], [true, false], [true, true],
  ]);
  let count = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const world = runtime.course(seed, stage);
    const rows = courseRows(world);
    if (seed <= 3) {
      const legacy = runtime.course(seed, stage, true);
      const serialize = value => JSON.stringify(value);
      assert.equal(serialize(world.platforms), serialize(legacy.platforms));
      assert.equal(serialize(world.coins), serialize(legacy.coins));
      assert.equal(serialize(world.items), serialize(legacy.items));
      assert.ok(legacy.monsters.every(mob => !mob.oceanCurrent));
    }
    for (const mob of world.monsters) {
      if (mob.kind !== 'whirl') continue;
      count++;
      assert.ok(mob.oceanCurrent);
      if (!safeJumpRoute(world, rows, mob)) uncovered.push({stage, seed, x: mob.x, y: mob.y});
    }
  }
  counts.push(count);
}
assert.ok(counts.every(count => count > 100), JSON.stringify(counts));
assert.equal(uncovered.length, 0, JSON.stringify(uncovered.slice(0, 4)) + ' total ' + uncovered.length);
console.log(JSON.stringify({seedsPerMode: 120, metersPerSeed: 8000, whirlpools: counts}));
