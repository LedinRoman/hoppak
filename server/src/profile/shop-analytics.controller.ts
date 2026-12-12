import { Body, Controller, Get, Headers, HttpException, HttpStatus, Optional, Post, Req } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { Request } from 'express';
import { bearerToken, cookieToken } from './auth';
import { CONSUMABLE_KEYS, SINGLE_TICKET_COINS, sanitizeRunId } from './limits';
import { ProfileService } from './profile.service';
import { Player } from './player.entity';
import { RankedService } from './ranked.service';
import { rewardVideoCampaign } from './reward-video';
import { FRAGMENT_AD_OFFER, FRAGMENT_PACK, fragmentPackReceipt, grantFragmentPack, type FragmentReward } from './shop-fragments';

const OFFERS = new Set([
  ...CONSUMABLE_KEYS,
  'hero:pirate', 'hero:ninja', 'hero:robot', 'hero:mage', 'hero:knight',
]);

const TICKET_AD_OFFER = 'league-ticket';
const TICKET_AD_DAILY_LIMIT = 3;
const REPEATABLE_AD_LIMITS = Object.fromEntries(CONSUMABLE_KEYS.map(key => [key.slice('item:'.length), 1] as const));

function isShopAdOffer(offer: string) {
  return offer === TICKET_AD_OFFER || offer === FRAGMENT_AD_OFFER || Object.prototype.hasOwnProperty.call(REPEATABLE_AD_LIMITS, offer);
}

@Controller('api/profile/shop')
export class ShopAnalyticsController {
  constructor(private readonly profiles: ProfileService, private readonly ranked: RankedService,
    @Optional() private readonly db?: DataSource) {}

  private database() {
    if (!this.db?.isInitialized) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.db;
  }

  private async quota(em: EntityManager, playerId: string) {
    const [today]: { day: string; reset_seconds: number; tickets_used: number; fragments_bought: boolean; fragment_ad_used: boolean }[] = await em.query(`
      WITH today AS (SELECT (now() AT TIME ZONE 'Europe/Moscow')::date AS day),
      packs AS (
        SELECT method, claim_day FROM shop_fragment_pack
        WHERE player_id IN (SELECT $1::uuid UNION ALL SELECT id FROM player WHERE merged_into = $1)
      )
      SELECT day::text,
        EXTRACT(EPOCH FROM ((day + 1)::timestamp AT TIME ZONE 'Europe/Moscow') - now())::int AS reset_seconds,
        (SELECT count(*)::int FROM shop_ad_view
          WHERE player_id = $1 AND offer = $2 AND view_day BETWEEN today.day - 1 AND today.day
            AND claimed_at >= (today.day::timestamp AT TIME ZONE 'Europe/Moscow')
        ) AS tickets_used,
        EXISTS (SELECT 1 FROM packs WHERE method = 'coins') AS fragments_bought,
        EXISTS (SELECT 1 FROM packs WHERE method = 'ad' AND claim_day = today.day) AS fragment_ad_used
      FROM today
    `, [playerId, TICKET_AD_OFFER]);
    const remaining = {
      ...REPEATABLE_AD_LIMITS,
      [TICKET_AD_OFFER]: Math.max(0, TICKET_AD_DAILY_LIMIT - today.tickets_used),
      [FRAGMENT_AD_OFFER]: today.fragment_ad_used ? 0 : FRAGMENT_PACK.adLimit,
    };
    return {
      day: today.day,
      quota: {
        limit: TICKET_AD_DAILY_LIMIT,
        repeatable: REPEATABLE_AD_LIMITS,
        remaining,
        resetSeconds: today.reset_seconds,
        fragmentPack: { ...FRAGMENT_PACK, count: FRAGMENT_PACK.minCount, coinAvailable: !today.fragments_bought },
      },
    };
  }

