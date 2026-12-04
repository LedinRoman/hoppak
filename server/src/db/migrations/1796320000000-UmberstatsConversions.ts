import { MigrationInterface, QueryRunner } from 'typeorm';

export class UmberstatsConversions1796320000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE umberstats_click (
        click_id varchar(128) PRIMARY KEY,
        landed_at timestamptz NOT NULL DEFAULT now(),
        qualified_at timestamptz,
        attempted_at timestamptz,
        delivered_at timestamptz,
        delivery_failed boolean NOT NULL DEFAULT false
      );
      CREATE INDEX umberstats_click_landed_idx ON umberstats_click (landed_at);
      CREATE INDEX umberstats_click_pending_idx ON umberstats_click (qualified_at)
        WHERE qualified_at IS NOT NULL AND attempted_at IS NULL;
      ALTER TABLE run_start ADD COLUMN umberstats_click_id varchar(128);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE run_start DROP COLUMN umberstats_click_id; DROP TABLE umberstats_click');
  }
}
