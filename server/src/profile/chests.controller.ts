import { Body, Controller, Get, Header, Headers, HttpException, HttpStatus, Optional, Post, Req } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { Request } from 'express';
import { DataSource, EntityManager } from 'typeorm';
import { bearerToken, cookieToken } from './auth';
import { CONSUMABLE_KEYS, MAP_GOAL, sanitizeRunId, WALLET_COINS_MAX, type Campaign } from './limits';
import { Player } from './player.entity';
import { ProfileService } from './profile.service';
import { availableHeroFragments, HERO_IDS, heroFragmentNeeds, rollHeroFragments, type HeroFragments, type HeroId, type HeroUpgrades } from './hero-upgrades';
import { rewardVideoCampaign } from './reward-video';

const CHESTS = {
  day: { ads: 3, coins: [25, 75], fragments: [1, 3] },
  week: { ads: 1, coins: [100, 200], fragments: [3, 10] },
} as const;
const KINDS = ['day', 'week'] as const;
const UNLOCK_MAP = 'lava';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PLAYER_ACCOUNT = '(SELECT $1::uuid AS id UNION ALL SELECT id FROM player WHERE merged_into = $1)';

type Kind = typeof KINDS[number];
type Method = 'free' | 'ad';
type ChestReward = { coins: number; hero: HeroId; fragments: number; heroFragments?: HeroFragments; booster: string | null };
type ChestAccount = { id: string; coins: number; campaign?: Campaign | null; purchases?: Record<string, number> | null; heroUpgrades: HeroUpgrades };
type ChestBody = { owner?: unknown; kind?: unknown; requestId?: unknown };
type ClaimCount = { kind: Kind; method: Method; count: number; latest: Date };
type ChestOpening = {
  kind: Kind; method: Method; reward: ChestReward | null; video_url: string | null;
  watch_seconds: number | null; active: boolean; ready: boolean;
};

function canOpen(account: Pick<ChestAccount, 'campaign' | 'purchases'>) {
  return Boolean(account.purchases?.['map:' + UNLOCK_MAP]) &&
    (account.campaign?.best?.[UNLOCK_MAP] ?? 0) >= MAP_GOAL[UNLOCK_MAP];
}

@Controller('api/profile/chests')
export class ChestsController {
  constructor(private readonly profiles: ProfileService, @Optional() private readonly db?: DataSource) {}

  private database() {
    if (!this.db?.isInitialized) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.db;
  }

