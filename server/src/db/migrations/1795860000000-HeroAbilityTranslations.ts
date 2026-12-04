import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const keys = ['hero.ninja.shurikens', 'hero.mage.magic_arrow'];
const directory = resolve(__dirname, '../../../../game/i18n');

export class HeroAbilityTranslations1795860000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = originalGameTranslationLocales;
    for (const locale of locales) {
      const dictionary = JSON.parse(await readFile(resolve(directory, `${locale}.json`), 'utf8'));
      for (const key of keys) {
        const value = dictionary[key];
        if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${locale} translation for ${key}`);
        await q.query(`INSERT INTO public.game_translation (key, locale, form, value, default_value, max_len)
          VALUES ($1, $2, '', $3, $3, LEAST(300, char_length($3) + 12))
          ON CONFLICT (key, locale, form) DO NOTHING`, [key, locale, value]);
      }
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DELETE FROM public.game_translation WHERE key = ANY($1::text[])', [keys]);
  }
}
