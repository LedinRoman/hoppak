'use strict';
/**
 * Knight shield lasts four seconds and a mob contact launches the player 100 m before cooldown.
 *   node tests/knight-pound.js [baseUrl]
 */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const pp = require(process.env.PUPPETEER_CORE || '/tmp/pp/node_modules/puppeteer-core');
const SITE = path.resolve(__dirname, '..', 'site');

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((q, s) => {
      let f = path.join(SITE, decodeURIComponent(q.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      fs.readFile(f, (e, b) => { if (e) { s.statusCode = 404; s.end(); return; } s.end(b); });
    }).listen(0, '127.0.0.1', () => res(srv));
  });
}

(async () => {
  const srv = process.argv[2] ? null : await serve();
  const base = process.argv[2] || `http://127.0.0.1:${srv.address().port}/`;
  const br = await pp.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const pg = await br.newPage();
  await pg.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await pg.goto(base + '?t=' + Date.now(), { waitUntil: 'load', timeout: 30000 });
  await pg.waitForFunction(() => !!(window.__hoppak && window.__hoppak.start), { timeout: 20000 });

  const out = await pg.evaluate(() => {
    const h = window.__hoppak;
    h.setHero(5);
    function fixture() {
      h.start('solo', 7, 'city');
      h.hold(true);
      const w = h.getWorld();
      const p = w.players[0];
      w.platforms = [];
      w.monsters = [];
      w.nextY = -10000;
      p.coolant = false;
      return { w, p };
    }
    function stayInPlace(p, ticks) {
      for (let i = 0; i < ticks; i++) {
        p.y = -800;
        p.vy = -1;
        h.simTicks(1);
      }
    }

    const idle = fixture();
    h.ability();
    h.simTicks(1);
    const guardStart = idle.p.knightGuardT;
    stayInPlace(idle.p, guardStart - 1);
    const beforeExpiry = [idle.p.knightGuardT, idle.p.abCharge];
    stayInPlace(idle.p, 1);
    const atExpiry = [idle.p.knightGuardT, idle.p.abCharge];
    stayInPlace(idle.p, 499);
    const almostReady = idle.p.abCharge;
    stayInPlace(idle.p, 1);
    const ready = idle.p.abCharge;

    const { w, p } = fixture();
    h.ability();
    h.simTicks(1);
    const mob = { id: -10, kind: 'bat', b: 'test', x: p.x, y: p.y + 7, w: 12, h: 12,
      alive: true, t: 0, squish: 0, cool: 0 };
    w.monsters.push(mob);
    h.simTicks(1);
    const launch = p.abilityRise;
    const onImpact = [p.knightGuardT, p.abCharge, mob.alive, p.alive, w.dailyEvents?.abilityKills];
    for (let i = 0; i < 80 && p.abilityRise; i++) h.simTicks(1);
    const riseM = launch ? (launch.startY - p.y) / 8 : null;
    const chargeOnLanding = p.abCharge;
    h.simTicks(1);
    return { guardStart, beforeExpiry, atExpiry, almostReady, ready, onImpact, riseM, chargeOnLanding, chargeAfterRise: p.abCharge };
  });

  console.log(JSON.stringify(out));
  assert.strictEqual(out.guardStart, 200);
  assert.deepStrictEqual(out.beforeExpiry, [1, 0]);
  assert.deepStrictEqual(out.atExpiry, [0, 0]);
  assert.strictEqual(out.almostReady, 499);
  assert.strictEqual(out.ready, 500);
  assert.deepStrictEqual(out.onImpact, [0, 0, false, true, 1]);
  assert.strictEqual(out.riseM, 100);
  assert.strictEqual(out.chargeOnLanding, 0);
  assert.strictEqual(out.chargeAfterRise, 1);
  console.log('PASS Knight shield expiry, mob contact, 100 m rise, and ten-second post-rise cooldown');
  await br.close();
  if (srv) srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
