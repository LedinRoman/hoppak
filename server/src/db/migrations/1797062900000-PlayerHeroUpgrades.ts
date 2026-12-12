import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerHeroUpgrades1797062900000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TABLE player ADD COLUMN hero_upgrades jsonb NOT NULL DEFAULT '{}'::jsonb");
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player DROP COLUMN hero_upgrades');
  }
}
