import { MigrationInterface, QueryRunner } from 'typeorm';

export class Duels1797062400000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE duel_rating (
      player_id uuid PRIMARY KEY REFERENCES player(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK (rating >= 0)
    )`);
    await q.query(`CREATE TABLE duel_result (
      match_id uuid NOT NULL,
      player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      outcome smallint NOT NULL CHECK (outcome BETWEEN -1 AND 1),
      finished_at timestamptz NOT NULL,
      PRIMARY KEY (match_id, player_id)
    )`);
    await q.query('CREATE INDEX duel_result_player_wins_idx ON duel_result (player_id, finished_at) WHERE outcome = 1');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE duel_result, duel_rating');
  }
}
