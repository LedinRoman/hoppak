'use strict';

// Use a freshly migrated, isolated PostgreSQL database named hoppak_chests_test.
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const { AppModule } = require('../dist/app.module');
const { MAP_GOAL } = require('../dist/profile/limits');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/hoppak_chests_test');
const db = new Pool({ connectionString: url.href });
let app;
let origin;
const base = 'profile/chests';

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

const state = account => api(base, account).then(data => data.state);
const chestCall = (action, account, kind, requestId, status) =>
  api(base + '/' + action, account, { owner: account.profile.id, kind, requestId }, status);

function checkReward(reward, kind) {
  assert(reward && Number.isInteger(reward.coins) && Number.isInteger(reward.fragments));
  assert(['pilot', 'pirate', 'ninja', 'robot', 'mage', 'knight'].includes(reward.hero));
  if (kind === 'day') {
    assert(reward.coins >= 25 && reward.coins <= 75 && reward.fragments >= 1 && reward.fragments <= 3);
    assert.equal(reward.booster, null);
  } else {
    assert(reward.coins >= 100 && reward.coins <= 200 && reward.fragments >= 3 && reward.fragments <= 10);
    assert(['start-boost', 'second-life', 'coolant'].includes(reward.booster));
  }
}

async function watch(account, kind, requestId) {
  const started = await chestCall('ad-start', account, kind, requestId);
  assert.equal(started.opened, true);
  assert.equal(started.watchSeconds, 5);
  assert.equal((await chestCall('ad-claim', account, kind, requestId)).claimed, false);
  await db.query(`UPDATE player_chest_opening SET ready_at = now() - interval '1 second'
    WHERE player_id = $1 AND request_id = $2`, [account.profile.id, requestId]);
  const result = await chestCall('ad-claim', account, kind, requestId);
  assert.equal(result.claimed, true);
  checkReward(result.reward, kind);
  return result;
}

async function main() {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  await api(base, null, undefined, 401);

  const account = await api('profile/guest', null, {});
  const id = account.profile.id;
  assert.equal((await state(account)).unlocked, false);
  await db.query(`UPDATE player SET purchases = purchases || '{"map:lava":1}'::jsonb WHERE id = $1`, [id]);
  await db.query(`UPDATE player_stats SET campaign = jsonb_build_object('best', jsonb_build_object('lava', $2::int))
    WHERE player_id = $1`, [id, MAP_GOAL.lava - 1]);
  assert.equal((await state(account)).unlocked, false);
  await chestCall('open', account, 'day', 'blocked-free', 403);
  await chestCall('ad-start', account, 'week', 'blocked-ad', 403);
  await db.query(`UPDATE player_stats SET campaign = jsonb_build_object('best', jsonb_build_object('lava', $2::int))
    WHERE player_id = $1`, [id, MAP_GOAL.lava]);
  await db.query(`INSERT INTO game_settings (key, value, updated_by) VALUES ('shop_video_reward', '{"enabled":true,"mode":"placeholder","watchSeconds":5}', 'chest-test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  assert.equal((await state(account)).unlocked, true);

  const loot = [];
  const first = await Promise.all(['day-one', 'day-two'].map(requestId => chestCall('open', account, 'day', requestId)));
  assert.equal(first.filter(receipt => receipt.claimed).length, 1);
  const index = first.findIndex(receipt => receipt.claimed);
  const daily = first[index];
  checkReward(daily.reward, 'day');
  loot.push(daily.reward);
  const replay = await chestCall('open', account, 'day', ['day-one', 'day-two'][index]);
  assert.deepEqual(replay.reward, daily.reward);
  assert.equal(replay.profile.coins, daily.profile.coins);
  assert.equal(replay.state.chests.day.adsLeft, 3);

  const weeklyAd = await watch(account, 'week', 'weekly-ad');
  loot.push(weeklyAd.reward);
  assert.equal(weeklyAd.state.chests.week.adsLeft, 0);
  assert.equal(weeklyAd.state.chests.week.free, true);
  const replayAd = await chestCall('ad-claim', account, 'week', 'weekly-ad');
  assert.deepEqual(replayAd.reward, weeklyAd.reward);
  assert.equal(replayAd.profile.coins, weeklyAd.profile.coins);
  assert.equal((await chestCall('ad-start', account, 'week', 'weekly-ad-extra')).opened, false);
  for (let i = 0; i < 3; i++) loot.push((await watch(account, 'day', 'daily-ad-' + i)).reward);
  assert.equal((await chestCall('ad-start', account, 'day', 'daily-ad-extra')).opened, false);

  const weekly = await chestCall('open', account, 'week', 'weekly-free');
  checkReward(weekly.reward, 'week');
  loot.push(weekly.reward);
  assert.equal((await chestCall('open', account, 'week', 'weekly-free-extra')).claimed, false);

  const fragments = {};
  for (const reward of loot) fragments[reward.hero] = (fragments[reward.hero] || 0) + reward.fragments;
  assert.deepEqual((await state(account)).fragments, fragments);
  const profile = (await api('profile', account)).profile;
  assert.equal(profile.coins, account.profile.coins + loot.reduce((coins, reward) => coins + reward.coins, 0));
  for (const booster of ['start-boost', 'second-life', 'coolant']) {
    assert.equal(profile.purchases['item:' + booster] || 0, loot.filter(reward => reward.booster === booster).length);
  }

  await db.query(`UPDATE player_chest_opening SET claimed_at = now() - interval '36 hours'
    WHERE player_id = $1 AND kind = 'day'`, [id]);
  await db.query(`UPDATE player_chest_opening SET claimed_at = now() - interval '6 days'
    WHERE player_id = $1 AND kind = 'week'`, [id]);
  const next = (await state(account)).chests;
  assert.equal(next.day.adsLeft, 3);
  assert.equal(next.day.free, true);
  assert.equal(next.week.adsLeft, 0);
  assert.equal(next.week.free, false);
  await db.query(`UPDATE player_chest_opening SET claimed_at = now() - interval '8 days'
    WHERE player_id = $1 AND kind = 'week' AND method = 'ad'`, [id]);
  const nextWeekly = (await state(account)).chests.week;
  assert.equal(nextWeekly.adsLeft, 1);
  assert.equal(nextWeekly.free, false);
  console.log('PASS Volcano gate, independent limits and resets, timed ads, replay and concurrent claims, fragment and wallet balances');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close();
  await db.end();
});
