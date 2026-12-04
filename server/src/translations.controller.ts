import { Controller, Get, Header, Optional, Query, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { clientAddress } from './profile/client-ip';
import { browserLanguageFromCountry, countryOfIp } from './profile/geo';

type Row = { locale: string; key: string; form: string; value: string };

@Controller('api/translations')
export class TranslationsController {
  constructor(@Optional() private readonly db?: DataSource) {}

  @Get()
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'no-cache')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Query('locale') locale?: string) {
    if (locale === 'auto') {
      res.setHeader('Cache-Control', 'private, no-store');
      const ip = clientAddress(req.headers['x-forwarded-for'], req.socket?.remoteAddress);
      return { version: 1, locale: browserLanguageFromCountry(countryOfIp(ip)) };
    }

    const locales = typeof locale === 'string' && /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(locale) ? [locale] : ['ru', 'en'];
    const dictionaries: Record<string, Record<string, string | Record<string, string>>> = Object.create(null);
    for (const code of locales) dictionaries[code] = Object.create(null);
    let defaultLanguage: string | null = 'en';
    if (!this.db) return { version: 1, defaultLanguage, ...dictionaries };
    let rows: Row[];
    try {
      const [settings] = await this.db.query('SELECT default_locale FROM public.game_translation_settings');
      defaultLanguage = settings?.default_locale ?? 'en';
      rows = await this.db.query(
        'SELECT locale, key, form, value FROM public.game_translation WHERE locale = ANY($1::text[]) ORDER BY key, locale, form',
        [locales],
      );
    } catch {
      throw new ServiceUnavailableException('Translations unavailable');
    }
    for (const { locale, key, form, value } of rows) {
      if (!form) dictionaries[locale][key] = value;
      else {
        const plurals = (dictionaries[locale][key] ??= Object.create(null)) as Record<string, string>;
        plurals[form] = value;
      }
    }
    return { version: 1, defaultLanguage, ...dictionaries };
  }
}
