/* Run after npm --prefix server run build. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NET_LW, STAGE_MOTION_GEN, WORLD_GEN } = require('../dist/protocol');
const { RANKED_CUT_MS, RANKED_DURATION_MS } = require('../dist/ranked-rules');
const { RoomsService } = require('../dist/rooms.service');

function makeMatch(t) {
  const rooms = new RoomsService();
  t.after(() => rooms.onModuleDestroy());
  const packets = [], settlements = [];
  const startAt = 1_000_000;
  const players = [1200, 1110, 1080, 830].map((m, pid) => ({
    pid, slot: pid, name: 'Player ' + pid, kind: 0, m, st: null,
    dead: false, lastStAt: startAt, offSince: 0, bot: pid === 2,
    accountId: pid === 2 ? undefined : 'player-' + pid,
    rankedBotId: pid === 2 ? 42 : undefined,
    ws: pid === 0 ? { readyState: 1, send: packet => packets.push(JSON.parse(packet)) } : null,
  }));
  const room = {
    startAt, players, phase: 'play', round: 1, lw: NET_LW, map: 'city',
    ranked: {
      simulated: 0, dead: [], cutAt: startAt + 2 * RANKED_CUT_MS,
      endsAt: startAt + RANKED_DURATION_MS,
      async settle(humans, complete, bots) {
        settlements.push({ humans, complete, bots });
        return {};
      },
    },
  };
  return { rooms, room, packets, settlements };
}

test('the last surviving bot can climb from third to first before the deadline', async t => {
  const { rooms, room, packets, settlements } = makeMatch(t);
  const { startAt, players, ranked } = room;
  const [leader, second, bot, fourth] = players;
  rooms.rankedDeath(room, fourth, 'fall', startAt + 40_000);
  rooms.stepRanked(room, startAt + 60_000);
  rooms.rankedDeath(room, second, 'fall', startAt + 85_000);
  rooms.stepRanked(room, startAt + 90_000);
  const lastDeath = startAt + 105_000;
  rooms.rankedDeath(room, leader, 'fall', lastDeath);
  assert.deepEqual(ranked.dead, [fourth.pid, second.pid, leader.pid]);
  assert.equal(leader.eliminatedAt, lastDeath);
  assert.equal(packets.at(-1).data.nextCutAt, ranked.endsAt);

  const simulationStepMs = 20;
  const ticksAtLastDeath = (lastDeath - startAt) / simulationStepMs;
  ranked.simulated = ticksAtLastDeath - 1;
  ranked.sim = {
    step() {
      const height = 1080 + Math.floor((ranked.simulated + 1 - ticksAtLastDeath) * simulationStepMs / 50);
      return [{ pid: bot.pid, alive: true, state: [50, -height * 8, 0, 0, 1, 1, height * 8, 0] }];
    },
    takePlatformBreaks: () => [],
    takeWorldEvents: () => [],
  };

  rooms.stepRanked(room, lastDeath);
  assert.equal(room.phase, 'play');
  assert.equal(bot.m, 1080);
  assert.equal(settlements.length, 0);
  for (let time = lastDeath + simulationStepMs; time < ranked.endsAt; time += simulationStepMs) {
    rooms.stepRanked(room, time);
  }
  assert.ok(bot.m > leader.m);
  assert.equal(room.phase, 'play');
  assert.equal(settlements.length, 0);

  rooms.stepRanked(room, ranked.endsAt + 1000);
  rooms.stepRanked(room, ranked.endsAt + 2000);
  await Promise.resolve();
  assert.equal(room.phase, 'results');
  assert.equal(ranked.simulated, RANKED_DURATION_MS / simulationStepMs);
  assert.equal(settlements.length, 1);
  assert.deepEqual(settlements[0].bots, [{ id: bot.rankedBotId, place: 1 }]);
  assert.deepEqual(ranked.results.ranking.map(p => [p.pid, p.m, p.place]), [
    [bot.pid, 1380, 1], [leader.pid, 1200, 2], [second.pid, 1110, 3], [fourth.pid, 830, 4],
  ]);
  assert.equal(settlements[0].humans[0].durationMs, 105_000);
});

test('staging bots use the faster gameplay clock inside the same match deadline', t => {
  for (const [generation, ticks, lastSampleMs] of [[WORLD_GEN, 2, 40], [STAGE_MOTION_GEN, 3, 48]]) {
    const { rooms, room } = makeMatch(t);
    room.gen = generation;
    const bot = room.players[2];
    room.ranked.sim = {
      step: () => [{ pid: bot.pid, alive: true, state: [50, -800, 0, 0, 1, 1, 800, 0] }],
      takePlatformBreaks: () => [],
      takeWorldEvents: () => [],
    };
    rooms.stepRanked(room, room.startAt + 48);
    assert.equal(room.ranked.simulated, ticks);
    assert.equal(bot.lastStAt, room.startAt + lastSampleMs);
    assert.equal(room.ranked.endsAt, room.startAt + RANKED_DURATION_MS);
  }
});

test('the 1:00 and 1:30 cutoffs still eliminate the lowest active runner', t => {
  const { rooms, room, packets } = makeMatch(t);
  const { startAt, ranked } = room;
  rooms.stepRanked(room, startAt + 59_999);
  assert.deepEqual(ranked.dead, []);

  rooms.stepRanked(room, startAt + 60_012);
  assert.deepEqual(ranked.dead, [3]);
  assert.equal(room.players[3].eliminatedAt, startAt + 60_000);
  assert.equal(packets.at(-1).data.why, 'ranked_cut');
  assert.equal(packets.at(-1).data.nextCutAt, startAt + 90_000);

  rooms.stepRanked(room, startAt + 90_012);
  assert.deepEqual(ranked.dead, [3, 2]);
  assert.equal(room.players[2].eliminatedAt, startAt + 90_000);
  assert.equal(packets.at(-1).data.nextCutAt, ranked.endsAt);
  assert.equal(room.phase, 'play');
});

test('a ranked room settles early as soon as every runner is out', async t => {
  const { rooms, room, packets, settlements } = makeMatch(t);
  const finalDeath = room.startAt + 52_000;
  for (const player of room.players) rooms.rankedDeath(room, player, 'fall', finalDeath);
  rooms.stepRanked(room, finalDeath);
  await Promise.resolve();
  assert.equal(room.phase, 'results');
  assert.equal(settlements.length, 1);
  assert.ok(packets.some(packet => packet.event === 'results'));
});

test('the deadline rejects late height and elimination packets', t => {
  const { rooms, room } = makeMatch(t);
  const [player] = room.players;
  let now = room.ranked.endsAt - 20;
  t.mock.method(Date, 'now', () => now);
  rooms.state(room, player, { x: 50, y: -10_000 });
  assert.equal(player.m, 1248);
  now = room.ranked.endsAt;
  rooms.state(room, player, { x: 50, y: -10_008 });
  rooms.event(room, player, { e: 'dead', why: 'fall' });
  assert.equal(player.m, 1248);
  assert.equal(player.dead, false);
});
