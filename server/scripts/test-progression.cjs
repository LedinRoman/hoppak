'use strict';

// Use a freshly migrated, isolated PostgreSQL database named hoppak_progression_test.
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const { AppModule } = require('../dist/app.module');
const { progressionSummary } = require('../dist/profile/progression');
const { WALLET_COINS_MAX } = require('../dist/profile/limits');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/hoppak_progression_test');
const db = new Pool({ connectionString: url.href });
const botToken = '1234567:local-progression-test';
process.env.TELEGRAM_BOT_TOKEN = botToken;

let app, origin;
async function api(path, account, body, expectedStatus = body === undefined ? 200 : 201) {
  const headers = { 'content-type': 'application/json' };
  if (account?.token) headers.authorization = 'Bearer ' + account.token;
  const response = await fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers,
  });
  const data = await response.json();
  assert.equal(response.status, expectedStatus, path + ': ' + JSON.stringify({ error: data.error, message: data.message }));
  return data;
}

const guest = () => api('profile/guest', null, {});
const career = account => api('profile/progression', account).then(data => data.progression);
const league = account => api('profile/ranked', account, {}).then(data => data.ranked);
const claim = (account, level, status) => api('profile/progression/claim', account, { level, owner: account.profile.id }, status);

function telegramFixture(id) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id, first_name: 'Progression' }),
  });
  const data = Array.from(params).map(([key, value]) => key + '=' + value).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', createHmac('sha256', key).update(data).digest('hex'));
  return { initData: params.toString() };
}

async function start() {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
}

const runBody = (runId, height) => ({ runId, map: 'city', hero: 0, height, runCoins: 20, bonusCoins: 0 });
async function run(account, runId, height, boost = false) {
  await api('run/start', account, { runId, map: 'city', hero: 0 });
  if (boost) assert.equal((await api('run/start-boost', account, { runId })).startHeightM, 500);
  await db.query(`UPDATE run_start SET started_at = now() - interval '120 seconds'
    WHERE player_id = $1 AND run_id = $2`, [account.profile.id, runId]);
  const result = await api('run/finish', account, runBody(runId, height));
  assert.notEqual(result.limited, 'REJECTED', runId);
  return result;
}

async function checkLeagueBadges(account) {
  const members = [account];
  for (let i = 0; i < 4; i++) members.push(await guest());
  const ids = members.map(member => member.profile.id);
  const maps = Object.fromEntries(['jungle', 'ice', 'lava', 'aqua', 'space'].map(map => ['map:' + map, 1]));
  await db.query('UPDATE player SET purchases = purchases || $2::jsonb WHERE id = ANY($1::uuid[])', [ids, maps]);
  for (const member of members) assert.deepEqual((await league(member)).badges, ['wood']);
  await db.query('UPDATE ranked_player SET rating = 1300 WHERE player_id = $1', [ids[0]]);
  assert.equal((await league(account)).entries.find(entry => entry.me).movement, 1);
  assert.deepEqual((await career(account)).badges, ['wood']);

  await db.query('UPDATE ranked_cycle SET number = number - 1');
  assert.equal((await league(account)).tier, 'stone');
  assert.deepEqual((await career(account)).badges, ['wood', 'stone']);

  await db.query('UPDATE ranked_player SET group_no = 1, tier = 1, rating = 1300 WHERE player_id = ANY($1::uuid[])', [ids.slice(1)]);
  await db.query('UPDATE ranked_player SET rating = 1100 WHERE player_id = $1', [ids[0]]);
  await db.query('UPDATE ranked_cycle SET number = number - 1');
  const demoted = await league(account);
  assert.equal(demoted.tier, 'wood');
  assert.deepEqual(demoted.badges, ['wood', 'stone']);
}

