import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const directory = resolve(__dirname, '../../../../game/i18n');
const locales = ['ru', 'en', 'bn', 'fil'];
const descriptionKeys = ['hero.pirate.hook_mob', 'hero.effect.pirate'];
const reachKey = 'hero.star_effect.pirate.2';

export class PirateHookTranslations1797063100000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const messages = (await Promise.all(locales.map(async locale => {
      const dictionary = JSON.parse(await readFile(resolve(directory, locale + '.json'), 'utf8'));
      const keys = locale === 'ru' || locale === 'en' ? [...descriptionKeys, reachKey] : descriptionKeys;
      return keys.map(key => {
        const value = dictionary[key];
        if (typeof value !== 'string' || !value.trim()) throw new Error('Missing ' + key + ' translation for ' + locale);
        return { key, locale, value };
      });
    }))).flat();

    await queryRunner.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
      SELECT key, locale, '', value, value, GREATEST(32, char_length(value) + 12)
      FROM jsonb_to_recordset($1::jsonb) AS messages(key text, locale text, value text)
      ON CONFLICT (key, locale, form) DO UPDATE SET
        value = CASE WHEN existing.key = $2 OR existing.value = existing.default_value
                     THEN EXCLUDED.value ELSE existing.value END,
        default_value = EXCLUDED.default_value,
        max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [JSON.stringify(messages), reachKey]);
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
