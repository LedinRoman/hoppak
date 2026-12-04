import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');
const keys = ['settings.display', 'settings.brightness', 'settings.contrast'];

export class DisplaySettingsTranslations1796330000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = originalGameTranslationLocales;
    for (const locale of locales) {
      const dictionary: Record<string, string> =
        JSON.parse(await readFile(resolve(directory, `${locale}.json`), 'utf8'));
      const messages = keys.map(key => ({ key, value: dictionary[key] }));

      await q.query(`INSERT INTO public.game_translation (key, locale, form, value, default_value, max_len)
        SELECT key, $1, '', value, value, GREATEST(32, char_length(value) + 12)
        FROM jsonb_to_recordset($2::jsonb) AS messages(key text, value text)
        ON CONFLICT (key, locale, form) DO NOTHING`, [locale, JSON.stringify(messages)]);
    }
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
