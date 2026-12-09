import { MigrationInterface, QueryRunner } from 'typeorm';

export class LoginRewardsAndFunnel1796470000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE player_login_reward (
      player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
      day date NOT NULL,
      streak smallint NOT NULL CHECK (streak BETWEEN 1 AND 7),
      coins integer NOT NULL CHECK (coins >= 0),
      item varchar(32),
      claimed_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (player_id, day)
    )`);
    await q.query(`COMMENT ON TABLE player_login_reward IS 'Ежедневная награда за вход: одна запись на игрока и московский день.'`);
    await q.query(`COMMENT ON COLUMN player_login_reward.streak IS 'День серии входов подряд, 1–7; после седьмого серия начинается заново.'`);
    await q.query(`COMMENT ON COLUMN player_login_reward.coins IS 'Начисленные монеты.'`);
    await q.query(`COMMENT ON COLUMN player_login_reward.item IS 'Выданный расходник, если он был в награде дня.'`);

    await q.query(`CREATE TABLE funnel_event (
      id bigserial PRIMARY KEY,
      player_id uuid REFERENCES player(id) ON DELETE CASCADE,
      session_id varchar(64) NOT NULL,
      event varchar(40) NOT NULL,
      at timestamptz NOT NULL,
      received_at timestamptz NOT NULL DEFAULT now(),
      client_version varchar(24) NOT NULL DEFAULT '',
      props jsonb
    )`);
    await q.query('CREATE INDEX funnel_event_event_at_idx ON funnel_event (event, at)');
    await q.query('CREATE INDEX funnel_event_session_idx ON funnel_event (session_id, at)');
    await q.query(`COMMENT ON TABLE funnel_event IS 'Шаги воронки клиента: загрузка, обучение, первый забег. Одна вкладка = одна сессия.'`);
    await q.query(`COMMENT ON COLUMN funnel_event.at IS 'Время события по часам клиента, ограниченное сервером до суток от приёма.'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE funnel_event');
    await q.query('DROP TABLE player_login_reward');
  }
}
