import { MigrationInterface, QueryRunner } from 'typeorm';

export class DuelReplays1797062800000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE duel_result
      ADD COLUMN height integer CHECK (height >= 0),
      ADD COLUMN opponent_height integer CHECK (opponent_height >= 0),
      ADD COLUMN player_pid smallint CHECK (player_pid >= 0)`);
    await q.query(`CREATE TABLE duel_replay (
      match_id uuid PRIMARY KEY,
      recording bytea NOT NULL
    )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE duel_replay');
    await q.query('ALTER TABLE duel_result DROP COLUMN height, DROP COLUMN opponent_height, DROP COLUMN player_pid');
  }
}
