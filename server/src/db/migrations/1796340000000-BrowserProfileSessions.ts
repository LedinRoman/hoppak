import { MigrationInterface, QueryRunner } from 'typeorm';

export class BrowserProfileSessions1796340000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "player_auth"
      ADD COLUMN "browser_token_hash" varchar(64),
      ADD COLUMN "previous_browser_token_hash" varchar(64)`);
    await queryRunner.query(`CREATE UNIQUE INDEX "player_auth_browser_token_hash_idx"
      ON "player_auth" ("browser_token_hash") WHERE "browser_token_hash" IS NOT NULL`);
    await queryRunner.query(`CREATE INDEX "player_auth_previous_browser_token_hash_idx"
      ON "player_auth" ("previous_browser_token_hash")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "player_auth_previous_browser_token_hash_idx"`);
    await queryRunner.query(`DROP INDEX "player_auth_browser_token_hash_idx"`);
    await queryRunner.query(`ALTER TABLE "player_auth"
      DROP COLUMN "previous_browser_token_hash", DROP COLUMN "browser_token_hash"`);
  }
}
