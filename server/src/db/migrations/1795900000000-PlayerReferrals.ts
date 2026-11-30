import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerReferrals1795900000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE player ADD COLUMN registration_referrer uuid');
    await q.query(`
      CREATE TABLE player_referral (
        invitee_id uuid PRIMARY KEY REFERENCES player_telegram(player_id),
        inviter_id uuid NOT NULL REFERENCES player(id),
        coins integer NOT NULL CHECK (coins >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (invitee_id <> inviter_id)
      )
    `);
    await q.query('CREATE INDEX player_referral_inviter_idx ON player_referral (inviter_id)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE player_referral');
    await q.query('ALTER TABLE player DROP COLUMN registration_referrer');
  }
}
