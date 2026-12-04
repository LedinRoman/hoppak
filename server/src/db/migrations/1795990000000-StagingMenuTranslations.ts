import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');
const keys = new Set([
  'lobby.participants',
  'menu.balance',
  'menu.balance_label',
  'menu.buy_price',
  'menu.campaign_maps',
  'menu.coins_label',
  'menu.coming_helm',
  'menu.coming_hood',
  'menu.coming_soon',
  'menu.complete_previous_map',
  'menu.friendly_match',
  'menu.hero_locked',
  'menu.hero_select',
  'menu.heroes_title',
  'menu.invitation',
  'menu.next_hero',
  'menu.open_failed',
  'menu.play_modes',
  'menu.previous_hero',
  'menu.unlock_price',
  'profile.avatar',
  'results.share',
  'results.share_text',
  'settings.controls',
  'settings.effects',
  'settings.language_label',
  'settings.motion_unavailable',
  'settings.music',
  'settings.tilt',
  'settings.vibration_label',
  'shop.league_ticket',
  'shop.quantity',
  'shop.quantity_less',
  'shop.quantity_more',
  'social.remove'
]);

export class StagingMenuTranslations1795990000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = originalGameTranslationLocales;
    for (const locale of locales) {
      const dictionary: Record<string, string | Record<string, string>> =
        JSON.parse(await readFile(resolve(directory, `${locale}.json`), 'utf8'));
      const messages = Object.entries(dictionary)
        .filter(([key]) => keys.has(key))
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
