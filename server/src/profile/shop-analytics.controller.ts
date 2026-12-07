import { Body, Controller, Get, Headers, HttpException, HttpStatus, Optional, Post, Req } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { Request } from 'express';
import { bearerToken, cookieToken } from './auth';
import { CONSUMABLE_KEYS, ITEM_PRICES, SINGLE_TICKET_COINS, sanitizeRunId } from './limits';
import { ProfileService } from './profile.service';

const OFFERS = new Set([
  'item:start-boost', 'item:second-life', 'item:coolant',
  'hero:pirate', 'hero:ninja', 'hero:robot', 'hero:mage', 'hero:knight',
]);

const SHOP_AD_LIMIT = 3;
const SHOP_AD_PRICES = new Map<string, number>(CONSUMABLE_KEYS.map(key => [key.slice('item:'.length), ITEM_PRICES[key]]));
SHOP_AD_PRICES.set('league-ticket', SINGLE_TICKET_COINS);

@Controller('api/profile/shop')
export class ShopAnalyticsController {
  constructor(private readonly profiles: ProfileService, @Optional() private readonly db?: DataSource) {}

  private database() {
    if (!this.db?.isInitialized) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.db;
  }

  private async quota(em: EntityManager, playerId: string) {
    const [today]: { day: string; reset_seconds: number; used: Record<string, number> }[] = await em.query(`
      WITH today AS (SELECT (statement_timestamp() AT TIME ZONE 'Europe/Moscow')::date AS day)
      SELECT day::text,
        EXTRACT(EPOCH FROM ((day + 1)::timestamp AT TIME ZONE 'Europe/Moscow') - statement_timestamp())::int AS reset_seconds,
        COALESCE((
          SELECT jsonb_object_agg(offer, count) FROM (
            SELECT offer, count(*)::int AS count FROM shop_ad_view
            WHERE player_id = $1 AND view_day = today.day GROUP BY offer
          ) AS views
        ), '{}'::jsonb) AS used
      FROM today
    `, [playerId]);
    const remaining = Object.fromEntries([...SHOP_AD_PRICES.keys()].map(offer => [
      offer, Math.max(0, SHOP_AD_LIMIT - (today.used[offer] ?? 0)),
    ]));
    return { day: today.day, quota: { limit: SHOP_AD_LIMIT, remaining, resetSeconds: today.reset_seconds } };
  }

  @Get('ad-quota')
  async adQuota(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    const state = await this.quota(this.database().manager, player.id);
    return { ok: true, quota: state.quota };
  }

  @Post('ad-start')
  async adStart(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; offer?: unknown; requestId?: unknown }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const offer = typeof body.offer === 'string' ? body.offer : '';
    const price = SHOP_AD_PRICES.get(offer);
    const requestId = sanitizeRunId(body.requestId);
    if (!price || !requestId) throw new HttpException('INVALID_AD_OFFER', HttpStatus.BAD_REQUEST);

    return this.database().transaction(async em => {
      await em.query("SET LOCAL lock_timeout = '1000'");
      // Serialize starts for the same account, including requests from different devices.
      const [account] = await em.query('SELECT coins FROM player WHERE id = $1 AND merged_into IS NULL FOR NO KEY UPDATE', [player.id]);
      if (!account) throw new HttpException('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
      const { day, quota } = await this.quota(em, player.id);
      const [previous] = await em.query(
        'SELECT offer, view_day::text AS day FROM shop_ad_view WHERE player_id = $1 AND request_id = $2',
        [player.id, requestId],
      );
      if (previous) return { ok: true, opened: previous.offer === offer && previous.day === day, quota };
      if (account.coins >= price || quota.remaining[offer] === 0) return { ok: true, opened: false, quota };

      await em.query('INSERT INTO shop_ad_view (player_id, request_id, view_day, offer) VALUES ($1, $2, $3, $4)',
        [player.id, requestId, day, offer]);
      quota.remaining[offer]--;
      return { ok: true, opened: true, quota };
    });
  }

  @Post('ad-clicks')
  async adClicks(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; clicks?: { id?: unknown; offer?: unknown }[] }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    const db = this.database();
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const clicks = body.clicks;
    if (!Array.isArray(clicks) || clicks.length < 1 || clicks.length > 50 ||
        clicks.some(click => !sanitizeRunId(click?.id) || typeof click?.offer !== 'string' || !OFFERS.has(click.offer))) {
      throw new HttpException('INVALID_AD_CLICKS', HttpStatus.BAD_REQUEST);
    }
    await db.query(`
      INSERT INTO shop_ad_click (player_id, request_id, offer)
      SELECT $1, id, offer FROM unnest($2::varchar[], $3::varchar[]) AS clicks(id, offer)
      ON CONFLICT (player_id, request_id) DO NOTHING
    `, [player.id, clicks.map(click => click.id), clicks.map(click => click.offer)]);
    return { ok: true };
  }
}
