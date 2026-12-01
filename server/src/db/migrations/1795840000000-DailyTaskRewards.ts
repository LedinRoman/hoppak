import { MigrationInterface, QueryRunner } from 'typeorm';

export class DailyTaskRewards1795840000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE player_run ADD COLUMN daily_events jsonb;
      CREATE TABLE daily_task_claim (
        player_id uuid REFERENCES player(id) ON DELETE CASCADE,
        task_day date NOT NULL,
        task_id int REFERENCES daily_task_catalog(id),
        coins int NOT NULL CHECK (coins > 0),
        claimed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (player_id, task_day, task_id)
      );
      CREATE INDEX player_run_daily_finish ON player_run(player_id, finished_at) WHERE finished_at IS NOT NULL;
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP INDEX player_run_daily_finish; DROP TABLE daily_task_claim; ALTER TABLE player_run DROP COLUMN daily_events');
  }
}
