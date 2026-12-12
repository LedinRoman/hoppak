/* Run against an isolated, migrated PostgreSQL database with DATABASE_URL set. */
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { Pool } = require('pg');
const WebSocket = require('ws');
const { AppModule } = require('../dist/app.module');
const { RoomsService } = require('../dist/rooms.service');
const { RankedService } = require('../dist/profile/ranked.service');
const { MAP_GOAL } = require('../dist/profile/limits');
const { rankedBotRoster, rankedBotCount } = require('../dist/ranked-bots');
const { RANKED_BOARD_PLACES, RANKED_CUT_MS, RANKED_GROUP_CAP, RANKED_MINIMUMS, RANKED_POINT_STEP, RANKED_RULES,
  RANKED_START_DELAY_MS, RANKED_THRESHOLDS, rankedMovement, rankedPoints } = require('../dist/ranked-rules');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const sockets = [];
let app, origin;

async function post(path, account, body = {}, status = 201) {
  const headers = { 'content-type': 'application/json' };
  if (account) headers.authorization = 'Bearer ' + account.token;
  const response = await fetch(origin + '/api/' + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await response.json();
  assert.equal(response.status, status, path + ': ' + JSON.stringify({ error: data.error, message: data.message }));
  return data;
}
const status = account => post('profile/ranked', account).then(r => r.ranked);
const unlocked = Object.fromEntries(['jungle', 'ice', 'lava', 'aqua', 'space'].map(map => ['map:' + map, 1]));
const leagueMaps = { 'map:jungle': 1, 'map:ice': 1 };
const leagueCampaign = { city: MAP_GOAL.city, jungle: MAP_GOAL.jungle, ice: MAP_GOAL.ice };
const botPlaces = (match, playerPlace) => [1, 2, 3, 4].filter(place => place !== playerPlace)
  .map((place, i) => ({ id: match.bots[i].id, place }));

async function player(open = true) {
  const guest = await post('profile/guest');
  const account = { id: guest.profile.id, token: guest.token };
  if (open) await glacierRecord(account, MAP_GOAL.ice, unlocked);
  return account;
}

async function glacierRecord(account, meters = MAP_GOAL.ice, purchases = leagueMaps) {
  await pool.query('UPDATE player SET purchases = $2 WHERE id = $1', [account.id, purchases]);
  return pool.query(`INSERT INTO player_stats (player_id, campaign) VALUES ($1, $2)
    ON CONFLICT (player_id) DO UPDATE SET campaign = EXCLUDED.campaign`,
  [account.id, { best: { ...leagueCampaign, ice: meters } }]);
}

function socket(account) {
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws');
  sockets.push(ws);
  const messages = [];
  ws.on('message', raw => messages.push(JSON.parse(raw.toString())));
  const send = (event, data = {}) => ws.send(JSON.stringify({ event, data }));
  return {
    join: (kind = 0) => send('ranked_join', { pt: account.token, g: '1.0.4', kind }),
    send, close: () => ws.close(),
    async wait(event, predicate = () => true, timeout = 5000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline && ws.readyState !== WebSocket.CLOSED) {
        const index = messages.findIndex(item => item.event === event && predicate(item.data));
        if (index >= 0) return messages.splice(index, 1)[0].data;
        await delay(20);
      }
      throw new Error('Timed out waiting for ' + event);
    },
  };
}

