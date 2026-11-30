import { MigrationInterface, QueryRunner } from 'typeorm';

export class ShopAdClicks1795940000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE shop_ad_click (
        player_id uuid NOT NULL REFERENCES player(id),
        request_id varchar(64) NOT NULL,
        offer varchar(32) NOT NULL CHECK (offer IN (
          'item:start-boost', 'item:second-life', 'item:coolant',
          'hero:pirate', 'hero:ninja', 'hero:robot', 'hero:mage', 'hero:knight'
        )),
        received_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (player_id, request_id)
      );
      CREATE INDEX shop_ad_click_received_idx ON shop_ad_click (received_at);

      CREATE VIEW shop_ad_clicks_by_day AS
      SELECT (c.received_at AT TIME ZONE 'Europe/Moscow')::date AS day, coalesce(c.offer, 'all') AS offer,
        count(*) AS clicks, count(DISTINCT coalesce(p.merged_into, p.id)) AS unique_players
      FROM shop_ad_click c JOIN player p ON p.id = c.player_id
      GROUP BY (c.received_at AT TIME ZONE 'Europe/Moscow')::date, GROUPING SETS ((c.offer), ());

      CREATE VIEW shop_ad_clicks_by_player AS
      SELECT coalesce(p.merged_into, p.id) AS player_id, coalesce(c.offer, 'all') AS offer,
        count(*) AS clicks, max(c.received_at) AS last_click_at
      FROM shop_ad_click c JOIN player p ON p.id = c.player_id
      GROUP BY coalesce(p.merged_into, p.id), GROUPING SETS ((c.offer), ());

      CREATE VIEW shop_ad_click_frequency AS
      SELECT offer, clicks AS clicks_per_player, count(*) AS unique_players
      FROM shop_ad_clicks_by_player GROUP BY offer, clicks;

      CREATE VIEW shop_ad_click_summary AS
      SELECT offer, sum(clicks)::bigint AS clicks, count(*) AS unique_players,
        count(*) FILTER (WHERE clicks > 1) AS repeat_players
      FROM shop_ad_clicks_by_player GROUP BY offer;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP VIEW shop_ad_click_summary, shop_ad_click_frequency, shop_ad_clicks_by_player, shop_ad_clicks_by_day; DROP TABLE shop_ad_click');
  }
}
