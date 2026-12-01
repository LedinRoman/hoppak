import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedGroupOccupancy1795800000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('SELECT pg_advisory_xact_lock(179575, 1)');
    await q.query(`CREATE TABLE ranked_group_occupancy (
      tier smallint NOT NULL CHECK (tier BETWEEN 0 AND 5),
      group_no int NOT NULL CHECK (group_no > 0),
      seats int NOT NULL CHECK (seats BETWEEN 1 AND 100),
      PRIMARY KEY (tier, group_no)
    )`);
    await q.query(`INSERT INTO ranked_group_occupancy (tier, group_no, seats)
      SELECT tier, group_no, LEAST(count(*), 100) FROM ranked_player member
      JOIN player p ON p.id = member.player_id WHERE p.merged_into IS NULL GROUP BY tier, group_no`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE ranked_group_occupancy');
  }
}
