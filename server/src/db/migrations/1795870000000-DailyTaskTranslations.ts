import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');

export class DailyTaskTranslations1795870000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = originalGameTranslationLocales;
    for (const locale of locales) {
      const dictionary: Record<string, string | Record<string, string>> =
        JSON.parse(await readFile(resolve(directory, `${locale}.json`), 'utf8'));
      const rows = Object.entries(dictionary)
        .filter(([key]) => key.startsWith('daily.'))
        .flatMap(([key, message]) => (typeof message === 'string' ? [['', message]] : Object.entries(message))
          .map(([form, value]) => ({ key, form, value })));
      await q.query(`INSERT INTO public.game_translation (key, locale, form, value, default_value, max_len)
        SELECT key, $1, form, value, value, LEAST(300, GREATEST(32, char_length(value) + 12))
        FROM jsonb_to_recordset($2::jsonb) AS messages(key text, form text, value text)
        ON CONFLICT (key, locale, form) DO NOTHING`, [locale, JSON.stringify(rows)]);
    }
  }

  async down(): Promise<void> {
    // Some installations seeded the same keys in the locale migration.
  }
}
