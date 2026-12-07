import type { EntityManager } from 'typeorm';
import type { Player } from './player.entity';

// These ledgers keep their idempotency keys when the account changes.
const HISTORY: readonly [table: string, key: readonly string[], timestamp?: string][] = [
  ['player_run', ['run_id'], 'finished_at'],
  ['run_start', ['run_id'], 'started_at'],
  ['player_xp_award', ['source', 'source_key'], 'awarded_at'],
  ['player_level_claim', ['level']],
  ['player_league_badge', ['tier']],
  ['daily_task_claim', ['task_day', 'task_id']],
  ['ranked_ticket_refill', ['ticket_day']],
  ['consumable_purchase', ['request_id']],
  ['player_feedback', ['request_id']],
  ['shop_ad_click', ['request_id']],
  ['shop_ad_view', ['request_id']],
  ['suspicious_runs', ['id']],
  ['daily_start_inventory', []],
];

const quote = (identifier: string) => '"' + identifier.replace(/"/g, '""') + '"';

export async function finishTemporaryProfileMerge(em: EntityManager, guest: Player, targetId: string): Promise<void> {
  for (const [table, keys, timestamp] of HISTORY) {
    const dedupe = keys.map(key => ` AND target.${quote(key)} = old.${quote(key)}`).join('');
    const cutoff = timestamp ? ` AND old.${quote(timestamp)} >= COALESCE($3::timestamptz, '-infinity')` : '';
    const params = timestamp ? [guest.id, targetId, guest.progressResetAt] : [guest.id, targetId];
    await em.query(`UPDATE ${quote(table)} old SET player_id = $2
      WHERE old.player_id = $1${cutoff} AND NOT EXISTS (
        SELECT 1 FROM ${quote(table)} target WHERE target.player_id = $2${dedupe}
      )`, params);
  }

  // The retired profile has no credential. An alias still resolves any records that retain its ID.
  await em.query('DELETE FROM player_auth WHERE player_id = $1', [guest.id]);
  if (guest.registrationUtm || guest.registrationReferrer) return;
  const [referrer] = await em.query('SELECT 1 FROM player WHERE registration_referrer = $1 LIMIT 1', [guest.id]);
  if (referrer) return;

  const refs: { schema_name: string; table_name: string; column_name: string }[] = await em.query(`
    SELECT DISTINCT ns.nspname AS schema_name, child.relname AS table_name, cols.attname AS column_name
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_namespace ns ON ns.oid = child.relnamespace
    CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) AS keys(child_column, parent_column)
    JOIN pg_attribute cols ON cols.attrelid = child.oid AND cols.attnum = keys.child_column
    JOIN pg_attribute parent ON parent.attrelid = fk.confrelid AND parent.attnum = keys.parent_column
    WHERE fk.contype = 'f' AND fk.confrelid = 'public.player'::regclass AND parent.attname = 'id'
      AND (ns.nspname <> 'public' OR child.relname NOT IN ('player_auth', 'player_stats', 'player_presence', 'player_geo'))
  `);
  if (refs.length) {
    const queries = refs.map(ref =>
      `SELECT 1 FROM ${quote(ref.schema_name)}.${quote(ref.table_name)} WHERE ${quote(ref.column_name)} = $1`);
    const [dependent] = await em.query(`SELECT 1 FROM (${queries.join(' UNION ALL ')}) user_history LIMIT 1`, [guest.id]);
    if (dependent) return;
  }

  await em.query('DELETE FROM player WHERE id = $1 AND merged_into = $2', [guest.id, targetId]);
}
