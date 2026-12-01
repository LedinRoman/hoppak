import { MigrationInterface, QueryRunner } from 'typeorm';

export class DailyTaskCatalog1795820000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE daily_task_catalog (
      id int GENERATED ALWAYS AS IDENTITY (START WITH 0 MINVALUE 0) PRIMARY KEY,
      objective text NOT NULL,
      map_id text,
      hero_id text,
      mob_id text,
      booster_key text,
      scope text NOT NULL CHECK (scope IN ('day', 'run')),
      target int NOT NULL CHECK (target > 0),
      difficulty text NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
      title_ru text NOT NULL,
      reward_coins int NOT NULL CHECK (reward_coins > 0),
      review_status text NOT NULL DEFAULT 'proposed' CHECK (review_status IN ('proposed', 'approved', 'rejected')),
      CHECK (objective <> 'kill_mob' OR target >= 6),
      CHECK (objective NOT IN ('kill_mobs', 'ability_kills') OR target >= 10),
      CHECK (objective NOT IN ('ability_uses', 'ability_kills') OR difficulty IN ('medium', 'hard'))
    )`);
    // The map roster follows 01_core.tsx and includes the mobs counted by killMob in 02_world.tsx.
    await q.query(`WITH maps (id, location, mob_ids) AS (VALUES
      ('city', 'в Городе', ARRAY['blob', 'trash', 'bat', 'ufo']),
      ('jungle', 'в Джунглях', ARRAY['frog', 'parrot', 'snake', 'bat', 'monkey']),
      ('ice', 'на Леднике', ARRAY['penguin', 'owl', 'frost']),
      ('lava', 'на Вулкане', ARRAY['armadillo', 'salamander', 'ashray', 'cinderspirit']),
      ('aqua', 'в Океане', ARRAY['crab', 'ray', 'bob', 'puffer']),
      ('space', 'в Космосе', ARRAY['alien', 'ufo', 'comet'])
    ), map_options AS (
      SELECT id, ' ' || location AS phrase FROM maps UNION ALL SELECT NULL, ''
    ), heroes (id, name) AS (VALUES
      ('pilot', 'Капитана'), ('pirate', 'Пирата'), ('ninja', 'Ниндзя'),
      ('robot', 'Робота'), ('mage', 'Мага'), ('knight', 'Рыцаря')
    ), hero_options AS (
      SELECT id, ' за ' || name AS phrase FROM heroes UNION ALL SELECT NULL, ''
    ), mobs (id, plural) AS (VALUES
      ('blob', 'слизней'), ('trash', 'бачков'), ('bat', 'мышей'), ('ufo', 'НЛО'),
      ('frog', 'лягушек'), ('parrot', 'попугаев'), ('snake', 'змей'), ('monkey', 'обезьян'),
      ('penguin', 'пингвинов'), ('owl', 'сов'), ('frost', 'ледяных духов'),
      ('armadillo', 'базальтовых броненосцев'), ('salamander', 'саламандр'),
      ('ashray', 'пепельных скатов'), ('cinderspirit', 'угольных духов'),
      ('crab', 'крабов'), ('ray', 'скатов'), ('bob', 'медуз'), ('puffer', 'рыб-ежей'),
      ('alien', 'пришельцев'), ('comet', 'комет')
    ), boosters (key, phrase) AS (VALUES
      (NULL, 'любой бустер'), ('item:second-life', '«Вторую жизнь»'),
      ('item:start-boost', '«Ракетный старт»'), ('item:coolant', '«Охладитель»')
    ), scopes (scope, phrase) AS (VALUES ('day', ''), ('run', ' за один забег')),
    candidates (objective, map_id, hero_id, mob_id, booster_key, scope, target, difficulty, title_ru) AS (
      SELECT 'height', map.id, hero.id, NULL, NULL, 'run', n,
        CASE WHEN n <= 1400 THEN 'easy' WHEN n <= 2200 THEN 'medium' ELSE 'hard' END,
        format('Достичь %s м%s%s за один забег', n, map.phrase, hero.phrase)
      FROM map_options map CROSS JOIN hero_options hero CROSS JOIN generate_series(1000, 3000, 100) AS n

      UNION ALL
      SELECT 'kill_mobs', map.id, NULL, NULL, NULL, 'day', n,
        CASE WHEN n <= 14 THEN 'easy' WHEN n <= 22 THEN 'medium' ELSE 'hard' END,
        format('Убить %s %s%s', n,
          CASE WHEN n % 10 = 1 AND n % 100 <> 11 THEN 'моба' ELSE 'мобов' END, map.phrase)
      FROM map_options map CROSS JOIN generate_series(10, 30) AS n

      UNION ALL
      SELECT 'kill_mob', map.id, NULL, mob.id, NULL, 'day', n,
        CASE WHEN n <= 9 THEN 'medium' ELSE 'hard' END,
        format('Убить %s %s%s', n, mob.plural, map.phrase)
      FROM map_options map JOIN mobs mob ON map.id IS NULL OR EXISTS (
        SELECT 1 FROM maps WHERE maps.id = map.id AND mob.id = ANY(maps.mob_ids)
      ) CROSS JOIN generate_series(6, 15) AS n

      UNION ALL
      SELECT 'ranked_runs', NULL, NULL, NULL, NULL, 'day', n,
        CASE n WHEN 3 THEN 'easy' WHEN 4 THEN 'medium' ELSE 'hard' END,
        format('Сыграть %s рейтинговых %s', n, CASE WHEN n < 5 THEN 'матча' ELSE 'матчей' END)
      FROM generate_series(3, 5) AS n

      UNION ALL
      SELECT 'use_booster', NULL, NULL, NULL, booster.key, 'day', n,
        CASE n WHEN 1 THEN 'easy' WHEN 2 THEN 'medium' ELSE 'hard' END,
        format('Использовать %s %s %s', booster.phrase, n, CASE n WHEN 1 THEN 'раз' ELSE 'раза' END)
      FROM boosters booster CROSS JOIN generate_series(1, 3) AS n

      UNION ALL
      SELECT 'collect_coins', map.id, NULL, NULL, NULL, scope.scope, n,
        CASE WHEN scope.scope = 'run' THEN 'hard' WHEN n <= 30 THEN 'easy' WHEN n <= 60 THEN 'medium' ELSE 'hard' END,
        format('Подобрать %s монет%s%s', n, map.phrase, scope.phrase)
      FROM map_options map CROSS JOIN scopes scope CROSS JOIN generate_series(20, 100, 5) AS n

      UNION ALL
      SELECT 'ability_uses', NULL, NULL, NULL, NULL, 'day', n,
        CASE WHEN n <= 6 THEN 'medium' ELSE 'hard' END,
        format('Применить способность героя %s %s', n, CASE WHEN n < 5 THEN 'раза' ELSE 'раз' END)
      FROM generate_series(3, 10) AS n

      UNION ALL
      SELECT 'ability_kills', NULL, NULL, NULL, NULL, scope.scope, n, 'hard',
        format('Убить %s мобов способностью героя%s', n, scope.phrase)
      FROM scopes scope CROSS JOIN generate_series(10, 15) AS n

      UNION ALL
      SELECT 'hero_runs', NULL, hero.id, NULL, NULL, 'day', n,
        CASE WHEN n <= 4 THEN 'easy' WHEN n <= 7 THEN 'medium' ELSE 'hard' END,
        format('Сыграть %s %s за %s', n, CASE WHEN n < 5 THEN 'забега' ELSE 'забегов' END, hero.name)
      FROM heroes hero CROSS JOIN generate_series(3, 10) AS n
    )
    INSERT INTO daily_task_catalog (objective, map_id, hero_id, mob_id, booster_key, scope, target, difficulty, title_ru, reward_coins)
    SELECT objective, map_id, hero_id, mob_id, booster_key, scope, target, difficulty, title_ru,
      CASE difficulty WHEN 'easy' THEN 50 WHEN 'medium' THEN 75 ELSE 100 END
    FROM candidates
    ORDER BY array_position(ARRAY['height', 'kill_mobs', 'kill_mob', 'ranked_runs', 'use_booster',
      'collect_coins', 'ability_uses', 'ability_kills', 'hero_runs'], objective),
      map_id COLLATE "C" NULLS FIRST, hero_id COLLATE "C" NULLS FIRST, mob_id COLLATE "C",
      booster_key COLLATE "C" NULLS FIRST, scope COLLATE "C", target`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE daily_task_catalog');
  }
}
