import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerChests1797062700000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE player_chest_opening (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        request_id varchar(64) NOT NULL,
        kind text NOT NULL CHECK (kind IN ('day', 'week')),
        method text NOT NULL CHECK (method IN ('free', 'ad')),
        ready_at timestamptz,
        expires_at timestamptz,
        video_url text,
        watch_seconds smallint,
        claimed_at timestamptz,
        reward jsonb,
        PRIMARY KEY (player_id, request_id),
        CHECK ((claimed_at IS NULL) = (reward IS NULL)),
        CHECK (method <> 'ad' OR (ready_at IS NOT NULL AND expires_at IS NOT NULL
          AND ready_at <= expires_at AND watch_seconds IS NOT NULL))
      );
      CREATE INDEX player_chest_claims_idx
        ON player_chest_opening (player_id, kind, method, claimed_at DESC)
        WHERE claimed_at IS NOT NULL;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE player_chest_opening');
  }
}