  private async player(req: Request, auth?: string) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    return player;
  }

  private request(player: Player, body?: ChestBody) {
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    const { kind } = body;
    const requestId = sanitizeRunId(body.requestId);
    if ((kind !== 'day' && kind !== 'week') || !requestId) {
      throw new HttpException('INVALID_CHEST_REQUEST', HttpStatus.BAD_REQUEST);
    }
    return { kind, requestId } as const;
  }

  private transaction<T>(id: string, run: (em: EntityManager, account: ChestAccount) => Promise<T>) {
    return this.database().transaction(async em => {
      await em.query("SET LOCAL lock_timeout = '1000'");
      const [account]: ChestAccount[] = await em.query(`
        SELECT p.id, p.coins, p.purchases, p.hero_upgrades AS "heroUpgrades", stats.campaign
        FROM player p LEFT JOIN player_stats stats ON stats.player_id = p.id
        WHERE p.id = $1 AND p.merged_into IS NULL FOR NO KEY UPDATE OF p
      `, [id]);
      if (!account) throw new HttpException('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
      if (!canOpen(account)) throw new HttpException('CHESTS_LOCKED', HttpStatus.FORBIDDEN);
      return run(em, account);
    });
  }

  private async state(em: EntityManager, account: ChestAccount) {
    const [clock]: { now: Date; day_start: Date; next_day: Date }[] = await em.query(`
      SELECT now(),
        date_trunc('day', now() AT TIME ZONE 'Europe/Moscow') AT TIME ZONE 'Europe/Moscow' AS day_start,
        (date_trunc('day', now() AT TIME ZONE 'Europe/Moscow') + interval '1 day') AT TIME ZONE 'Europe/Moscow' AS next_day
    `);
    const weekStart = new Date(clock.now.getTime() - WEEK_MS);
    const counts: ClaimCount[] = await em.query(`
      SELECT kind, method, count(*)::int AS count, max(claimed_at) AS latest
      FROM player_chest_opening WHERE player_id IN ${PLAYER_ACCOUNT}
        AND ((kind = 'day' AND claimed_at >= $2) OR (kind = 'week' AND claimed_at > $3))
      GROUP BY kind, method
    `, [account.id, clock.day_start, weekStart]);
    const fragments = await availableHeroFragments(em, account.id, account.heroUpgrades);
    const missing = heroFragmentNeeds(account, fragments).reduce((sum, hero) => sum + hero.missing, 0);
    const campaign = await rewardVideoCampaign(em, 'shop_video_reward');
    const limit = (kind: Kind) => {
      const rules = CHESTS[kind];
      const free = counts.find(row => row.kind === kind && row.method === 'free');
      const ad = counts.find(row => row.kind === kind && row.method === 'ad');
      const reset = (claim: ClaimCount | undefined) => kind === 'day' ? clock.next_day.toISOString()
        : claim ? new Date(claim.latest.getTime() + WEEK_MS).toISOString() : null;
      return {
        free: !free,
        adsLeft: Math.max(0, rules.ads - (ad?.count ?? 0)),
        adLimit: rules.ads,
        freeResetAt: reset(free),
        adResetAt: reset(ad),
        coins: rules.coins,
        fragments: rules.fragments.map(count => Math.min(count, missing)),
        boost: kind === 'week',
      };
    };
    return {
      state: {
        unlocked: canOpen(account),
        adAvailable: Boolean(campaign),
        coins: account.coins,
        chests: { day: limit('day'), week: limit('week') },
        fragments,
      },
      campaign,
    };
  }

  private async opening(em: EntityManager, id: string, requestId: string, kind: Kind, method: Method) {
    const [previous]: ChestOpening[] = await em.query(`
      SELECT kind, method, reward, video_url, watch_seconds,
        expires_at > statement_timestamp() AS active,
        statement_timestamp() BETWEEN ready_at AND expires_at AS ready
      FROM player_chest_opening WHERE player_id = $1 AND request_id = $2
    `, [id, requestId]);
    if (previous && (previous.kind !== kind || previous.method !== method)) {
      throw new HttpException('CHEST_REQUEST_CONFLICT', HttpStatus.CONFLICT);
    }
    return previous;
  }

  private async receipt(em: EntityManager, account: ChestAccount, reward: ChestReward) {
    const player = await em.getRepository(Player).findOneOrFail({
      where: { id: account.id }, relations: { tg: true, auth: true, stats: true },
    });
    const { state } = await this.state(em, player);
    return { ok: true, claimed: true, reward, state, profile: this.profiles.toPublic(player) };
  }

  private async grant(em: EntityManager, account: ChestAccount, kind: Kind, method: Method, requestId: string) {
    const { coins, fragments } = CHESTS[kind];
    const booster = kind === 'week' ? CONSUMABLE_KEYS[randomInt(CONSUMABLE_KEYS.length)] : null;
    const heroFragments = await rollHeroFragments(em, account, randomInt(fragments[0], fragments[1] + 1));
    const hero = HERO_IDS.find(id => heroFragments[id]) ?? 'pilot';
    const reward: ChestReward = {
      coins: randomInt(coins[0], coins[1] + 1),
      hero,
      fragments: heroFragments[hero] ?? 0,
      heroFragments,
      booster: booster?.slice('item:'.length) ?? null,
    };
    if (account.coins + reward.coins > WALLET_COINS_MAX) {
      throw new HttpException('WALLET_FULL', HttpStatus.CONFLICT);
    }
    await em.query(`
      UPDATE player SET coins = coins + $2,
        purchases = CASE WHEN $3::text IS NULL THEN purchases
          ELSE jsonb_set(purchases, ARRAY[$3::text], to_jsonb(coalesce((purchases ->> $3::text)::int, 0) + 1)) END
      WHERE id = $1
    `, [account.id, reward.coins, booster]);
    if (method === 'free') {
      await em.query(`
        INSERT INTO player_chest_opening (player_id, request_id, kind, method, claimed_at, reward)
        VALUES ($1, $2, $3, 'free', now(), $4)
      `, [account.id, requestId, kind, reward]);
    } else {
      await em.query(`
        UPDATE player_chest_opening SET claimed_at = now(), reward = $3 WHERE player_id = $1 AND request_id = $2
      `, [account.id, requestId, reward]);
    }
    return this.receipt(em, account, reward);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@Req() req: Request, @Headers('authorization') auth?: string) {
    const player = await this.player(req, auth);
    const { state } = await this.state(this.database().manager, player);
    return { ok: true, state };
  }

  @Post('open')
  async open(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: ChestBody) {
    const player = await this.player(req, auth);
    const { kind, requestId } = this.request(player, body);
    return this.transaction(player.id, async (em, account) => {
      const previous = await this.opening(em, account.id, requestId, kind, 'free');
      if (previous?.reward) return this.receipt(em, account, previous.reward);
      const { state } = await this.state(em, account);
      if (!state.chests[kind].free) return { ok: true, claimed: false, state };
      return this.grant(em, account, kind, 'free', requestId);
    });
  }

  @Post('ad-start')
  async adStart(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: ChestBody) {
    const player = await this.player(req, auth);
    const { kind, requestId } = this.request(player, body);
    return this.transaction(player.id, async (em, account) => {
      const previous = await this.opening(em, account.id, requestId, kind, 'ad');
      const { state, campaign } = await this.state(em, account);
      if (!state.chests[kind].adsLeft) return { ok: true, opened: false, state };
      if (previous) {
        if (!previous.active || previous.reward) return { ok: true, opened: false, state };
        return { ok: true, opened: true, requestId, state, videoUrl: previous.video_url, watchSeconds: previous.watch_seconds };
      }
      if (!campaign) return { ok: true, opened: false, state };
      await em.query(`
        INSERT INTO player_chest_opening (player_id, request_id, kind, method, ready_at, expires_at, video_url, watch_seconds)
        VALUES ($1, $2, $3, 'ad', statement_timestamp() + $5::int * interval '1 second',
          statement_timestamp() + interval '15 minutes', $4, $5)
      `, [account.id, requestId, kind, campaign.videoUrl, campaign.watchSeconds]);
      return { ok: true, opened: true, requestId, state, ...campaign };
    });
  }

  @Post('ad-claim')
  async adClaim(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: ChestBody) {
    const player = await this.player(req, auth);
    const { kind, requestId } = this.request(player, body);
    return this.transaction(player.id, async (em, account) => {
      const previous = await this.opening(em, account.id, requestId, kind, 'ad');
      if (previous?.reward) return this.receipt(em, account, previous.reward);
      const { state } = await this.state(em, account);
      if (!previous?.ready || !state.chests[kind].adsLeft) return { ok: true, claimed: false, state };
      return this.grant(em, account, kind, 'ad', requestId);
    });
  }
}