  @Post('skin')
  async heroSkin(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; hero?: unknown; skin?: unknown; buy?: unknown }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    return this.profiles.changeHeroSkin(player, body?.owner, body?.hero, body?.skin, body?.buy);
  }

  @Get('ad-quota')
  async adQuota(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    const em = this.database().manager;
    const [state, campaign] = await Promise.all([this.quota(em, player.id), rewardVideoCampaign(em, 'shop_video_reward')]);
    return { ok: true, quota: state.quota, available: Boolean(campaign) };
  }

  private shopTransaction<T>(playerId: string, offer: string,
    operation: (em: EntityManager, account: {coins: number; purchases: Record<string, number>},
      grantTicket?: (() => Promise<void>) | null) => Promise<T>) {
    const run = async (em: EntityManager, grantTicket?: (() => Promise<void>) | null) => {
      await em.query("SET LOCAL lock_timeout = '1000'");
      // Match the wallet lock order, including the ranked advisory lock for tickets.
      const [account] = await em.query(
        'SELECT coins, purchases FROM player WHERE id = $1 AND merged_into IS NULL FOR NO KEY UPDATE', [playerId],
      );
      if (!account) throw new HttpException('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
      return operation(em, account, grantTicket);
    };
    return offer === TICKET_AD_OFFER ? this.ranked.withShopAdTicket(playerId, run) : this.database().transaction(run);
  }

  private async publicProfile(em: EntityManager, id: string) {
    const account = await em.getRepository(Player).findOneOrFail({ where: { id }, relations: { tg: true, auth: true, stats: true } });
    return this.profiles.toPublic(account);
  }

  @Post('fragment-pack')
  async buyFragmentPack(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; requestId?: unknown }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const requestId = sanitizeRunId(body.requestId);
    if (!requestId) throw new HttpException('INVALID_FRAGMENT_PURCHASE', HttpStatus.BAD_REQUEST);
    return this.shopTransaction(player.id, FRAGMENT_AD_OFFER, async (em, account) => {
      const { day, quota } = await this.quota(em, player.id);
      let reward = await fragmentPackReceipt(em, player.id, 'coins', requestId);
      if (!reward) {
        if (!quota.fragmentPack.coinAvailable || account.coins < FRAGMENT_PACK.price) return { ok: true, claimed: false, quota };
        reward = await grantFragmentPack(em, player.id, 'coins', requestId, day);
        await em.query('UPDATE player SET coins = coins - $2 WHERE id = $1', [player.id, FRAGMENT_PACK.price]);
        quota.fragmentPack.coinAvailable = false;
      }
      return { ok: true, claimed: true, quota, reward, profile: await this.publicProfile(em, player.id) };
    });
  }

  @Post('ad-start')
  async adStart(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; offer?: unknown; requestId?: unknown }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const offer = typeof body.offer === 'string' ? body.offer : '';
    const requestId = sanitizeRunId(body.requestId);
    if (!isShopAdOffer(offer) || !requestId) throw new HttpException('INVALID_AD_OFFER', HttpStatus.BAD_REQUEST);
    const isTicket = offer === TICKET_AD_OFFER;

    return this.shopTransaction(player.id, offer, async (em, account, grantTicket) => {
      const { day, quota } = await this.quota(em, player.id);
      const outOfAds = offer === FRAGMENT_AD_OFFER && quota.remaining[FRAGMENT_AD_OFFER] === 0;
      const [previous] = await em.query(`
        SELECT offer, video_url, watch_seconds, claimed_at, view_day::text AS day,
          expires_at > statement_timestamp() AS active
        FROM shop_ad_view WHERE player_id = $1 AND request_id = $2
      `, [player.id, requestId]);
      if (previous) {
        const opened = previous.active === true && !previous.claimed_at &&
          previous.offer === offer && !outOfAds && (!isTicket || (previous.day === day && quota.remaining[TICKET_AD_OFFER] > 0));
        return { ok: true, opened, quota, requestId, videoUrl: previous.video_url, watchSeconds: previous.watch_seconds };
      }
      if (outOfAds || (isTicket && (account.coins >= SINGLE_TICKET_COINS || quota.remaining[TICKET_AD_OFFER] === 0 || grantTicket === null))) {
        return { ok: true, opened: false, quota };
      }
      const campaign = await rewardVideoCampaign(em, 'shop_video_reward');
      if (!campaign) return { ok: true, opened: false, quota, available: false };
      await em.query(`
        INSERT INTO shop_ad_view (player_id, request_id, view_day, offer, started_at, ready_at, expires_at, video_url, watch_seconds)
        VALUES ($1, $2, $3, $4, statement_timestamp(), statement_timestamp() + $6::int * interval '1 second',
                statement_timestamp() + interval '15 minutes', $5, $6)
      `, [player.id, requestId, day, offer, campaign.videoUrl, campaign.watchSeconds]);
      return { ok: true, opened: true, quota, requestId, ...campaign };
    });
  }

  @Post('ad-claim')
  async adClaim(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: unknown; offer?: unknown; requestId?: unknown }) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const offer = typeof body.offer === 'string' ? body.offer : '';
    const requestId = sanitizeRunId(body.requestId);
    if (!isShopAdOffer(offer) || !requestId) throw new HttpException('INVALID_AD_OFFER', HttpStatus.BAD_REQUEST);

    return this.shopTransaction(player.id, offer, async (em, account, grantTicket) => {
      const [viewing] = await em.query(`
        SELECT claimed_at, statement_timestamp() BETWEEN ready_at AND expires_at AS claimable
        FROM shop_ad_view WHERE player_id = $1 AND request_id = $2 AND offer = $3
      `, [player.id, requestId, offer]);
      const { day, quota } = await this.quota(em, player.id);
      const outOfAds = (offer === TICKET_AD_OFFER || offer === FRAGMENT_AD_OFFER) && quota.remaining[offer] === 0;
      if (!viewing || (!viewing.claimed_at && (!viewing.claimable || outOfAds))) {
        return { ok: true, claimed: false, quota };
      }
      let reward: FragmentReward | undefined;
      if (!viewing.claimed_at) {
        if (offer === TICKET_AD_OFFER) {
          if (!grantTicket) return { ok: true, claimed: false, quota };
          await grantTicket();
          quota.remaining[offer]--;
        } else if (offer === FRAGMENT_AD_OFFER) {
          reward = await grantFragmentPack(em, player.id, 'ad', requestId, day);
          quota.remaining[offer]--;
        } else {
          const key = 'item:' + offer;
          const stock = Math.max(0, Math.floor(Number(account.purchases[key]) || 0));
          await em.query('UPDATE player SET purchases = jsonb_set(purchases, ARRAY[$2::text], to_jsonb($3::int)) WHERE id = $1',
            [player.id, key, stock + 1]);
        }
        await em.query('UPDATE shop_ad_view SET claimed_at = now() WHERE player_id = $1 AND request_id = $2',
          [player.id, requestId]);
      } else if (offer === FRAGMENT_AD_OFFER) {
        reward = await fragmentPackReceipt(em, player.id, 'ad', requestId);
      }
      return { ok: true, claimed: true, quota, reward, profile: await this.publicProfile(em, player.id) };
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
