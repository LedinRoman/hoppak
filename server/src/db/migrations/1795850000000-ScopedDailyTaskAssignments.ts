import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalScopedDailyTaskKit, scopedDailyTaskAssignmentsSql } from '../daily-task-assignment-sql';
import { originalDailyTaskAssignments } from './1795820100000-PlayerDailyTasks';

export class ScopedDailyTaskAssignments1795850000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ${scopedDailyTaskAssignmentsSql(originalScopedDailyTaskKit)}
      CREATE OR REPLACE VIEW player_daily_tasks AS SELECT * FROM daily_task_assignments(NULL);
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE VIEW player_daily_tasks AS ${originalDailyTaskAssignments};
      DROP FUNCTION daily_task_assignments(uuid);
    `);
  }
}
