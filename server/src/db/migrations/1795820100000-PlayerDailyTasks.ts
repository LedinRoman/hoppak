import { MigrationInterface, QueryRunner } from 'typeorm';

export const originalDailyTaskAssignments = `
      WITH inventory AS (
        SELECT p.id, (now() AT TIME ZONE 'Europe/Moscow')::date AS day,
          coalesce(s.purchases, p.purchases) AS owned
        FROM player p LEFT JOIN daily_start_inventory s ON s.player_id = p.id
          AND s.day = (now() AT TIME ZONE 'Europe/Moscow')::date
        WHERE p.merged_into IS NULL
      ), players AS MATERIALIZED (
        SELECT id, day,
          CASE WHEN owned @> '{"map:jungle":1,"map:ice":1,"map:lava":1,"map:aqua":1,"map:space":1}'
            THEN '{"map:jungle":1,"map:ice":1,"map:lava":1,"map:aqua":1,"map:space":1}'::jsonb
            ELSE owned END AS kit
        FROM inventory
      ), decks AS MATERIALIZED (
        SELECT cohort.*, pick.task_id FROM (SELECT DISTINCT day, kit FROM players) cohort
        CROSS JOIN LATERAL (
          SELECT id AS task_id FROM (
            SELECT c.id, md5(cohort.day::text || ':' || c.id::text) AS score,
              row_number() OVER (PARTITION BY c.objective ORDER BY md5(cohort.day::text || ':' || c.id::text), c.id) AS category_rank
            FROM daily_task_catalog c
            WHERE (c.map_id IS NULL OR c.map_id = 'city' OR cohort.kit ->> ('map:' || c.map_id) = '1')
              AND (c.hero_id IS NULL OR c.hero_id = 'pilot' OR cohort.kit ->>
                ('char:' || (array_position(ARRAY['pilot','pirate','ninja','robot','mage','knight'], c.hero_id) - 1)) = '1')
              AND (c.mob_id IS NULL OR c.map_id IS NOT NULL OR EXISTS (
                SELECT FROM daily_task_catalog habitat WHERE habitat.mob_id = c.mob_id
                AND (habitat.map_id = 'city' OR cohort.kit ->> ('map:' || habitat.map_id) = '1')))
              AND (c.objective <> 'ranked_runs' OR cohort.kit @> '{"map:jungle":1,"map:ice":1,"map:lava":1,"map:aqua":1,"map:space":1}')
              AND (c.objective <> 'use_booster' OR c.target <= (
                SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(cohort.kit)
                WHERE key IN ('item:second-life','item:start-boost','item:coolant') AND (c.booster_key IS NULL OR key = c.booster_key)))
          ) eligible ORDER BY category_rank, score, id LIMIT 3
        ) pick
      )
      SELECT p.id AS player_id, p.day AS task_day, c.id AS task_id, c.title_ru, c.objective,
        c.scope, c.target, c.map_id, c.hero_id, c.mob_id, c.booster_key, c.difficulty, c.reward_coins
      FROM players p JOIN decks d USING (day, kit) JOIN daily_task_catalog c ON c.id = d.task_id
`;

export class PlayerDailyTasks1795820100000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT FROM daily_task_catalog WHERE review_status <> 'proposed') THEN
          RAISE EXCEPTION 'Catalog has individual review decisions; review before migrating';
        END IF;
      END $$;
      DELETE FROM daily_task_catalog WHERE id BETWEEN 1869 AND 1876 AND objective = 'ability_uses';
      UPDATE daily_task_catalog SET
        difficulty = CASE WHEN target <= 45 THEN 'easy' WHEN target <= 80 THEN 'medium' ELSE 'hard' END,
        reward_coins = CASE WHEN target <= 45 THEN 50 WHEN target <= 80 THEN 75 ELSE 100 END
      WHERE objective = 'collect_coins';
      ALTER TABLE daily_task_catalog DROP COLUMN review_status;

      -- Keep the day's starting inventory if it changes. At most one row per player.
      CREATE TABLE daily_start_inventory (
        player_id uuid PRIMARY KEY REFERENCES player(id) ON DELETE CASCADE,
        day date NOT NULL, purchases jsonb NOT NULL
      );
      CREATE FUNCTION freeze_daily_inventory() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO daily_start_inventory VALUES (OLD.id, (now() AT TIME ZONE 'Europe/Moscow')::date, OLD.purchases)
        ON CONFLICT (player_id) DO UPDATE SET day = excluded.day, purchases = excluded.purchases
        WHERE daily_start_inventory.day < excluded.day;
        RETURN NEW;
      END $$;
      CREATE TRIGGER freeze_daily_inventory BEFORE UPDATE OF purchases ON player
        FOR EACH ROW WHEN (OLD.purchases IS DISTINCT FROM NEW.purchases) EXECUTE FUNCTION freeze_daily_inventory();

      CREATE VIEW player_daily_tasks AS
      ${originalDailyTaskAssignments};
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP VIEW player_daily_tasks;
      DROP TRIGGER freeze_daily_inventory ON player;
      DROP FUNCTION freeze_daily_inventory();
      DROP TABLE daily_start_inventory;
      ALTER TABLE daily_task_catalog ADD COLUMN review_status text NOT NULL DEFAULT 'proposed'
        CHECK (review_status IN ('proposed','approved','rejected'));
      UPDATE daily_task_catalog SET difficulty = CASE WHEN scope='run' OR target>60 THEN 'hard' WHEN target>30 THEN 'medium' ELSE 'easy' END,
        reward_coins = CASE WHEN scope='run' OR target>60 THEN 100 WHEN target>30 THEN 75 ELSE 50 END WHERE objective='collect_coins';
      INSERT INTO daily_task_catalog(id,objective,scope,target,difficulty,title_ru,reward_coins) OVERRIDING SYSTEM VALUE
      SELECT 1866+n,'ability_uses','day',n,CASE WHEN n<=6 THEN 'medium' ELSE 'hard' END,
        format('Применить способность героя %s %s',n,CASE WHEN n<5 THEN 'раза' ELSE 'раз' END),
        CASE WHEN n<=6 THEN 75 ELSE 100 END FROM generate_series(3,10) n;
    `);
  }
}
