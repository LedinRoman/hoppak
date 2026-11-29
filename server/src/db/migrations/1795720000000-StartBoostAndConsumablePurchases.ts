import { MigrationInterface, QueryRunner } from 'typeorm';

export class StartBoostAndConsumablePurchases1795720000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE run_start ADD COLUMN start_height_m smallint NOT NULL DEFAULT 0');
    await queryRunner.query(`CREATE TABLE consumable_purchase (
      player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      request_id varchar(64) NOT NULL,
      key varchar(32) NOT NULL,
      quantity integer NOT NULL CHECK (quantity > 0),
      PRIMARY KEY (player_id, request_id)
    )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE consumable_purchase');
    await queryRunner.query('ALTER TABLE run_start DROP COLUMN start_height_m');
  }
}
