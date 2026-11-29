/* Run after npm --prefix server run build. The bot bundle uses the same world code as the client. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { compileFunction } = require('node:vm');

const source = readFileSync(join(__dirname, '../dist/ranked-sim.js'), 'utf8');
const { createWorld, makeLook, mkPlat, mkMob, tickWorld, PH } = compileFunction(
  source + '\nreturn { createWorld, makeLook, mkPlat, mkMob, tickWorld, PH };',
  ['exports'],
)({});

function setup() {
  const world = createWorld(123, 'solo', 1, makeLook(1, 'base', 'none'), 'jungle');
  const platform = mkPlat(64, -49, 48, 'normal', 1);
  const monkey = mkMob('monkey', 74, -60, 0, { home: platform });
  const pirate = world.players[0];
  world.platforms = [platform];
  world.monsters = [monkey];
  pirate.x = monkey.x;
  pirate.y = monkey.y - PH - 7;
  pirate.vy = 5;
  return { world, monkey, pirate };
}

{
  const { world, monkey, pirate } = setup();
  monkey.nutPend = 1;
  monkey.fx = 1;
  tickWorld(world, {});
  assert.equal(monkey.alive, false);
  assert.equal(pirate.alive, true);
  assert.ok(pirate.vy < 0, 'the pirate bounced upward');
  assert.equal(world.bullets[0].life, 0, 'the nut from the stomped monkey is deflected');
}

{
  const { world, monkey, pirate } = setup();
  pirate.y = monkey.y + 1;
  pirate.vy = 0;
  monkey.nutPend = 1;
  monkey.fx = 1;
  tickWorld(world, {});
  assert.equal(monkey.alive, true);
  assert.equal(pirate.alive, true);
  assert.ok(Math.abs(pirate.vx) > 2, 'side contact knocks the pirate away');
}

{
  const { world, monkey, pirate } = setup();
  const other = mkMob('monkey', 96, -60, 0, { home: world.platforms[0] });
  world.monsters.push(other);
  world.bullets.push({ kind: 'nut', source: other, x: pirate.x + 6, y: monkey.y - 5, vx: 0, vy: 0, life: 50 });
  tickWorld(world, {});
  assert.equal(monkey.alive, false);
  assert.equal(pirate.alive, false);
  assert.equal(pirate.why, 'shot', 'a different monkey’s projectile can still hit');
}

{
  const { world, monkey, pirate } = setup();
  pirate.x = monkey.x - 60;
  world.bullets.push({ kind: 'nut', source: monkey, x: pirate.x + 6, y: pirate.y + 8, vx: 0, vy: 0, life: 50 });
  tickWorld(world, {});
  assert.equal(monkey.alive, true);
  assert.equal(pirate.why, 'shot', 'the monkey’s nut can still hit at range');
}

console.log('PASS monkey stomp, point-blank nut, and ranged nut damage');
