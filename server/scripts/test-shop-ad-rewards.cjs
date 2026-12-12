'use strict';

// Use a migrated, isolated Hoppak integration database on loopback.
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const { AppModule } = require('../dist/app.module');
const { CONSUMABLE_KEYS, ITEM_PRICES } = require('../dist/profile/limits');

const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.match(database.pathname, /^\/hoppak_(?:shop_ads|chests)_test$/);
const db = new Pool({ connectionString: database.href });
const offers = CONSUMABLE_KEYS.map(key => key.slice('item:'.length));
const wallet = Math.max(...CONSUMABLE_KEYS.map(key => ITEM_PRICES[key]));
const ticket = 'league-ticket';
let app;
let origin;

async function api(path, account, body, status = body === undefined ? 200 : 201) {
  const headers = { 'content-type': 'application/json' };
  if (account) headers.authorization = 'Bearer ' + account.token;
  const response = await fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers,
  });
  const data = await response.json();
  assert.equal(response.status, status, path + ': ' + JSON.stringify({ error: data.error, message: data.message }));
  return data;
}

const shop = (path, account, body, status) => api('profile/shop/' + path, account, body, status);
const view = (path, account, offer, requestId) => shop(path, account, { owner: account.profile.id, offer, requestId });

function checkQuota(quota, tickets = 3) {
  assert.equal(quota.limit, 3);
  assert.equal(quota.remaining[ticket], tickets);
  for (const offer of offers) {
    assert.equal(quota.remaining[offer], 1, offer + ' remains available for another ad');
    assert.equal(quota.repeatable[offer], 1);
  }
  assert.equal(quota.repeatable[ticket], undefined);
}

async function finishView(account, offer, requestId) {
  // The integration test advances the clock for this single test receipt.
  await db.query(`UPDATE shop_ad_view SET ready_at=statement_timestamp() - interval '1 second'
    WHERE player_id=$1 AND request_id=$2`, [account.profile.id, requestId]);
  const result = await view('ad-claim', account, offer, requestId);
  assert.equal(result.claimed, true);
  checkQuota(result.quota);
  return result;
}

async function main() {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  await shop('ad-quota', null, undefined, 401);
  const account = await api('profile/guest', null, {});
  const owner = account.profile.id;
  const initial = await shop('ad-quota', account);
  assert.equal(initial.available, true);
  checkQuota(initial.quota);
  await db.query('UPDATE player SET coins=$2 WHERE id=$1', [owner, wallet]);
  await shop('ad-start', account, { owner, offer: 'invalid', requestId: 'unknown-offer' }, 400);

  for (const [index, offer] of offers.entries()) {
    const purchases = index === 0 ? 4 : 1;
    for (let i = 0; i < purchases; i++) {
      const requestId = 'shop-reward:' + offer + ':' + i;
      const started = await view('ad-start', account, offer, requestId);
      assert.equal(started.opened, true, 'Ads can be used even with sufficient coins');
      checkQuota(started.quota);
      assert.equal((await view('ad-claim', account, offer, requestId)).claimed, false);
      const receipt = await finishView(account, offer, requestId);
      assert.equal(receipt.profile.coins, wallet);
      assert.equal(receipt.profile.purchases['item:' + offer], i + 1);
      const replay = await view('ad-claim', account, offer, requestId);
      assert.equal(replay.profile.purchases['item:' + offer], i + 1);
    }
  }

  const requestId = 'shop-reward:across-midnight';
  const first = offers[0];
  assert.equal((await view('ad-start', account, first, requestId)).opened, true);
  await db.query(`UPDATE shop_ad_view SET view_day = view_day - 1
    WHERE player_id=$1 AND request_id=$2`, [owner, requestId]);
  assert.equal((await view('ad-start', account, first, requestId)).opened, true,
    'A boost ad can finish or resume after midnight while its receipt is active');
  const midnight = await finishView(account, first, requestId);
  assert.equal(midnight.profile.purchases['item:' + first], 5);

  await db.query(`INSERT INTO shop_ad_view (player_id,request_id,view_day,offer,claimed_at)
    VALUES ($1,'ticket-quota-fixture',(now() AT TIME ZONE 'Europe/Moscow')::date,$2,now())`, [owner, ticket]);
  checkQuota((await shop('ad-quota', account)).quota, 2);
  console.log('PASS repeatable boost ads, sufficient wallet, completed viewing, replay, midnight and isolated ticket quota');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close();
  await db.end();
});