(async () => {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  const rooms = app.get(RoomsService), ranks = app.get(RankedService);
  const points = [25, 10, -10, -25];
  assert.deepEqual([1, 2, 3, 4].map(rankedPoints), points);
  assert.deepEqual(RANKED_MINIMUMS, [1000, 1500, 2000, 2500, 3500, 5000]);
  assert.deepEqual(RANKED_RULES.tiers.map(({ promotionPlaces, demotionPlaces }) => [promotionPlaces, demotionPlaces]),
    [[30, 0], [25, 25], [20, 30], [15, 35], [10, 40], [0, 50]]);
  const seed = 1042;
  for (const [tier, { promotionPlaces, demotionPlaces }] of RANKED_RULES.tiers.entries()) {
    const next = RANKED_MINIMUMS[tier + 1];
    if (promotionPlaces) {
      assert.equal(rankedMovement(tier, promotionPlaces - 1, next), tier + 1);
      assert.equal(rankedMovement(tier, promotionPlaces - 1, next - RANKED_POINT_STEP), tier);
      assert.equal(rankedMovement(tier, promotionPlaces, next), tier);
    }
    const safe = RANKED_GROUP_CAP - demotionPlaces;
    assert.equal(rankedMovement(tier, safe - 1, RANKED_MINIMUMS[tier]), tier);
    if (demotionPlaces) assert.equal(rankedMovement(tier, safe, RANKED_MINIMUMS[tier]), tier - 1);
    const roster = rankedBotRoster(seed, tier, 1);
    const names = roster.map(bot => bot.name.toUpperCase());
    assert.equal(new Set(names).size, RANKED_GROUP_CAP);
    assert.ok(names.some(name => /^[А-ЯЁ]+$/.test(name)) && names.some(name => /^[A-Z]+$/.test(name)));
    assert.ok(names.filter(name => /[0-9]/.test(name)).length < 20);
    assert.deepEqual(roster, rankedBotRoster(seed, tier, 1));
    assert.notDeepEqual(roster, rankedBotRoster(seed, tier, 2));
    assert.ok(roster.every(bot => bot.rating % RANKED_POINT_STEP === 0 && RoomsService.cleanName(bot.name, bot.kind) === bot.name));
  }
  assert.deepEqual([0, 1, 30, 99, 100, 101].map(rankedBotCount), [100, 99, 70, 1, 0, 0]);
  await pool.query(`INSERT INTO game_settings (key, value, updated_by) VALUES ('ranked_stage_bots', $1, 'test')
    ON CONFLICT (key) DO UPDATE SET value = excluded.value`, [{ seed }]);

  const locked = await player(false);
  await glacierRecord(locked, MAP_GOAL.ice - 1);
  const denied = await post('profile/ranked', locked, {}, 403);
  assert.equal(denied.error, 'RANKED_CAMPAIGN');
  const reference = await fetch(origin + '/api/profile/ranked/minimums');
  assert.equal(reference.status, 200);
  const leagueReference = await reference.json();
  assert.deepEqual(leagueReference.minimums, RANKED_THRESHOLDS);
  assert.deepEqual(leagueReference.rules, RANKED_RULES);
  const players = await Promise.all([player(false), player(), player(), player()]);
  await glacierRecord(players[0], MAP_GOAL.ice - 1);
  const firstClear = await post('profile/campaign', players[0], { mapBest: leagueCampaign });
  assert.equal(firstClear.profile.campaign.best.ice, MAP_GOAL.ice);
  const initial = await Promise.all(players.map(status));
  for (const record of initial) {
    assert.deepEqual([record.tier, record.group, record.rating, record.tickets], ['wood', 1, 1000, 10]);
    assert.deepEqual(Object.values(record.minimums), RANKED_MINIMUMS);
    assert.deepEqual(record.rules, RANKED_RULES);
    assert.equal(record.activeMatch, false);
  }
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM ranked_bot WHERE tier = 0 AND group_no = 1')).rows[0].count, 96);
  const avatar = (account, value, expected = 201) =>
    post('profile/avatar', account, { owner: account.id, avatar: value }, expected);
  assert.equal((await avatar(players[0], 'league:wood')).profile.avatar, 'league:wood');
  assert.equal((await avatar(players[0], 'league:diamond', 403)).error, 'AVATAR_NOT_EARNED');
  assert.equal((await avatar(players[0], 'profile')).profile.avatar, 'profile');
  const populated = await status(players[0]);
  assert.deepEqual(populated.entries.slice(0, RANKED_BOARD_PLACES).map(entry => entry.place), [1, 2, 3, 4, 5]);
  assert.equal(populated.entries.length, RANKED_BOARD_PLACES + 1);
  assert.ok(populated.entries.slice(0, RANKED_BOARD_PLACES).every(entry => entry.bot));
  assert.ok(populated.entries.some(entry => entry.bot && entry.movement === 1));
  assert.ok(populated.entries.every(entry => entry.rating % RANKED_POINT_STEP === 0));
  assert.ok(populated.entries[RANKED_BOARD_PLACES].me && populated.entries[RANKED_BOARD_PLACES].place > RANKED_BOARD_PLACES);
  assert.deepEqual(populated.demotions, []);
  assert.deepEqual(populated.promotion, { tier: 'stone', places: 30 });
  assert.deepEqual(populated.bottom.map(entry => entry.place), [96, 97, 98, 99, 100]);
  assert.deepEqual((await status(players[0])).entries, populated.entries);

  const clients = players.map(socket);
  await Promise.all(clients.map(client => client.wait('hello')));
  clients.forEach(client => client.join());
  const views = await Promise.all(clients.map(client => client.wait('room')));
  for (const client of clients) await client.wait('ranked_queue', state => state.seats === 4);
  const starts = await Promise.all(clients.map(client => client.wait('start')));
  const start = starts[0].at;
  assert.ok(starts.every(s => s.at === start));
  assert.ok(starts.every(s => ['city', 'jungle', 'ice'].includes(s.map)), 'a player without later maps restricts the map for all four players');
  assert.ok(start - Date.now() > RANKED_START_DELAY_MS - 1000, 'the start packet schedules a countdown');
  assert.ok(starts.every(s => s.players.length === 4 && s.players.every(p => !p.bot) && s.ranked.endsAt - s.at === 120000));
  assert.ok(starts.every(s => s.ranked.nextCutAt - s.at === 2 * RANKED_CUT_MS));
  assert.deepEqual(new Set(views.map(view => view.code)).size, 1);
  assert.equal((await status(players[0])).tickets, 9);
  const stranger = socket(locked);
  await stranger.wait('hello');
  stranger.send('join', { code: views[0].code, g: '1.0.4' });
  assert.equal((await stranger.wait('err')).code, 'NOT_FOUND');
  const room = rooms.rooms.get(views[0].code);
  clients[0].send('st', { x: 40, y: -100, a: 1 });
  clients[0].send('ev', { e: 'brk', k: 'break', id: 10 });
  clients[0].send('ev', { e: 'dead', why: 'fall' });
  await delay(200);
  assert.ok(room.players.every(p => p.st === null && !p.dead));
  assert.equal(room.broken.size, 0);
  await delay(Math.max(0, start - Date.now() + 100));
  // Height for ranking comes from positions. The client-supplied record is ignored.
  const yByPlayer = [-400, -360, -320, -480];
  clients.forEach((client, i) => client.send('st', { x: 50 + i, y: yByPlayer[i], a: 1, m: i * 999999 }));
  await clients[0].wait('snap', s => s.s.length === 4);
  rooms.stepRanked(room, start + RANKED_CUT_MS);
  assert.deepEqual(room.ranked.dead, []);
  clients[3].send('ev', { e: 'dead', why: 'fall', m: 999999 });
  clients[3].send('leave', {});
  const fall = await clients[0].wait('ev', e => e.pid === views[3].you && e.e === 'dead');
  assert.equal(fall.why, 'fall');
  assert.equal(fall.nextCutAt, start + 3 * RANKED_CUT_MS);
  const leftMatch = await status(players[3]);
  assert.equal(leftMatch.rating, 1000, 'leaving the round keeps rating pending until the results');
  assert.equal(leftMatch.activeMatch, true, 'leaving keeps the ranked match active until settlement');
  assert.equal(room.phase, 'play');
  const firstCut = start + 2 * RANKED_CUT_MS;
  rooms.stepRanked(room, firstCut);
  assert.deepEqual(room.ranked.dead, [views[3].you]);
  assert.equal(room.ranked.cutAt, firstCut + RANKED_CUT_MS);
  rooms.stepRanked(room, firstCut + RANKED_CUT_MS);
  const cut = await clients[0].wait('ev', e => e.pid === views[2].you && e.e === 'dead');
  assert.equal(cut.why, 'ranked_cut');
  assert.equal(cut.nextCutAt, starts[0].ranked.endsAt);
  rooms.stepRanked(room, start + 4 * RANKED_CUT_MS);
  const result = await clients[0].wait('results');
  const order = [3, 0, 1, 2];
  assert.deepEqual(result.ranking.map(row => [row.pid, row.points]), order.map((player, i) => [views[player].you, points[i]]));
  assert.deepEqual(result.ranking.map(row => row.m), order.map(player => Math.floor((-yByPlayer[player] - 16) / 8)));
  await ranks.finish(room.ranked.id, order.map((player, i) => ({ id: players[player].id, place: i + 1 })));
  const settled = await Promise.all(players.map(status));
  assert.deepEqual(settled.map(row => row.rating), [1010, 990, 975, 1025]);
  assert.ok(settled.every(row => !row.activeMatch));
  await pool.query('UPDATE ranked_player SET rating = 0 WHERE player_id = $1', [players[3].id]);
  const loss = await ranks.reserve([players[3].id], 0);
  await ranks.finish(loss.id, [{ id: players[3].id, place: 4 }], true, botPlaces(loss, 4));
  assert.equal((await status(players[3])).rating, -25);
  await assert.rejects(pool.query('UPDATE ranked_player SET rating = 1143 WHERE player_id = $1', [players[0].id]),
    error => error.constraint === 'ranked_player_rating_step_check');
  await assert.rejects(pool.query('UPDATE ranked_match_player SET points = -2 WHERE match_id = $1 AND player_id = $2',
    [loss.id, players[3].id]), error => error.constraint === 'ranked_match_player_points_step_check');
  clients.forEach(client => client.close());
  stranger.close();
  console.log('PASS ranked room, falls consume their scheduled cut, height cuts, and idempotent rating');

  const [a, b] = await Promise.all([player(), player()]);
  await pool.query('UPDATE player SET purchases = $2 WHERE id = $1', [b.id, leagueMaps]);
  const pair = [socket(a), socket(b)];
  await Promise.all(pair.map(client => client.wait('hello')));
  pair[0].join();
  await pair[0].wait('ranked_queue', state => state.waiting);
  pair[0].send('ranked_cancel');
  await pair[0].wait('ranked_queue', state => !state.waiting);
  assert.equal((await status(a)).tickets, 10);
  const began = Date.now();
  pair.forEach(client => client.join());
  await Promise.all(pair.map(client => client.wait('ranked_queue', state => state.waiting)));
  const mixed = await Promise.all(pair.map(client => client.wait('room', () => true, 16500)));
  const waited = Date.now() - began;
  assert.ok(waited >= 7900 && waited < 10000, 'match search ' + waited + ' ms');
  for (const client of pair) await client.wait('ranked_queue', state => state.seats === 4);
  assert.ok(mixed.every(view => view.players.length === 4 && view.players.filter(p => p.bot).length === 2));
  const roster = rankedBotRoster(seed, 0, 1).slice(0, rankedBotCount(6));
  assert.ok(mixed[0].players.filter(p => p.bot).every(p => roster.some(bot => bot.name === p.name && bot.kind === p.kind)));
  const mixStart = await pair[0].wait('start');
  assert.ok(['city', 'jungle', 'ice'].includes(mixStart.map), 'bots do not expand the maps shared by the humans');
  const active = rooms.rooms.get(mixed[0].code);
  assert.ok(mixStart.at > Date.now());
  rooms.stepRanked(active, mixStart.at - 20);
  assert.equal(active.ranked.simulated, 0);
  const snap = await pair[0].wait('snap', packet => packet.s.some(row => mixed[0].players.some(p => p.pid === row[0] && p.bot) && row[7] > 30));
  assert.ok(snap.s.length);
  const botSeats = active.players.filter(p => p.rankedBotId != null);
  const botIds = botSeats.map(p => p.rankedBotId);
  const botScores = () => pool.query('SELECT id, rating FROM ranked_bot WHERE id = ANY($1::int[]) ORDER BY id', [botIds]).then(r => r.rows);
  const scoresBefore = await botScores();
  active.ranked.sim = undefined;
  for (const p of active.players) p.m = p.accountId ? 540 : 413 + p.pid;
  rooms.stepRanked(active, active.ranked.endsAt);
  const mixedResult = await pair[0].wait('results');
  assert.deepEqual(mixedResult.ranking.map(row => row.place), [1, 1, 3, 4], 'equal metres share a place');
  assert.deepEqual(mixedResult.ranking.slice(0, 2).map(row => row.points), [25, 25]);
  const howBotsFinished = botSeats.map(p => ({ id: p.rankedBotId, place: mixedResult.ranking.find(row => row.pid === p.pid).place }));
  const scoresAfter = await botScores();
  assert.deepEqual(scoresAfter, scoresBefore.map(bot => ({ ...bot, rating: bot.rating + rankedPoints(howBotsFinished.find(row => row.id === bot.id).place) })));
  const howHumansFinished = active.players.filter(p => p.accountId).map(p => ({ id: p.accountId, place: mixedResult.ranking.find(row => row.pid === p.pid).place }));
  await ranks.finish(active.ranked.id, howHumansFinished, true, howBotsFinished);
  assert.deepEqual(await botScores(), scoresAfter);
  pair.forEach(client => client.close());
  assert.equal((await status(a)).tickets, 9);
  await pool.query('UPDATE ranked_player SET tickets_used = 10 WHERE player_id = $1', [a.id]);
  await assert.rejects(ranks.queueMember(a.id, 0), error => error.getResponse().error === 'RANKED_NO_TICKETS');
  await pool.query("UPDATE ranked_player SET ticket_day = (now() AT TIME ZONE 'UTC')::date - 1 WHERE player_id = $1", [a.id]);
  assert.equal((await status(a)).tickets, 10);
  console.log('PASS timed bot fill in ' + waited + ' ms, server-controlled bots, cancellations, daily limit and reset');

  const imported = await player(false);
  await glacierRecord(imported);
  await ranks.maintain();
  assert.equal((await pool.query('SELECT group_no FROM ranked_player WHERE player_id = $1', [imported.id])).rows[0].group_no, 1);
  const addMembers = count => pool.query(`WITH generated AS (
    INSERT INTO player(id) SELECT gen_random_uuid()
    FROM generate_series(1, $1 - (SELECT count(*)::int FROM ranked_player WHERE tier = 0 AND group_no = 1))
    RETURNING id
  ) INSERT INTO ranked_player(player_id, group_no, ticket_day, rating) SELECT id, 1, current_date, 900 FROM generated`, [count]);
  await addMembers(RANKED_GROUP_CAP - 1);
  assert.equal((await status(a)).entries.filter(entry => entry.bot).length, 1);
  const campaignFinisher = await player(false);
  await glacierRecord(campaignFinisher, MAP_GOAL.ice - 1);
  const glacierRun = { runId: 'ranked-first-glacier', map: 'ice', hero: 0 };
  await post('run/start', campaignFinisher, glacierRun);
  await pool.query("UPDATE run_start SET started_at = now() - interval '90 seconds' WHERE player_id = $1 AND run_id = $2",
    [campaignFinisher.id, glacierRun.runId]);
  const cleared = await post('run/finish', campaignFinisher, { ...glacierRun, height: MAP_GOAL.ice, runCoins: 0 });
  assert.equal(cleared.profile.campaign.best.ice, MAP_GOAL.ice);
  const assigned = await pool.query('SELECT group_no, rating FROM ranked_player WHERE player_id = $1', [campaignFinisher.id]);
  assert.deepEqual(assigned.rows, [{ group_no: 1, rating: 1000 }]);
  assert.ok((await status(a)).entries.every(entry => !entry.bot));
  await addMembers(RANKED_GROUP_CAP);
  const fullGroupReservation = await ranks.reserve([a.id], 0);
  const reserveRoster = rankedBotRoster(seed, 0, 2);
  assert.equal(fullGroupReservation.bots.length, 3);
  assert.ok(fullGroupReservation.bots.every(bot => reserveRoster.some(candidate => candidate.name === bot.name)));
  await ranks.cancel(fullGroupReservation.id);
  const next = await status(await player());
  assert.equal(next.group, 2);
  await pool.query(`WITH inactive AS (
    SELECT player_id FROM ranked_player WHERE tier = 0 AND group_no = 1 AND rating = 900 ORDER BY player_id LIMIT 1
  ), aged AS (
    UPDATE ranked_player SET joined_at = now() - interval '20 days'
    WHERE player_id IN (SELECT player_id FROM inactive) RETURNING player_id
  ) INSERT INTO player_presence (player_id, last_seen_at) SELECT player_id, now() - interval '16 days' FROM aged`);
  await ranks.maintain();
  assert.deepEqual((await pool.query('SELECT count(*)::int AS count FROM ranked_bot WHERE tier = 0 AND group_no = 1')).rows, [{ count: 1 }]);
  const botGroups = (await pool.query(`SELECT tier, count(*)::int AS bots, max(rating) AS highest, min(rating) AS lowest
    FROM ranked_bot GROUP BY tier ORDER BY tier`)).rows;
  assert.equal(botGroups.length, RANKED_MINIMUMS.length);
  for (const group of botGroups) {
    const minimum = RANKED_MINIMUMS[group.tier];
    const next = RANKED_MINIMUMS[group.tier + 1];
    if (next !== undefined) assert.ok(group.highest >= next);
    if (group.tier > 0) assert.ok(group.bots >= 2 && group.lowest < minimum);
  }
  const promotable = await Promise.all(Array.from({ length: 5 }, () => player()));
  await Promise.all(promotable.map(status));
  for (let i = 0; i < promotable.length; i++) {
    await pool.query('UPDATE ranked_player SET group_no = 100, rating = $2 WHERE player_id = $1',
      [promotable[i].id, 1490 - i * RANKED_POINT_STEP]);
  }
  await pool.query('UPDATE ranked_cycle SET number = number - 1');
  assert.equal((await status(promotable[0])).tier, 'wood');
  await pool.query('UPDATE ranked_player SET rating = 1500 WHERE player_id = $1', [promotable[0].id]);
  const promotion = (await status(promotable[0])).entries.find(entry => entry.me);
  assert.deepEqual([promotion.matches, promotion.movement], [0, 1]);
  const [promotedBot] = (await pool.query(`UPDATE ranked_bot SET rating = 1505 WHERE id =
    (SELECT id FROM ranked_bot WHERE tier = 0 AND group_no = 100 ORDER BY id LIMIT 1) RETURNING id, name`)).rows;
  await pool.query('UPDATE ranked_cycle SET number = number - 1');
  assert.equal((await status(promotable[0])).tier, 'stone');
  assert.deepEqual((await pool.query('SELECT id, name, tier, rating FROM ranked_bot WHERE id = $1', [promotedBot.id])).rows,
    [{ ...promotedBot, tier: 1, rating: 1505 }]);
  console.log('PASS top 5 and own place, live bot replacement, 100-player capacity, and cycle promotion');

  const viewer = await player();
  await pool.query(`WITH rivals AS (
    INSERT INTO player (id) SELECT gen_random_uuid() FROM generate_series(1,30) RETURNING id
  ), ordered AS (
    SELECT id, row_number() OVER (ORDER BY id)::int AS position FROM rivals
  ), standings AS (
    SELECT id, 2025 - position * 5 AS rating, CASE WHEN position = 1 THEN 2 ELSE 3 END AS matches FROM ordered
    UNION ALL SELECT $1::uuid, 1000, 0
  ) INSERT INTO ranked_player (player_id, tier, group_no, rating, ticket_day, cycle_matches, cycle_places)
    SELECT id, 1, 120, rating, current_date, matches, matches * 2 FROM standings
    ON CONFLICT (player_id) DO UPDATE SET tier = 1, group_no = 120, rating = excluded.rating,
      cycle_matches = excluded.cycle_matches, cycle_places = excluded.cycle_places`, [viewer.id]);
  const forecast = await status(viewer);
  assert.deepEqual(forecast.entries.slice(0, RANKED_BOARD_PLACES).map(entry => [entry.rating, entry.movement]),
    [[2020, 1], [2015, 1], [2010, 1], [2005, 1], [2000, 1]]);
  const promotedForecast = forecast.entries.find(entry => entry.bot && entry.movement === 1);
  assert.ok(promotedForecast && promotedForecast.rating >= RANKED_MINIMUMS[2]);
  assert.equal(forecast.demotions.length, RANKED_BOARD_PLACES);
  assert.ok(forecast.demotions.every(entry => entry.movement === -1));
  assert.ok(forecast.demotions.some(entry => entry.bot));
  assert.deepEqual(forecast.demotions.map(entry => entry.place), [96, 97, 98, 99, 100]);
  assert.deepEqual(forecast.bottom, forecast.demotions);
  assert.ok(forecast.demotions.at(-1).me && forecast.entries.at(-1).me);
  assert.deepEqual(forecast.badges, ['wood', 'stone']);
  assert.equal((await avatar(viewer, 'league:stone')).profile.avatar, 'league:stone');
  await pool.query('UPDATE ranked_player SET cycle_matches = 0, cycle_places = 0 WHERE tier = 1 AND group_no = 120');
  const inactive = await status(viewer);
  assert.deepEqual(inactive.demotions.map(({ matches, ...entry }) => entry), forecast.demotions.map(({ matches, ...entry }) => entry));
  const [demotedBot] = (await pool.query(`SELECT id, name, rating FROM ranked_bot WHERE tier = 1 AND group_no = 120
    ORDER BY rating, id DESC LIMIT 1`)).rows;
  const [risingBot] = (await pool.query('SELECT id FROM ranked_bot WHERE tier = 1 AND group_no = 120 AND name = $1',
    [promotedForecast.name])).rows;
  await pool.query('UPDATE ranked_cycle SET number = number - 1');
  const afterDemotion = await status(viewer);
  assert.equal(afterDemotion.tier, 'wood');
  assert.deepEqual(afterDemotion.badges, ['wood', 'stone']);
  assert.equal((await avatar(viewer, 'league:stone')).profile.avatar, 'league:stone');
  assert.equal((await pool.query('SELECT tier FROM ranked_player WHERE rating = 2020')).rows[0].tier, 2);
  assert.deepEqual((await pool.query('SELECT id, name, tier, rating FROM ranked_bot WHERE id = $1', [demotedBot.id])).rows,
    [{ ...demotedBot, tier: 0 }]);
  assert.equal((await pool.query('SELECT tier FROM ranked_bot WHERE id = $1', [risingBot.id])).rows[0].tier, 2);
  console.log('PASS last five visible demotions and matching cycle movement even with zero matches');

  const [oldAccount, activeAccount] = await Promise.all([player(), player()]);
  await Promise.all([status(oldAccount), status(activeAccount)]);
  await pool.query('UPDATE ranked_player SET rating = 1120, tickets_used = 3 WHERE player_id = $1', [oldAccount.id]);
  await pool.query('UPDATE ranked_player SET tickets_used = 2 WHERE player_id = $1', [activeAccount.id]);
  await pool.query('UPDATE player SET merged_into = $2 WHERE id = $1', [oldAccount.id, activeAccount.id]);
  const merged = await status(activeAccount);
  assert.deepEqual([merged.rating, merged.tickets], [1120, 5]);
  console.log('PASS merged accounts retain rating and cannot duplicate today’s tickets');

  for (const [tier, account] of [[4, players[0]], [5, players[1]]]) {
    const rating = RANKED_MINIMUMS[tier];
    await pool.query('UPDATE ranked_player SET tier = $2, rating = $3 WHERE player_id = $1', [account.id, tier, rating]);
    const match = await ranks.reserve([account.id], tier);
    assert.deepEqual(await ranks.finish(match.id, [{ id: account.id, place: 2 }], true, botPlaces(match, 2)), { [account.id]: 10 });
    assert.equal((await status(account)).rating, rating + 10);
  }
  console.log('PASS the same match rewards in Wood, Gold and Diamond');

  const [absent, returnedBeforeMaintenance, stillActive] = await Promise.all([player(), player(), player()]);
  await Promise.all([absent, returnedBeforeMaintenance, stillActive].map(status));
  await pool.query(`UPDATE ranked_player SET tier = 3, group_no = 999, rating = 1710,
    joined_at = now() - interval '21 days' WHERE player_id = ANY($1::uuid[])`,
  [[absent.id, returnedBeforeMaintenance.id, stillActive.id]]);
  await status(stillActive);
  const silverBots = () => pool.query('SELECT count(*)::int AS n FROM ranked_bot WHERE tier = 3 AND group_no = 999').then(r => r.rows[0].n);
  const botsBefore = await silverBots();
  for (const [account, days] of [[absent, 16], [returnedBeforeMaintenance, 16], [stillActive, 14]]) {
    await pool.query(`INSERT INTO player_presence (player_id, last_seen_at) VALUES ($1, now() - $2 * interval '24 hours')
      ON CONFLICT (player_id) DO UPDATE SET last_seen_at = excluded.last_seen_at`, [account.id, days]);
  }
  await pool.query('UPDATE player_presence SET last_seen_at = now() WHERE player_id = $1', [returnedBeforeMaintenance.id]);
  const returned = await status(returnedBeforeMaintenance);
  assert.deepEqual([returned.tier, returned.rating], ['wood', 1000]);
  await ranks.maintain();
  assert.equal((await pool.query('SELECT tier FROM ranked_player WHERE player_id = $1', [absent.id])).rowCount, 0);
  assert.ok((await silverBots()) === botsBefore + 2);
  assert.equal((await status(stillActive)).tier, 'silver');
  await pool.query('UPDATE player_presence SET last_seen_at = now() WHERE player_id = $1', [absent.id]);
  const rejoined = await status(absent);
  assert.deepEqual([rejoined.tier, rejoined.rating, rejoined.tickets], ['wood', 1000, 10]);
  console.log('PASS activity cutoff, bot backfill, and Wood restart even when presence updates first');

  const [firstRunner, lastRunner, waitingRunner] = await Promise.all([player(), player(), player()]);
  await Promise.all([firstRunner, lastRunner, waitingRunner].map(status));
  await pool.query('UPDATE ranked_player SET group_no = 499, rating = 1480 WHERE player_id = $1', [lastRunner.id]);
  const firstMatch = await ranks.reserve([firstRunner.id], 0);
  const lastMatch = await ranks.reserve([lastRunner.id], 0);
  const [oldCycle] = (await pool.query('UPDATE ranked_cycle SET number = number - 1 RETURNING number')).rows;
  const pending = await status(lastRunner);
  assert.deepEqual([pending.cycleUpdating, pending.tier, pending.rating], [true, 'wood', 1480]);
  const rollover = error => error.getResponse().error === 'RANKED_ROLLOVER';
  await assert.rejects(ranks.reserve([waitingRunner.id], 0), rollover);
  assert.equal((await status(waitingRunner)).tickets, 10);
  const waitingClient = socket(waitingRunner);
  await waitingClient.wait('hello');
  waitingClient.join();
  assert.equal((await waitingClient.wait('err')).code, 'RANKED_ROLLOVER');

  await ranks.finish(firstMatch.id, [{ id: firstRunner.id, place: 4 }], true, botPlaces(firstMatch, 4));
  assert.equal((await status(waitingRunner)).cycleUpdating, true);
  assert.equal((await pool.query('SELECT number FROM ranked_cycle')).rows[0].number, oldCycle.number);
  await ranks.finish(lastMatch.id, [{ id: lastRunner.id, place: 1 }], true, botPlaces(lastMatch, 1));
  assert.equal((await pool.query('SELECT number FROM ranked_cycle')).rows[0].number, oldCycle.number + 1);
  const updated = await status(lastRunner);
  assert.deepEqual([updated.cycleUpdating, updated.tier, updated.rating], [false, 'stone', 1505]);
  assert.equal((await pool.query('SELECT cycle_matches FROM ranked_player WHERE player_id = $1', [lastRunner.id])).rows[0].cycle_matches, 0);
  await assert.rejects(ranks.reserve([waitingRunner.id], 0, oldCycle.number), rollover);
  waitingClient.join();
  await waitingClient.wait('ranked_queue', state => state.waiting);
  waitingClient.send('ranked_cancel');
  await waitingClient.wait('ranked_queue', state => !state.waiting);
  waitingClient.close();
  console.log('PASS cycle locks new games, waits for both active matches, includes the last win and reopens matchmaking');
  const boundaryPlayer = await player();
  await status(boundaryPlayer);
  await pool.query(`WITH rivals AS (
    INSERT INTO player (id) SELECT gen_random_uuid() FROM generate_series(1,29) RETURNING id
  ) INSERT INTO ranked_player (player_id, tier, group_no, rating, ticket_day)
    SELECT id, 0, 501, 1510, current_date FROM rivals`);
  await pool.query('UPDATE ranked_player SET group_no = 501, rating = 1500 WHERE player_id = $1', [boundaryPlayer.id]);
  const boundary = (await status(boundaryPlayer)).entries.find(entry => entry.me);
  assert.deepEqual([boundary.place, boundary.movement], [30, 1], 'bot backfill keeps the last earned promotion place');
  await ranks.maintain();
  const wrongSize = await pool.query(`SELECT tier, group_no FROM (
    SELECT r.tier, r.group_no FROM ranked_player r JOIN player p ON p.id = r.player_id WHERE p.merged_into IS NULL
    UNION ALL SELECT tier, group_no FROM ranked_bot
  ) entrants GROUP BY tier, group_no HAVING count(*) <> 100`);
  assert.deepEqual(wrongSize.rows, []);
  console.log('PASS all groups have 100 participants and preserve the last earned promotion place');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  for (const ws of sockets) ws.terminate();
  if (app) await app.close();
  await pool.end();
});
