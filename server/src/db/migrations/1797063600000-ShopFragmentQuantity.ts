import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const directory = resolve(__dirname, '../../../../game/i18n');
const key = 'shop.fragments_description';

export class ShopFragmentQuantity1797063600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const locales = Object.keys(JSON.parse(await readFile(resolve(directory, 'locales.json'), 'utf8')));
    const descriptions = await Promise.all(locales.map(async locale => {
      const dictionary: Record<string, unknown> = JSON.parse(await readFile(resolve(directory, locale + '.json'), 'utf8'));
      const value = dictionary[key];
      if (typeof value !== 'string' || !value.includes('{n}')) {
        throw new Error('Missing fragment pack description for ' + locale);
      }
      return { locale, value };
    }));

    await queryRunner.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
      SELECT $1, locale, '', value, value, GREATEST(32, char_length(value) + 12)
      FROM jsonb_to_recordset($2::jsonb) AS messages(locale text, value text)
      ON CONFLICT (key, locale, form) DO UPDATE SET
        value = CASE WHEN existing.value = existing.default_value THEN EXCLUDED.value ELSE existing.value END,
        default_value = EXCLUDED.default_value,
        max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [key, JSON.stringify(descriptions)]);
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
