import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';

const directory = resolve(__dirname, '../../../../game/i18n');
type Dictionary = Record<string, string | Record<string, string>>;

async function readCatalog<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(resolve(directory, `${file}.json`), 'utf8')) as T;
}

export class GameTranslationLocales1795830000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = Object.keys(await readCatalog<Record<string, string>>('locales'));
    if (locales.some(locale => !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(locale))) throw new Error('Invalid game locale');
    const allowed = locales.map(locale => `'${locale}'`).join(', ');
    await q.query(`ALTER TABLE public.game_translation
      DROP CONSTRAINT game_translation_locale_check,
      ADD CONSTRAINT game_translation_locale_check CHECK (locale IN (${allowed})),
      DROP CONSTRAINT game_translation_form_check,
      ADD CONSTRAINT game_translation_form_check CHECK (form IN ('', 'zero', 'one', 'two', 'few', 'many', 'other'))`);
    await q.query(`ALTER TABLE public.game_translation_settings
      ALTER COLUMN default_locale SET DEFAULT 'en',
      DROP CONSTRAINT game_translation_settings_default_locale_check,
      ADD CONSTRAINT game_translation_settings_default_locale_check CHECK (default_locale IN (${allowed}))`);
    await q.query("UPDATE public.game_translation_settings SET default_locale = 'en'");

    for (const locale of locales) {
      const dictionary = await readCatalog<Dictionary>(locale);
      const rows = Object.entries(dictionary).flatMap(([key, message]) =>
        (typeof message === 'string' ? [['', message]] : Object.entries(message))
          .map(([form, value]) => ({ key, form, value })),
      );
      await q.query(`INSERT INTO public.game_translation (key, locale, form, value, default_value, max_len)
        SELECT key, $1, form, value, value, LEAST(300, GREATEST(32, char_length(value) + 12))
        FROM jsonb_to_recordset($2::jsonb) AS messages(key text, form text, value text)
        ON CONFLICT (key, locale, form) DO NOTHING`, [locale, JSON.stringify(rows)]);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query("DELETE FROM public.game_translation WHERE locale NOT IN ('en', 'ru')");
    await q.query("UPDATE public.game_translation_settings SET default_locale = 'en' WHERE default_locale NOT IN ('en', 'ru')");
    await q.query(`ALTER TABLE public.game_translation
      DROP CONSTRAINT game_translation_locale_check,
      ADD CONSTRAINT game_translation_locale_check CHECK (locale IN ('ru', 'en')),
      DROP CONSTRAINT game_translation_form_check,
      ADD CONSTRAINT game_translation_form_check CHECK (form IN ('', 'one', 'few', 'many', 'other'))`);
    await q.query(`ALTER TABLE public.game_translation_settings
      ALTER COLUMN default_locale DROP DEFAULT,
      DROP CONSTRAINT game_translation_settings_default_locale_check,
      ADD CONSTRAINT game_translation_settings_default_locale_check CHECK (default_locale IN ('ru', 'en'))`);
  }
}
