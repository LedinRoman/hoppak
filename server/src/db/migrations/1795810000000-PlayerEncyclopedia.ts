import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerEncyclopedia1795810000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE player_stats ADD COLUMN encyclopedia_mobs text[] NOT NULL DEFAULT '{}'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE player_stats DROP COLUMN encyclopedia_mobs`);
  }
}
