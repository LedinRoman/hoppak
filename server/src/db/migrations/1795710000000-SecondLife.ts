import { MigrationInterface, QueryRunner } from 'typeorm';

export class SecondLife1795710000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE run_start ADD COLUMN second_life_used boolean NOT NULL DEFAULT false');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE run_start DROP COLUMN second_life_used');
  }
}
