import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const directory = resolve(__dirname, '../../../../game/i18n');
const isStarKey = (key: string) => key.startsWith('hero.stars.') || key.startsWith('hero.star_effect.');

const terms: Record<string, Record<string, string>> = {
  en: { mob: 'monster', mobs: 'monsters' },
  ru: {
    моб: 'монстр', мобы: 'монстры', моба: 'монстра', мобов: 'монстров',
    мобу: 'монстру', мобом: 'монстром', мобе: 'монстре', мобам: 'монстрам',
    мобами: 'монстрами', мобах: 'монстрах',
    кулдаун: 'перезарядка', кулдауна: 'перезарядки', кулдауну: 'перезарядке',
    кулдауном: 'перезарядкой', кулдауне: 'перезарядке',
  },
};

function replaceTerms(text: string, locale: string): string {
  const words = terms[locale];
  const pattern = new RegExp('(?<![\\p{L}])(?:' + Object.keys(words).join('|') + ')(?![\\p{L}])', 'giu');
  return text.replace(pattern, source => {
    const replacement = words[source.toLowerCase()];
    if (source === source.toUpperCase()) return replacement.toUpperCase();
    if (source[0] === source[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
    return replacement;
  });
}

export class HeroStarTranslations1797063500000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const locales = Object.keys(JSON.parse(await readFile(resolve(directory, 'locales.json'), 'utf8')));
    const english = JSON.parse(await readFile(resolve(directory, 'en.json'), 'utf8'));
    const keys = ['hero.ninja.ability', ...Object.keys(english).filter(isStarKey)];
    const messages = (await Promise.all(locales.map(async locale => {
      const dictionary: Record<string, unknown> = JSON.parse(await readFile(resolve(directory, locale + '.json'), 'utf8'));
      return keys.map(key => {
        const value = dictionary[key];
        if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${key} translation for ${locale}`);
        return { key, locale, value };
      });
    }))).flat();

    await queryRunner.query(`INSERT INTO public.game_translation AS existing (key, locale, form, value, default_value, max_len)
      SELECT key, locale, '', value, value, GREATEST(32, char_length(value) + 12)
      FROM jsonb_to_recordset($1::jsonb) AS messages(key text, locale text, value text)
      ON CONFLICT (key, locale, form) DO UPDATE SET
        value = CASE WHEN existing.value = existing.default_value THEN EXCLUDED.value ELSE existing.value END,
        default_value = EXCLUDED.default_value,
        max_len = GREATEST(existing.max_len, EXCLUDED.max_len)`, [JSON.stringify(messages)]);

    const rows: {
      key: string; locale: string; form: string; value: string; default_value: string;
    }[] = await queryRunner.query(`SELECT key, locale, form, value, default_value FROM public.game_translation
      WHERE locale IN ('en','ru') AND (value ~* 'mob|моб|кулдаун' OR default_value ~* 'mob|моб|кулдаун') FOR UPDATE`);
    const updates = rows.flatMap(row => {
      const value = replaceTerms(row.value, row.locale);
      const defaultValue = replaceTerms(row.default_value, row.locale);
      return value === row.value && defaultValue === row.default_value ? [] : [{ ...row, value, default_value: defaultValue }];
    });
    await queryRunner.query(`UPDATE public.game_translation AS entry SET
        value = rewritten.value,
        default_value = rewritten.default_value,
        max_len = GREATEST(entry.max_len, char_length(rewritten.value) + 12, char_length(rewritten.default_value) + 12)
      FROM jsonb_to_recordset($1::jsonb) AS rewritten(key text, locale text, form text, value text, default_value text)
      WHERE entry.key = rewritten.key AND entry.locale = rewritten.locale AND entry.form = rewritten.form`, [JSON.stringify(updates)]);
  }

  async down(): Promise<void> {
    // Keep published translations on rollback.
  }
}
