'use strict';

// Use a freshly migrated, isolated PostgreSQL database named hoppak_chests_test.
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const WebSocket = require('ws');
const { AppModule } = require('../dist/app.module');
const { MAP_GOAL } = require('../dist/profile/limits');
const { ACTIVE_WORLD_GEN } = require('../dist/protocol');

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
const upgrades = 'profile/hero-upgrades';
const coinCosts = [1000, 5000, 10000];
const upgrade = (account, hero, star, status) =>
  api(upgrades, account, { owner: account.profile.id, hero, star, expectedCoins: coinCosts[star - 1] }, status);

function startRoom(account) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws');
    const send = (event, data) => ws.send(JSON.stringify({ event, data }));
    const timeout = setTimeout(() => { ws.terminate(); reject(new Error('room did not start')); }, 6000);
    ws.on('error', error => { clearTimeout(timeout); reject(error); });
    ws.once('open', () => send('create', { pt: account.token, kind: 0, g: ACTIVE_WORLD_GEN }));
    ws.on('message', value => {
      const { event, data } = JSON.parse(value);
      if (event === 'err' || event === 'start') {
        clearTimeout(timeout);
        ws.close();
        if (event === 'err') reject(new Error(data.code));
        else resolve(data);
      } else if (event === 'room') {
        if (data.players.length === 1) send('bot', {});
        else send('start', {});
      }
    });
  });
}

