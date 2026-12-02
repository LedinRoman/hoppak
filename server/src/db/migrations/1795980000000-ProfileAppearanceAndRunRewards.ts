import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProfileAppearanceAndRunRewards1795980000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TABLE player ADD COLUMN profile_avatar text CHECK (profile_avatar IN ('profile','pilot','pirate','ninja','robot','mage','knight'))");
    await q.query('ALTER TABLE player_level_claim ADD COLUMN auto_run_id varchar(64)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player_level_claim DROP COLUMN auto_run_id');
    await q.query('ALTER TABLE player DROP COLUMN profile_avatar');
  }
}
