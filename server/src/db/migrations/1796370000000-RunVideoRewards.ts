import { MigrationInterface, QueryRunner } from 'typeorm';

export class RunVideoRewards1796370000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE run_video_reward (
        player_id uuid NOT NULL,
        run_id varchar(64) NOT NULL,
        viewing_id uuid NOT NULL,
        ready_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        multiplier smallint CHECK (multiplier BETWEEN 2 AND 5),
        bonus_coins int CHECK (bonus_coins > 0),
        PRIMARY KEY (player_id, run_id),
        FOREIGN KEY (player_id, run_id) REFERENCES player_run (player_id, run_id) ON DELETE CASCADE,
        CHECK ((multiplier IS NULL) = (bonus_coins IS NULL))
      )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE run_video_reward');
  }
}
