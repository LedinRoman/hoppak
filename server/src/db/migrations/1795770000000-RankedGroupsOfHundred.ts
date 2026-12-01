import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedGroupsOfHundred1795770000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('SELECT pg_advisory_xact_lock(179575, 1)');
    // Keep each original group number for its first 100 seats. Split any overflow into new groups.
    await q.query(`
      WITH indexed AS (
        SELECT player_id, tier, group_no,
          (row_number() OVER (PARTITION BY tier, group_no ORDER BY rating DESC, cycle_wins DESC, player_id) - 1) / 100 AS chunk,
          max(group_no) OVER (PARTITION BY tier) AS last_group
        FROM ranked_player
      ), overflow AS (
        SELECT player_id, last_group + dense_rank() OVER (PARTITION BY tier ORDER BY group_no, chunk) AS next_group
        FROM indexed WHERE chunk > 0
      )
      UPDATE ranked_player member SET group_no = overflow.next_group::int
      FROM overflow WHERE member.player_id = overflow.player_id
    `);
  }

  async down(): Promise<void> {
    // Smaller groups also fit the former cap. Keep the assigned group numbers on rollback.
  }
}
