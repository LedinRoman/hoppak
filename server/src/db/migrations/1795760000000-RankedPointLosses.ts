import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedPointLosses1795760000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE ranked_player DROP CONSTRAINT ranked_player_rating_check');
    await q.query('ALTER TABLE ranked_match_player DROP CONSTRAINT ranked_match_player_points_check');
    await q.query('ALTER TABLE ranked_match_player ADD CONSTRAINT ranked_match_player_points_check CHECK (points BETWEEN -10 AND 25)');
  }

  async down(q: QueryRunner): Promise<void> {
    // Restoring the old rules is only possible before a score outside the old range is recorded.
    await q.query('ALTER TABLE ranked_player ADD CONSTRAINT ranked_player_rating_check CHECK (rating >= 1000)');
    await q.query('ALTER TABLE ranked_match_player DROP CONSTRAINT ranked_match_player_points_check');
    await q.query('ALTER TABLE ranked_match_player ADD CONSTRAINT ranked_match_player_points_check CHECK (points >= 0)');
  }
}
