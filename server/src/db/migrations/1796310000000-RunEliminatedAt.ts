import { MigrationInterface, QueryRunner } from 'typeorm';

export class RunEliminatedAt1796310000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE player_run ADD COLUMN eliminated_at timestamptz');
    await queryRunner.query("COMMENT ON COLUMN player_run.eliminated_at IS 'Individual elimination reported by the room, independent of receipt time'");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE player_run DROP COLUMN eliminated_at');
  }
}
