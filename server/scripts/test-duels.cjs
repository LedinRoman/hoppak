const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setImmediate: settled } = require('node:timers/promises');
const { DuelQueue } = require('../dist/duel-queue.service');
const { DUEL_SEARCH_MIN_MS, DUEL_SEARCH_MAX_MS, duelBotTier } = require('../dist/duel-rules');
const { RoomsService } = require('../dist/rooms.service');
const { STAGE_MOTION_GEN } = require('../dist/protocol');

function entrant(id) {
  const packets = [];
  const ws = { readyState: 1, sess: {}, send: packet => packets.push(JSON.parse(packet)) };
  return { id, packets, ws, name: id, kind: 0, session: id };
}

function duel(t) {
  const rooms = new RoomsService();
  t.after(() => rooms.onModuleDestroy());
  const players = [entrant('first'), entrant('second')];
  players[0].heroStars = { pilot: 3 };
  const settlements = [];
  rooms.startDuel(players, STAGE_MOTION_GEN, 'match', 'city', undefined, async (results, finishedAt, replay) => {
    settlements.push({ results, finishedAt, replay });
  });
  const room = players[0].ws.sess.room;
  const seats = players.map(player => player.ws.sess.player);
  function update(seat, metres, alive) {
    rooms.state(room, seats[seat], { x: 30, y: -metres * 8 - 16, a: alive });
  }
  t.mock.method(Date, 'now', () => room.startAt + 4000);
  return { rooms, room, seats, players, settlements, update };
}

test('a fall below the remaining player settles the duel exactly once', async t => {
  const { rooms, room, seats, settlements, update } = duel(t);
  update(0, 198, true);
  rooms.snap(room);
  update(0, 200, true);
  update(1, 190, false);
  rooms.stepDuel(room);
  rooms.stepDuel(room);
  await settled();
  assert.equal(room.phase, 'results');
  assert.equal(room.duel.results.ranking[0].pid, seats[0].pid);
  assert.equal(settlements.length, 1);
  assert.deepEqual(settlements[0].results.map(row => row.score), [1, 0]);
  assert.deepEqual(settlements[0].results.map(row => [row.pid, row.height, row.opponentHeight]), [
    [seats[0].pid, 200, 190], [seats[1].pid, 190, 200],
  ]);
  const { replay } = settlements[0];
  assert.equal(replay.map, 'city');
  assert.equal(replay.seed, room.seed);
  assert.equal(replay.duration, 4000);
  assert.ok(replay.players.every(player => player.samples.length > 0));
  assert.equal(replay.players.find(player => player.pid === seats[0].pid).stars, 3);
  assert.equal(replay.players.find(player => player.pid === seats[1].pid).samples.at(-1)[6], 0);
  assert.deepEqual(replay.events.map(([, event]) => event.e), ['dead']);
});

test('a player leaving during the countdown is eliminated at the start of the replay', async t => {
  const { rooms, room, seats, players, settlements } = duel(t);
  Date.now.mock.mockImplementation(() => room.startAt - 100);
  rooms.leave(players[1].ws.sess);
  Date.now.mock.mockImplementation(() => room.startAt);
  rooms.stepDuel(room);
  await settled();
  assert.deepEqual(settlements[0].replay.events.map(([at, event]) => [at, event.pid, event.why]), [
    [0, seats[1].pid, 'left'],
  ]);
});

test('the remaining player keeps climbing when the leader falls and wins on catching up', async t => {
  const { rooms, room, seats, update } = duel(t);
  update(0, 200, false);
  update(1, 199, true);
  rooms.stepDuel(room);
  assert.equal(room.phase, 'play');
  update(1, 200, true);
  rooms.stepDuel(room);
  await settled();
  assert.equal(room.phase, 'results');
  assert.equal(room.duel.results.ranking[0].pid, seats[1].pid);
  assert.equal(room.duel.results.ranking[0].place, 1);
  assert.equal(room.duel.results.ranking[1].place, 2);
});

test('two falls finish the duel by height and equal heights are a draw', async t => {
  const { rooms, room, update, settlements } = duel(t);
  update(0, 200, false);
  update(1, 200, false);
  rooms.stepDuel(room);
  await settled();
  assert.equal(room.phase, 'results');
  assert.deepEqual(room.duel.results.ranking.map(row => row.place), [1, 1]);
  assert.deepEqual(settlements[0].results.map(row => row.score), [0.5, 0.5]);
});

test('the fallen leader wins if the other player falls before reaching their record', async t => {
  const { rooms, room, seats, update } = duel(t);
  update(0, 200, false);
  update(1, 198, true);
  rooms.stepDuel(room);
  assert.equal(room.phase, 'play');
  update(1, 199, false);
  rooms.stepDuel(room);
  await settled();
  assert.equal(room.duel.results.ranking[0].pid, seats[0].pid);
});

