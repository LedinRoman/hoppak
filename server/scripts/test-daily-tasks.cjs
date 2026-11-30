'use strict';

/* Run against an isolated, migrated PostgreSQL database with DATABASE_URL set. */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const db = require('../dist/db/data-source').default;
const { DailyTaskEligibility1795920000000 } = require('../dist/db/migrations/1795920000000-DailyTaskEligibility');
const { dailyTasks, dailyProgressForRun } = require('../dist/profile/daily-tasks');
const { Player } = require('../dist/profile/player.entity');
const { ProfileService } = require('../dist/profile/profile.service');

async function run() {
  await db.initialize();
  const runner = db.createQueryRunner();
  try {
    await runner.startTransaction();
    const em = runner.manager;
    const [active, guest, other] = Array.from({ length: 3 }, () => randomUUID());
    const kit = { 'map:jungle': 1, 'map:ice': 1, 'map:lava': 1, 'map:aqua': 1, 'map:space': 1,
      'char:2': 1, 'item:second-life': 3 };
    await em.query('INSERT INTO player(id,purchases) SELECT id,$2 FROM unnest($1::uuid[]) AS ids(id)',
      [[active, guest, other], kit]);

    // Keep the real eligibility function and choose three catalog rows so assertions hold every day.
    await em.query(`CREATE TEMP TABLE daily_task_catalog ON COMMIT DROP AS
      SELECT * FROM public.daily_task_catalog WHERE target=3 AND (objective='ranked_runs'
        OR (objective='hero_runs' AND hero_id='ninja') OR (objective='use_booster' AND booster_key='item:second-life'))`);
    const migration = new DailyTaskEligibility1795920000000();
    await migration.down(runner);
    assert.deepEqual((await dailyTasks(em, active)).map(task => task.objective), ['ranked_runs']);
    await migration.up(runner);
    const deck = Object.fromEntries((await dailyTasks(em, active)).map(task => [task.objective, task]));
    assert.deepEqual(Object.keys(deck).sort(), ['hero_runs', 'ranked_runs', 'use_booster']);
    assert.equal(deck.hero_runs.hero_id, 'ninja');
    assert.equal(deck.use_booster.booster_key, 'item:second-life');

    const day = deck.hero_runs.day;
    const runRows = [[active, 'shared'], [guest, 'shared'], [guest, 'guest-only'], [other, 'unrelated']];
    for (const [player, runId] of runRows) {
      await em.query(`INSERT INTO player_run(player_id,run_id,hero,map,finished_at)
        VALUES ($1,$2,2,'city',$3::date::timestamp AT TIME ZONE 'Europe/Moscow')`, [player, runId, day]);
      await em.query(`INSERT INTO run_start(player_id,run_id,hero,map,started_at,second_life_used)
        VALUES ($1,$2,2,'city',$3::date::timestamp AT TIME ZONE 'Europe/Moscow',true)`, [player, runId, day]);
    }
    await em.query(`INSERT INTO player_run(player_id,run_id,hero,map,finished_at)
      VALUES ($1,'previous-day',2,'city',($2::date-1)::timestamp AT TIME ZONE 'Europe/Moscow')`, [guest, day]);
    const [sharedMatch, guestMatch] = [randomUUID(), randomUUID()];
    await em.query(`INSERT INTO ranked_match(id,tier,ticket_day,expires_at,closed_at)
      SELECT id,0,$2,now(),$2::date::timestamp AT TIME ZONE 'Europe/Moscow' FROM unnest($1::uuid[]) AS ids(id)`,
      [[sharedMatch, guestMatch], day]);
    await em.query('INSERT INTO ranked_match_player(match_id,player_id,place) VALUES ($1,$3,1),($1,$4,2),($2,$4,1)',
      [sharedMatch, guestMatch, active, guest]);

    const progress = async player => Object.fromEntries((await dailyTasks(em, player))
      .map(task => [task.objective, task.progress]));
    assert.deepEqual(await progress(active), { hero_runs: 1, ranked_runs: 1, use_booster: 1 });

    await em.query('UPDATE player SET merged_into=$2,merged_at=now() WHERE id=$1', [guest, active]);
    assert.deepEqual(await progress(active), { hero_runs: 2, ranked_runs: 2, use_booster: 2 });
    assert.deepEqual(await dailyProgressForRun(em, active, 'shared', sharedMatch), []);

    const repo = em.getRepository(Player);
    const profiles = new ProfileService(repo);
    const player = await repo.findOneByOrFail({ id: active });
    const booster = deck.use_booster;
    await em.query('INSERT INTO daily_task_claim(player_id,task_day,task_id,coins) VALUES($1,$2,$3,$4)',
      [guest, day, booster.id, booster.reward_coins]);
    for (let attempt = 0; attempt < 2; attempt++) {
      const receipt = await profiles.claimDaily(player, day, booster.id);
      assert.equal(receipt.profile.coins, player.coins, 'guest reward already paid');
      assert.equal(receipt.tasks.filter(task => task.id === booster.id && task.claimed).length, 1);
    }

    await em.query(`INSERT INTO player_run(player_id,run_id,hero,map,finished_at)
      VALUES ($1,'new-run',2,'city',$2::date::timestamp AT TIME ZONE 'Europe/Moscow')`, [active, day]);
    const gained = await dailyProgressForRun(em, active, 'new-run');
    assert.deepEqual(gained.map(task => [task.id, task.gained]), [[deck.hero_runs.id, 1]]);
    for (let attempt = 0; attempt < 2; attempt++) {
      const receipt = await profiles.claimDaily(player, day, deck.hero_runs.id);
      assert.equal(receipt.profile.coins, player.coins + deck.hero_runs.reward_coins);
    }

    console.log('PASS full inventory eligibility, merged daily progress and one-time rewards');
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
    await db.destroy();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
