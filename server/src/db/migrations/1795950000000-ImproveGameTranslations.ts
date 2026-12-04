import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');
const keys = new Set([
  'campaign.unlock', 'map.locked', 'ency.heroes', 'ency.mobs', 'ency.bonuses',
  'shop.stock', 'start_boost.title', 'start_boost.shop_description',
  'second_life.title', 'second_life.shop_description', 'coolant.title', 'coolant.shop_description',
  'daily.claim_failed', 'daily.wallet_full',
]);

export class ImproveGameTranslations1795950000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = originalGameTranslationLocales;
    for (const locale of locales) {
      const dictionary: Record<string, string | Record<string, string>> =
        JSON.parse(await readFile(resolve(directory, `${locale}.json`), 'utf8'));
      const messages = Object.entries(dictionary)
        .filter(([key]) => keys.has(key) || key.startsWith('ency.blurb.map.') || key.startsWith('tutorial.'))
        .map(([key, value]) => ({ key, value }));

      await q.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
        SELECT key, $1, '', value, value, LEAST(300, GREATEST(32, char_length(value) + 12))
        FROM jsonb_to_recordset($2::jsonb) AS messages(key text, value text)
        ON CONFLICT (key, locale, form) DO UPDATE SET
          value = CASE WHEN existing.value = existing.default_value THEN EXCLUDED.value ELSE existing.value END,
          default_value = EXCLUDED.default_value,
          max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [locale, JSON.stringify(messages)]);
    }
  }

  async down(): Promise<void> {
    // Keep updated translations and any published overrides on rollback.
  }
}
