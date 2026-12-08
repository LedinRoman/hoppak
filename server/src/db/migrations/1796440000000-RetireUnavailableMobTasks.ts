import { MigrationInterface, QueryRunner } from 'typeorm';
import { scopedDailyTaskAssignmentsSql } from '../daily-task-assignment-sql';

export class RetireUnavailableMobTasks1796440000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(scopedDailyTaskAssignmentsSql('owned', true, true));
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(scopedDailyTaskAssignmentsSql('owned', true));
  }
}
