import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerProgressReset1796000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE player_stats ADD COLUMN progress_reset_at timestamptz');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE player_stats DROP COLUMN progress_reset_at');
  }
}
