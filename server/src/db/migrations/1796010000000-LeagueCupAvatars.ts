import { MigrationInterface, QueryRunner } from 'typeorm';

const original = "'profile', 'pilot', 'pirate', 'ninja', 'robot', 'mage', 'knight'";
const cups = "'league:wood', 'league:stone', 'league:copper', 'league:silver', 'league:gold', 'league:diamond'";

export class LeagueCupAvatars1796010000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE player
      DROP CONSTRAINT player_profile_avatar_check,
      ADD CONSTRAINT player_profile_avatar_check CHECK (profile_avatar IN (${original}, ${cups}))`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`UPDATE player SET profile_avatar = NULL WHERE profile_avatar IN (${cups})`);
    await q.query(`ALTER TABLE player
      DROP CONSTRAINT player_profile_avatar_check,
      ADD CONSTRAINT player_profile_avatar_check CHECK (profile_avatar IN (${original}))`);
  }
}
