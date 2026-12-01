import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalScopedDailyTaskKit, scopedDailyTaskAssignmentsSql } from '../daily-task-assignment-sql';

export class DailyTaskEligibility1795920000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(scopedDailyTaskAssignmentsSql('owned', true));
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(scopedDailyTaskAssignmentsSql(originalScopedDailyTaskKit, true));
  }
}