function checkReward(reward, kind) {
  assert(reward && Number.isInteger(reward.coins) && Number.isInteger(reward.fragments));
  assert.equal(reward.hero, 'pilot');
  assert.deepEqual(reward.heroFragments, { pilot: reward.fragments });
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
  for (const reward of loot) {
    for (const [hero, quantity] of Object.entries(reward.heroFragments)) fragments[hero] = (fragments[hero] || 0) + quantity;
  }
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

  const trainee = await api('profile/guest', null, {});
  assert.deepEqual(trainee.profile.heroStars, {});
  const progress = () => api(upgrades, trainee).then(data => data.state);
  const grantFragments = (hero, count) => db.query(`
    INSERT INTO player_chest_opening (player_id, request_id, kind, method, claimed_at, reward)
    SELECT $1, 'stars-' || $2::text || '-' || n, 'week', 'free', now() - interval '30 days',
      jsonb_build_object('hero', $2::text, 'fragments', 10)
    FROM generate_series(1, $3::int) n
  `, [trainee.profile.id, hero, count]);
  assert.deepEqual((await progress()).costs, [10, 30, 100]);
  assert.deepEqual((await progress()).coinCosts, coinCosts);
  assert.equal((await progress()).coins, 0);
  await upgrade(trainee, 'pilot', 1, 409);
  await grantFragments('pilot', 14);
  await grantFragments('mage', 14);
  assert.equal((await progress()).fragments.pilot, 140);
  assert.equal((await upgrade(trainee, 'pilot', 1, 409)).error, 'NOT_ENOUGH_COINS');
  assert.equal((await progress()).fragments.pilot, 140);
  await db.query('UPDATE player SET coins = 16000 WHERE id = $1', [trainee.profile.id]);
  assert.equal((await api(upgrades, trainee, { owner: trainee.profile.id, hero: 'pilot', star: 1 }, 409)).error, 'HERO_UPGRADE_PRICE_CHANGED');
  assert.equal((await api(upgrades, trainee, { owner: trainee.profile.id, hero: 'pilot', star: 1, expectedCoins: 1 }, 409)).error, 'HERO_UPGRADE_PRICE_CHANGED');
  assert.equal((await progress()).coins, 16000);
  await upgrade(trainee, 'pilot', 2, 409);
  await upgrade(trainee, 'mage', 1, 403);
  await api(upgrades, trainee, { owner: id, hero: 'pilot', star: 1 }, 409);
  await upgrade(trainee, '__proto__', 1, 400);
  const duplicate = await Promise.all([upgrade(trainee, 'pilot', 1), upgrade(trainee, 'pilot', 1)]);
  for (const receipt of duplicate) {
    assert.equal(receipt.state.stars.pilot, 1);
    assert.equal(receipt.state.fragments.pilot, 130);
    assert.equal(receipt.state.coins, 15000);
    assert.equal(receipt.profile.coins, 15000);
  }
  const second = (await upgrade(trainee, 'pilot', 2)).state;
  assert.equal(second.fragments.pilot, 100);
  assert.equal(second.coins, 10000);
  const third = (await upgrade(trainee, 'pilot', 3)).state;
  assert.equal(third.fragments.pilot, 0);
  assert.equal(third.coins, 0);
  assert.equal((await state(trainee)).fragments.pilot, 0);
  assert.equal((await api('profile', trainee)).profile.heroStars.pilot, 3);
  const online = await startRoom(trainee);
  assert.equal(online.players.find(player => !player.bot).stars, 3);
  assert.equal(online.players.find(player => player.bot).stars ?? 0, 0);
  assert.equal((await upgrade(trainee, 'pilot', 1)).state.stars.pilot, 3);
  const replayThird = (await upgrade(trainee, 'pilot', 3)).state;
  assert.equal(replayThird.fragments.mage, 140);
  assert.equal(replayThird.coins, 0);

  await db.query("UPDATE player SET coins = 16000, purchases = purchases || '{\"char:4\":1}'::jsonb WHERE id = $1", [trainee.profile.id]);
  assert.equal((await progress()).tierLimits.mage, 2);
  await upgrade(trainee, 'mage', 1);
  await upgrade(trainee, 'mage', 2);
  await upgrade(trainee, 'mage', 3, 409);
  assert.equal((await progress()).fragments.mage, 100);
  assert.equal((await progress()).coins, 10000);
  const traineeId = trainee.profile.id;
  await db.query(`UPDATE player SET purchases = purchases || '{"map:lava":1,"char:3":1,"char:5":1}'::jsonb WHERE id = $1`, [traineeId]);
  await db.query(`UPDATE player_stats SET campaign = jsonb_build_object('best', jsonb_build_object('lava', $2::int))
    WHERE player_id = $1`, [traineeId, MAP_GOAL.lava]);
  await db.query(`INSERT INTO player_chest_opening (player_id, request_id, kind, method, claimed_at, reward) VALUES
    ($1, 'robot-stock', 'week', 'free', now() - interval '30 days', '{"hero":"robot","fragments":139}'),
    ($1, 'knight-stock', 'week', 'free', now() - interval '30 days', '{"hero":"knight","fragments":39}')`, [traineeId]);
  assert.deepEqual((await state(trainee)).chests.week.fragments, [2, 2]);
  assert.deepEqual((await chestCall('open', trainee, 'week', 'split-fragments')).reward.heroFragments, { robot: 1, knight: 1 });
  assert.deepEqual((await state(trainee)).chests.day.fragments, [0, 0]);
  assert.deepEqual((await chestCall('open', trainee, 'day', 'all-fragments-owned')).reward.heroFragments, {});
  await db.query('UPDATE player SET coins = 22000 WHERE id = $1', [traineeId]);
  for (const tier of [1, 2, 3]) await upgrade(trainee, 'robot', tier);
  for (const tier of [1, 2]) await upgrade(trainee, 'knight', tier);
  await upgrade(trainee, 'knight', 3, 409);
  const newTiers = await progress();
  assert.equal(newTiers.stars.robot, 3);
  assert.equal(newTiers.stars.knight, 2);
  assert.equal(newTiers.coins, 0);
  const reset = await api('profile/reset-progress', trainee, { owner: trainee.profile.id, epoch: 0 });
  assert.deepEqual(reset.profile.heroStars, {});
  await upgrade(trainee, 'pilot', 1, 409);
  assert.equal((await progress()).fragments.pilot, 140);
  console.log('PASS star prices and combined coin and fragment debits, unavailable tiers, stale prices and concurrent retries');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close();
  await db.end();
});
