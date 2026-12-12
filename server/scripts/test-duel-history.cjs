const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { gunzipSync } = require('node:zlib');
const { DuelService } = require('../dist/profile/duel.service');
const { Player } = require('../dist/profile/player.entity');
const { ProfileService } = require('../dist/profile/profile.service');

test('duel history and avatar eligibility use saved results, including merged profiles', { skip: !process.env.DATABASE_URL }, async t => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/hoppak_duel_history_test');
  const db = require('../dist/db/data-source').default;
  await db.initialize();
  const [own, other, old] = Array.from({ length: 3 }, () => randomUUID());
  const recorded = randomUUID();
  t.after(async () => {
    try {
      await db.query('DELETE FROM duel_replay WHERE match_id = $1', [recorded]);
      await db.query('DELETE FROM player WHERE id = ANY($1::uuid[])', [[own, other, old]]);
    }
    finally { await db.destroy(); }
  });
  await db.query('INSERT INTO player (id) SELECT id FROM unnest($1::uuid[]) AS id', [[own, other, old]]);
  await db.query('UPDATE player SET merged_into = $1 WHERE id = $2', [own, old]);
  const duel = randomUUID(), botDuel = randomUUID(), unrelated = randomUUID();
  const newest = new Date(Date.now() - 1000), earlier = new Date(Date.now() - 86_400_000);
  await db.query(`INSERT INTO duel_result (match_id, player_id, outcome, finished_at)
    VALUES ($1, $4, 1, $6), ($1, $5, -1, $6), ($2, $7, 0, $8), ($3, $5, 1, $6)`,
  [duel, botDuel, unrelated, own, other, newest, old, earlier]);

  const status = await new DuelService(db).status(own);
  assert.deepEqual(status.history, [
    { id: duel, outcome: 'win', opponent: 'hopp-' + other.slice(0, 4), finishedAt: newest.getTime(),
      height: null, opponentHeight: null, replayPid: null },
    { id: botDuel, outcome: 'draw', opponent: 'hopp-' + botDuel.slice(0, 4), finishedAt: earlier.getTime(),
      height: null, opponentHeight: null, replayPid: null },
  ]);
  assert.equal(status.historyCursor, null);
  assert.deepEqual(status.totals, { duels: 2, wins: 1 });
  assert.deepEqual(status.avatarRewards.map(({ goal }) => goal), [1, 10, 50, 100, 250, 500, 1000]);
  assert.deepEqual(status.avatarRewards.filter(({ earned }) => earned).map(({ id }) => id), ['duel:1']);
  assert.deepEqual(status.milestones.map(item => item.goal), [5, 10, 20]);
  assert.equal(Object.hasOwn(status, 'rating'), false);

  const profiles = new ProfileService(db.getRepository(Player));
  const player = await db.getRepository(Player).findOneByOrFail({ id: own });
  const locked = { status: 403, response: { ok: false, error: 'AVATAR_NOT_EARNED' } };
  await assert.rejects(profiles.setAvatar(player, 'duel:10'), locked);
  await assert.rejects(profiles.acknowledgeAvatars(player, ['duel:10']), locked);
  assert.equal((await profiles.setAvatar(player, 'duel:1')).profile.avatar, 'duel:1');
  const acknowledgements = await Promise.all([
    profiles.acknowledgeAvatars(player, ['duel:1']),
    profiles.acknowledgeAvatars(player, ['duel:1']),
  ]);
  assert.deepEqual(acknowledgements.map(reply => reply.profile.avatarNotices), [['duel:1'], ['duel:1']]);

  await db.query(`INSERT INTO duel_result (match_id, player_id, outcome, finished_at)
    SELECT gen_random_uuid(), $1, 1, $2::timestamptz - ((n / 40) * interval '1 second') FROM generate_series(1, 999) n`, [old, earlier]);
  await db.query(`INSERT INTO duel_result (match_id, player_id, outcome, finished_at)
    SELECT match_id, $2, 0, finished_at FROM duel_result WHERE player_id = $1
    ORDER BY finished_at, match_id LIMIT 1`, [old, own]);
  const duels = new DuelService(db);
  const veteran = await duels.status(own);
  assert.deepEqual(veteran.totals, { duels: 1001, wins: 1000 });
  assert.equal(veteran.wins, 1);
  assert.equal(veteran.history.length, 20);
  assert.ok(veteran.avatarRewards.every(item => item.earned));

  const expected = await db.query(`SELECT match_id FROM duel_result WHERE player_id IN ($1, $2)
    GROUP BY match_id ORDER BY max(finished_at) DESC, match_id DESC`, [own, old]);
  const matches = veteran.history.map(item => item.id);
  let cursor = veteran.historyCursor;
  for (let page = 0; cursor && page < 51; page++) {
    assert.equal(cursor, matches.at(-1));
    const next = await duels.history(own, cursor);
    assert.ok(next.history.length > 0 && next.history.length <= 20);
    matches.push(...next.history.map(item => item.id));
    cursor = next.historyCursor;
  }
  assert.equal(cursor, null);
  assert.deepEqual(matches, expected.map(item => item.match_id));
  assert.deepEqual(await duels.history(own, unrelated), { history: [], historyCursor: null });
  await assert.rejects(duels.history(own, 'invalid'), { status: 400 });

  const replay = { version: 1, map: 'city', seed: 9, g: '', lw: 180, duration: 1540,
    players: [{ pid: 0, slot: 0, kind: 0, name: 'hopp-fixture', samples: [[900, 75, -54, 0, -3, 1, 1, 38, 0, null]] },
      { pid: 1, slot: 1, kind: 0, name: 'hopp-test', samples: [] }], events: [] };
  await duels.finish(recorded, [
    { id: old, pid: 0, score: 1, height: 169, opponentHeight: 122, rating: 1000, opponentRating: 1000 },
  ], Date.now(), replay);
  const recent = (await duels.status(own)).history[0];
  assert.equal(recent.id, recorded);
  assert.deepEqual([recent.height, recent.opponentHeight, recent.replayPid], [169, 122, 0]);
  assert.deepEqual(JSON.parse(gunzipSync(await duels.replay(own, recorded))), { ok: true, replay });
  await assert.rejects(duels.replay(other, recorded), { status: 404 });
  await assert.rejects(duels.replay(own, botDuel), { status: 404 });
});
