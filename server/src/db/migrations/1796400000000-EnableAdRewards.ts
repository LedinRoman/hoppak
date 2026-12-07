import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EnableAdRewards1796400000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE shop_ad_view
        ADD COLUMN started_at timestamptz,
        ADD COLUMN ready_at timestamptz,
        ADD COLUMN expires_at timestamptz,
        ADD COLUMN video_url text,
        ADD COLUMN watch_seconds smallint,
        ADD COLUMN claimed_at timestamptz;
      ALTER TABLE run_video_reward
        DROP CONSTRAINT run_video_reward_player_id_run_id_fkey,
        ADD FOREIGN KEY (player_id, run_id) REFERENCES player_run (player_id, run_id) ON DELETE CASCADE ON UPDATE CASCADE;
      CREATE TABLE run_video_view (
        viewing_id uuid PRIMARY KEY,
        player_id uuid NOT NULL,
        run_id varchar(64) NOT NULL,
        started_at timestamptz NOT NULL DEFAULT statement_timestamp(),
        FOREIGN KEY (player_id, run_id) REFERENCES run_video_reward (player_id, run_id) ON DELETE CASCADE ON UPDATE CASCADE
      );
      CREATE INDEX run_video_view_run ON run_video_view (player_id, run_id);
      INSERT INTO run_video_view (viewing_id, player_id, run_id, started_at)
        SELECT viewing_id, player_id, run_id, ready_at FROM run_video_reward;
      INSERT INTO game_settings (key, value, updated_by)
      VALUES ('shop_video_reward', '{"enabled":true,"mode":"placeholder","watchSeconds":5}', 'migration'),
             ('run_video_reward', '{"enabled":true,"mode":"placeholder","watchSeconds":5}', 'migration')
      ON CONFLICT (key) DO NOTHING;
      CREATE VIEW reward_video_stats_by_day AS
        SELECT view_day AS day, 'shop'::text AS placement, offer::text AS offer,
          count(*)::int AS starts, count(claimed_at)::int AS completed,
          count(DISTINCT player_id)::int AS players, 0::bigint AS bonus_coins
        FROM shop_ad_view WHERE started_at IS NOT NULL GROUP BY view_day, offer
        UNION ALL
        SELECT (view.started_at AT TIME ZONE 'Europe/Moscow')::date, 'results', 'coins',
          count(*)::int, count(reward.multiplier)::int, count(DISTINCT view.player_id)::int,
          coalesce(sum(reward.bonus_coins), 0)
        FROM run_video_view view LEFT JOIN run_video_reward reward USING (player_id, run_id, viewing_id)
        GROUP BY 1;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP VIEW reward_video_stats_by_day;
      ALTER TABLE shop_ad_view DROP COLUMN started_at, DROP COLUMN ready_at, DROP COLUMN expires_at,
        DROP COLUMN video_url, DROP COLUMN watch_seconds, DROP COLUMN claimed_at;
      DROP TABLE run_video_view;
      ALTER TABLE run_video_reward
        DROP CONSTRAINT run_video_reward_player_id_run_id_fkey,
        ADD FOREIGN KEY (player_id, run_id) REFERENCES player_run (player_id, run_id) ON DELETE CASCADE;
    `);
  }
}
