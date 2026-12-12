'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const WebSocket = require('ws');
const { AppModule } = require('../dist/app.module');
const { RoomsService } = require('../dist/rooms.service');
const { MAP_GOAL } = require('../dist/profile/limits');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/hoppak_ranked_refill_test');
const db = new Pool({ connectionString: url.href });
let app, socket;

(async () => {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  const origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  const post = async (path, body, token, status = 201) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const response = await fetch(origin + '/api/' + path, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, path + ': ' + JSON.stringify(data.error ?? data.message ?? ''));
    return data;
  };
  const guest = await post('profile/guest', {});
  const id = guest.profile.id;
  await db.query('UPDATE player SET purchases = $2 WHERE id = $1', [id, { 'map:jungle': 1, 'map:ice': 1 }]);
  await post('profile/campaign', { mapBest: { city: MAP_GOAL.city, jungle: MAP_GOAL.jungle, ice: MAP_GOAL.ice } }, guest.token);
  await db.query('UPDATE player SET coins = 499 WHERE id = $1', [id]);
  const rank = () => post('profile/ranked', {}, guest.token).then(data => data.ranked);
  const day = (await db.query("SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS day")).rows[0].day;
  const purchase = (status, requestedDay = day, coins = 500) =>
    post('profile/ranked/refill', { owner: id, day: requestedDay, coins }, guest.token, status);

  assert.equal((await rank()).tickets, 10);
  await purchase(404);
  await db.query(`INSERT INTO game_settings (key, value, updated_by)
    VALUES ('ranked_ticket_refill', '{"enabled":true}', 'refill-test')`);
  assert.equal((await purchase(409)).error, 'RANKED_REFILL_TICKETS_REMAIN');
  await db.query('UPDATE ranked_player SET tickets_used = 10 WHERE player_id = $1', [id]);
  assert.deepEqual((await rank()).refill, { day, coins: 500, tickets: 3 });
  assert.equal((await purchase(409, '2000-01-01')).error, 'RANKED_REFILL_DAY_CHANGED');
  assert.equal((await purchase(409)).error, 'NOT_ENOUGH_COINS');
  await db.query('UPDATE player SET coins = 1000 WHERE id = $1', [id]);
  assert.equal((await purchase(409, day, 50)).error, 'RANKED_REFILL_PRICE_CHANGED');
  assert.equal((await purchase(409, day, null)).error, 'RANKED_REFILL_PRICE_CHANGED');
  const results = await Promise.all([purchase(201), purchase(201)]);
  assert.equal(results.filter(row => row.alreadyRefilled).length, 1);
  assert.ok(results.every(row => row.tickets === 3 && row.profile.coins === 500));
  assert.equal((await rank()).refill, null);

  socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws');
  const send = (event, data = {}) => socket.send(JSON.stringify({ event, data }));
  const start = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('No ranked start')), 18000);
    socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.event === 'hello') send('ranked_join', { pt: guest.token, g: '1.0.4', kind: 0 });
      if (message.event === 'err' || message.event === 'start') {
        clearTimeout(timer);
        if (message.event === 'err') reject(Error(message.data.code));
        else resolve(message.data);
      }
    });
  });
  const match = await start;
  assert.ok(match.at > Date.now());
  assert.ok(['city', 'jungle', 'ice'].includes(match.map));
  send('leave');
  const rooms = app.get(RoomsService);
  const room = [...rooms.rooms.values()].find(entry => entry.players.some(player => player.accountId === id));
  const runner = room.players.find(player => player.accountId === id);
  for (let attempt = 0; attempt < 50 && !runner.dead; attempt++) await delay(20);
  assert.equal(runner.dead, true);
  // Settle from known bot results instead of waiting for the AI to finish a random course.
  room.players.filter(player => player.bot).forEach((bot, index) => { bot.m = index + 1; bot.dead = true; });
  rooms.stepRanked(room, match.at);
  let seat;
  for (let attempt = 0; attempt < 70 && !seat; attempt++) {
    seat = (await db.query(`SELECT place, points, map_id, exit_cause, active_duration_ms FROM ranked_match_player
      WHERE player_id = $1 AND place IS NOT NULL`, [id])).rows[0];
    if (!seat) await delay(100);
  }
  assert.equal(seat?.place, 4);
  assert.equal(seat.points, -25);
  assert.equal(seat.exit_cause, 'left');
  assert.equal(seat.active_duration_ms, 0);
  assert.equal(seat.map_id, match.map);
  const replay = await purchase(201);
  assert.deepEqual([replay.tickets, replay.alreadyRefilled, replay.profile.coins], [2, true, 500]);
  assert.equal(Number((await db.query('SELECT count(*) AS total FROM ranked_ticket_refill')).rows[0].total), 1);
  const buyTicket = (requestId, expectedStatus = 201, requestedDay = day) =>
    post('profile/ranked/refill', { owner: id, day: requestedDay, coins: 500, single: true, requestId },
      guest.token, expectedStatus);
  assert.deepEqual((await rank()).ticketOffer, { day, coins: 500, tickets: 1 });
  const singleOrders = await Promise.all([buyTicket('one-ticket'), buyTicket('one-ticket')]);
  assert.ok(singleOrders.every(row => row.tickets === 3 && row.profile.coins === 0));
  assert.equal(singleOrders.filter(row => row.alreadyRefilled).length, 1);
  assert.equal((await buyTicket('one-ticket', 201, '2000-01-01')).alreadyRefilled, true);
  assert.equal((await buyTicket('no-coins', 409)).error, 'NOT_ENOUGH_COINS');

  await db.query('UPDATE player SET coins = 1000 WHERE id = $1', [id]);
  await db.query('UPDATE ranked_player SET tickets_used = 1 WHERE player_id = $1', [id]);
  const lastTicket = await buyTicket('last-ticket');
  assert.deepEqual([lastTicket.tickets, lastTicket.profile.coins], [10, 500]);
  assert.equal((await rank()).ticketOffer, null);
  assert.equal((await buyTicket('over-cap', 409)).error, 'RANKED_REFILL_TICKETS_REMAIN');
  assert.equal((await buyTicket('last-ticket')).profile.coins, 500);
  console.log('PASS daily refill, single-ticket purchases, idempotency, wallet limits and early exit telemetry');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  socket?.terminate();
  if (app) await app.close();
  await db.end();
});
