import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerFeedback1795880000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE player_feedback (
      player_id uuid NOT NULL REFERENCES player(id),
      request_id varchar(64) NOT NULL,
      message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (player_id, request_id)
    )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE player_feedback');
  }
}
