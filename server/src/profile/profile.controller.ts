import { Body, Controller, Get, Header, Headers, HttpCode, HttpException, HttpStatus, Logger, Optional, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ProfileService } from './profile.service';
import { accessToken, accessViaCookie, bearerToken, clearSessionCookie, cookieToken, setSessionCookie } from './auth';
import { publicBotId } from './telegram';
import { clientAddress } from './client-ip';
import { OnlineService } from '../online.service';
import { RankedService } from './ranked.service';
import { DuelService } from './duel.service';
import { RANKED_RULES, RANKED_THRESHOLDS } from '../ranked-rules';
import type { Player } from './player.entity';
import { UmberstatsService } from './umberstats.service';
import type { HeroUpgradeRequest } from './hero-upgrades';

@Controller('api')
export class ProfileController {
  private readonly log = new Logger(ProfileController.name);

  constructor(
    private readonly profiles: ProfileService,
    @Optional() private readonly online?: OnlineService,
    @Optional() private readonly rankedService?: RankedService,
    @Optional() private readonly umberstats?: UmberstatsService,
    @Optional() private readonly duels?: DuelService,
  ) {}

  /** HTTP activity counts as "seen" (login, profile load, run start/finish). Throttled inside the service. */
  private seen(playerId: string, v?: unknown, p?: unknown) {
    this.online?.ping(playerId, v ? String(v) : '', p ? String(p) : '');
  }

  private registerLeague(player: Player, campaign: Player['campaign']) {
    return this.rankedService?.registerAfterUnlock(player.id, player.campaign, campaign)
      .catch(error => this.log.error('Could not register newly eligible player in ranked leagues', error));
  }

  private async geo(playerId: string, req: Request) {
    const ip = clientAddress(req.headers['x-forwarded-for'], req.socket?.remoteAddress);
    await this.profiles.noteGeo(playerId, ip);
  }

  private tokens(req: Request, auth?: string) {
    return { bearer: bearerToken(auth), cookie: cookieToken(req.headers?.cookie) };
  }

  private withSession(player: Player, viaCookie: boolean) {
    const profile = this.profiles.toPublic(player);
    return viaCookie ? { ok: true as const, profile, session: 'cookie' as const } : { ok: true as const, profile };
  }

  @Post('profile/guest')
  async guest(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { utm?: unknown; startParam?: unknown }) {
    const { bearer, cookie } = this.tokens(req, auth);
    if (bearer || cookie) {
      const { player, viaCookie } = await this.profiles.playerFromRequest(bearer, cookie);
      await this.geo(player.id, req);
      this.seen(player.id);
      if (viaCookie) return { ok: true, profile: this.profiles.toPublic(player), session: 'cookie' };
      return { ok: true, token: bearer || cookie, profile: this.profiles.toPublic(player) };
    }
    const created = await this.profiles.createGuest(body?.utm, body?.startParam);
    await this.geo(created.profile.id, req);
    this.seen(created.profile.id);
    return { ok: true, ...created };
  }

