import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');
const locales = [...originalGameTranslationLocales, 'bn', 'fil'];
const key = 'league.city_required';

export class LeagueCityRequirementTranslation1796420000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const messages = await Promise.all(locales.map(async (locale) => {
      const dictionary: Record<string, string> =
        JSON.parse(await readFile(resolve(directory, locale + '.json'), 'utf8'));
      return { locale, value: dictionary[key] };
    }));

    await queryRunner.query(`INSERT INTO public.game_translation (key, locale, form, value, default_value, max_len)
      SELECT $1, locale, '', value, value, GREATEST(32, char_length(value) + 12)
      FROM jsonb_to_recordset($2::jsonb) AS messages(locale text, value text)
      ON CONFLICT (key, locale, form) DO NOTHING`, [key, JSON.stringify(messages)]);
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
