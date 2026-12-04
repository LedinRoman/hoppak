import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const newLocales = ['bn', 'fil'] as const;
const directory = resolve(__dirname, '../../../../game/i18n');
type Dictionary = Record<string, string | Record<string, string>>;

export class BanglaFilipinoTranslations1796360000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const allowed = [...originalGameTranslationLocales, ...newLocales].map(locale => "'" + locale + "'").join(', ');
    await queryRunner.query("ALTER TABLE public.game_translation "
      + "DROP CONSTRAINT game_translation_locale_check, "
      + "ADD CONSTRAINT game_translation_locale_check CHECK (locale IN (" + allowed + "))");
    await queryRunner.query("ALTER TABLE public.game_translation_settings "
      + "DROP CONSTRAINT game_translation_settings_default_locale_check, "
      + "ADD CONSTRAINT game_translation_settings_default_locale_check CHECK (default_locale IN (" + allowed + "))");

    for (const locale of newLocales) {
      const file = await readFile(resolve(directory, locale + '.json'), 'utf8');
      const dictionary: Dictionary = JSON.parse(file);
      const rows = Object.entries(dictionary).flatMap(([key, message]) => {
        const forms = typeof message === 'string' ? [['', message]] : Object.entries(message);
        return forms.map(([form, value]) => ({ key, form, value }));
      });
      await queryRunner.query(
        'INSERT INTO public.game_translation (key, locale, form, value, default_value, max_len) '
        + "SELECT key, $1, form, value, value, LEAST(300, GREATEST(32, char_length(value) + 12)) "
        + "FROM jsonb_to_recordset($2::jsonb) AS messages(key text, form text, value text) "
        + "ON CONFLICT (key, locale, form) DO NOTHING", [locale, JSON.stringify(rows)]);
    }
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