(async () => {
  assert.equal(progressionSummary(44).level, 1);
  assert.equal(progressionSummary(45).level, 2);
  assert.equal(progressionSummary(3419).level, 19);
  assert.deepEqual(progressionSummary(7000), {
    level: 20, xp: 7000, maxLevel: 20, nextReward: null, xpInLevel: 3580, xpForNextLevel: null,
  });

  await start();
  const account = await guest();
  assert.equal(account.profile.progression, undefined);
  await api('profile/progression', account, undefined, 404);
  assert.equal((await run(account, 'before-release', 450)).xpGained, 0);
  await app.close();
  app = null;
  await db.query(`INSERT INTO game_settings (key, value, updated_by)
    VALUES ('player_progression_started', '{"enabled":true}', 'progression-test')`);
  await db.query(`DELETE FROM daily_task_catalog
    WHERE NOT (objective = 'collect_coins' AND scope = 'run' AND map_id IS NULL AND target <= 20)`);
  await start();

  await api('profile/progression', null, undefined, 401);
  let progress = await career(account);
  assert.deepEqual([progress.level, progress.xp, progress.xpForNextLevel, progress.badges], [1, 0, 45, []]);
  assert.equal(progress.rewards.length, 19);
  assert.equal((await claim(account, 2, 409)).error, 'LEVEL_LOCKED');
  assert.equal((await claim(account, 1, 400)).error, 'INVALID_LEVEL');
  const history = await api('run/finish', account, runBody('before-release', 450));
  assert.equal(history.duplicate, true);
  assert.equal(history.xpGained, 0);
  const rejected = await api('run/finish', account, runBody('missing-start', 450));
  assert.deepEqual([rejected.limited, rejected.xpGained], ['REJECTED', 0]);
  assert.equal((await run(account, 'too-short', 99)).xpGained, 0);
  await db.query(`UPDATE player SET purchases = '{"item:start-boost":1}' WHERE id = $1`, [account.profile.id]);
  assert.equal((await run(account, 'boosted', 950, true)).xpGained, 9);
  assert.equal((await run(account, 'shared', 450)).xpGained, 9);
  const finished = await run(account, 'tall', 2400);
  assert.deepEqual([finished.xpGained, finished.profile.progression.xp], [40, 58]);
  const replay = await api('run/finish', account, runBody('tall', 2400));
  assert.deepEqual([replay.duplicate, replay.xpGained, replay.profile.progression.xp], [true, 40, 58]);

  let wallet = finished.profile.coins;
  const receipts = await Promise.all([claim(account, 2), claim(account, 2)]);
  assert.equal(receipts.filter(receipt => receipt.alreadyClaimed).length, 1);
  assert.ok(receipts.every(receipt => receipt.profile.coins === wallet + 25));
  wallet += 25;
  const task = (await api('profile/daily', account)).tasks.find(row => row.progress >= row.target);
  assert.ok(task);
  const daily = () => api('profile/daily/claim', account, { id: task.id, day: task.day });
  const dailyReceipts = await Promise.all([daily(), daily()]);
  assert.deepEqual(dailyReceipts.map(receipt => receipt.xpGained).sort(), [0, 15]);
  assert.ok(dailyReceipts.every(receipt => receipt.profile.coins === wallet + task.reward_coins));
  assert.equal(dailyReceipts[0].profile.progression.xp, 73);

  let last;
  for (let i = 0; i < 5; i++) last = await run(account, 'milestone-' + i, 2400);
  const checkpoint = await claim(account, 5);
  assert.equal(checkpoint.profile.progression.level, 5);
  assert.equal(checkpoint.profile.coins, last.profile.coins + 50);
  assert.equal(checkpoint.profile.purchases['item:coolant'], 1);
  await db.query('UPDATE player SET coins = $2 WHERE id = $1', [account.profile.id, WALLET_COINS_MAX]);
  assert.equal((await claim(account, 4, 409)).error, 'WALLET_FULL');
  assert.equal((await career(account)).rewards.find(reward => reward.level === 4).status, 'available');
  await db.query('UPDATE player SET coins = $2 WHERE id = $1', [account.profile.id, checkpoint.profile.coins]);

  await checkLeagueBadges(account);
  const existing = await api('auth/telegram', account, telegramFixture(4123456));
  const guestAccount = await guest();
  assert.equal((await run(guestAccount, 'shared', 450)).xpGained, 9);
  assert.equal((await run(guestAccount, 'guest-only', 2400)).xpGained, 40);
  await claim(guestAccount, 2);
  const merged = await api('auth/telegram', guestAccount, telegramFixture(4123456));
  assert.equal(merged.login, 'merged');
  assert.equal(merged.profile.progression.xp, 313);
  assert.deepEqual((await career(merged)).badges, ['wood', 'stone']);
  assert.equal((await claim(merged, 2)).alreadyClaimed, true);
  assert.equal((await claim(merged, 5)).profile.purchases['item:coolant'], 1);
  const mergedReplay = await run(merged, 'guest-only', 2400);
  assert.equal(mergedReplay.xpGained, 0);
  assert.equal(mergedReplay.profile.progression.xp, 313);
  assert.notEqual(merged.token, existing.token);
  console.log('PASS activation, run XP, boosts, replay, concurrent claims, milestone, wallet limit, league badges and Telegram merge');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (app) await app.close();
  await db.end();
});
