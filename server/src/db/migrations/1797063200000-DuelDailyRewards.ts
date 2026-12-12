import { MigrationInterface, QueryRunner } from 'typeorm';

export class DuelDailyRewards1797063200000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE duel_daily_reward (
        player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
        reward_day date NOT NULL,
        goal integer NOT NULL CHECK (goal > 0),
        match_id uuid NOT NULL,
        coins integer NOT NULL CHECK (coins >= 0),
        fragments jsonb NOT NULL CHECK (jsonb_typeof(fragments) = 'object'),
        PRIMARY KEY (player_id, reward_day, goal),
        UNIQUE (match_id, goal)
      )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE duel_daily_reward');
  }
}
