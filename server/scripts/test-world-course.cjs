/* Run after npm --prefix server run build. Test the world shared by the game and ranked bots. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { compileFunction } = require('node:vm');
const { ITEM_PRICES, MAP_GOAL, mapPurchaseBlock } = require('../dist/profile/limits');
const { MAPS, NET_LW, WORLD_GEN, STAGE_MOTION_GEN, SHARED_DIFFICULTY_GEN, STAGE_SHARED_DIFFICULTY_GEN,
  MAP_DIFFICULTY_GEN, STAGE_MAP_DIFFICULTY_GEN, STANDARD_SPRINGS_GEN, STAGE_STANDARD_SPRINGS_GEN,
  COIN_BOOST_WORLD_GEN, PULL_FIELD_WORLD_GEN, BALANCED_WORLD_GEN, LEGACY_RANKED_GEN } = require('../dist/protocol');

const source = readFileSync(join(__dirname, '../dist/ranked-sim.js'), 'utf8');
const {
  createWorld, difficulty, makeLook, genRow, mkPlat, horizReachPx, edgeGap, mobBox, isStableType, mapInfo, PX_PER_M, PW, X_SEP,
} = compileFunction(source + `
  LW = ${NET_LW};
  if (WORLD_GEN !== '${WORLD_GEN}') throw Error('Client and server generator IDs differ');
  return { createWorld, difficulty, makeLook, genRow, mkPlat, horizReachPx, edgeGap, mobBox, isStableType, mapInfo, PX_PER_M, PW, X_SEP };
`, ['exports'])({});

const world = (seed, map, gen = WORLD_GEN) => createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map, gen);
const campaignPrices = [0, 20, 30, 40, 50, 60];
for (const [index, map] of MAPS.entries()) {
  const rampM = 400 + index * 200;
  const clientMap = mapInfo(map);
  assert.equal(clientMap.goal, rampM, `${map} client campaign goal`);
  assert.equal(MAP_GOAL[map], rampM, `${map} server campaign goal`);
  assert.equal(clientMap.price, campaignPrices[index], `${map} client campaign price`);
  assert.equal(ITEM_PRICES['map:' + map], campaignPrices[index], `${map} server campaign price`);
  if (index + 1 < MAPS.length) {
    const next = 'map:' + MAPS[index + 1];
    assert.deepEqual(mapPurchaseBlock(next, { best: { [map]: rampM - 1 } }), {
      error: 'GOAL_LOCKED', map, need: rampM, have: rampM - 1,
    });
    assert.equal(mapPurchaseBlock(next, { best: { [map]: rampM } }), null);
  }
  for (const gen of [WORLD_GEN, STAGE_MOTION_GEN, STANDARD_SPRINGS_GEN, STAGE_STANDARD_SPRINGS_GEN,
    MAP_DIFFICULTY_GEN, STAGE_MAP_DIFFICULTY_GEN]) {
    assert.equal(world(42, map, gen).difficultyRampM, rampM, `${map}/${gen}`);
  }
  for (const gen of [SHARED_DIFFICULTY_GEN, STAGE_SHARED_DIFFICULTY_GEN]) {
    assert.equal(world(42, map, gen).difficultyRampM, 600, `${map}/${gen}`);
  }
  assert.ok(difficulty(rampM - 1, rampM) < 0.28);
  assert.equal(difficulty(rampM, rampM), 0.28);
  assert.ok(difficulty(rampM + 1, rampM) > 0.28);
}

for (const gen of [MAP_DIFFICULTY_GEN, STAGE_MAP_DIFFICULTY_GEN]) {
  assert.equal(world(42, 'city', gen).standardPlatformSprings, false, `${gen} keeps the old spring layout`);
}
assert.deepEqual(mapInfo('city').mobs.map(([kind]) => kind), ['blob', 'trash', 'bat']);
assert.deepEqual(mapInfo('jungle').mobs.map(([kind]) => kind), ['frog', 'parrot', 'snake', 'monkey']);
assert.ok(mapInfo('space').mobs.some(([kind]) => kind === 'ufo'));

const near = (a, b, gap) => edgeGap(a.x, a.w, b.x, b.w) <= horizReachPx(gap) + 0.01;
function rowOf(w) {
  const first = w.platforms.length;
  const firstMob = w.monsters.length;
  genRow(w);
  return { plats: w.platforms.slice(first), mob: w.monsters[firstMob] };
}
function layout(w) {
  const y = w.nextY;
  const { plats, mob } = rowOf(w);
  return {
    gap: w.reachGap, plats: plats.map(p => [p.x, p.w, p.type, p.seq, p.spring, p.vx]),
    mob: mob && [mob.kind, mob.baseX, mob.baseY - y, mob.d, mob.home?.seq, mob.slimeVariant, mob.trashVariant],
  };
}

const seeds = [1, 7, 42, 448, 2024, 31337, 555555, 999991];
for (const [current, earlier] of [[WORLD_GEN, STANDARD_SPRINGS_GEN], [STAGE_MOTION_GEN, STAGE_STANDARD_SPRINGS_GEN]]) {
  const kinds = new Set();
  let earlierBatCount = 0;
  for (const seed of seeds.slice(0, 3)) {
    const jungle = world(seed, 'jungle', current);
    const oldJungle = world(seed, 'jungle', earlier);
    while (jungle.nextY > -3000 * PX_PER_M) {
      const row = layout(jungle);
      const oldRow = layout(oldJungle);
      if (oldRow.mob?.[0] === 'bat') {
        earlierBatCount++;
        oldRow.mob = undefined;
      }
      assert.deepEqual(row, oldRow, 'Jungle retains the seeded course around retired bats');
      if (row.mob) kinds.add(row.mob[0]);
    }
  }
  assert.ok(earlierBatCount > 0);
  assert.deepEqual([...kinds].sort(), ['frog', 'monkey', 'parrot', 'snake']);
}
let rows = 0, homes = 0, bypasses = 0;
for (const map of MAPS) {
  let foundBypass = false;
  for (const seed of seeds) {
    const w = world(seed, map);
    while (w.nextY > -6000 * PX_PER_M) {
      const from = w.reachFrom, gap = w.reachGap;
      const y = w.nextY;
      const { plats, mob } = rowOf(w);
      const sorted = plats.slice().sort((a, b) => a.x - b.x);
      const label = `${map}/${seed}/${y}`;
      rows++;
      assert.ok(w.reachGap <= 68, label + ' gap leaves room below the apex');
      for (const [i, p] of sorted.entries()) {
        assert.ok(p.x >= 2 && p.x + p.w <= NET_LW - 2, label + ' platform fits');
        if (i) assert.ok(p.x - sorted[i - 1].x - sorted[i - 1].w >= X_SEP, label + ' platforms are separated');
      }
      if (plats.some(p => p.type === 'move')) {
        assert.equal(plats.length, 1, label + ' moving platform can sweep its row');
      } else {
        for (const lower of from) {
          assert.ok(plats.some(p => isStableType(p.type) && near(lower, p, gap)), label + ' onward jump is in reach');
        }
      }
      if (!mob?.home) continue;
      homes++;
      assert.ok(mob.home.w >= 56, label + ' wide mob platform');
      const left = mob.b === 'snake' ? mob.x : mob.minX;
      const right = mob.b === 'snake' ? mob.x : mob.maxX;
      const [x] = mobBox({ ...mob, x: left });
      const [rx, , rw] = mobBox({ ...mob, x: right });
      if (['walk', 'hop', 'roll'].includes(mob.b)) {
        const inset = mob.kind === 'blob' ? 7 : 0;
        assert.equal(left - mob.home.x, inset, label + ' left patrol inset');
        assert.equal(mob.home.x + mob.home.w - right - mob.w, inset, label + ' right patrol inset');
        assert.ok((mob.home.w - rw) / 2 >= PW, label + ' a patrol leaves at least one landing strip');
      } else {
        assert.ok(x - mob.home.x >= PW && mob.home.x + mob.home.w - rx - rw >= PW, label + ' room on either side');
      }
      const bypass = plats.find(p => p.type === 'break' && w.reachFrom.some(origin => origin.x === p.x && origin.w === p.w));
      if (bypass) {
        foundBypass = true;
        bypasses++;
        assert.ok(from.some(p => near(p, mob.home, gap) && near(p, bypass, gap)), label + ' both branches are in reach');
      }
    }
  }
  assert.ok(foundBypass, map + ' has occasional breakable routes');
}

for (const gen of [WORLD_GEN, STAGE_MOTION_GEN]) {
  const slimeCounts = [0, 0, 0, 0, 0];
  const trashCounts = [0, 0];
  for (const map of MAPS) {
    const springTypes = new Set();
    for (const seed of seeds) {
      const w = world(seed, map, gen);
      while (w.nextY > -3000 * PX_PER_M) {
        const { plats, mob } = rowOf(w);
        for (const p of plats.filter(p => p.spring)) {
          assert.ok(['normal', 'break', 'move'].includes(p.type), `${map}/${seed}/${gen}: spring on ${p.type}`);
          springTypes.add(p.type);
        }
        if (mob?.kind === 'blob') {
          assert.equal(map, 'city');
          assert.ok(Number.isInteger(mob.slimeVariant) && mob.slimeVariant >= 0 && mob.slimeVariant < slimeCounts.length);
          slimeCounts[mob.slimeVariant]++;
        }
        if (mob?.kind === 'trash') {
          assert.equal(map, 'city');
          assert.ok(trashCounts[mob.trashVariant] != null, `${map}/${seed}/${gen}: trash variant ${mob.trashVariant}`);
          trashCounts[mob.trashVariant]++;
        }
      }
    }
    assert.deepEqual([...springTypes].sort(), ['break', 'move', 'normal'], `${map}/${gen} spawns all allowed springs`);
  }
  const slimeTotal = slimeCounts.reduce((a, b) => a + b);
  for (const count of slimeCounts) {
    assert.ok(Math.abs(count / slimeTotal - 0.2) < 0.06, `${gen} slime variants: ${slimeCounts}`);
  }
  const [red, teal] = trashCounts;
  assert.ok(Math.abs(red / (red + teal) - 0.5) < 0.1, `${gen} trash variants: ${trashCounts}`);
  console.log(`PASS ${gen} spring types on all maps; slime variants: ${slimeCounts}; trash variants: ${trashCounts}`);
}

// Beyond the highest unlock, equal RNG inputs give equal terrain at very different heights.
const high = world(1234, 'space'), veryHigh = world(1234, 'space');
const legacy = world(1234, 'space', LEGACY_RANKED_GEN);
assert.equal(world(1234, 'space', BALANCED_WORLD_GEN).balancedCourse, true, 'the previous online generator keeps its terrain');
high.nextY = -2500 * PX_PER_M;
veryHigh.nextY = -12000 * PX_PER_M;
legacy.nextY = high.nextY;
high.nextBonusM = veryHigh.nextBonusM = legacy.nextBonusM = Infinity;
let legacyMaxGap = 0;
for (let row = 0; row < 150; row++) {
  assert.deepEqual(layout(high), layout(veryHigh));
  legacyMaxGap = Math.max(legacyMaxGap, layout(legacy).gap);
}
assert.ok(legacyMaxGap > 68, 'older rooms keep the previous difficulty ramp');

// Online clients can reach a row at different times and receive its break event early.
const host = world(125, 'jungle'), peer = world(125, 'jungle');
let snakes = 0;
for (let row = 0; row < 420; row++) {
  const expected = layout(host);
  for (const p of expected.plats) if (p[2] === 'break') peer.netBreaks[p[3]] = 'brk';
  for (const p of peer.platforms.slice(-8)) {
    if (p.type === 'move') p.x = NET_LW - 2 - p.w;
    if (p.type === 'break') p.broken = true;
  }
  const temporary = mkPlat(2, peer.nextY + 40, NET_LW - 4, 'normal', -1);
  peer.platforms.push(temporary);
  assert.deepEqual(layout(peer), expected, 'same seeded row despite local changes');
  peer.platforms.splice(peer.platforms.indexOf(temporary), 1);
  if (expected.mob?.[0] === 'snake') snakes++;
}
assert.ok(snakes > 0, 'jungle still spawns snakes');

const coinRows = { early: [0, 0], late: [0, 0] };
for (const map of ['city', 'ice', 'space']) {
  for (let seed = 1; seed <= 30; seed++) {
    const previous = world(seed, map, PULL_FIELD_WORLD_GEN);
    const current = world(seed, map, COIN_BOOST_WORLD_GEN);
    while (current.nextY > -3000 * PX_PER_M) {
      const segment = -current.nextY < 1000 * PX_PER_M ? 'early' : 'late';
      const before = previous.coins.length, after = current.coins.length;
      assert.deepEqual(layout(current), layout(previous), 'extra coins leave the seeded course unchanged');
      const oldCoins = previous.coins.slice(before).map(coin => [coin.x, coin.y]);
      const newCoins = current.coins.slice(after).map(coin => [coin.x, coin.y]);
      if (oldCoins.length) assert.deepEqual(newCoins, oldCoins, 'existing coin placement is retained');
      if (oldCoins.length) coinRows[segment][0]++;
      if (newCoins.length) coinRows[segment][1]++;
    }
  }
}
for (const [phase, [previous, current]] of Object.entries(coinRows)) {
  const uplift = current / previous - 1;
  assert.ok(Math.abs(uplift - 0.15) <= 0.025, `${phase} coin rows: +${(uplift * 100).toFixed(2)}%`);
  console.log(`PASS ${phase} coin rows: +${(uplift * 100).toFixed(2)}%`);
}

for (const [previousGen, currentGen] of [[STANDARD_SPRINGS_GEN, WORLD_GEN],
  [STAGE_STANDARD_SPRINGS_GEN, STAGE_MOTION_GEN]]) {
  const previous = world(42, 'city', previousGen), current = world(42, 'city', currentGen);
  let removed = 0;
  while (current.nextY > -3400 * PX_PER_M) {
    const expected = layout(previous);
    if (expected.mob?.[0] === 'ufo') {
      expected.mob = undefined;
      removed++;
    }
    assert.deepEqual(layout(current), expected, 'the City roster change preserves the seeded course');
  }
  assert.ok(removed > 0, 'the same old City course included UFOs');
  const space = world(42, 'space', currentGen);
  while (space.nextY > -2200 * PX_PER_M) rowOf(space);
  assert.ok(space.monsters.some(mob => mob.kind === 'ufo'));
}
console.log(`PASS ${rows} rows, ${homes} mob platforms, ${bypasses} breakable detours, plateau and seeded replay`);
