import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerProgression1795960000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE player_stats ADD COLUMN xp_total integer NOT NULL DEFAULT 0 CHECK (xp_total >= 0);
      COMMENT ON COLUMN player_stats.xp_total IS 'Опыт игрока за принятые забеги и полученные награды за дейлики.';

      CREATE TABLE player_xp_award (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        source text NOT NULL CHECK (source IN ('run', 'daily')),
        source_key varchar(64) NOT NULL,
        xp integer NOT NULL CHECK (xp BETWEEN 1 AND 40),
        awarded_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (player_id, source, source_key)
      );
      COMMENT ON TABLE player_xp_award IS 'Начисления XP за отдельные забеги и дейлики.';

      CREATE TABLE player_level_claim (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        level smallint NOT NULL CHECK (level BETWEEN 2 AND 20),
        coins integer NOT NULL CHECK (coins > 0),
        item text CHECK (item IN ('item:coolant', 'item:start-boost', 'item:second-life')),
        claimed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (player_id, level)
      );
      COMMENT ON TABLE player_level_claim IS 'Полученные награды за уровни.';

      CREATE TABLE player_league_badge (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        tier smallint NOT NULL CHECK (tier BETWEEN 0 AND 5),
        earned_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (player_id, tier)
      );
      COMMENT ON TABLE player_league_badge IS 'Постоянные знаки за достигнутые лиги.';
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE player_league_badge, player_level_claim, player_xp_award');
    await q.query('ALTER TABLE player_stats DROP COLUMN xp_total');
  }
}
