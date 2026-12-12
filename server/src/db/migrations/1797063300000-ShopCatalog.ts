import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ShopCatalog1797063300000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE player ADD COLUMN hero_skins jsonb NOT NULL DEFAULT '{}'::jsonb;
      CREATE TABLE shop_fragment_pack (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        method text NOT NULL CHECK (method IN ('coins', 'ad')),
        request_id varchar(64) NOT NULL,
        claim_day date NOT NULL,
        claimed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
        reward jsonb NOT NULL,
        PRIMARY KEY (player_id, method, request_id)
      );
      CREATE UNIQUE INDEX shop_fragment_coin_pack_idx ON shop_fragment_pack (player_id) WHERE method = 'coins';
      CREATE UNIQUE INDEX shop_fragment_daily_ad_idx ON shop_fragment_pack (player_id, claim_day) WHERE method = 'ad';
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE shop_fragment_pack; ALTER TABLE player DROP COLUMN hero_skins');
  }
}
