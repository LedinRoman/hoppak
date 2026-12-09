import { Body, Controller, Get, Header, Headers, HttpException, HttpStatus, Optional, Post, Req } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { Request } from 'express';
import { bearerToken, cookieToken } from './auth';
import { ProfileService } from './profile.service';
import { Player } from './player.entity';
import { SECOND_LIFE_KEY, START_BOOST_KEY, WALLET_COINS_MAX } from './limits';

/** Seven-day login streak. A missed Moscow day starts the streak over. */
export const LOGIN_REWARDS: { coins: number; item: string | null }[] = [
  { coins: 20, item: null }, { coins: 30, item: null }, { coins: 40, item: START_BOOST_KEY },
  { coins: 50, item: null }, { coins: 60, item: null }, { coins: 80, item: null },
  { coins: 150, item: SECOND_LIFE_KEY },
];

const FUNNEL_EVENT = /^[a-z0-9_:.-]{1,40}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;
const DAY_MS = 86_400_000;

@Controller('api/profile')
export class RetentionController {
  constructor(private readonly profiles: ProfileService, @Optional() private readonly db?: DataSource) {}

  private database() {
    if (!this.db?.isInitialized) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.db;
  }

  private player(req: Request, auth?: string) {
    return this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
  }

  private async loginState(em: EntityManager, playerId: string) {
    const [state]: { today: string; claimed: boolean; streak: number }[] = await em.query(`
      WITH today AS (SELECT (now() AT TIME ZONE 'Europe/Moscow')::date AS day),
      last AS (SELECT day, streak FROM player_login_reward WHERE player_id = $1 ORDER BY day DESC LIMIT 1)
      SELECT today.day::text AS today,
        coalesce(last.day = today.day, false) AS claimed,
        CASE WHEN last.day = today.day THEN last.streak
             WHEN last.day = today.day - 1 THEN last.streak % 7 + 1
             ELSE 1 END AS streak
      FROM today LEFT JOIN last ON true
    `, [playerId]);
    return state;
  }

  @Get('login-reward')
  @Header('Cache-Control', 'no-store')
  async loginReward(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { player } = await this.player(req, auth);
    const state = await this.loginState(this.database().manager, player.id);
    return { ok: true, day: state.today, streak: state.streak, claimed: state.claimed, rewards: LOGIN_REWARDS };
  }

  @Post('login-reward/claim')
  async claimLoginReward(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { owner?: unknown }) {
    const { player } = await this.player(req, auth);
    if (body?.owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    return this.database().transaction(async em => {
      await em.query("SET LOCAL lock_timeout = '1000'");
      const [account] = await em.query(
        'SELECT coins, purchases FROM player WHERE id = $1 AND merged_into IS NULL FOR NO KEY UPDATE', [player.id]);
      if (!account) throw new HttpException('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
      const state = await this.loginState(em, player.id);
      const reward = LOGIN_REWARDS[state.streak - 1];
      if (!state.claimed) {
        if (account.coins + reward.coins > WALLET_COINS_MAX) throw new HttpException('WALLET_FULL', HttpStatus.CONFLICT);
        await em.query('INSERT INTO player_login_reward (player_id, day, streak, coins, item) VALUES ($1, $2, $3, $4, $5)',
          [player.id, state.today, state.streak, reward.coins, reward.item]);
        await em.query('UPDATE player SET coins = coins + $2 WHERE id = $1', [player.id, reward.coins]);
        if (reward.item) {
          const stock = Math.max(0, Math.floor(Number(account.purchases?.[reward.item]) || 0));
          await em.query('UPDATE player SET purchases = jsonb_set(purchases, ARRAY[$2::text], to_jsonb($3::int)) WHERE id = $1',
            [player.id, reward.item, stock + 1]);
        }
      }
      const fresh = await em.getRepository(Player).findOneOrFail({ where: { id: player.id }, relations: { tg: true, auth: true, stats: true } });
      return { ok: true, claimed: !state.claimed, streak: state.streak, reward, profile: this.profiles.toPublic(fresh) };
    });
  }

  /** Client funnel steps. Works before and after sign-in; an unknown session token only drops the player link. */
  @Post('funnel')
  async funnel(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { sessionId?: unknown; version?: unknown; events?: unknown }) {
    const sessionId = typeof body?.sessionId === 'string' && SESSION_ID.test(body.sessionId) ? body.sessionId : '';
    if (!sessionId || !Array.isArray(body?.events)) throw new HttpException('INVALID_FUNNEL', HttpStatus.BAD_REQUEST);
    const version = typeof body.version === 'string' ? body.version.slice(0, 24) : '';
    const now = Date.now();
    const rows = body.events.slice(0, 40).flatMap((raw: unknown) => {
      if (!raw || typeof raw !== 'object') return [];
      const { e, t, p } = raw as { e?: unknown; t?: unknown; p?: unknown };
      if (typeof e !== 'string' || !FUNNEL_EVENT.test(e) || typeof t !== 'number' || !Number.isFinite(t)) return [];
      const props = p && typeof p === 'object' && !Array.isArray(p) ? JSON.stringify(p) : null;
      return [[e, new Date(Math.min(now, Math.max(now - DAY_MS, t))), props && props.length <= 512 ? props : null]];
    });
    if (!rows.length) return { ok: true, stored: 0 };
    let playerId: string | null = null;
    try { playerId = (await this.player(req, auth)).player.id; } catch { /* Anonymous boot steps are still useful. */ }
    const values = rows.map((_row, i) => `($1, $2, $3, $${i * 3 + 4}, $${i * 3 + 5}, $${i * 3 + 6}::jsonb)`).join(', ');
    await this.database().query(
      `INSERT INTO funnel_event (player_id, session_id, client_version, event, at, props) VALUES ${values}`,
      [playerId, sessionId, version, ...rows.flat()]);
    return { ok: true, stored: rows.length };
  }
}