  @Get('profile')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player, viaCookie } = await this.profiles.playerFromRequest(bearer, cookie);
    if (viaCookie && cookie) {
      const replacement = await this.profiles.upgradeLegacyBrowserSession(player, cookie);
      if (replacement) setSessionCookie(res, replacement);
    }
    await this.geo(player.id, req);
    this.seen(player.id);
    return this.withSession(player, viaCookie);
  }

  @Get('profile/daily')
  @Header('Cache-Control', 'no-store')
  async daily(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, tasks: await this.profiles.dailyTasks(player) };
  }

  @Get('profile/hero-upgrades')
  @Header('Cache-Control', 'no-store')
  async heroUpgrades(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, state: await this.profiles.heroUpgradeState(player) };
  }

  @Post('profile/hero-upgrades')
  async upgradeHero(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: HeroUpgradeRequest) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return this.profiles.upgradeHero(player, body);
  }

  @Post('profile/tutorial/resolve')
  async resolveTutorial(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { owner?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    await this.profiles.resolveTutorial(player, body?.owner);
    return { ok: true };
  }

  @Post('profile/daily/claim')
  async claimDaily(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { day?: string; id?: number }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return this.profiles.claimDaily(player, body?.day, body?.id);
  }

  @Post('profile/avatar')
  @Header('Cache-Control', 'no-store')
  async avatar(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: string; avatar?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (body?.owner !== player.id) throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    return this.profiles.setAvatar(player, body.avatar);
  }

  @Post('profile/avatar/seen')
  @Header('Cache-Control', 'no-store')
  async acknowledgeAvatars(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: string; avatars?: string[] }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (body?.owner !== player.id) throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    return this.profiles.acknowledgeAvatars(player, body.avatars);
  }

  @Get('profile/run-video')
  @Header('Cache-Control', 'no-store')
  async runVideo(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...await this.profiles.runVideoAvailable() };
  }

  @Post('profile/run-video/start')
  async startRunVideo(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { runId?: unknown }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...await this.profiles.startRunVideo(player, body?.runId) };
  }

  @Post('profile/run-video/claim')
  async claimRunVideo(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { runId?: unknown; viewingId?: unknown }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...await this.profiles.claimRunVideo(player, body?.runId, body?.viewingId) };
  }

  @Get('profile/progression')
  @Header('Cache-Control', 'no-store')
  async progression(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return this.profiles.progression(player);
  }

  @Post('profile/progression/claim')
  async claimLevel(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { level?: number; owner?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (body?.owner !== undefined && body.owner !== player.id) {
      throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    }
    return this.profiles.claimLevel(player, body?.level);
  }

  @Post('profile/reset-progress')
  @Header('Cache-Control', 'no-store')
  async resetProgress(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { owner?: string; epoch?: number }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    const profile = await this.profiles.resetProgress(player, body?.owner, body?.epoch);
    return { ok: true, profile };
  }

  @Get('profile/stats')
  @Header('Cache-Control', 'no-store')
  async stats(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, stats: await this.profiles.runStats(player) };
  }

  @Post('profile/feedback')
  async feedback(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { message?: unknown; requestId?: unknown }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    await this.profiles.saveFeedback(player.id, body?.message, body?.requestId);
    return { ok: true };
  }

  @Get('profile/leaderboard')
  @Header('Cache-Control', 'no-store')
  async leaderboard(@Req() req: Request, @Headers('authorization') auth?: string, @Query('map') map?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, leaderboard: await this.profiles.leaderboard(player, map) };
  }

  @Get('profile/ranked/minimums')
  @Header('Cache-Control', 'public, max-age=300')
  rankedMinimums() { return { ok: true, minimums: RANKED_THRESHOLDS, rules: RANKED_RULES }; }

  @Post('profile/ranked')
  @Header('Cache-Control', 'no-store')
  async ranked(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (!this.rankedService) throw new HttpException({ ok: false, error: 'RANKED_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    return { ok: true, ranked: await this.rankedService.status(player.id) };
  }

  @Post('profile/duels')
  @Header('Cache-Control', 'no-store')
  async duelProgress(@Req() req: Request, @Headers('authorization') auth?: string) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (!this.duels) throw new HttpException({ ok: false, error: 'DUEL_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    return { ok: true, duels: await this.duels.status(player.id) };
  }

  @Post('profile/duels/history')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async duelHistory(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { before?: unknown }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (!this.duels) throw new HttpException({ ok: false, error: 'DUEL_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    return { ok: true, ...await this.duels.history(player.id, body?.before) };
  }

  @Post('profile/duels/replay')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async duelReplay(@Req() req: Request, @Res({ passthrough: true }) res: Response,
    @Headers('authorization') auth?: string, @Body() body?: { matchId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (!this.duels) throw new HttpException({ ok: false, error: 'DUEL_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    const recording = await this.duels.replay(player.id, body?.matchId);
    res.setHeader('Content-Encoding', 'gzip');
    return new StreamableFile(recording, { type: 'application/json' });
  }

  @Post('profile/ranked/refill')
  @Header('Cache-Control', 'no-store')
  async refillRanked(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { owner?: string; day?: string; coins?: number; single?: boolean; requestId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    if (body?.owner !== player.id) throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    if (!this.rankedService) throw new HttpException({ ok: false, error: 'RANKED_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    const refill = await this.rankedService.refill(player.id, body.day, body.coins, body.single === true, body.requestId);
    const updated = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...refill, profile: this.profiles.toPublic(updated.player) };
  }

  /**
   * Client heartbeat (every ~25 s while the game is visible) and exit beacon (pagehide).
   * A rotated-out token gets 409 DEVICE_REPLACED here, so the first device learns about a takeover quickly.
   */
  @Post('profile/seen')
  async seenPing(
    @Req() req: Request,
    @Headers('authorization') auth?: string,
    @Body() body?: { v?: string; p?: string; exit?: boolean; windowId?: string; eventNo?: number },
  ) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player, viaCookie } = await this.profiles.playerFromRequest(bearer, cookie);
    await this.profiles.noteSessionActivity(player.id, viaCookie ? cookie : bearer, body?.windowId, body?.eventNo, body?.exit !== true);
    if (body?.exit === true) await this.online?.exit(player.id);
    else this.seen(player.id, body && body.v, body && body.p);
    return { ok: true };
  }

  @Post('profile/migrate')
  async migrate(
    @Req() req: Request,
    @Headers('authorization') auth?: string,
    @Body() body?: { purchases?: Record<string, number>; best?: number },
  ) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    const profile = await this.profiles.migrate(player, body?.purchases, body?.best);
    return { ok: true, profile };
  }

  @Post('profile/buy')
  async buy(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { key?: string; quantity?: number; requestId?: string; progressResetAt?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    const result = await this.profiles.buy(player, body?.key, body?.quantity, body?.requestId, body?.progressResetAt);
    return { ok: true, ...result };
  }

  @Post('profile/campaign')
  async campaign(
    @Req() req: Request,
    @Headers('authorization') auth?: string,
    @Body() body?: { mapBest?: Record<string, number>; open?: Record<string, number>; campaignEpoch?: number },
  ) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    const profile = await this.profiles.syncCampaign(player, body?.mapBest, body?.open, body?.campaignEpoch);
    await this.registerLeague(player, profile.campaign);
    return { ok: true, profile };
  }

  @Post('profile/encyclopedia')
  async encyclopedia(
    @Req() req: Request,
    @Headers('authorization') auth?: string,
    @Body() body?: { profileId?: string; mobs?: string[]; progressResetAt?: string },
  ) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    const encyclopedia = await this.profiles.discoverMobs(player, body?.profileId, body?.mobs, body?.progressResetAt);
    return { ok: true, encyclopedia };
  }

  @Post('profile/acquisition/umberstats')
  async umberstatsLanding(@Body() body?: { cid?: string }) {
    return { ok: await this.umberstats?.recordLanding(body?.cid) ?? false };
  }

  @Post('run/start')
  async start(
    @Req() req: Request,
    @Headers('authorization') auth?: string,
    @Body() body?: { runId?: string; map?: string; hero?: number; progressResetAt?: string; umberstatsClickId?: string },
  ) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    await this.profiles.beginRun(player, body?.runId, body?.map, body?.hero, body?.progressResetAt, body?.umberstatsClickId);
    this.seen(player.id);
    return { ok: true };
  }

  @Post('run/second-life')
  async secondLife(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { runId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...(await this.profiles.useSecondLife(player, body?.runId)) };
  }

  @Post('run/starting-bonuses')
  async startingBonuses(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { runId?: string; keys?: string[] }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...(await this.profiles.reserveStartingBonuses(player, body?.runId, body?.keys)) };
  }

  @Post('run/confirm-starting-bonuses')
  async confirmStartingBonuses(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { runId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie, { allowPrevious: true });
    return { ok: true, ...(await this.profiles.confirmStartingBonuses(player, body?.runId)) };
  }

  @Post('run/cancel-starting-bonuses')
  async cancelStartingBonuses(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { runId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie, { allowPrevious: true });
    return { ok: true, ...(await this.profiles.cancelStartingBonuses(player, body?.runId)) };
  }

  @Post('run/start-boost')
  async startBoost(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { runId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...(await this.profiles.useStartBoost(player, body?.runId)) };
  }

  @Post('run/coolant')
  async coolant(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { runId?: string }) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie);
    return { ok: true, ...(await this.profiles.useCoolant(player, body?.runId)) };
  }

  @Post('run/finish')
  async finish(
    @Req() req: Request,
    @Headers('authorization') auth?: string,
    @Body() body?: { height?: number; runCoins?: number; bonusCoins?: number; runId?: string; map?: string; hero?: number; ver?: string; cause?: string; mode?: string; activeMs?: number; dailyEvents?: unknown; dailyProgress?: boolean; matchId?: string; autoLevelRewards?: boolean; progressResetAt?: string; eliminatedAt?: number },
  ) {
    const { bearer, cookie } = this.tokens(req, auth);
    const { player } = await this.profiles.playerFromRequest(bearer, cookie, { allowPrevious: true });
    const result = await this.profiles.finishRun(
      player, body?.height, body?.runCoins, body?.bonusCoins, body?.runId, body?.map, body?.hero, body?.ver,
      body?.cause, body?.mode, body?.activeMs, body?.dailyEvents, body?.dailyProgress, body?.matchId, body?.autoLevelRewards, body?.progressResetAt,
      body?.eliminatedAt,
    );
    await this.registerLeague(player, result.profile.campaign);
    return { ok: true, ...result };
  }

  @Post('auth/telegram')
  async authTelegram(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { initData?: string; utm?: unknown; resumeOnly?: boolean; windowId?: string; eventNo?: number }) {
    const result = await this.profiles.authTelegram(accessToken(req, auth), body?.initData, body?.utm, body?.resumeOnly === true);
    if (result.profile && result.profile.id) {
      await this.profiles.noteSessionActivity(result.profile.id, result.token, body?.windowId, body?.eventNo, true)
        .catch(() => console.error('Session activity write failed after sign-in'));
      await this.geo(result.profile.id, req);
      this.seen(result.profile.id);
    }
    return { ok: true, ...result };
  }

  /** Public bot id + username for the oauth.telegram.org redirect. Never includes the bot token. */
  @Get('auth/telegram-login')
  telegramLogin() {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const botId = botToken ? publicBotId(botToken) : null;
    if (!botId) {
      throw new HttpException({ ok: false, error: 'TELEGRAM_AUTH_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    const botUsername = process.env.TELEGRAM_BOT_USERNAME || 'HoppakBot';
    return { ok: true, botId, botUsername };
  }

  /**
   * Browser Telegram Login Widget / oauth.telegram.org redirect.
   * Sets an HttpOnly + Secure + SameSite=Lax session cookie and does not return the raw token in the body.
   * Mini App login stays on POST /api/auth/telegram (Bearer in localStorage).
   */
  @Post('auth/telegram-widget')
  async authTelegramWidget(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('authorization') auth?: string,
    @Body() body?: Record<string, unknown>,
  ) {
    const result = await this.profiles.authTelegramWidget(accessToken(req, auth), body);
    setSessionCookie(res, result.token);
    if (result.profile && result.profile.id) {
      await this.geo(result.profile.id, req);
      this.seen(result.profile.id);
    }
    const { token: _omit, ...rest } = result;
    return { ok: true, ...rest, session: 'cookie' };
  }

  @Post('auth/logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('authorization') auth?: string,
  ) {
    const token = accessToken(req, auth);
    if (token) {
      try {
        await this.profiles.revokeSession(token, accessViaCookie(req, auth));
      } catch {
        /* Already invalid or profile DB off — still clear the cookie. */
      }
    }
    clearSessionCookie(res);
    return { ok: true };
  }
}
