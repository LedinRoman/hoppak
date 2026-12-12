import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');
const locales = [...originalGameTranslationLocales, 'bn', 'fil'];
const keys = [
  'settings.other_player_skins',
  'shop.categories',
  'shop.category.boosts',
  'shop.category.looks',
  'shop.category.animations',
  'shop.category.other',
  'shop.fragments_title',
  'shop.fragments_description',
  'shop.fragments_reward',
  'shop.fragments_done',
  'shop.looks_heroes',
  'shop.animations_heroes',
  'shop.animations_common',
  'shop.animations_empty',
  'shop.skin_classic',
  'shop.skin_ghost',
  'shop.skin_ashen',
  'shop.skin_equip',
  'shop.skin_in_use',
  'shop.skin_buy',
  'shop.skin_failed',
  'shop.skin_hero_locked',
  'shop.skin_unlock_first',
  'shop.preview_try',
];

export class PlayerLooksTranslations1797063400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const catalogs = await Promise.all(locales.map(async locale => {
      const dictionary: Record<string, unknown> = JSON.parse(await readFile(resolve(directory, locale + '.json'), 'utf8'));
      return keys.map(key => {
        const value = dictionary[key];
        if (typeof value !== 'string' || !value.trim()) throw new Error('Missing ' + key + ' translation for ' + locale);
        return { key, locale, value };
      });
    }));

    await queryRunner.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
      SELECT key, locale, '', value, value, GREATEST(32, char_length(value) + 12)
      FROM jsonb_to_recordset($1::jsonb) AS messages(key text, locale text, value text)
      ON CONFLICT (key, locale, form) DO UPDATE SET
        value = CASE WHEN existing.value = existing.default_value THEN EXCLUDED.value ELSE existing.value END,
        default_value = EXCLUDED.default_value,
        max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [JSON.stringify(catalogs.flat())]);
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
