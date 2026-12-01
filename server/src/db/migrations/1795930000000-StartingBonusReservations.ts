import { MigrationInterface, QueryRunner } from 'typeorm';

export class StartingBonusReservations1795930000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE run_start ADD COLUMN starting_bonus_state varchar(10)
      CHECK (starting_bonus_state IN ('reserved', 'confirmed', 'cancelled'))`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE run_start DROP COLUMN starting_bonus_state');
  }
}
