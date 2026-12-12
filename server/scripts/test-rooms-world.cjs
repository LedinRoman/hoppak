/* Run after npm --prefix server run build. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { compileFunction } = require('node:vm');
const { RoomsService } = require('../dist/rooms.service');
const { WORLD_GEN, STAGE_MOTION_GEN, BALANCED_WORLD_GEN, HERO_COUNT, MAPS, NET_LW,
  STANDARD_SPRINGS_GEN, STAGE_STANDARD_SPRINGS_GEN, MOB_RESTORE_MS, PICKUP_RESTORE_MS, worldTickMs } = require('../dist/protocol');

const source = readFileSync(require.resolve('../dist/ranked-sim'), 'utf8');
const { createWorld, generateUntil, makeLook, mkPlat, stampPlat, spawnMob, addPickup, overlapsCoin, applyNetWorldObject, syncNetWorldObjects,
  tickWorld, landOn, useAbility, abReady, applyPlatformEvent, hurt, freezePlayer, grabPlayer, PX_PER_M, PW, PH, JUMP_V, STOMP_V, MAX_VX,
  GRAVITY, ROBOT_OVERLOAD_GRAVITY, ROBOT_OVERLOAD_LAUNCH,
  SLIME_SPRITE, slimeShape, slimeShapeLeft, slimeContactTop, heroHitboxes,
  BAT_SPLIT_Y, batHitboxPose, batStripLeft, batContactTop } =
  compileFunction(source + `
    LW = ${NET_LW};
    return { createWorld, generateUntil, makeLook, mkPlat, stampPlat, spawnMob, addPickup, overlapsCoin, applyNetWorldObject, syncNetWorldObjects,
      tickWorld, landOn, useAbility, abReady, applyPlatformEvent, hurt, freezePlayer, grabPlayer, PX_PER_M, PW, PH, JUMP_V, STOMP_V, MAX_VX,
      GRAVITY, ROBOT_OVERLOAD_GRAVITY, ROBOT_OVERLOAD_LAUNCH, SLIME_SPRITE, slimeShape, slimeShapeLeft, slimeContactTop, heroHitboxes,
      BAT_SPLIT_Y, batHitboxPose, batStripLeft, batContactTop };
  `, ['exports'])({});

const highWorld = map => {
  const world = createWorld(42, 'solo', 0, makeLook(0, 'base', 'none'), map, WORLD_GEN, true);
  generateUntil(world, -5000 * PX_PER_M);
  return world;
};
assert.ok(highWorld('city').monsters.every(mob => mob.kind !== 'hole'));
assert.ok(highWorld('space').monsters.some(mob => mob.kind === 'hole'));

assert.equal(overlapsCoin({ x: 66, y: -795 }, 50, -800, 12, 16), true, 'tangent to the side');
assert.equal(overlapsCoin({ x: 67, y: -795 }, 50, -800, 12, 16), false, 'outside the radius');
assert.equal(overlapsCoin({ x: 63, y: -792 }, 50, -810, 12, 16), true, 'inside the corner arc');
assert.equal(overlapsCoin({ x: 65, y: -791 }, 50, -810, 12, 16), false, 'outside the corner arc');
assert.equal(overlapsCoin({ x: 1, y: -795 }, NET_LW - 13, -800, 12, 16), true, 'wraps across the seam');

function newWorld(gen = WORLD_GEN) {
  const world = createWorld(42, 'solo', 0, makeLook(0, 'base', 'none'), 'ice', gen, true);
  world.net = true;
  world.players[0].alive = false;
  world.monsters.length = 0;
  return world;
}
function penguinOn(world, platform) {
  world.platforms.push(platform);
  const mob = spawnMob(world, [platform], platform.y, 30, 200, 0, platform.type === 'move');
  assert.equal(mob?.kind, 'penguin');
  return mob;
}

const world = newWorld();
const home = mkPlat(20, -1200, 60, 'move', 7);
const penguin = penguinOn(world, home);
const legacy = newWorld(BALANCED_WORLD_GEN);
const previous = penguinOn(legacy, mkPlat(20, -1200, 60, 'move', 7));
assert.equal(Math.abs(penguin.vx / previous.vx), 0.65);
home.vx = 0.7;
const ends = new Set();
for (let i = 0; i < 430; i++) {
  tickWorld(world, {});
  const offset = penguin.x - home.x;
  assert.ok(offset >= 0 && offset <= home.w - penguin.w);
  if (offset === 0 || offset === home.w - penguin.w) ends.add(offset);
}
assert.deepEqual([...ends].sort((a, b) => a - b), [0, home.w - penguin.w]);

for (const [gen, inset] of [[WORLD_GEN, 7], [STAGE_MOTION_GEN, 7], [STANDARD_SPRINGS_GEN, 0], [STAGE_STANDARD_SPRINGS_GEN, 0]]) {
  for (const type of ['normal', 'move']) {
    const city = createWorld(42, 'solo', 0, makeLook(0, 'base', 'none'), 'city', gen, true);
    city.net = true;
    city.players[0].alive = false;
    const platform = mkPlat(20, -1200, 58, type, 7);
    platform.vx = type === 'move' ? 0.7 : 0;
    city.platforms = [platform];
    const slime = spawnMob(city, [platform], platform.y, 30, 200, 0, type === 'move');
    assert.equal(slime?.kind, 'blob');
    const limit = platform.w - slime.w - inset;
    const edges = new Set();
    for (let tick = 0; tick < 800; tick++) {
      tickWorld(city, {});
      const offset = slime.x - platform.x;
      assert.ok(offset >= inset - 1e-8 && offset <= limit + 1e-8);
      assert.equal(slime.y + slime.h, platform.y);
      if (Math.abs(offset - inset) < 1e-8) edges.add('left');
      if (Math.abs(offset - limit) < 1e-8) edges.add('right');
    }
    assert.equal(edges.size, 2, `${gen}/${type} turns at both ends`);
  }
}

function slimeCombat(variant, vx, gen = WORLD_GEN) {
  const city = createWorld(42, 'solo', 0, makeLook(0, 'base', 'none'), 'city', gen, true);
  const ledge = mkPlat(25, -1200, 110, 'normal', 7);
  city.platforms = [ledge];
  city.nextY = -2000;
  const slime = spawnMob(city, [ledge], ledge.y, 30, 200, 0, false);
  assert.equal(slime?.kind, 'blob');
  Object.assign(slime, { slimeVariant: variant, x: 75, t: 0, vx });
  const hero = city.players[0];
  hero.camY = ledge.y - 145;
  const { contactWidth, contactHeight } = heroHitboxes(hero);
  const offsetX = (PW - contactWidth) / 2;
  return { city, slime, ledge, hero, contactWidth, contactHeight, offsetX };
}

const observedShapes = new Set();
for (let variant = 0; variant < 5; variant++) {
  observedShapes.add(JSON.stringify(slimeShape(slimeCombat(variant, 0).slime)));
  for (const gen of [WORLD_GEN, STAGE_MOTION_GEN]) {
    for (const direction of [-1, 1]) {
      for (const edge of ['left', 'right']) {
        const { city, slime, ledge, hero, contactWidth, offsetX } = slimeCombat(variant, direction * 0.08, gen);
        const shape = slimeShape(slime), left = slimeShapeLeft(slime, shape);
        const right = left + shape.tops.length * SLIME_SPRITE.scale;
        const firstColumn = edge === 'left' ? direction < 0 ? shape.tops.length - 1 : 0
          : direction < 0 ? 0 : shape.tops.length - 1;
        const surface = slime.y + SLIME_SPRITE.oy + shape.tops[firstColumn] * SLIME_SPRITE.scale;
        hero.x = (edge === 'left' ? left + 0.3 - contactWidth : right - 0.3) - offsetX;
        hero.y = surface - PH - 2;
        hero.vy = 6.5;
        tickWorld(city, {});
        assert.equal(slime.alive, false, `${gen}/${variant}/${direction}/${edge}: outer edge can be stomped`);
        assert.ok(hero.alive && hero.vy < 0);
        assert.equal(hero.y + PH, Math.min(surface, ledge.y - 0.5), 'the slime bounce takes priority over the platform');
        assert.equal(hero.kills, 1);
      }
    }
  }
}
assert.equal(observedShapes.size, 5, 'all five palettes have distinct silhouettes');
{
  const { city, slime, ledge, hero, offsetX } = slimeCombat(4, 0);
  const shape = slimeShape(slime), left = slimeShapeLeft(slime, shape);
  const top = slime.y + SLIME_SPRITE.oy + shape.minTop * SLIME_SPRITE.scale;
  assert.equal(slimeContactTop(slime, left + 0.1, top + 0.1, 0.2, 0.5), Infinity, 'transparent corner is safe');
  hero.x = left + 0.2 - offsetX;
  hero.y = ledge.y + 4 - PH;
  hero.vy = 0;
  tickWorld(city, {});
  assert.equal(slime.alive, true, 'side contact is not a stomp');
  assert.equal(hero.alive, false, 'side contact still hurts');
}
{
  const { city, slime, ledge, hero, contactHeight } = slimeCombat(0, 0);
  hero.x = slime.x;
  hero.y = ledge.y + 2 + contactHeight - PH;
  hero.vy = -5;
  tickWorld(city, {});
  assert.equal(slime.alive, true, 'rising into the silhouette does not stomp');
  assert.equal(hero.alive, false);
}

function batCombat(gen, pose, direction) {
  const course = createWorld(42, 'solo', 0, makeLook(0, 'base', 'none'), 'city', gen, true);
  generateUntil(course, -1800 * PX_PER_M);
  const bat = course.monsters.find(item => item.kind === 'bat');
  const t = Math.ceil(pose * 0.125 / course.step);
  Object.assign(bat, { x: 82, y: -1000, baseY: -1000 - Math.floor((t + 1) / 8) % 2, t, amp: 0, vx: direction * 0.08 });
  Object.assign(course, { platforms: [], monsters: [bat], items: [], coins: [], cameraY: -1145 });
  const hero = course.players[0];
  hero.camY = course.cameraY;
  const { contactWidth: width, contactHeight: height } = heroHitboxes(hero);
  return { course, bat, hero, width, height, offsetX: (PW - width) / 2 };
}

for (const gen of [WORLD_GEN, STAGE_MOTION_GEN]) {
  for (let frame = 0; frame < 3; frame++) {
    for (const direction of [-1, 1]) {
      for (const edge of ['left', 'right']) {
        const { course, bat, hero, width, offsetX } = batCombat(gen, frame, direction);
        assert.equal(bat.batContour, true);
        const pose = batHitboxPose(bat, course.step);
        const coordinate = strip => batStripLeft(bat, strip) + (edge === 'right' ? strip[2] : 0);
        const [first] = [...pose.upper].sort((a, b) =>
          (edge === 'right' ? coordinate(b) - coordinate(a) : coordinate(a) - coordinate(b)) || a[1] - b[1]);
        hero.x = coordinate(first) - offsetX + (edge === 'left' ? 0.3 - width : -0.3);
        hero.y = bat.y + first[1] - PH - 2;
        hero.vy = 6.5;
        tickWorld(course, {});
        assert.equal(bat.alive, false, `${gen}/${frame}/${direction}/${edge}: exposed upper edge is stompable`);
        assert.ok(hero.alive && hero.kills === 1 && hero.vy < 0);
      }
      for (const region of ['upper', 'lower']) {
        const { course, bat, hero, width, height, offsetX } = batCombat(gen, frame, direction);
        const pose = batHitboxPose(bat, course.step);
        const strip = pose[region].reduce((widest, item) => item[2] * item[3] > widest[2] * widest[3] ? item : widest);
        hero.x = batStripLeft(bat, strip) + strip[2] / 2 - width / 2 - offsetX;
        const edgeY = bat.y + strip[1] + strip[3] / 2;
        const targetFeet = region === 'upper' ? edgeY : edgeY + height;
        hero.y = targetFeet + 0.5 - PH;
        hero.vy = -0.5 - GRAVITY * course.jumpScale;
        assert.ok(Number.isFinite(batContactTop(bat, course.step, hero.x + offsetX, targetFeet - height, width, height, true)));
        tickWorld(course, {});
        assert.equal(bat.alive, true, 'an upward touch cannot stomp a bat');
        assert.equal(hero.alive, region === 'upper', `${gen}/${frame}/${direction}/${region} contact`);
      }
    }
  }
}
{
  const { course, bat, hero, width, offsetX } = batCombat(WORLD_GEN, 2, 1);
  const pose = batHitboxPose(bat, course.step);
  const upperLeft = Math.min(...pose.upper.map(strip => batStripLeft(bat, strip)));
  const wing = pose.lower.find(strip => batStripLeft(bat, strip) + strip[2] < upperLeft);
  assert.ok(wing && wing[1] >= BAT_SPLIT_Y);
  hero.x = batStripLeft(bat, wing) + 0.3 - width - offsetX;
  hero.y = bat.y + wing[1] - PH - 2;
  hero.vy = 6.5;
  tickWorld(course, {});
  assert.equal(bat.alive, true, 'descending onto a lower wing does not count as a stomp');
  assert.equal(hero.alive, false);
}
assert.equal(batCombat(STANDARD_SPRINGS_GEN, 0, 1).bat.batContour, undefined);
assert.equal(batCombat(STAGE_STANDARD_SPRINGS_GEN, 0, 1).bat.batContour, undefined);
{
  const city = highWorld('city');
  const trash = city.monsters.find(mob => mob.kind === 'trash');
  city.monsters = [trash];
  city.platforms = [trash.home];
  const hero = city.players[0];
  hero.camY = trash.y - 120;
  hero.x = trash.x;
  hero.y = trash.y + 7;
  hero.vy = -1;
  tickWorld(city, {});
  assert.ok(hero.alive && trash.alive && Math.abs(hero.vx) > 0, 'the can still bounces the player off its side');
}

const mob = { e: 'mob', id: penguin.netId };
const coin = { e: 'coin', i: 0, seq: world.coinSeq };
const bonus = { e: 'item', i: 0, seq: world.itemSeq };
for (const event of [mob, coin, bonus]) applyNetWorldObject(world, event);
assert.equal(penguin.alive, false);
assert.equal(penguin.netGone, false, 'a received kill never echoes');
const coinObject = { x: 70, y: -100 }, bonusObject = { x: 90, y: -100, kind: 'shield' };
addPickup(world, 'coin', coinObject);
addPickup(world, 'item', bonusObject);
assert.equal(coinObject.taken, true, 'a late-generated coin starts depleted');
assert.equal(bonusObject.taken, true, 'a late-generated bonus starts depleted');
coinObject.x = 100;
coinObject.magnetTarget = world.players[0];
for (let i = 0; i < 35; i++) tickWorld(world, {});
syncNetWorldObjects(world, [mob]);
assert.deepEqual([coinObject.x, coinObject.taken, bonusObject.taken], [70, false, false]);
assert.equal(coinObject.magnetTarget, null);
assert.equal(world.coins.includes(coinObject) && world.items.includes(bonusObject), true);
applyNetWorldObject(world, mob, true);
const revived = world.monsters.find(object => object.netId === mob.id);
assert.equal(revived?.alive, true);
assert.ok(Math.abs((revived.x - home.x) - (penguin.spawn.x - penguin.spawn.homeX)) < 1e-8);

const bullet = { x: 150, y: -500, vx: 3, vy: 4, life: 260 };
world.bullets.push(bullet);
for (let i = 0; i < Math.ceil(35 * PX_PER_M / 5) - 1; i++) tickWorld(world, {});
assert.equal(world.bullets.includes(bullet), true);
tickWorld(world, {});
assert.equal(world.bullets.includes(bullet), false);

function robotWorld(stars = 0) {
  const game = createWorld(42, 'solo', 3, makeLook(3, 'base', 'none'), 'ice', WORLD_GEN, true, stars);
  const robot = game.players[0];
  game.training = true;
  game.platforms = [];
  game.monsters = [];
  game.coins = [];
  game.items = [];
  game.nextY = -10000;
  robot.y = -816;
  robot.camY = -960;
  return { game, robot };
}

const heroPickup = robotWorld();
const highCoin = { x: heroPickup.robot.x + 3, y: heroPickup.robot.y - 17 };
const highBonus = { kind: 'shield', x: heroPickup.robot.x + 2, y: heroPickup.robot.y - 16 };
addPickup(heroPickup.game, 'coin', highCoin);
addPickup(heroPickup.game, 'item', highBonus);
tickWorld(heroPickup.game, {});
assert.deepEqual([highCoin.taken, highBonus.taken, heroPickup.game.runCoins], [true, true, 1]);
assert.ok(heroPickup.robot.shieldT > 0);

for (const powered of [false, true]) {
  const { game, robot } = robotWorld();
  if (powered) assert.equal(useAbility(game, robot), true);
  const center = robot.x + PW / 2;
  const halfWidth = powered ? 15 : 9;
  const nearCoin = { x: center + halfWidth + 7 - 3, y: robot.y + 2 };
  const farCoin = { x: center - halfWidth - 7.5 - 3, y: nearCoin.y };
  addPickup(game, 'coin', nearCoin);
  addPickup(game, 'coin', farCoin);
  tickWorld(game, {});
  assert.equal(nearCoin.taken, true, 'the narrower pickup collects at the boundary');
  assert.equal(Boolean(farCoin.taken), false, 'the old wider pickup would collect this coin');
}

for (const powered of [false, true]) {
  const { game, robot } = robotWorld();
  const bat = { kind: 'bat', b: 'fly', alive: true, x: robot.x + 14, y: robot.y + 3,
    baseY: robot.y + 3, vx: 0, amp: 0, w: 14, h: 10, t: 0 };
  game.monsters.push(bat);
  if (powered) assert.equal(useAbility(game, robot), true);
  tickWorld(game, {});
  assert.equal(robot.alive, true);
  assert.equal(bat.alive, !powered, 'side contact follows the Robot form');
}

const magnet = robotWorld();
magnet.game.netObjects = null;
const pulled = { x: magnet.robot.x + 3, y: magnet.robot.y + 99 };
const outOfRange = { x: pulled.x, y: pulled.y + 40 };
addPickup(magnet.game, 'coin', pulled);
addPickup(magnet.game, 'coin', outOfRange);
magnet.robot.magnetT = 2;
const originalY = pulled.y;
tickWorld(magnet.game, {});
assert.equal(pulled.magnetTarget, magnet.robot);
assert.ok(pulled.y < originalY);
assert.equal(outOfRange.magnetTarget, undefined);

magnet.robot.y -= 420;
magnet.robot.camY = magnet.robot.y - 145;
magnet.robot.vy = 0;
magnet.game.tick = 29;
const lastY = pulled.y;
tickWorld(magnet.game, {});
assert.equal(magnet.robot.magnetT, 0);
assert.ok(pulled.y < lastY && magnet.game.coins.includes(pulled));
const targetY = magnet.robot.y;
for (let i = 0; !pulled.taken && i < 220; i++) {
  magnet.robot.y = targetY;
  magnet.robot.vy = 0;
  tickWorld(magnet.game, {});
}
assert.equal(pulled.taken, true);
assert.equal(pulled.magnetTarget, null);
tickWorld(magnet.game, {});
assert.equal(magnet.game.runCoins, 1, 'a chasing coin pays once');
assert.equal(outOfRange.y, originalY + 40);

function riseToApex(game, robot, dir) {
  const y = robot.y;
  let apex = y;
  while (robot.vy < 0) {
    tickWorld(game, { 0: { dir } });
    apex = Math.min(apex, robot.y);
  }
  return y - apex;
}
function stageMotionFixture(map, kind, gen) {
  const game = createWorld(42, 'solo', kind, makeLook(kind, 'base', 'none'), map, gen);
  const player = game.players[0];
  const platform = mkPlat(0, 0, NET_LW, 'normal', -1);
  game.platforms = [platform];
  game.monsters.length = 0;
  game.coins.length = 0;
  game.items.length = 0;
  landOn(game, player, platform);
  return { game, player };
}

function measureBounce(map, kind, gen) {
  const { game, player } = stageMotionFixture(map, kind, gen);
  assert.equal(game.step * 1000, worldTickMs(gen), 'client and room clocks agree');
  const height = riseToApex(game, player, 0);
  while (player.landTick === 0 && game.tick < 80) tickWorld(game, {});
  assert.ok(player.landTick > 0, 'the next bounce lands on the same platform');
  return { height, duration: player.landTick * game.step };
}

for (const map of MAPS) {
  for (let kind = 0; kind < HERO_COUNT; kind++) {
    const base = measureBounce(map, kind, WORLD_GEN);
    const stage = measureBounce(map, kind, STAGE_MOTION_GEN);
    assert.ok(Math.abs(stage.height / base.height - 1.10) < 1e-9, map + ' hero ' + kind + ' jumps 10% higher');
    assert.ok(Math.abs(base.duration / stage.duration - 1.25) < 1e-9, map + ' hero ' + kind + ' bounces 25% faster');
  }
}

function measureReversal(gen) {
  const { game, player } = stageMotionFixture('city', 0, gen);
  player.vx = MAX_VX;
  while (player.vx > 0) tickWorld(game, { 0: { dir: -1 } });
  return game.tick * game.step;
}
assert.ok(Math.abs(measureReversal(WORLD_GEN) - measureReversal(STAGE_MOTION_GEN)) < 1e-9);

const trialPirate = stageMotionFixture('city', 1, STAGE_MOTION_GEN);
assert.equal(trialPirate.player.abNeed * trialPirate.game.step, 8);
const trialRobot = stageMotionFixture('city', 3, STAGE_MOTION_GEN);
assert.equal(useAbility(trialRobot.game, trialRobot.player), true);
assert.equal(trialRobot.player.robotOverloadT * trialRobot.game.step, 8);
const trialKnight = stageMotionFixture('city', 5, STAGE_MOTION_GEN);
assert.equal(useAbility(trialKnight.game, trialKnight.player), true);
assert.ok(Math.abs(trialKnight.player.knightGuardT * trialKnight.game.step - 5) < trialKnight.game.step);
console.log('PASS stage jump height and tempo for all heroes and maps, steering and ability timing');

function platformJumpHeight(overload) {
  const { game, robot } = robotWorld();
  if (overload) assert.equal(useAbility(game, robot), true);
  landOn(game, robot, mkPlat(robot.x - 12, -800, 42, 'normal', 0));
  assert.equal(robot.vy, JUMP_V * (overload ? 1.2 : 1));
  const height = riseToApex(game, robot, 1);
  assert.ok(Math.abs(robot.vx - MAX_VX * (overload ? 1.2 : 1)) < .001);
  return height;
}
const normalHeight = platformJumpHeight(false);
const poweredHeight = platformJumpHeight(true);
assert.ok(Math.abs(poweredHeight / normalHeight - 2) < .002);

const faster = robotWorld(1);
assert.equal(useAbility(faster.game, faster.robot), true);
landOn(faster.game, faster.robot, mkPlat(faster.robot.x - 12, -800, 42, 'normal', 0));
const liftOff = faster.game.tick;
const oldApexTicks = -JUMP_V * ROBOT_OVERLOAD_LAUNCH / (GRAVITY * ROBOT_OVERLOAD_GRAVITY);
assert.equal(riseToApex(faster.game, faster.robot, 0), poweredHeight);
assert.ok(Math.abs((faster.game.tick - liftOff) * 1.5 - oldApexTicks) <= 1.5);
const landing = mkPlat(faster.robot.x - 12, -800, 42, 'normal', 0);
faster.game.platforms.push(landing);
for (let frame = 0; frame < 60 && !landing.broken; frame++) tickWorld(faster.game, {});
assert.equal(landing.broken, true, 'the faster descent still lands on and breaks a platform');
assert.equal(faster.robot.y + PH, landing.y, 'the powered bounce stays anchored to the platform');

function addRobotTestMob(game, robot, changes = {}) {
  const mob = { kind: 'bat', b: 'fly', alive: true, x: robot.x, y: -800,
    baseX: robot.x, baseY: -800, vx: 0, amp: 0, w: 14, h: 10, t: 0, ...changes };
  game.monsters.push(mob);
  return mob;
}

function stompHeight(expireOnImpact) {
  const { game, robot } = robotWorld();
  const bat = addRobotTestMob(game, robot);
  robot.y = bat.y - PH - 2;
  robot.vy = 3;
  assert.equal(useAbility(game, robot), true);
  if (expireOnImpact) {
    robot.robotOverloadT = 1;
    robot.robotPoweredJump = true;
  }
  tickWorld(game, {});
  assert.equal(bat.alive, false);
  assert.equal(robot.y, bat.y - PH);
  assert.equal(robot.kills, 1);
  assert.equal(game.dailyEvents.abilityKills, expireOnImpact ? 0 : 1);
  assert.equal(robot.robotPoweredJump, !expireOnImpact);
  assert.equal(robot.vy, expireOnImpact ? STOMP_V : JUMP_V * 1.2);
  return riseToApex(game, robot, 0);
}
assert.equal(stompHeight(false), poweredHeight);
assert.ok(stompHeight(true) < normalHeight);

const sideHit = robotWorld();
const sideMob = addRobotTestMob(sideHit.game, sideHit.robot);
sideHit.game.netObjects = new Map();
sideHit.robot.y = sideMob.y + 2;
sideHit.robot.x = sideMob.x - 8;
sideHit.robot.vy = 2;
assert.equal(useAbility(sideHit.game, sideHit.robot), true);
tickWorld(sideHit.game, {});
assert.deepEqual([sideMob.alive, sideMob.netGone, sideHit.robot.alive, sideHit.robot.kills], [false, true, true, 1]);
assert.ok(sideHit.robot.vy > 0, 'side contact does not launch the Robot');

const lowerHit = robotWorld();
const puffer = addRobotTestMob(lowerHit.game, lowerHit.robot, { kind: 'puffer', b: 'puff', big: true });
lowerHit.game.freezeMobT = 1;
lowerHit.robot.y = puffer.y + puffer.h + 2;
lowerHit.robot.vy = -3;
assert.equal(useAbility(lowerHit.game, lowerHit.robot), true);
tickWorld(lowerHit.game, {});
assert.deepEqual([puffer.alive, lowerHit.robot.alive, lowerHit.robot.kills], [false, true, 1]);
assert.ok(lowerHit.robot.vy > -3, 'contact from below does not add lift');

const normalHit = robotWorld();
const normalMob = addRobotTestMob(normalHit.game, normalHit.robot);
normalHit.robot.y = normalMob.y + 2;
normalHit.robot.vy = 2;
tickWorld(normalHit.game, {});
assert.deepEqual([normalMob.alive, normalHit.robot.alive, normalHit.robot.kills], [true, false, 0]);

const overload = robotWorld(1);
assert.equal(useAbility(overload.game, overload.robot), true);
for (const type of ['normal', 'move', 'break', 'cloud', 'lava', 'bubble', 'bounce', 'ice', 'grav']) {
  const plat = mkPlat(overload.robot.x - 12, -800, 42, type, 0);
  overload.game.net = true;
  landOn(overload.game, overload.robot, plat);
  assert.deepEqual([plat.broken, plat.netKind, plat.netTell], [true, 'overload', 1], type);
}
overload.game.net = false;
overload.game.mode = 'squad';
const botMatchPlatform = mkPlat(20, -800, 42, 'normal', 0);
overload.game.platforms.push(botMatchPlatform);
landOn(overload.game, overload.robot, botMatchPlatform);
function stay(ticks) {
  for (let i = 0; i < ticks; i++) {
    overload.robot.y = -840;
    overload.robot.vy = 0;
    tickWorld(overload.game, {});
  }
}
stay(149);
assert.equal(botMatchPlatform.broken, true);
stay(1);
assert.equal(botMatchPlatform.broken, false);
stay(249);
assert.equal(overload.robot.robotOverloadT, 1);
assert.equal(overload.robot.abCharge, 0);
stay(1);
assert.equal(overload.robot.robotOverloadT, 0);
assert.equal(overload.robot.abCharge, 0);
stay(999);
assert.equal(abReady(overload.robot), false);
stay(1);
assert.equal(abReady(overload.robot), true);

const combat = robotWorld();
const bat = { kind: 'bat' }, snake = { kind: 'snake', cool: 0 };
combat.robot.grabT = 10;
combat.robot.freezeT = 10;
assert.equal(useAbility(combat.game, combat.robot), true);
assert.deepEqual([combat.robot.grabT, combat.robot.freezeT], [0, 0]);
hurt(combat.game, combat.robot, 'mob', bat);
hurt(combat.game, combat.robot, 'mob:magma', null);
hurt(combat.game, combat.robot, 'shot', null);
freezePlayer(combat.game, combat.robot, 0, 0);
grabPlayer(combat.game, combat.robot, snake);
assert.deepEqual([combat.robot.alive, combat.robot.freezeT, combat.robot.grabT], [true, 0, 0]);
combat.robot.robotOverloadT = 0;
hurt(combat.game, combat.robot, 'mob', bat);
assert.equal(combat.robot.alive, false);

const hazard = robotWorld();
assert.equal(useAbility(hazard.game, hazard.robot), true);
hurt(hazard.game, hazard.robot, 'hole', null);
assert.equal(hazard.robot.alive, false, 'overload protection applies to enemies');

function knightWorld(mode) {
  const game = createWorld(42, mode, 5, makeLook(5, 'base', 'none'), 'ice', WORLD_GEN, true);
  const knight = game.players[0];
  game.players = [knight];
  game.net = mode === 'squad';
  game.training = true;
  game.platforms = [];
  game.monsters = [];
  game.bullets = [];
  knight.y = -840;
  knight.camY = -960;
  assert.equal(useAbility(game, knight), true);
  return { game, knight };
}

for (const mode of ['solo', 'squad']) {
  const { game, knight } = knightWorld(mode);
  assert.equal(knight.knightGuardT, 250);
  assert.equal(knight.abNeed, 18 * 50);
  for (let tick = 0; tick < 249; tick++) {
    knight.y = -840;
    knight.vy = 0;
    tickWorld(game, {});
  }
  assert.equal(knight.knightGuardT, 1);
  assert.equal(knight.abilityRise, null);
  tickWorld(game, {});
  const rise = knight.abilityRise;
  assert.equal(rise?.kind, 'ram', mode);
  assert.equal(rise.distance, 100 * PX_PER_M);
  assert.deepEqual([knight.knightGuardT, knight.abCharge, knight.kills], [0, 0, 0]);
  for (let tick = rise.tick; tick < rise.duration; tick++) tickWorld(game, {});
  assert.equal(knight.abilityRise, null);
  assert.equal(knight.y, rise.startY - 100 * PX_PER_M);
  tickWorld(game, {});
  assert.equal(knight.abilityRise, null);
}

const knightImpact = knightWorld('squad');
const knight = knightImpact.knight;
const impactMob = addRobotTestMob(knightImpact.game, knight);
knight.y = impactMob.y + 2;
knight.vy = 2;
tickWorld(knightImpact.game, {});
assert.deepEqual([impactMob.alive, knight.knightGuardT, knight.kills, knight.abilityRise], [false, 249, 1, null]);
const nextMob = addRobotTestMob(knightImpact.game, knight);
knight.y = nextMob.y + 2;
knight.vy = 2;
tickWorld(knightImpact.game, {});
assert.deepEqual([nextMob.alive, knight.knightGuardT, knight.kills, knight.abilityRise], [false, 248, 2, null]);
const mage = createWorld(41, 'solo', 4, makeLook(4, 'base', 'none'), 'city', WORLD_GEN).players[0];
assert.equal(mage.abNeed, 14 * 50);

for (const gen of [WORLD_GEN, STAGE_MOTION_GEN]) {
  for (const kind of [4, 0]) {
    const game = createWorld(41, 'solo', kind, makeLook(kind, 'base', 'none'), 'city', gen);
    const player = game.players[0];
    Object.assign(game, { platforms: [], monsters: [], coins: [], items: [] });
    game.nextY = -Infinity;
    player.y = -500;
    if (kind === 4) {
      assert.equal(useAbility(game, player), true);
      for (let tick = 0; tick < 10; tick++) tickWorld(game, {});
      assert.equal(player.abilityRise?.kind, 'rune');
    }
    const rocket = { kind: 'rocket', x: player.x + PW / 2, y: player.y + PH / 2, taken: false };
    addPickup(game, 'item', rocket);
    tickWorld(game, {});
    assert.equal(rocket.taken, true);
    assert.equal(player.rocketT, 85);
    const rise = player.abilityRise;
    if (rise) {
      for (let tick = rise.tick; tick < rise.duration; tick++) tickWorld(game, {});
      assert.equal(player.abilityRise, null);
    }
    for (let tick = player.rocketT; tick > 1; tick--) tickWorld(game, {});
    assert.equal(player.rocketT, 1);
    hurt(game, player, 'mob:bat', null);
    assert.equal(player.alive, true, 'protected during the last rocket tick');
    game.bullets.push({ kind: 'shot', x: player.x + PW / 2, y: player.y - 8.2 + PH / 2, vy: 0, life: 2 });
    tickWorld(game, {});
    assert.equal(player.rocketT, 0);
    assert.equal(player.alive, true, 'a hit at rocket expiry does not kill the player');
    const graceTicks = Math.ceil(0.3 / game.step);
    assert.equal(player.invT, graceTicks);
    for (let tick = 1; tick < graceTicks; tick++) {
      tickWorld(game, {});
      hurt(game, player, 'shot', null);
      assert.equal(player.alive, true, 'protected for the whole exit grace period');
    }
    tickWorld(game, {});
    hurt(game, player, 'mob:bat', null);
    assert.equal(player.alive, false, 'normal damage resumes after the grace period');
  }
}

const late = robotWorld().game;
late.platSeq = 45;
applyPlatformEvent(late, 45, 'brk', 'overload');
const latePlatform = stampPlat(late, mkPlat(20, -800, 42, 'normal', 0));
late.platforms.push(latePlatform);
assert.equal(latePlatform.broken, true);
applyPlatformEvent(late, 45, 'rst', 'overload');
assert.equal(latePlatform.broken, false);

function socket() {
  const messages = [];
  return { readyState: 1, messages, send(raw) { messages.push(JSON.parse(raw)); } };
}
const rooms = new RoomsService();
try {
  const { room: friendly, player: founder } = rooms.create(socket(), 'Founder', 0, WORLD_GEN);
  const { player: visitor } = rooms.join(socket(), friendly.code, 'Visitor', 0, WORLD_GEN);
  const slowBot = rooms.addBot(friendly, founder);
  const fastBot = rooms.addBot(friendly, founder);
  assert.equal(rooms.info(slowBot).botTier, 0);
  assert.throws(() => rooms.setBotTier(friendly, visitor, fastBot.pid, 5), { code: 'NOT_HOST' });
  for (const choice of [-1, 6, 1.5, '5']) {
    assert.throws(() => rooms.setBotTier(friendly, founder, fastBot.pid, choice), { code: 'BAD_PID' });
  }
  assert.throws(() => rooms.setBotTier(friendly, founder, visitor.pid, 5), { code: 'BAD_PID' });
  rooms.setBotTier(friendly, founder, slowBot.pid, 2);
  rooms.setBotTier(friendly, founder, fastBot.pid, 5);
  assert.deepEqual(rooms.roomView(friendly, visitor).players.filter(p => p.bot).map(p => p.botTier), [2, 5]);
  rooms.setReady(friendly, visitor, true);
  rooms.start(friendly, founder);
  assert.deepEqual(rooms.startView(friendly).players.filter(p => p.bot).map(p => p.botTier), [2, 5]);
  assert.throws(() => rooms.setBotTier(friendly, founder, slowBot.pid, 1), { code: 'IN_GAME' });
  console.log('PASS per-bot friendly difficulty, host permissions and starting lineup');

  const a = socket(), b = socket();
  const { room, player: host } = rooms.create(a, 'Host', 3, WORLD_GEN);
  const { player: guest } = rooms.join(b, room.code, 'Guest', 1, WORLD_GEN);
  rooms.setReady(room, guest, true);
  rooms.start(room, host);
  room.startAt = Date.now() - 1;
  const now = Date.now();
  for (const event of [coin, bonus, mob]) rooms.event(room, host, event);
  assert.equal(a.messages.filter(message => message.event === 'ev').length, 0);
  assert.equal(b.messages.filter(message => message.event === 'ev').length, 3);
  assert.equal(rooms.startView(room).depleted.length, 3);
  const deadlines = [...room.depleted.values()].map(({ readyAt }) => readyAt);
  assert.ok(deadlines[0] >= now + PICKUP_RESTORE_MS && deadlines[1] <= Date.now() + PICKUP_RESTORE_MS);
  assert.ok(deadlines[2] >= now + MOB_RESTORE_MS && deadlines[2] <= Date.now() + MOB_RESTORE_MS);
  rooms.event(room, guest, coin);
  assert.deepEqual([...room.depleted.values()].map(({ readyAt }) => readyAt), deadlines, 'duplicate collection does not reset a timer');
  rooms.restoreWorldObjects(room, deadlines[0] - 1);
  assert.equal(room.depleted.size, 3);
  rooms.restoreWorldObjects(room, deadlines[1]);
  assert.equal(room.depleted.size, 1);
  rooms.restoreWorldObjects(room, deadlines[2]);
  for (const client of [a, b]) {
    assert.deepEqual(client.messages.filter(message => message.data?.restore).map(message => message.data.e), ['coin', 'item', 'mob']);
  }
  const schedule = global.setTimeout;
  let restore;
  try {
    global.setTimeout = (fn, delay) => {
      assert.equal(delay, 3000);
      assert.equal(restore, undefined, 'duplicate break must keep its original deadline');
      restore = fn;
      return 1;
    };
    rooms.event(room, guest, { e: 'brk', id: 45, k: 'overload' });
    assert.equal(room.broken.has(45), false);
    rooms.event(room, host, { e: 'brk', id: 45, k: 'overload' });
    assert.equal(room.broken.has(45), false, 'zero-star overload cannot break a platform');
    host.heroStars = { robot: 1 };
    rooms.event(room, host, { e: 'brk', id: 45, k: 'overload' });
    rooms.event(room, host, { e: 'brk', id: 45, k: 'overload' });
    assert.equal(room.broken.has(45), true);
    assert.equal(b.messages.at(-1).data.k, 'overload');
    restore();
    assert.equal(room.broken.has(45), false);
    for (const client of [a, b]) assert.equal(client.messages.at(-1).data.e, 'rst');
  } finally { global.setTimeout = schedule; }
  rooms.event(room, host, mob);
  assert.equal(room.depleted.size, 1, 'a revived mob can be defeated again');
  rooms.event(room, host, { e: 'dead', why: 'fall' });
  rooms.event(room, guest, { e: 'dead', why: 'fall' });
  assert.equal(room.depleted.size, 0, 'rematch does not inherit depleted objects');
} finally {
  rooms.onModuleDestroy();
}
console.log('PASS platform patrol, shared world respawns, Robot overload timing, jumps and platform breaks');
