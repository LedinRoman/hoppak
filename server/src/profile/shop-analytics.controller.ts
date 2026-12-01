import { Body, Controller, Headers, HttpException, HttpStatus, Optional, Post, Req } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Request } from 'express';
import { bearerToken, cookieToken } from './auth';
import { sanitizeRunId } from './limits';
import { ProfileService } from './profile.service';

const OFFERS = new Set([
  'item:start-boost', 'item:second-life', 'item:coolant',
  'hero:pirate', 'hero:ninja', 'hero:robot', 'hero:mage', 'hero:knight',
]);

@Controller('api/profile/shop')
export class ShopAnalyticsController {
  constructor(private readonly profiles: ProfileService, @Optional() private readonly db?: DataSource) {}

  @Post('ad-clicks')
  async adClicks(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; clicks?: { id?: unknown; offer?: unknown }[] }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    if (!this.db?.isInitialized) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const clicks = body.clicks;
    if (!Array.isArray(clicks) || clicks.length < 1 || clicks.length > 50 ||
        clicks.some(click => !sanitizeRunId(click?.id) || typeof click?.offer !== 'string' || !OFFERS.has(click.offer))) {
      throw new HttpException('INVALID_AD_CLICKS', HttpStatus.BAD_REQUEST);
    }
    await this.db.query(`
      INSERT INTO shop_ad_click (player_id, request_id, offer)
      SELECT $1, id, offer FROM unnest($2::varchar[], $3::varchar[]) AS clicks(id, offer)
      ON CONFLICT (player_id, request_id) DO NOTHING
    `, [player.id, clicks.map(click => click.id), clicks.map(click => click.offer)]);
    return { ok: true };
  }
}
