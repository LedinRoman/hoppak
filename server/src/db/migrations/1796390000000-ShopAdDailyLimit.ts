import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ShopAdDailyLimit1796390000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE shop_ad_view (
        player_id uuid NOT NULL REFERENCES player(id),
        request_id varchar(64) NOT NULL,
        view_day date NOT NULL,
        offer varchar(32) NOT NULL,
        PRIMARY KEY (player_id, request_id)
      );
      CREATE INDEX shop_ad_view_quota_idx ON shop_ad_view (player_id, view_day, offer);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE shop_ad_view');
  }
}
