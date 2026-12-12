const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { DuelService } = require('../dist/profile/duel.service');
const { availableHeroFragments } = require('../dist/profile/hero-upgrades');

test('daily milestones settle with the match, credit owned heroes and reset at Moscow midnight',
  { skip: !process.env.DATABASE_URL }, async t => {
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.pathname, '/hoppak_duel_rewards_test');
    const db = require('../dist/db/data-source').default;
    await db.initialize();
    const [player, guest] = [randomUUID(), randomUUID()];
    const upgrades = { pilot: { stars: 3, spent: 140 }, robot: { stars: 1, spent: 10 } };
    t.after(async () => {
      try { await db.query('DELETE FROM player WHERE id = $1', [guest]); }
      finally {
        try { await db.query('DELETE FROM player WHERE id = $1', [player]); }
        finally { await db.destroy(); }
      }
    });
    await db.query('INSERT INTO player (id, coins, purchases, hero_upgrades) VALUES ($1, 0, $2, $3)',
      [player, { 'char:3': 1, 'char:5': 1 }, upgrades]);
    await db.query('INSERT INTO player (id, merged_into) VALUES ($1, $2)', [guest, player]);
    await db.query(`INSERT INTO player_chest_opening (player_id, request_id, kind, method, claimed_at, reward) VALUES
      ($1, 'robot', 'day', 'free', now(), '{"hero":"robot","fragments":138}'),
      ($2, 'knight', 'day', 'free', now(), '{"hero":"knight","fragments":37}')`, [player, guest]);
    const [clock] = await db.query(`
      SELECT (date_trunc('day', now() AT TIME ZONE 'Europe/Moscow') AT TIME ZONE 'Europe/Moscow') AS start,
        ((date_trunc('day', now() AT TIME ZONE 'Europe/Moscow') + interval '1 day') AT TIME ZONE 'Europe/Moscow') AS reset`);
    const today = clock.start.getTime();
    await db.query(`INSERT INTO duel_result (match_id, player_id, outcome, finished_at)
      SELECT gen_random_uuid(), $1::uuid, 1, $2::timestamptz FROM generate_series(1, 4)
      UNION ALL SELECT gen_random_uuid(), $1::uuid, 1, $3::timestamptz`, [guest, new Date(today), new Date(today - 1)]);
    const duels = new DuelService(db);
    const entry = { id: player, pid: 0, score: 1, height: 80, opponentHeight: 70, rating: 1000, opponentRating: 1000 };
    const finish = (match, at = today, overrides = {}) => duels.finish(match, [{ ...entry, ...overrides }], at);
    const status = await duels.status(player);
    assert.equal(status.wins, 4);
    assert.equal(status.resetsAt, clock.reset.getTime());
    assert.deepEqual(await finish(randomUUID(), today, { score: 0.5 }), []);
    const fifth = randomUUID();
    assert.deepEqual(await Promise.all([finish(fifth), finish(fifth)]),
      Array.from({ length: 2 }, () => [{ goal: 5, coins: 150, fragments: {} }]));
    assert.equal((await db.query('SELECT coins FROM player WHERE id = $1', [player]))[0].coins, 150);
    assert.deepEqual(await finish(randomUUID()), []);
    await db.query(`INSERT INTO duel_result (match_id, player_id, outcome, finished_at)
      SELECT gen_random_uuid(), $1, 1, $2 FROM generate_series(1, 13)`, [player, new Date(today)]);
    assert.equal((await duels.status(player)).wins, 19);
    assert.deepEqual(await finish(randomUUID()), [{ goal: 20, coins: 0, fragments: { robot: 2, knight: 3 } }]);
    assert.deepEqual(await availableHeroFragments(db.manager, player, upgrades), { robot: 130, knight: 40 });
    assert.deepEqual(await finish(randomUUID()), []);

    const tomorrow = clock.reset.getTime();
    for (let count = 1; count < 5; count++) {
      assert.deepEqual(await finish(randomUUID(), tomorrow), []);
    }
    assert.deepEqual(await finish(randomUUID(), tomorrow), [{ goal: 5, coins: 150, fragments: {} }]);
    assert.equal((await db.query('SELECT coins FROM player WHERE id = $1', [player]))[0].coins, 300);
  });
