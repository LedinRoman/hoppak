/* Run after npm --prefix server run build. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { compileFunction } = require('node:vm');
const { POSE_LIMITS, PEER_ROBOT_BOOST_T, PEER_ROBOT_BOOST_X, PEER_ROBOT_BOOST_Y, PEER_ROBOT_CHARGE_T,
  PEER_SHADOW_T } = require('../dist/protocol');

const source = readFileSync(join(__dirname, '../dist/ranked-sim.js'), 'utf8');
const game = compileFunction(source + '\nreturn { createWorld, makeLook, mkMob, mkPlat, useAbility, tickWorld, ' +
  'addCharge, abReady, landOn, hurt, killMob, killPlayer, applyPullField, peerPosePacket, STEP, LH, PW, PH, PX_PER_M, STAGE_MOTION_GEN };', ['exports'])({});

function fixture(kind, stars, map = 'city', generation) {
  const world = game.createWorld(123, 'solo', kind, game.makeLook(kind, 'base', 'none'),
    map, generation, false, stars);
  const player = world.players[0];
  world.platforms = [];
  world.monsters = [];
  world.nextY = -10000;
  player.camY = -750;
  player.y = -600;
  return { world, player };
}

function dashHeight(stars) {
  const { world, player } = fixture(0, stars);
  const start = player.y;
  assert(game.useAbility(world, player));
  let highest = start;
  for (let i = 0; i < 45; i++) {
    game.tickWorld(world, {});
    highest = Math.min(highest, player.y);
  }
  return start - highest;
}

assert(dashHeight(1) > dashHeight(0) * 1.28, 'Captain gains height at one star');
assert.equal(fixture(0, 2).player.abNeed * game.STEP, 4.5);
{
  const { world, player } = fixture(0, 3);
  assert.equal(player.abCharge, player.abNeed * 2);
  assert(game.useAbility(world, player));
  assert(game.abReady(player), 'a second charge is ready');
  assert(game.useAbility(world, player));
  assert(!game.abReady(player));
  game.addCharge(player, 'time', player.abNeed);
  assert(game.abReady(player), 'one charge returns after one cooldown');
  assert.equal(player.abCharge, player.abNeed);
}

function hookHeight(stars) {
  const { world, player } = fixture(1, stars);
  for (const y of [-750, -750 - game.LH, -751 - game.LH]) {
    world.platforms.push(game.mkPlat(20, y, 40, 'normal', 1));
  }
  assert(game.useAbility(world, player));
  return player.hookPl.y;
}
assert.equal(fixture(1, 1).player.abNeed * game.STEP, 6);
assert.equal(hookHeight(1) - hookHeight(2), game.LH, 'the hook reaches one extra screen');

function addHookMob(world, y, x = 28) {
  const mob = game.mkMob('bat', x, y, 0);
  mob.y = y - mob.h / 2;
  world.monsters.push(mob);
  return mob;
}

{
  const { world, player } = fixture(1, 2);
  const top = player.camY - game.LH;
  const platform = game.mkPlat(20, top + 24, 40, 'normal', 1);
  const broken = game.mkPlat(20, top, 40, 'normal', 2);
  broken.broken = true;
  const foreign = game.mkPlat(20, top + 2, 40, 'normal', 3);
  foreign.owner = player.id + 1;
  world.platforms.push(broken, foreign, platform, game.mkPlat(20, player.camY, 40, 'normal', 4));
  addHookMob(world, player.camY + 20);
  addHookMob(world, top + 10 * game.PX_PER_M + 1);
  addHookMob(world, top - 1);
  assert(game.useAbility(world, player));
  assert.equal(player.hookPl, platform, 'the highest reachable platform wins over mobs outside the top ten metres');
  assert.equal(player.hookMob, null);
}

for (const stars of [0, 2]) {
  const { world, player } = fixture(1, stars);
  const top = player.camY - (stars ? game.LH : 0);
  world.platforms.push(game.mkPlat(20, top, 40, 'normal', 1));
  const mob = addHookMob(world, top + 10 * game.PX_PER_M);
  assert(game.useAbility(world, player));
  assert.equal(player.hookMob, mob, 'the ten metre boundary is included at either hook range');
}

{
  const { world, player } = fixture(1, 2);
  const top = player.camY - game.LH;
  addHookMob(world, top, player.x + 60);
  const closest = addHookMob(world, top, player.x);
  addHookMob(world, top + 1, player.x);
  assert(game.useAbility(world, player));
  assert.equal(player.hookMob, closest, 'at equal height the hook uses the closer mob');
}

{
  const { world, player } = fixture(1, 0);
  addHookMob(world, player.camY + 10 * game.PX_PER_M + 1);
  world.platforms.push(game.mkPlat(20, player.y + game.PH + 1, 40, 'normal', 1));
  assert(!game.useAbility(world, player), 'the hook needs a target above the hero');
  assert(game.abReady(player), 'an empty cast keeps the charge');
}
{
  const shieldless = fixture(1, 2, 'aqua');
  game.hurt(shieldless.world, shieldless.player, 'mob', { kind: 'crab' });
  assert(!shieldless.player.alive);
  const { world, player } = fixture(1, 3, 'aqua');
  game.hurt(world, player, 'mob', { kind: 'crab' });
  game.hurt(world, player, 'shot', null, 'puffer');
  assert(player.alive);
  const whirl = game.mkMob('whirl', player.x, player.y, 0);
  whirl.x = player.x + (12 - whirl.w) / 2;
  whirl.y = player.y + (game.PH - whirl.h) / 2;
  game.applyPullField(world, player, whirl, 1);
  assert(player.whirlReleaseUntil > world.tick, 'the whirlpool still affects the Pirate');
  game.killPlayer(world, player, 'fall');
  assert(!player.alive, 'falls are still lethal');
  const jungle = fixture(1, 3, 'jungle');
  game.hurt(jungle.world, jungle.player, 'shot', null, 'monkey');
  assert(!jungle.player.alive);
}

for (const stars of [0, 1, 2]) {
  const { world, player } = fixture(2, stars);
  const mob = game.mkMob('bat', player.x, player.y - 16, 0);
  world.monsters.push(mob);
  assert(game.useAbility(world, player));
  assert.equal(mob.alive, stars === 0);
  assert.equal(world.abilityShots.length, stars === 0 ? 0 : 1);
  assert.equal(player.wallT * game.STEP, stars >= 2 ? 7 : 6);
  assert.equal(player.abNeed * game.STEP, stars >= 2 ? 7 : 8);
}
function checkReviveWindup(world, player) {
  assert(player.alive);
  assert.equal(world.secondLifeLaunch - world.tick, 33);
  const start = player.y;
  while (world.tick + 1 < world.secondLifeLaunch) game.tickWorld(world, {});
  assert.equal(player.y, start, 'the hero stays on the platform during the animation windup');
  game.tickWorld(world, {});
  assert(player.y < start, 'the hero launches on the first airborne frame');
}

{
  const { world, player } = fixture(2, 3);
  let itemUsed = 0;
  world.useSecondLife = () => { itemUsed++; return false; };
  game.killPlayer(world, player, 'fall');
  assert.equal(player.shadowReviveAt, world.tick);
  const shadowTicks = game.peerPosePacket(player, world.tick)[PEER_SHADOW_T];
  assert.equal(shadowTicks, 61);
  assert.equal(POSE_LIMITS[PEER_SHADOW_T], shadowTicks, 'peers receive the entire shadow animation');
  checkReviveWindup(world, player);
  assert.equal(itemUsed, 0, 'the hero perk does not spend the purchased second life');
  game.killPlayer(world, player, 'fall');
  assert(!player.alive);
  assert.equal(itemUsed, 1, 'the free resurrection only happens once per run');
}

for (const [stars, generation, burst] of [[0, undefined, false], [1, undefined, true], [0, '1.0.16', true]]) {
  const { world, player } = fixture(4, stars, 'city', generation);
  const mob = game.mkMob('bat', player.x, player.y - 560, 0, { b: 'test' });
  world.monsters.push(mob);
  assert(game.useAbility(world, player));
  for (let i = 0; i < 70 && (player.teleN || player.abilityRise); i++) game.tickWorld(world, {});
  assert(world.platforms.some(platform => platform.rune), 'Mage always lands on a rune platform');
  assert.equal(world.abilityShots.some(shot => shot.kind === 'mageRuneBurst'), burst);
  assert.equal(mob.alive, !burst);
}
assert.equal(fixture(4, 2).player.abNeed * game.STEP, 11);

for (const stars of [0, 1]) {
  const { world, player } = fixture(3, stars);
  assert(game.useAbility(world, player));
  const platform = game.mkPlat(player.x, player.y + game.PH, 32, 'normal', 1);
  game.landOn(world, player, platform);
  assert.equal(Boolean(platform.broken), stars === 1);
  assert(player.robotPoweredJump && player.vy < 0);
}
assert.equal(fixture(3, 2).player.abNeed * game.STEP, 15);
assert.equal(fixture(5, 0).player.abNeed * game.STEP, 18);
assert.equal(fixture(5, 1).player.abNeed * game.STEP, 15);

function stompRise(stars) {
  const { world, player } = fixture(5, stars);
  const mob = game.mkMob('bat', player.x, player.y + game.PH, 0);
  game.killMob(world, mob, player);
  const origin = player.y;
  let apex = origin;
  for (let i = 0; player.vy < 0 && i < 60; i++) {
    game.tickWorld(world, {});
    apex = Math.min(apex, player.y);
  }
  return origin - apex;
}
const ordinaryStomp = stompRise(1);
assert.ok(Math.abs(stompRise(2) / ordinaryStomp - 1.3) < 0.003, 'Knight stomps rise 30% higher');

{
  const boost = fixture(3, 2);
  assert(game.useAbility(boost.world, boost.player));
  game.landOn(boost.world, boost.player, game.mkPlat(20, -580, 40, 'normal', 1));

  const { world, player } = fixture(3, 3);
  for (let jump = 1; jump <= 12; jump++) {
    const platform = game.mkPlat(player.x, jump === 6 ? 0 : player.y + game.PH, 32, 'normal', jump);
    game.landOn(world, player, platform);
    assert.equal(player.robotPoweredJump, jump % 6 === 0, 'Robot boosts every sixth bounce');
    assert.ok(!platform.broken, 'the passive boost leaves the platform intact');
    if (jump % 6 === 5) {
      assert.ok(player.robotChargeT > 0, 'the fifth bounce plays the charge animation');
      const charge = game.peerPosePacket(player, world.tick)[PEER_ROBOT_CHARGE_T];
      assert.equal(charge, POSE_LIMITS[PEER_ROBOT_CHARGE_T], 'the charging pose is sent to peers');
    } else {
      assert.equal(player.robotChargeT, 0, 'other bounces do not play the charge animation');
    }
    if (jump % 6 === 0) {
      assert.equal(player.vy, boost.player.vy);
      const pose = game.peerPosePacket(player, world.tick);
      assert.equal(pose[PEER_ROBOT_BOOST_T], POSE_LIMITS[PEER_ROBOT_BOOST_T]);
      assert.equal(pose[PEER_ROBOT_BOOST_X], Math.round(player.x + game.PW / 2));
      assert.equal(pose[PEER_ROBOT_BOOST_Y], platform.y);
    }
  }
}
for (const generation of [undefined, game.STAGE_MOTION_GEN]) {
  const normal = fixture(3, 2, 'city', generation);
  const boosted = fixture(3, 3, 'city', generation);
  function rise({ world, player }, bounces) {
    const platform = game.mkPlat(player.x, player.y + game.PH, 32, 'normal', 1);
    for (let jump = 0; jump < bounces; jump++) game.landOn(world, player, platform);
    const takeoffY = player.y;
    for (let tick = 0; player.vy < 0 && tick < 60; tick++) game.tickWorld(world, {});
    assert(player.vy >= 0, 'the jump reaches its apex');
    return takeoffY - player.y;
  }
  const normalRise = rise(normal, 1);
  assert(rise(boosted, 6) > normalRise * 1.8, 'the passive launch still reaches the powered height');
  Object.assign(normal.player, { y: boosted.player.y, vy: 0, camY: boosted.player.camY });
  for (let frame = 0; frame < 24; frame++) {
    game.tickWorld(normal.world, {});
    game.tickWorld(boosted.world, {});
    assert.equal(boosted.player.vy, normal.player.vy, 'the passive jump falls at ordinary speed');
    assert.equal(boosted.player.y, normal.player.y, 'the passive jump follows the ordinary descent');
  }
}
for (const generation of ['1.0.20', '1.0.21-stage', '1.0.24', '1.0.25-stage']) {
  const { world, player } = fixture(3, 3, 'city', generation);
  const platform = game.mkPlat(player.x, player.y + game.PH, 32, 'normal', 1);
  for (let jump = 1; jump <= 4; jump++) {
    game.landOn(world, player, platform);
    assert.equal(player.robotPoweredJump, jump === 4, 'old room generations retain their bounce cadence');
  }
}
for (const generation of ['1.0.22', '1.0.23-stage']) {
  const { world, player } = fixture(3, 3, 'aqua', generation);
  const platform = game.mkPlat(player.x, player.y + game.PH, 32, 'normal', 1);
  assert.equal(world.modernOcean, false);
  for (let jump = 1; jump <= 6; jump++) {
    game.landOn(world, player, platform);
    assert.equal(player.robotPoweredJump, jump === 6, 'the earlier Robot release retains its original cadence');
  }
}
{
  const { world, player } = fixture(3, 3, 'aqua');
  for (const type of ['normal', 'bounce', 'normal', 'normal']) game.landOn(world, player, game.mkPlat(20, -580, 40, type, 1));
  game.killMob(world, game.mkMob('bat', player.x, player.y + game.PH, 0), player);
  assert.equal(player.robotJumps, 5);

  assert(game.useAbility(world, player));
  const overloaded = game.mkPlat(20, -580, 40, 'normal', 1);
  game.landOn(world, player, overloaded);
  assert.ok(overloaded.broken);
  assert.equal(player.robotJumps, 5, 'the passive charge is saved during overload');

  player.robotOverloadT = 0;
  const bubble = game.mkPlat(20, -580, 40, 'bubble', 1);
  game.landOn(world, player, bubble);
  assert.equal(player.robotJumps, 5, 'boarding a bubble is not a takeoff');
  player.bubbleLiftT = 1;
  game.tickWorld(world, {});
  assert.equal(player.robotJumps, 0);
  assert.ok(player.robotPoweredJump, 'the bounce when the bubble pops can trigger the boost');
}
async function checkPurchasedSecondLife() {
  const { world, player } = fixture(0, 0);
  world.useSecondLife = () => true;
  game.killPlayer(world, player, 'fall');
  await Promise.resolve();
  assert.equal(world.secondLifeAt, world.tick);
  checkReviveWindup(world, player);
}

checkPurchasedSecondLife()
  .then(() => console.log('PASS hero upgrades, smart hook, both resurrection windups, and legacy generation'))
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
