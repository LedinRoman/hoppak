import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';
import { originalGameTranslationLocales } from '../game-translation-locales';

const directory = resolve(__dirname, '../../../../game/i18n');
const keys = new Set([
  'hero.knight.guard_time',
  'hero.knight.ram_rise',
  'hero.knight.shield_ram',
  'hero.mage.rune',
  'hero.mage.rune_burst',
  'hero.mage.rune_rise',
  'hero.robot.overload_platforms',
  'hero.robot.overload_time',
  'hero.robot.overload_type',
  'leaderboard.title',
  'league.buy_in_shop',
  'league.campaign_required',
  'league.cancel',
  'league.demote',
  'league.no_tickets',
  'league.place_label',
  'league.promote',
  'league.rating_label',
  'league.rollover',
  'league.standings_update',
  'league.ticket_refill',
  'league.tickets_count',
  'league.unavailable',
  'lobby.bot_named',
  'lobby.bot_number',
  'lobby.code_format',
  'lobby.hero_label',
  'lobby.minimum_players',
  'lobby.retry_code',
  'menu.league_unlock_hint',
  'menu.next_map',
  'menu.previous_map',
  'play.sound',
  'play.spectating',
  'play.start_label',
  'play.watch_bot',
  'play.watch_player',
  'profile.login_note',
  'profile.overall_ranking',
  'profile.records_label',
  'profile.telegram_sign_in',
  'session.continue_here',
  'session.replaced_body',
  'session.replaced_browser',
  'session.replaced_title',
  'settings.reset_irreversible',
  'shop.in_stock',
  'shop.item_buy_failed',
  'shop.purchased',
  'shop.wait',
  'social.copied_label',
  'social.copy_failed',
  'social.friend_code',
]);

export class LeagueTicketShopTranslation1796020000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const locales = originalGameTranslationLocales;
    for (const locale of locales) {
      const dictionary: Record<string, string> =
        JSON.parse(await readFile(resolve(directory, `${locale}.json`), 'utf8'));
      const messages = Object.entries(dictionary)
        .filter(([key]) => keys.has(key) && typeof dictionary[key] === 'string')
        .map(([key, value]) => ({ key, value }));

      await q.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
        SELECT key, $1, '', value, value, GREATEST(32, char_length(value) + 12)
        FROM jsonb_to_recordset($2::jsonb) AS messages(key text, value text)
        ON CONFLICT (key, locale, form) DO UPDATE SET
          value = CASE WHEN existing.value = existing.default_value THEN EXCLUDED.value ELSE existing.value END,
          default_value = EXCLUDED.default_value,
          max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [locale, JSON.stringify(messages)]);
    }
  }

  async down(): Promise<void> {
    // Keep the new translations and any published overrides on rollback.
  }
}
