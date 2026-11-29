import { MigrationInterface, QueryRunner } from 'typeorm';

export class Coolant1795730000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE run_start ADD COLUMN coolant_used boolean NOT NULL DEFAULT false');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE run_start DROP COLUMN coolant_used');
  }
}
