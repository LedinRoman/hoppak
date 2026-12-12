import { MigrationInterface, QueryRunner } from 'typeorm';

export class DuelHistory1797062500000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('CREATE INDEX duel_result_player_history_idx ON duel_result (player_id, finished_at DESC, match_id DESC)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP INDEX duel_result_player_history_idx');
  }
}
