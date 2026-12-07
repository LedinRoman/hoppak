import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SessionActivity1796410000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE player_session_activity (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        token_hash varchar(64) NOT NULL,
        window_id varchar(64) NOT NULL,
        event_no bigint NOT NULL,
        active boolean NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
        PRIMARY KEY (player_id, token_hash, window_id)
      );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE player_session_activity');
  }
}
