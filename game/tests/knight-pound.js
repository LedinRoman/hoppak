'use strict';
/**
 * Knight slam kills flyers and ground mobs, launches upward, and recharges on impact.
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
    const s = h.getSave();
    s.owned = s.owned || {};
    for (let i = 0; i < 6; i++) s.owned['char:' + i] = 1;
    s.owned['map:jungle'] = 1;
    s.mapBest = s.mapBest || {};
    s.mapBest.city = 2000;
    h.setHero(5); // knight, charge = kills / need 1
    const seeds = [1, 2, 3, 7, 11, 13, 21, 42, 77, 99, 123, 256];
    function slam(map, height, kind, coolant, sideContact = false) {
      for (const seed of seeds) {
        h.start('solo', seed, map);
        h.warp(height);
        h.hold(true);
        const w = h.getWorld(), p = w.players[0];
        const mob = w.monsters.find((m) => m.alive && m.kind === kind && Math.abs(m.y - p.y) < 180);
        if (!mob) continue;
        w.monsters = [mob];
        w.platforms = [];
        p.x = mob.x;
        p.y = mob.y - (sideContact ? 7 : 17);
        p.abCharge = 1;
        p.coolant = coolant;
        h.ability();
        h.simTicks(1);
        return { kind, alive: mob.alive, knightAlive: p.alive, charge: p.abCharge, poundT: p.poundT, kills: p.kills, vy: p.vy };
      }
      return null;
    }
    const slams = [slam('aqua', 420, 'ray', false), slam('aqua', 420, 'ray', true), slam('city', 500, 'trash', false, true)];
    // Control: a normal stomp (no slam) on a ground mob refills the kill charge.
    let stomp = null;
    for (let i = 0; i < seeds.length && !stomp; i++) {
      h.start('solo', seeds[i], 'jungle');
      h.warp(140);
      if (h.hold) h.hold(true);
      const w = h.getWorld();
      const p = w.players[0];
      const frog = (w.monsters || []).find((m) => m.alive && m.kind === 'frog');
      if (!frog) continue;
      p.x = frog.x;
      p.y = frog.y - 16;
      p.vy = 2;
      p.abCharge = 0;
      p.poundT = 0;
      p.dashT = 0;
      p.kills = 0;
      if (h.simTicks) h.simTicks(8);
      stomp = {
        seed: seeds[i],
        alive: !!frog.alive,
        chargeAfter: p.abCharge,
        kills: p.kills
      };
    }
    return { slams, stomp };
  });

  console.log(JSON.stringify(out));
  for (const [index, slam] of out.slams.entries()) {
    assert(slam, 'need a spawned mob for the slam fixture');
    assert.strictEqual(slam.alive, false, slam.kind + ' should die on contact');
    assert.strictEqual(slam.knightAlive, true);
    assert.strictEqual(slam.charge, index === 1 ? 2 : 1);
    assert.strictEqual(slam.kills, 1);
    assert.strictEqual(slam.poundT, 0);
    assert(slam.vy < -7, 'slam should launch the knight upward');
  }
  if (out.stomp) {
    assert.strictEqual(out.stomp.alive, false, 'control stomp should kill');
    assert.ok(out.stomp.chargeAfter >= 1, 'a normal stomp still refills the 1-kill charge');
  }
  console.log('PASS knight-pound: ray and trash barrel hits kill, launch, and refund one charge or two with coolant');
  await br.close();
  if (srv) srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
