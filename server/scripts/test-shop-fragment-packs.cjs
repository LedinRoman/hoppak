'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { mock } = require('node:test');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const { AppModule } = require('../dist/app.module');
const { HERO_IDS } = require('../dist/profile/hero-upgrades');
const { grantFragmentPack } = require('../dist/profile/shop-fragments');

const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.match(database.pathname, /^\/hoppak_(?:shop_ads|chests)_test$/);
const db = new Pool({ connectionString: database.href });
let app;
let origin;
const offer = 'hero-fragments';

async function api(path, guest, body, expected = body === undefined ? 200 : 201) {
  const response = await fetch(origin + '/api/profile/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(guest ? { authorization: 'Bearer ' + guest.token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  assert.equal(response.status, expected, path + ': ' + JSON.stringify({ error: data.error, message: data.message }));
  return data;
}

function expectPack(reward, expectedCount) {
  const count = Object.values(reward).reduce((sum, value) => sum + value, 0);
  if (expectedCount === undefined) assert.ok(count >= 3 && count <= 5, 'pack contains 3–5 fragments');
  else assert.equal(count, expectedCount);
  for (const [hero, count] of Object.entries(reward)) {
    assert.ok(HERO_IDS.includes(hero));
    assert.ok(Number.isInteger(count) && count > 0);
  }
}

async function checkPackSizes() {
  for (const count of [3, 4, 5]) {
    const random = mock.method(crypto, 'randomInt', (min, max) => {
      if (max === undefined) return 0;
      assert.deepEqual([min, max], [3, 6]);
      return count;
    });
    try {
      let stored;
      const em = { async query(_sql, params) { stored = params[4]; } };
      const reward = await grantFragmentPack(em, 'test-owner', 'coins', 'test-pack', '2026-12-12');
      expectPack(reward, count);
      assert.deepEqual(stored, reward);
    } finally {
      random.mock.restore();
    }
  }
}

async function main() {
  await checkPackSizes();
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  const guest = await api('guest', null, {});
  const owner = guest.profile.id;
  const buy = requestId => api('shop/fragment-pack', guest, { owner, requestId });
  const ad = (action, requestId) => api('shop/ad-' + action, guest, { owner, offer, requestId });
  const quota = () => api('shop/ad-quota', guest).then(reply => reply.quota);
  const stock = () => api('hero-upgrades', guest).then(reply => reply.state.fragments);

  const initial = await quota();
  assert.deepEqual(initial.fragmentPack, { price: 1000, count: 3, minCount: 3, maxCount: 5, coinAvailable: true, adLimit: 1 });
  assert.equal(initial.remaining[offer], 1);
  assert.equal((await buy('insufficient-coins')).claimed, false);
  await db.query('UPDATE player SET coins = 3000 WHERE id = $1', [owner]);
  const purchaseIds = ['pack-a', 'pack-b'];
  const concurrent = await Promise.all(purchaseIds.map(buy));
  const index = concurrent.findIndex(receipt => receipt.claimed);
  assert.notEqual(index, -1);
  assert.equal(concurrent.filter(receipt => receipt.claimed).length, 1);
  const bought = concurrent[index];
  expectPack(bought.reward);
  assert.equal(bought.profile.coins, 2000);
  assert.deepEqual((await buy(purchaseIds[index])).reward, bought.reward);
  assert.equal((await quota()).fragmentPack.coinAvailable, false);
  assert.deepEqual(await stock(), bought.reward);

  assert.equal((await ad('start', 'pack-ad')).opened, true, 'A coin purchase does not use the ad allowance');
  assert.equal((await ad('claim', 'pack-ad')).claimed, false);
  await db.query(`UPDATE shop_ad_view SET ready_at = statement_timestamp() - interval '1 second'
    WHERE player_id = $1 AND request_id = 'pack-ad'`, [owner]);
  const watched = await ad('claim', 'pack-ad');
  assert.equal(watched.claimed, true);
  expectPack(watched.reward);
  assert.equal(watched.profile.coins, 2000);
  assert.equal(watched.quota.remaining[offer], 0);
  assert.deepEqual((await ad('claim', 'pack-ad')).reward, watched.reward);
  assert.equal((await ad('start', 'another-ad-today')).opened, false);

  const total = { ...bought.reward };
  for (const [hero, count] of Object.entries(watched.reward)) total[hero] = (total[hero] || 0) + count;
  assert.deepEqual(await stock(), total);
  await db.query("UPDATE shop_fragment_pack SET claim_day = claim_day - 1 WHERE player_id = $1 AND method = 'ad'", [owner]);
  assert.equal((await quota()).remaining[offer], 1);
  assert.equal((await quota()).fragmentPack.coinAvailable, false);
  console.log('PASS 3–5 fragments per pack, one coin purchase, one ad per day, retries and actual upgrade balance');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close();
  await db.end();
});
