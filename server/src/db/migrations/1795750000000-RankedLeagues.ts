import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedLeagues1795750000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE ranked_cycle (
      singleton bool PRIMARY KEY DEFAULT true CHECK (singleton),
      number int NOT NULL
    )`);
    await q.query(`CREATE TABLE ranked_match (
      id uuid PRIMARY KEY,
      tier smallint NOT NULL CHECK (tier BETWEEN 0 AND 5),
      ticket_day date NOT NULL,
      expires_at timestamptz NOT NULL,
      closed_at timestamptz
    )`);
    await q.query('CREATE INDEX ranked_match_open ON ranked_match(expires_at) WHERE closed_at IS NULL');
    await q.query(`CREATE TABLE ranked_player (
      player_id uuid PRIMARY KEY REFERENCES player(id) ON DELETE CASCADE,
      tier smallint NOT NULL DEFAULT 0 CHECK (tier BETWEEN 0 AND 5),
      group_no int NOT NULL CHECK (group_no > 0),
      rating int NOT NULL DEFAULT 1000 CHECK (rating >= 1000),
      ticket_day date NOT NULL,
      tickets_used smallint NOT NULL DEFAULT 0 CHECK (tickets_used BETWEEN 0 AND 10),
      active_match uuid REFERENCES ranked_match(id),
      cycle_matches int NOT NULL DEFAULT 0,
      cycle_wins int NOT NULL DEFAULT 0,
      cycle_places int NOT NULL DEFAULT 0
    )`);
    await q.query('CREATE INDEX ranked_player_group ON ranked_player(tier, group_no)');
    await q.query('CREATE INDEX ranked_player_match ON ranked_player(active_match) WHERE active_match IS NOT NULL');
    await q.query(`CREATE TABLE ranked_match_player (
      match_id uuid REFERENCES ranked_match(id) ON DELETE CASCADE,
      player_id uuid REFERENCES player(id) ON DELETE CASCADE,
      place smallint CHECK (place BETWEEN 1 AND 4),
      points smallint CHECK (points >= 0),
      PRIMARY KEY (match_id, player_id)
    )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE ranked_match_player, ranked_player, ranked_match, ranked_cycle');
  }
}
