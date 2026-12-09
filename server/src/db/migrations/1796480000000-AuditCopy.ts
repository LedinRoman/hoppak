import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const directory = resolve(__dirname, '../../../../game/i18n');
// Other locales fall back to English until translators fill them in.
const locales = ['en', 'ru'];
const keys = [
  'login.title', 'login.day', 'login.claim', 'login.streak', 'login.come_back',
  'menu.unlock_after', 'menu.unlock_free', 'menu.unlock_confirm_free',
  'results.goal_left', 'results.goal_met',
  'tutorial.fallen', 'tutorial.finish_goal',
  'tutorial.left.body', 'tutorial.left.drag', 'tutorial.right.body', 'tutorial.right.drag', 'tutorial.stomp.body',
];

/** Shorter onboarding copy, results goal line, locked map hints and the daily login reward. */
export class AuditCopy1796480000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const messages = (await Promise.all(locales.map(async locale => {
      const dictionary = JSON.parse(await readFile(resolve(directory, locale + '.json'), 'utf8'));
      return keys.map(key => {
        const value = dictionary[key];
        if (typeof value !== 'string' || !value.trim()) throw new Error('Missing ' + key + ' translation for ' + locale);
        return { key, locale, value };
      });
    }))).flat();

    // Published overrides stay; untouched rows take the new copy.
    await queryRunner.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
      SELECT key, locale, '', value, value, LEAST(300, GREATEST(32, char_length(value) + 12))
      FROM jsonb_to_recordset($1::jsonb) AS messages(key text, locale text, value text)
      ON CONFLICT (key, locale, form) DO UPDATE SET
        value = CASE WHEN existing.value = existing.default_value THEN EXCLUDED.value ELSE existing.value END,
        default_value = EXCLUDED.default_value,
        max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [JSON.stringify(messages)]);
  }

  async down(): Promise<void> {
    // Keep the copy on rollback: older clients read the same keys.
  }
}
