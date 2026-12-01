import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedRefillsAndTelemetry1795970000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE ranked_match_player ADD COLUMN map_id varchar(16), ADD COLUMN exit_cause varchar(32),
        ADD COLUMN active_duration_ms integer CHECK (active_duration_ms >= 0);
      COMMENT ON COLUMN ranked_match_player.exit_cause IS 'Причина завершения игры для участника матча.';
      COMMENT ON COLUMN ranked_match_player.active_duration_ms IS 'Время от старта матча до выхода или выбывания игрока, мс.';
      CREATE TABLE ranked_ticket_refill (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        ticket_day date NOT NULL,
        coins integer NOT NULL CHECK (coins > 0),
        tickets smallint NOT NULL CHECK (tickets > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (player_id, ticket_day)
      );
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE ranked_ticket_refill');
    await q.query('ALTER TABLE ranked_match_player DROP COLUMN map_id, DROP COLUMN exit_cause, DROP COLUMN active_duration_ms');
  }
}
