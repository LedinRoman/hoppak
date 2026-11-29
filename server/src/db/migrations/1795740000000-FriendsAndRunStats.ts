import { MigrationInterface, QueryRunner } from 'typeorm';

export class FriendsAndRunStats1795740000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE player_run ADD COLUMN active_duration_ms int CHECK (active_duration_ms >= 0)');
    await queryRunner.query('CREATE INDEX player_merged_into_idx ON player (merged_into) WHERE merged_into IS NOT NULL');
    await queryRunner.query(`CREATE TABLE player_friend_code (
      player_id uuid PRIMARY KEY REFERENCES player(id) ON DELETE CASCADE,
      code varchar(10) UNIQUE NOT NULL
    )`);
    await queryRunner.query(`CREATE TABLE player_friend (
      player_a uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      player_b uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      requested_by uuid NOT NULL CHECK (requested_by IN (player_a, player_b)),
      created_at timestamptz NOT NULL DEFAULT now(),
      accepted_at timestamptz,
      PRIMARY KEY (player_a, player_b),
      CHECK (player_a < player_b)
    )`);
    await queryRunner.query('CREATE INDEX player_friend_b_idx ON player_friend (player_b)');
    await queryRunner.query(`CREATE TABLE player_game_invite (
      sender_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      receiver_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      id uuid NOT NULL UNIQUE,
      room_code varchar(4) NOT NULL,
      room_instance varchar(16) NOT NULL,
      expires_at timestamptz NOT NULL,
      PRIMARY KEY (sender_id, receiver_id),
      CHECK (sender_id <> receiver_id)
    )`);
    await queryRunner.query('CREATE INDEX player_game_invite_receiver_idx ON player_game_invite (receiver_id, expires_at)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE player_game_invite');
    await queryRunner.query('DROP TABLE player_friend');
    await queryRunner.query('DROP TABLE player_friend_code');
    await queryRunner.query('DROP INDEX player_merged_into_idx');
    await queryRunner.query('ALTER TABLE player_run DROP COLUMN active_duration_ms');
  }
}
