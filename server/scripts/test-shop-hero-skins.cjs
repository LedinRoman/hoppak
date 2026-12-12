'use strict';

const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const { WebSocket } = require('ws');
const { setTimeout: delay } = require('node:timers/promises');
const { AppModule } = require('../dist/app.module');
const { selectedHeroSkins, mergeHeroSkins } = require('../dist/profile/hero-skins');

const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.match(database.pathname, /^\/hoppak_(?:chests|shop_launch)_test$/);
const db = new Pool({ connectionString: database.href });
let app;
let origin;

async function api(path, guest, body, expected = body === undefined ? 200 : 201) {
  const response = await fetch(origin + '/api/profile/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(guest ? { authorization: 'Bearer ' + guest.token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(response.status, expected, path + ': ' + JSON.stringify({ error: result.error, message: result.message }));
  return result;
}

function roomClient() {
  const socket = new WebSocket(origin.replace("http:", "ws:") + "/ws");
  const messages = [];
  socket.on("message", data => messages.push(JSON.parse(data.toString())));
  return {
    send: (event, data = {}) => socket.send(JSON.stringify({ event, data })),
    close: () => socket.close(),
    async wait(event) {
      for (let i = 0; i < 100; i++) {
        const at = messages.findIndex(message => message.event === event);
        if (at >= 0) return messages.splice(at, 1)[0].data;
        if (socket.readyState === WebSocket.CLOSED) break;
        await delay(30);
      }
      throw new Error("Missing WebSocket event " + event);
    },
  };
}

async function checkRoomLook(host, guest) {
  const own = roomClient(), peer = roomClient();
  try {
    await Promise.all([own.wait("hello"), peer.wait("hello")]);
    const g = "smoke-skins";
    own.send("create", { pt: host.token, kind: 1, g });
    const room = await own.wait("room");
    assert.equal(room.players.find(player => player.pid === room.you).skin, "ashen");
    peer.send("join", { pt: guest.token, kind: 0, g, skin: "ghost", code: room.code, instance: room.instance });
    const joined = await peer.wait("room");
    assert.equal(joined.players.find(player => player.pid === room.you).skin, "ashen");
    assert.equal(joined.players.find(player => player.pid === joined.you).skin, undefined);
    own.send("leave");
    peer.send("leave");
  } finally {
    own.close();
    peer.close();
  }
}

async function main() {
  assert.deepEqual(mergeHeroSkins(
    { pirate: { owned: ['ashen'], selected: 'classic' } },
    { pirate: { owned: ['ghost'], selected: 'ghost' }, pilot: { owned: ['ghost'], selected: 'ghost' } },
  ), {
    pilot: { owned: ['ghost'], selected: 'ghost' },
    pirate: { owned: ['ashen', 'ghost'], selected: 'classic' },
  });
  assert.deepEqual(selectedHeroSkins({
    pilot: { owned: ['ghost'], selected: 'ghost' },
    pirate: { owned: ['ghost'], selected: 'ghost' },
  }, {}), { pilot: 'ghost' });

  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;

  const guest = await api('guest', null, {});
  const other = await api('guest', null, {});
  const owner = guest.profile.id;
  assert.equal(guest.profile.heroSkinPrice, 2000);
  assert.deepEqual(guest.profile.heroSkins, {});
  const skin = (hero, palette, buy, status, guestOwner = owner) =>
    api('shop/skin', guest, { owner: guestOwner, hero, skin: palette, buy }, status);

  await db.query('UPDATE player SET coins = 3999 WHERE id = $1', [owner]);
  await skin('pilot', 'ghost', true, 409, other.profile.id);
  await skin('pilot', 'ashen', true, 400);
  await skin('ninja', 'ghost', true, 409);
  await skin('pilot', 'ghost', false, 409);
  const duplicates = await Promise.all([
    skin('pilot', 'ghost', true),
    skin('pilot', 'ghost', true),
    skin('pilot', 'ghost', true),
  ]);
  for (const order of duplicates) {
    assert.equal(order.profile.coins, 1999);
    assert.deepEqual(order.profile.heroSkins.pilot, { selected: 'ghost', owned: ['ghost'] });
  }
  await db.query(`UPDATE player SET purchases = purchases || '{"char:1":1}'::jsonb WHERE id = $1`, [owner]);
  await skin('pirate', 'ashen', true, 409);
  assert.equal((await skin('pilot', 'classic', false)).profile.heroSkins.pilot.selected, 'classic');
  assert.equal((await skin('pilot', 'ghost', true)).profile.heroSkins.pilot.selected, 'classic');
  assert.equal((await skin('pilot', 'ghost', false)).profile.heroSkins.pilot.selected, 'ghost');
  await db.query('UPDATE player SET coins = 2000 WHERE id = $1', [owner]);
  const ashen = await skin('pirate', 'ashen', true);
  assert.equal(ashen.profile.coins, 0);
  assert.deepEqual(ashen.profile.heroSkins.pirate, { selected: 'ashen', owned: ['ashen'] });
  assert.equal(await db.query('SELECT coins FROM player WHERE id = $1', [owner]).then(result => result.rows[0].coins), 0);
  await checkRoomLook(guest, other);
  console.log('PASS room peers receive only skins equipped by the authenticated profile');
  console.log('PASS server skin price, locking, one debit, account isolation, equip, and merge');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close();
  await db.end();
});
