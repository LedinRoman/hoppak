import { MigrationInterface, QueryRunner } from 'typeorm';

const original = "'profile', 'pilot', 'pirate', 'ninja', 'robot', 'mage', 'knight'";
const cups = "'league:wood', 'league:stone', 'league:copper', 'league:silver', 'league:gold', 'league:diamond'";
const duels = "'duel:1', 'duel:10', 'duel:50', 'duel:100', 'duel:250', 'duel:500', 'duel:1000'";

export class DuelAvatarAchievements1797062600000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE player
      ADD COLUMN avatar_notices text[] NOT NULL DEFAULT '{}',
      DROP CONSTRAINT player_profile_avatar_check,
      ADD CONSTRAINT player_profile_avatar_check CHECK (profile_avatar IN (${original}, ${cups}, ${duels}))`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`UPDATE player SET profile_avatar = NULL WHERE profile_avatar IN (${duels})`);
    await q.query(`ALTER TABLE player
      DROP COLUMN avatar_notices,
      DROP CONSTRAINT player_profile_avatar_check,
      ADD CONSTRAINT player_profile_avatar_check CHECK (profile_avatar IN (${original}, ${cups}))`);
  }
}
