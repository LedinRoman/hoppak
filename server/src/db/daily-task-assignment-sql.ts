export const originalScopedDailyTaskKit = `CASE WHEN owned @> '{"map:jungle":1,"map:ice":1,"map:lava":1,"map:aqua":1,"map:space":1}'
            THEN '{"map:jungle":1,"map:ice":1,"map:lava":1,"map:aqua":1,"map:space":1}'::jsonb
            ELSE owned END`;

export function scopedDailyTaskAssignmentsSql(kit: string, replace = false, retireUnavailableMobs = false,
  newcomerEasy = false): string {
  const catalog = retireUnavailableMobs
    ? `(SELECT * FROM daily_task_catalog
        WHERE (map_id, mob_id) IS DISTINCT FROM ('city', 'ufo')
          AND (map_id, mob_id) IS DISTINCT FROM ('jungle', 'bat'))`
    : 'daily_task_catalog';
  return `
      CREATE ${replace ? 'OR REPLACE ' : ''}FUNCTION daily_task_assignments(wanted_player uuid) RETURNS TABLE (
        player_id uuid, task_day date, task_id integer, title_ru text, objective text,
        scope text, target integer, map_id text, hero_id text, mob_id text, booster_key text,
        difficulty text, reward_coins integer
      )
      LANGUAGE sql STABLE AS $assignments$
      WITH inventory AS (
        SELECT p.id, (now() AT TIME ZONE 'Europe/Moscow')::date AS day,
          coalesce(s.purchases, p.purchases) AS owned
        FROM player p LEFT JOIN daily_start_inventory s ON s.player_id = p.id
          AND s.day = (now() AT TIME ZONE 'Europe/Moscow')::date
        WHERE p.merged_into IS NULL AND (wanted_player IS NULL OR p.id = wanted_player)
      ), players AS MATERIALIZED (
        SELECT id, day, ${kit} AS kit
        FROM inventory
      ), decks AS MATERIALIZED (
        SELECT cohort.*, pick.task_id FROM (SELECT DISTINCT day, kit FROM players) cohort
        CROSS JOIN LATERAL (
          WITH habitats AS MATERIALIZED (
            SELECT DISTINCT mob_id FROM ${catalog} habitat
            WHERE mob_id IS NOT NULL AND (map_id = 'city' OR cohort.kit ->> ('map:' || map_id) = '1')
          )
          SELECT id AS task_id FROM (
            SELECT c.id, md5(cohort.day::text || ':' || c.id::text) AS score,
              row_number() OVER (PARTITION BY c.objective ORDER BY md5(cohort.day::text || ':' || c.id::text), c.id) AS category_rank
            FROM ${catalog} c
            WHERE (c.map_id IS NULL OR c.map_id = 'city' OR cohort.kit ->> ('map:' || c.map_id) = '1')
              AND (c.hero_id IS NULL OR c.hero_id = 'pilot' OR cohort.kit ->>
                ('char:' || (array_position(ARRAY['pilot','pirate','ninja','robot','mage','knight'], c.hero_id) - 1)) = '1')
              AND (c.mob_id IS NULL OR c.map_id IS NOT NULL OR EXISTS (
                SELECT FROM habitats WHERE habitats.mob_id = c.mob_id))
              AND (c.objective <> 'ranked_runs' OR cohort.kit @> '{"map:jungle":1,"map:ice":1,"map:lava":1,"map:aqua":1,"map:space":1}')${newcomerEasy ? `
              -- Until the City goal opens the Jungle, every height task (1000 m and up) is out of reach.
              AND (cohort.kit ->> 'map:jungle' = '1' OR (c.difficulty = 'easy' AND c.objective <> 'height'))` : ''}
              AND (c.objective <> 'use_booster' OR c.target <= (
                SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(cohort.kit)
                WHERE key IN ('item:second-life','item:start-boost','item:coolant') AND (c.booster_key IS NULL OR key = c.booster_key)))
          ) eligible ORDER BY category_rank, score, id LIMIT 3
        ) pick
      )
      SELECT p.id AS player_id, p.day AS task_day, c.id AS task_id, c.title_ru, c.objective,
        c.scope, c.target, c.map_id, c.hero_id, c.mob_id, c.booster_key, c.difficulty, c.reward_coins
      FROM players p JOIN decks d USING (day, kit) JOIN daily_task_catalog c ON c.id = d.task_id
      $assignments$;`;
}