function queue(t) {
  const starts = [];
  const ratings = new Map();
  const rooms = { send() {}, startDuel: (...args) => starts.push(args) };
  const store = { async rating(id) { return ratings.get(id) ?? 1000; }, async finish() {} };
  const duels = new DuelQueue(rooms, store);
  t.after(() => duels.onModuleDestroy());
  return { duels, starts, ratings };
}

test('two similarly rated players get paired at a random deadline and both wait at least five seconds', async t => {
  t.mock.method(Date, 'now', () => 1_000_000);
  const { duels, starts } = queue(t);
  const players = [entrant('first'), entrant('second')];
  await duels.enter(players[0], STAGE_MOTION_GEN);
  await duels.enter(players[1], STAGE_MOTION_GEN);
  const [first, second] = [...duels.waiting.values()].sort((a, b) => a.until - b.until);
  for (const entry of [first, second]) {
    assert.ok(entry.until - entry.since >= DUEL_SEARCH_MIN_MS);
    assert.ok(entry.until - entry.since <= DUEL_SEARCH_MAX_MS);
  }
  duels.match(first, first.until - 1);
  assert.equal(starts.length, 0);
  duels.match(first, first.until);
  assert.deepEqual(starts[0][0].map(player => player.id).sort(), ['first', 'second']);
  assert.equal(starts[0][4], undefined);
  assert.equal(duels.waiting.size, 0);
});

test('a far stronger player is skipped and the fallback uses the matching bot tier', async t => {
  const { duels, starts, ratings } = queue(t);
  const weak = entrant('weak');
  const strong = entrant('strong');
  ratings.set(strong.id, 2000);
  await duels.enter(weak, STAGE_MOTION_GEN);
  await duels.enter(strong, STAGE_MOTION_GEN);
  const weakEntry = duels.waiting.get(weak.id);
  const strongEntry = duels.waiting.get(strong.id);
  duels.match(weakEntry, weakEntry.until);
  duels.match(strongEntry, strongEntry.until);
  assert.equal(starts.length, 2);
  assert.deepEqual(starts.map(args => args[0].length), [1, 1]);
  assert.deepEqual(starts.map(args => args[4].tier), [0, 5]);
  assert.deepEqual(starts.map(args => args[4].name), starts.map(args => 'hopp-' + args[2].slice(0, 4)));
  assert.deepEqual([1000, 1150, 1300, 1450, 1600, 1750].map(duelBotTier), [0, 1, 2, 3, 4, 5]);
});

test('duel players have the same public fields whether their opponent is simulated or human', t => {
  const rooms = new RoomsService();
  t.after(() => rooms.onModuleDestroy());
  const guest = entrant('first');
  rooms.startDuel([guest], STAGE_MOTION_GEN, 'match', 'city',
    { name: 'hopp-a123', kind: 0, rating: 1000, tier: 0 }, async () => {});
  for (const event of ['room', 'start']) {
    const { players } = guest.packets.find(packet => packet.event === event).data;
    const opponent = players.find(p => p.name === 'hopp-a123');
    assert.ok(opponent);
    assert.deepEqual(Object.keys(opponent), Object.keys(players[0].name === 'first' ? players[0] : players[1]));
    assert.equal(Object.hasOwn(opponent, 'bot'), false);
    assert.equal(Object.hasOwn(opponent, 'botTier'), false);
  }
});

test('a similar player who entered recently gets a chance to finish their minimum wait', async t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const { duels, starts } = queue(t);
  await duels.enter(entrant('first'), STAGE_MOTION_GEN);
  now += 2000;
  await duels.enter(entrant('second'), STAGE_MOTION_GEN);
  const [first, second] = duels.waiting.values();
  first.until = first.since + DUEL_SEARCH_MIN_MS;
  duels.match(first, first.until);
  assert.equal(starts.length, 0);
  assert.ok(first.until >= second.since + DUEL_SEARCH_MIN_MS);
  assert.ok(first.until <= first.since + DUEL_SEARCH_MAX_MS);
  duels.match(first, first.until);
  assert.deepEqual(starts[0][0].map(player => player.id), ['first', 'second']);
  assert.equal(starts[0][4], undefined);
});

test('a cancelled search cannot launch a bot match', async t => {
  const { duels, starts } = queue(t);
  const player = entrant('cancelled');
  await duels.enter(player, STAGE_MOTION_GEN);
  const entry = duels.waiting.get(player.id);
  duels.cancel(player.ws);
  duels.match(entry, entry.until);
  assert.equal(starts.length, 0);
});
