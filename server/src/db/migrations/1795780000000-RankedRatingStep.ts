import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedRatingStep1795780000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('SELECT pg_advisory_xact_lock(179575, 1)');
    // The lowest integer rounds past the column range. Clamp to the first valid multiple.
    await q.query(`UPDATE ranked_player
      SET rating = GREATEST(-2147483645, round(rating::numeric / 5) * 5)
      WHERE rating % 5 <> 0`);
    await q.query('ALTER TABLE ranked_player ADD CONSTRAINT ranked_player_rating_step_check CHECK (rating % 5 = 0)');
    // Keep settled match deltas from the former rules. Enforce the step on new writes.
    await q.query('ALTER TABLE ranked_match_player ADD CONSTRAINT ranked_match_player_points_step_check CHECK (points % 5 = 0) NOT VALID');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE ranked_match_player DROP CONSTRAINT ranked_match_player_points_step_check');
    await q.query('ALTER TABLE ranked_player DROP CONSTRAINT ranked_player_rating_step_check');
  }
}
