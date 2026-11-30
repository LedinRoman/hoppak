import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerRegistrationUtm1795890000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player ADD COLUMN registration_utm jsonb');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player DROP COLUMN registration_utm');
  }
}
