const { Client } = require('pg');

const marker = 'release_097_hero_ownership';
const retained = {
  'char:0': 'char:0', 'hero:pilot': 'char:0',
  'char:1': 'char:1', 'hero:pirate': 'char:1',
  'char:2': 'char:2', 'hero:ninja': 'char:2',
};

const ownership = `
  WITH revised AS MATERIALIZED (
    SELECT player.id, player.purchases AS before, player.merged_into,
      coalesce((
        SELECT jsonb_object_agg(
          coalesce($1::jsonb ->> lower(key), key),
          CASE WHEN lower(key) ~ '^(char|hero):' THEN '1'::jsonb ELSE value END
        )
        FROM jsonb_each(player.purchases)
        WHERE lower(key) !~ '^(char|hero):' OR (
          $1::jsonb ? lower(key) AND
          (value = 'true'::jsonb OR (jsonb_typeof(value) = 'number' AND value > '0'::jsonb))
        )
      ), '{}'::jsonb) AS after
    FROM player
  )
`;

async function resetReleaseHeroes(db, apply) {
  await db.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    if (apply) {
      await db.query("SET LOCAL lock_timeout = '5s'");
      // The marker is claimed transactionally so retries cannot relock new purchases.
      const claim = await db.query(
        `INSERT INTO game_settings (key, value, updated_by)
         VALUES ($1, '{}'::jsonb, 'release-0.97-hero-reset')
         ON CONFLICT (key) DO NOTHING RETURNING key`,
        [marker],
      );
      if (!claim.rowCount) {
        const { rows: [previous] } = await db.query('SELECT value FROM game_settings WHERE key = $1', [marker]);
        await db.query('COMMIT');
        return { mode: 'already-applied', ...previous.value };
      }
      await db.query('LOCK TABLE player IN SHARE ROW EXCLUSIVE MODE');
    }
    const { rows: [report] } = await db.query(ownership + `
      SELECT count(*)::int AS accounts,
        count(*) FILTER (WHERE before IS DISTINCT FROM after)::int AS changed,
        count(*) FILTER (WHERE after ? 'char:1' AND merged_into IS NULL)::int AS pirate,
        count(*) FILTER (WHERE after ? 'char:2' AND merged_into IS NULL)::int AS ninja
      FROM revised`, [retained]);
    if (apply) {
      const updated = await db.query(ownership + `
        UPDATE player
        SET purchases = revised.after
        FROM revised
        WHERE player.id = revised.id AND revised.before IS DISTINCT FROM revised.after`, [retained]);
      if (updated.rowCount !== report.changed) throw new Error('Hero reset row count changed');
      await db.query('UPDATE game_settings SET value = $2, updated_at = clock_timestamp() WHERE key = $1', [
        marker, { ...report, appliedAt: new Date().toISOString() },
      ]);
    }
    await db.query('COMMIT');
    return { mode: apply ? 'applied' : 'dry-run', ...report };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function main(args) {
  if (args.length > 1 || (args[0] && args[0] !== '--apply' && args[0] !== '--help')) {
    throw new Error('Usage: node reset-release-097-heroes.cjs [--apply]');
  }
  if (args[0] === '--help') {
    console.log('Usage: DATABASE_URL=... node reset-release-097-heroes.cjs [--apply]');
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
  await db.connect();
  try {
    console.log(JSON.stringify(await resetReleaseHeroes(db, args[0] === '--apply')));
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error('Release 0.97 hero reset failed:', error.message);
    process.exitCode = 1;
  });
}
module.exports = { resetReleaseHeroes };
