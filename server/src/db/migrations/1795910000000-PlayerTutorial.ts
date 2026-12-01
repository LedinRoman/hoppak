import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerTutorial1795910000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player ADD COLUMN tutorial_resolved_at timestamptz');
    // Preserve the onboarding offer for players who joined during the 0.95 rollout.
    await q.query(`
      UPDATE player p SET tutorial_resolved_at = now()
      WHERE p.created_at < TIMESTAMPTZ '2026-11-30 14:30:41+00'
        AND (
          EXISTS (SELECT 1 FROM player_stats s WHERE s.player_id = p.id AND s.best > 0)
          OR EXISTS (SELECT 1 FROM player_run r WHERE r.player_id = p.id AND r.finished_at IS NOT NULL)
        )
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player DROP COLUMN tutorial_resolved_at');
  }
}
