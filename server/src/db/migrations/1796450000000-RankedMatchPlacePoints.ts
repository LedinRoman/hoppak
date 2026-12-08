import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedMatchPlacePoints1796450000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('SELECT pg_advisory_xact_lock(179575, 1)');
    await q.query(`ALTER TABLE ranked_match_player
      DROP CONSTRAINT ranked_match_player_points_check,
      ADD CONSTRAINT ranked_match_player_points_check CHECK (points BETWEEN -25 AND 25)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('SELECT pg_advisory_xact_lock(179575, 1)');
    // Keep results that have already been settled under the newer scoring rules.
    await q.query(`ALTER TABLE ranked_match_player
      DROP CONSTRAINT ranked_match_player_points_check,
      ADD CONSTRAINT ranked_match_player_points_check CHECK (points BETWEEN -10 AND 25) NOT VALID`);
  }
}
