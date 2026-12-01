import { MigrationInterface, QueryRunner } from 'typeorm';

export class RankedLeagueBots1795790000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('SELECT pg_advisory_xact_lock(179575, 1)');
    await q.query(`CREATE TABLE ranked_bot (
      id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tier smallint NOT NULL CHECK (tier BETWEEN 0 AND 5),
      group_no int NOT NULL CHECK (group_no > 0),
      name text NOT NULL,
      kind smallint NOT NULL,
      rating int NOT NULL CHECK (rating % 5 = 0),
      UNIQUE (tier, group_no, name) DEFERRABLE INITIALLY DEFERRED
    )`);
    await q.query("ALTER TABLE ranked_match ADD COLUMN bot_ids int[] NOT NULL DEFAULT '{}'");
    await q.query("ALTER TABLE ranked_player ADD COLUMN joined_at timestamptz NOT NULL DEFAULT '-infinity'");
    await q.query('ALTER TABLE ranked_player ALTER COLUMN joined_at SET DEFAULT now()');
    await q.query('ALTER TABLE player_presence ADD COLUMN league_restart_after timestamptz');
    await q.query(`CREATE FUNCTION note_ranked_inactivity() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.last_seen_at > OLD.last_seen_at + interval '360 hours' THEN
          NEW.league_restart_after := OLD.last_seen_at + interval '360 hours';
        END IF;
        RETURN NEW;
      END
    $$`);
    await q.query(`CREATE TRIGGER player_presence_ranked_inactivity BEFORE UPDATE OF last_seen_at ON player_presence
      FOR EACH ROW EXECUTE FUNCTION note_ranked_inactivity()`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TRIGGER player_presence_ranked_inactivity ON player_presence');
    await q.query('DROP FUNCTION note_ranked_inactivity()');
    await q.query('ALTER TABLE player_presence DROP COLUMN league_restart_after');
    await q.query('ALTER TABLE ranked_player DROP COLUMN joined_at');
    await q.query('ALTER TABLE ranked_match DROP COLUMN bot_ids');
    await q.query('DROP TABLE ranked_bot');
  }
}
