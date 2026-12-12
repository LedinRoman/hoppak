import { HttpException, HttpStatus, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Player } from './player.entity';
import { PlayerRun } from './player-run.entity';
import { PlayerGeo } from './player-geo.entity';
import { RunStart } from './run-start.entity';
import { qualifyUmberstatsClick, umberstatsClickId } from './umberstats.service';
import { ConsumablePurchase } from './consumable-purchase.entity';
import { RulesPlausibility } from './rules-plausibility.entity';
import { SuspiciousRun } from './suspicious-run.entity';
import { hashToken, newGuestToken } from './auth';
import { finishTemporaryProfileMerge } from './profile-merge';
import { parseAndVerifyInitData, parseAndVerifyWidgetData, VerifiedTelegramInitData } from './telegram';
import { bucketFor, plausBuckets, PlausRule } from './plausibility';
import { displayName } from './display-name';
import { countryOfIp, originLanguage } from './geo';
import { kickAccount } from '../session-kick';
import { publishAccountKick } from '../account-kick-bus';
import { randomInt, randomUUID } from 'crypto';
import { parseRunMode } from './run-mode';
import { DUEL_AVATARS } from '../duel-rules';
import { RANKED_TIERS } from '../ranked-rules';
import { readDuelWins } from './duel.service';
import { SocialService } from './social.service';
import { rewardVideoCampaign } from './reward-video';
import { registrationUtm } from './registration-utm';
import { creditReferral, registrationReferrer } from './referral';
import { dailyTasks, dailyRunEvents, dailyProgressForRun } from './daily-tasks';
import { HERO_IDS, HERO_STAR_COSTS, heroStars, isHeroId, mergeHeroUpgrades, readHeroUpgradeState, type HeroStars, type HeroUpgradeRequest } from './hero-upgrades';
import { HERO_SKIN_PRICE, mergeHeroSkins, offersHeroSkin, ownsSkinHero, selectedHeroSkins,
  type HeroSkinSelection, type HeroSkins, type SelectedHeroSkins } from './hero-skins';
import {
  DAILY_XP, LEVEL_REWARDS, grantXp, mergedXpTotal, progressionStartedAt,
  progressionSummary, readLeagueBadges, readProgression, runXp, runXpReceipt,
} from './progression';
import {
  ITEM_PRICES, MAP_IDS, RUN_HEIGHT_MAX, WALLET_COINS_MAX, SECOND_LIFE_KEY, SECOND_LIFE_PRICE,
  START_BOOST_KEY, START_BOOST_PRICE, START_BOOST_HEIGHT, COOLANT_KEY, COOLANT_PRICE, CONSUMABLE_KEYS, consumableStock,
  awardForRun, clamp, emptyCampaign, mapPurchaseBlock, mergeCampaign, mergePurchases,
  legacyLocalPurchases, sanitizeMapBest, sanitizePurchases, sanitizeRunId, Campaign,
} from './limits';

const ENCYCLOPEDIA_MOBS = new Set([
  'blob', 'trash', 'bat', 'hole', 'ufo', 'frog', 'parrot', 'snake', 'monkey',
  'penguin', 'owl', 'frost', 'wind', 'armadillo', 'salamander', 'ashray', 'cinderspirit',
  'crab', 'ray', 'bob', 'puffer', 'whirl', 'alien', 'comet',
]);

const STARTING_BONUS_KEYS = [START_BOOST_KEY, COOLANT_KEY] as const;
const EARNED_AVATAR_IDS = new Set([...RANKED_TIERS.map(tier => 'league:' + tier), ...DUEL_AVATARS.map(avatar => avatar.id)]);

function encyclopediaOf(player: Player) {
  return { mobs: Object.fromEntries(player.encyclopediaMobs.map(kind => [kind, 1])) };
}

export type PublicProfile = {
  id: string;
  coins: number;
  best: number;
  purchases: Record<string, number>;
  heroStars: HeroStars;
  heroSkinPrice: number;
  heroSkins: HeroSkins;
  secondLifePrice: number;
  startBoostPrice: number;
  coolantPrice: number;
  campaign: Campaign;
  /** Server campaign-reset epoch. Client overwrites local mapBest when this is newer. */
  campaignEpoch: number;
  progressResetAt: string | null;
  encyclopedia: ReturnType<typeof encyclopediaOf>;
  needsTutorial: boolean;
  migratedAt: string | null;
  createdAt: string;
  telegramId: string | null;
  displayName: string;
  avatar: string | null;
  avatarNotices: string[];
  progression?: ReturnType<typeof progressionSummary>;
  /** How this profile is signed in. Client must use this, not Telegram.WebApp. */
  auth: 'telegram' | 'guest';
};

export type TelegramLoginKind = 'merged' | 'linked' | 'existing' | 'created';

export type TelegramAuthResult = {
  token: string;
  profile: PublicProfile;
  linked: boolean;
  merged?: boolean;
  mergedCoins?: number;
  /** Explicit login case: merged into an existing TG account, or the guest was bound (linked), etc. */
  login: TelegramLoginKind;
};

@Injectable()
export class ProfileService implements OnModuleInit {
  private progressionStartsAt: number | null = null;
  private ruleCache: { at: number; rows: PlausRule[] } | null = null;
  private ruleLoad: Promise<PlausRule[]> | null = null;
  private fallbackLogged = false;

  constructor(
    @Optional() @InjectRepository(Player) private readonly players?: Repository<Player>,
    @Optional() @InjectRepository(PlayerRun) private readonly runs?: Repository<PlayerRun>,
    @Optional() @InjectRepository(PlayerGeo) private readonly geos?: Repository<PlayerGeo>,
    @Optional() @InjectRepository(RunStart) private readonly starts?: Repository<RunStart>,
    @Optional() @InjectRepository(RulesPlausibility) private readonly rules?: Repository<RulesPlausibility>,
    @Optional() @InjectRepository(SuspiciousRun) private readonly suspicious?: Repository<SuspiciousRun>,
    @Optional() private readonly social?: SocialService,
  ) {}

  async onModuleInit() {
    const manager = this.players?.manager;
    if (manager?.connection?.isInitialized) this.progressionStartsAt = await progressionStartedAt(manager);
  }

  private progressionActive(at = Date.now()): boolean {
    return this.progressionStartsAt !== null && at >= this.progressionStartsAt;
  }

  enabled(): boolean {
    return !!this.players;
  }

  private requireDb() {
    if (!this.players) {
      throw new HttpException({ ok: false, error: 'PROFILE_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return this.players;
  }

  async saveFeedback(playerId: string, rawMessage: unknown, rawRequestId: unknown): Promise<void> {
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    const requestId = sanitizeRunId(rawRequestId);
    if (!message || message.length > 2000 || message.includes('\0') || !requestId) {
      throw new HttpException({ ok: false, error: 'INVALID_FEEDBACK' }, HttpStatus.BAD_REQUEST);
    }
    await this.requireDb().query(`INSERT INTO player_feedback (player_id, request_id, message)
      VALUES ($1, $2, $3) ON CONFLICT (player_id, request_id) DO NOTHING`, [playerId, requestId, message]);
  }

  toPublic(p: Player): PublicProfile {
    return {
      id: p.id,
      coins: p.coins,
      best: p.best || 0,
      purchases: p.purchases || {},
      heroStars: heroStars(p.heroUpgrades),
      heroSkinPrice: HERO_SKIN_PRICE,
      heroSkins: p.heroSkins || {},
      avatar: p.avatar ?? null,
      avatarNotices: p.avatarNotices ?? [],
      secondLifePrice: SECOND_LIFE_PRICE,
      startBoostPrice: START_BOOST_PRICE,
      coolantPrice: COOLANT_PRICE,
      campaign: mergeCampaign(p.campaign, emptyCampaign()),
      campaignEpoch: Math.max(0, Math.floor(Number(p.campaignEpoch) || 0)),
      progressResetAt: p.progressResetAt?.toISOString() ?? null,
      encyclopedia: encyclopediaOf(p),
      needsTutorial: !p.tutorialResolvedAt,
      migratedAt: p.migratedAt ? p.migratedAt.toISOString() : null,
      createdAt: p.createdAt ? p.createdAt.toISOString() : new Date().toISOString(),
      telegramId: p.telegramId ? String(p.telegramId) : null,
      displayName: displayName(p.tg?.firstName ?? null, p.tg?.username ?? null, p.id),
      auth: p.telegramId ? 'telegram' : 'guest',
      ...(this.progressionActive() ? { progression: progressionSummary(p.xpTotal) } : {}),
    };
  }

  /** If a lock/reload dropped the 1:1 telegram row, keep the already-loaded one so the client still sees the name. */
  private publicOf(p: Player, fallback?: Player | null): PublicProfile {
    if (p && !p.tg && fallback && fallback.tg) p.tg = fallback.tg;
    return this.toPublic(p);
  }

  async createGuest(utm?: unknown, startParam?: unknown): Promise<{ token: string; profile: PublicProfile }> {
    const repo = this.requireDb();
    const token = newGuestToken();
    const p = Player.make({ guestTokenHash: hashToken(token) });
    p.registrationUtm = registrationUtm(utm, startParam);
    p.registrationReferrer = registrationReferrer(startParam);
    await repo.save(p);
    return { token, profile: this.toPublic(p) };
  }

  dailyTasks(player: Player) {
    return dailyTasks(this.requireDb().manager, player.id);
  }

  async resolveTutorial(player: Player, owner: unknown): Promise<void> {
    if (player.id !== owner) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    await this.requireDb().query(`
      UPDATE player SET tutorial_resolved_at = now()
      WHERE id = $1 AND tutorial_resolved_at IS NULL AND merged_into IS NULL
    `, [player.id]);
  }

  claimDaily(player: Player, day: unknown, taskId: unknown) {
    return this.requireDb().manager.transaction(async em => {
      const fresh = await this.loadLocked(em.getRepository(Player), player.id);
      if (!fresh || fresh.mergedInto) throw new HttpException('PROFILE_UNAVAILABLE', 409);
      const tasks = await dailyTasks(em, fresh.id);
      const task = tasks.find(t => t.id === taskId && t.day === day);
      if (!task || task.progress < task.target) throw new HttpException('DAILY_TASK_NOT_READY', 409);
      let xpGained = 0;
      if (!task.claimed) {
        if (fresh.coins + task.reward_coins > WALLET_COINS_MAX) throw new HttpException('WALLET_FULL', 409);
        await em.query('INSERT INTO daily_task_claim(player_id,task_day,task_id,coins) VALUES($1,$2,$3,$4)',
          [fresh.id, task.day, task.id, task.reward_coins]);
        fresh.coins += task.reward_coins;
        if (this.progressionActive()) {
          xpGained = await grantXp(em, fresh.id, 'daily', `${task.day}:${task.id}`, DAILY_XP);
          fresh.xpTotal += xpGained;
        }
        if (xpGained) await em.getRepository(Player).save(fresh);
        else await em.getRepository(Player).update(fresh.id, { coins: fresh.coins });
        task.claimed = true;
      }
      return { ok: true, tasks, profile: this.toPublic(fresh), xpGained };
    });
  }

  private requireProgression() {
    if (!this.progressionActive()) {
      throw new HttpException({ ok: false, error: 'PROGRESSION_UNAVAILABLE' }, HttpStatus.NOT_FOUND);
    }
    return this.requireDb();
  }

  private async requireEarnedAvatars(em: EntityManager, playerId: string, avatars: Set<string>) {
    const tiers = RANKED_TIERS.filter(tier => avatars.has('league:' + tier));
    const goal = Math.max(0, ...DUEL_AVATARS.filter(avatar => avatars.has(avatar.id)).map(avatar => avatar.goal));
    const leagueBadges = tiers.length ? await readLeagueBadges(em, playerId) : [];
    if ((tiers.length && tiers.some(tier => !leagueBadges.includes(tier))) || (goal && (await readDuelWins(em, playerId)) < goal)) {
      throw new HttpException({ ok: false, error: 'AVATAR_NOT_EARNED' }, HttpStatus.FORBIDDEN);
    }
  }

  async setAvatar(player: Player, input: unknown) {
    if (typeof input !== 'string' || (!EARNED_AVATAR_IDS.has(input) && !['profile', 'pilot', 'pirate', 'ninja', 'robot', 'mage', 'knight'].includes(input))) {
      throw new HttpException({ ok: false, error: 'INVALID_AVATAR' }, HttpStatus.BAD_REQUEST);
    }
    return this.requireDb().manager.transaction(async em => {
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, player.id);
      if (!fresh || fresh.mergedInto) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.CONFLICT);
      await this.requireEarnedAvatars(em, fresh.id, new Set([input]));
      fresh.avatar = input;
      await repo.update(fresh.id, { avatar: fresh.avatar });
      return { ok: true, profile: this.toPublic(fresh) };
    });
  }

  async acknowledgeAvatars(player: Player, input: unknown) {
    if (!Array.isArray(input) || !input.length || input.length > EARNED_AVATAR_IDS.size ||
      input.some(id => typeof id !== 'string' || !EARNED_AVATAR_IDS.has(id))) {
      throw new HttpException({ ok: false, error: 'INVALID_AVATAR' }, HttpStatus.BAD_REQUEST);
    }
    const avatars = new Set<string>(input);
    return this.requireDb().manager.transaction(async em => {
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, player.id);
      if (!fresh || fresh.mergedInto) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.CONFLICT);
      await this.requireEarnedAvatars(em, fresh.id, avatars);
      fresh.avatarNotices = [...new Set([...(fresh.avatarNotices ?? []), ...avatars])];
      await repo.update(fresh.id, { avatarNotices: fresh.avatarNotices });
      return { ok: true, profile: this.toPublic(fresh) };
    });
  }

  private async awardLevel(em: EntityManager, fresh: Player, reward: (typeof LEVEL_REWARDS)[number], runId: string | null) {
    fresh.coins += reward.coins;
    if (reward.item) {
      fresh.purchases = { ...fresh.purchases, [reward.item]: consumableStock(fresh.purchases, reward.item) + 1 };
    }
    await em.query(`INSERT INTO player_level_claim (player_id, level, coins, item, auto_run_id) VALUES ($1, $2, $3, $4, $5)`,
      [fresh.id, reward.level, reward.coins, reward.item, runId]);
  }

  async progression(player: Player) {
    const { manager } = this.requireProgression();
    return { ok: true, progression: await readProgression(manager, player.id) };
  }

  claimLevel(player: Player, level: unknown) {
    const { manager } = this.requireProgression();
    const reward = LEVEL_REWARDS.find(row => row.level === level);
    if (!reward) throw new HttpException({ ok: false, error: 'INVALID_LEVEL' }, HttpStatus.BAD_REQUEST);
    return manager.transaction(async em => {
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, player.id);
      if (!fresh || fresh.mergedInto) throw new HttpException('PROFILE_UNAVAILABLE', HttpStatus.CONFLICT);
      const progression = await readProgression(em, fresh.id);
      const status = progression.rewards[reward.level - 2].status;
      if (status === 'claimed') {
        return { ok: true, alreadyClaimed: true, progression, profile: this.toPublic(fresh) };
      }
      if (status === 'locked') throw new HttpException({ ok: false, error: 'LEVEL_LOCKED' }, HttpStatus.CONFLICT);
      if (fresh.coins + reward.coins > WALLET_COINS_MAX) {
        throw new HttpException({ ok: false, error: 'WALLET_FULL' }, HttpStatus.CONFLICT);
      }
      await this.awardLevel(em, fresh, reward, null);
      await repo.update(fresh.id, { coins: fresh.coins, purchases: fresh.purchases });
      return { ok: true, progression: await readProgression(em, fresh.id), profile: this.toPublic(fresh) };
    });
  }

  heroUpgradeState(player: Player) {
    return readHeroUpgradeState(this.requireDb().manager, player);
  }

  async upgradeHero(player: Player, body?: HeroUpgradeRequest) {
    if (body?.owner !== player.id) {
      throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    }
    const { hero, star } = body;
    if (!isHeroId(hero) || typeof star !== 'number' || !Number.isInteger(star) || star < 1 || star > HERO_STAR_COSTS.length) {
      throw new HttpException({ ok: false, error: 'INVALID_HERO_UPGRADE' }, HttpStatus.BAD_REQUEST);
    }
    return this.requireDb().manager.transaction(async em => {
      await this.armFinishTx(em);
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, player.id, true);
      if (!fresh || fresh.mergedInto) {
        throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
      }
      this.requireCurrentProgress(fresh, body.progressResetAt);
      const index = HERO_IDS.indexOf(hero);
      if (index > 0 && !fresh.purchases?.['char:' + index]) {
        throw new HttpException({ ok: false, error: 'HERO_LOCKED' }, HttpStatus.FORBIDDEN);
      }
      const state = await readHeroUpgradeState(em, fresh);
      const current = state.stars[hero] ?? 0;
      if (star <= current) return { ok: true, state, profile: this.toPublic(fresh) };
      if (star !== current + 1 || star > state.tierLimits[hero]) {
        throw new HttpException({ ok: false, error: 'STAR_UNAVAILABLE' }, HttpStatus.CONFLICT);
      }
      const { fragments: fragmentCost, coins: coinCost } = HERO_STAR_COSTS[star - 1];
      if (body.expectedCoins !== coinCost) {
        throw new HttpException({ ok: false, error: 'HERO_UPGRADE_PRICE_CHANGED' }, HttpStatus.CONFLICT);
      }
      const fragments = state.fragments[hero] ?? 0;
      if (fragments < fragmentCost) {
        throw new HttpException({ ok: false, error: 'NOT_ENOUGH_FRAGMENTS' }, HttpStatus.CONFLICT);
      }
      if (fresh.coins < coinCost) {
        throw new HttpException({ ok: false, error: 'NOT_ENOUGH_COINS' }, HttpStatus.CONFLICT);
      }
      fresh.coins -= coinCost;
      fresh.heroUpgrades = {
        ...fresh.heroUpgrades,
        [hero]: { stars: star, spent: (fresh.heroUpgrades[hero]?.spent ?? 0) + fragmentCost },
      };
      await repo.update(fresh.id, { heroUpgrades: fresh.heroUpgrades, coins: fresh.coins });
      state.stars[hero] = star;
      state.fragments[hero] = fragments - fragmentCost;
      state.coins = fresh.coins;
      return { ok: true, state, profile: this.toPublic(fresh) };
    });
  }

  async changeHeroSkin(player: Player, owner: unknown, hero: unknown, skin: unknown, buy: unknown) {
    if (owner !== player.id) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
    if (!isHeroId(hero) || typeof buy !== 'boolean' || !(offersHeroSkin(hero, skin) || (!buy && skin === 'classic'))) {
      throw new HttpException('INVALID_HERO_SKIN', HttpStatus.BAD_REQUEST);
    }
    const selection: HeroSkinSelection = skin;
    return this.requireDb().manager.transaction(async em => {
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, player.id);
      if (!fresh || fresh.mergedInto) throw new HttpException('PROFILE_CHANGED', HttpStatus.CONFLICT);
      if (!ownsSkinHero(hero, fresh.purchases)) throw new HttpException('HERO_LOCKED', HttpStatus.CONFLICT);
      const collection = fresh.heroSkins || {};
      const stored = collection[hero] ?? { owned: [], selected: 'classic' };
      const owned = selection !== 'classic' && stored.owned.includes(selection);
      if (buy && owned) return { ok: true, profile: this.toPublic(fresh) };
      if (buy && fresh.coins < HERO_SKIN_PRICE) throw new HttpException('INSUFFICIENT_COINS', HttpStatus.CONFLICT);
      if (!buy && selection !== 'classic' && !owned) throw new HttpException('SKIN_LOCKED', HttpStatus.CONFLICT);

      if (selection === stored.selected) return { ok: true, profile: this.toPublic(fresh) };
      fresh.heroSkins = {
        ...collection,
        [hero]: { owned: buy && selection !== 'classic' ? [...stored.owned, selection] : stored.owned, selected: selection },
      };
      if (buy) fresh.coins -= HERO_SKIN_PRICE;
      await repo.update(fresh.id, { coins: fresh.coins, heroSkins: fresh.heroSkins });
      return { ok: true, profile: this.toPublic(fresh) };
    });
  }

  async resetProgress(player: Player, owner: unknown, epoch: unknown): Promise<PublicProfile> {
    if (owner !== player.id || typeof epoch !== 'number' || !Number.isSafeInteger(epoch) || epoch < 0) {
      throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    }
    return this.requireDb().manager.transaction(async em => {
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, player.id);
      if (!fresh || fresh.mergedInto) throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
      if (fresh.campaignEpoch !== epoch) this.progressStale(fresh);

      fresh.coins = 0;
      fresh.purchases = {};
      fresh.heroUpgrades = {};
      fresh.best = 0;
      fresh.campaign = emptyCampaign();
      fresh.campaignEpoch++;
      fresh.xpTotal = 0;
      fresh.encyclopediaMobs = [];
      fresh.progressResetAt = new Date(Math.max(Date.now(), (fresh.progressResetAt?.getTime() ?? 0) + 1));
      fresh.migratedAt ??= fresh.progressResetAt;

      const accounts = '(SELECT $1::uuid UNION ALL SELECT id FROM player WHERE merged_into = $1)';
      await em.query('DELETE FROM player_level_claim WHERE player_id IN ' + accounts, [fresh.id]);
      await em.query('DELETE FROM daily_task_claim WHERE player_id IN ' + accounts, [fresh.id]);
      await em.query("DELETE FROM player_xp_award WHERE source = 'daily' AND player_id IN " + accounts, [fresh.id]);
      await repo.save(fresh);
      return this.toPublic(fresh);
    });
  }

  private progressStale(player: Player): never {
    throw new HttpException({ ok: false, error: 'PROGRESS_STALE', profile: this.toPublic(player) }, HttpStatus.CONFLICT);
  }

  private requireCurrentProgress(player: Player, resetAt: unknown): void {
    if (player.progressResetAt && player.progressResetAt.toISOString() !== resetAt) this.progressStale(player);
  }

  async runStats(player: Player) {
    if (!this.runs) throw new HttpException({ ok: false, error: 'PROFILE_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    const [totals] = await this.runs.query(`
      SELECT COUNT(DISTINCT run_id)::int AS runs, MAX(active_duration_ms) AS "longestMs"
      FROM player_run run JOIN player source ON source.id = run.player_id
      LEFT JOIN player_stats stats ON stats.player_id = source.id
      WHERE (source.id = $1 OR source.merged_into = $1)
        AND run.finished_at >= COALESCE(GREATEST(stats.progress_reset_at, $2::timestamptz), '-infinity')
    `, [player.id, player.progressResetAt]);
    return { runs: totals.runs, best: player.best || 0, longestMs: totals.longestMs };
  }

  async leaderboard(player: Player, map: unknown = 'all') {
    if (map !== 'all' && (typeof map !== 'string' || !(MAP_IDS as readonly string[]).includes(map))) {
      throw new HttpException({ ok: false, error: 'INVALID_LEADERBOARD_MAP' }, HttpStatus.BAD_REQUEST);
    }
    if (map !== 'all' && map !== MAP_IDS[0] && !player.purchases?.[`map:${map}`]) {
      throw new HttpException({ ok: false, error: 'LEADERBOARD_MAP_LOCKED' }, HttpStatus.FORBIDDEN);
    }
    const limit = 50;
    // Use accepted finishes, since campaign and profile records can include progress imported from local saves.
    const rows: { id: string; height: number; place: number; position: number; first_name: string | null; username: string | null }[] =
      await this.requireDb().manager.query(`WITH best AS (
        SELECT COALESCE(source.merged_into, source.id) AS id, MAX(run.height_m) AS height
        FROM player_run run JOIN player source ON source.id = run.player_id
        LEFT JOIN player_stats source_stats ON source_stats.player_id = source.id
        LEFT JOIN player_stats root_stats ON root_stats.player_id = source.merged_into
        WHERE run.finished_at >= COALESCE(GREATEST(source_stats.progress_reset_at, root_stats.progress_reset_at), '-infinity')
          AND run.height_m > 0 AND ($2::text IS NULL OR run.map = $2)
        GROUP BY 1
      ), ranked AS (
        SELECT best.id, best.height, (RANK() OVER (ORDER BY best.height DESC))::int AS place,
          (ROW_NUMBER() OVER (ORDER BY best.height DESC, best.id))::int AS position
        FROM best JOIN player active ON active.id = best.id AND active.merged_into IS NULL
      )
      SELECT ranked.*, tg.first_name, tg.username FROM ranked
      LEFT JOIN player_telegram tg ON tg.player_id = ranked.id
      WHERE ranked.position <= $3 OR ranked.id = $1 ORDER BY ranked.position`,
      [player.id, map === 'all' ? null : map, limit]);
    const entry = (row: typeof rows[number]) => ({
      place: row.place, height: row.height, name: displayName(row.first_name, row.username, row.id), me: row.id === player.id,
    });
    const self = rows.find(row => row.id === player.id);
    return { map, entries: rows.filter(row => row.position <= limit).map(entry), self: self ? entry(self) : null };
  }

  async findByToken(token: string, viaCookie = false): Promise<Player | null> {
    const repo = this.requireDb();
    const hash = hashToken(token);
    if (!viaCookie) return repo.findOne({ where: { auth: { tokenHash: hash } } });
    const browser = await repo.findOne({ where: { auth: { browserTokenHash: hash } } });
    if (browser) return browser;

    // Cookies issued before browser sessions were split used the current bearer.
    const legacy = await repo.findOne({ where: { auth: { tokenHash: hash } } });
    return legacy?.telegramId && !legacy.auth?.browserTokenHash ? legacy : null;
  }

  async requireByToken(token: string | null, opts?: { allowPrevious?: boolean; viaCookie?: boolean }): Promise<Player> {
    if (!token) throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
    const cur = await this.findByToken(token, opts?.viaCookie);
    if (cur) return cur;
    const hash = hashToken(token);
    const auth = opts?.viaCookie ? { previousBrowserTokenHash: hash } : { previousTokenHash: hash };
    const prev = await this.requireDb().findOne({ where: { auth } });
    if (prev && opts?.allowPrevious) return prev;
    if (prev) {
      throw new HttpException(
        { ok: false, error: 'DEVICE_REPLACED', profile: this.toPublic(prev) },
        HttpStatus.CONFLICT,
      );
    }
    throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
  }

  /**
   * Bearer wins when it is still valid. If it is expired or was the pre-merge guest,
   * fall back to the HttpOnly session cookie so the browser keeps the Telegram account.
   */
  async tryPlayerFromRequest(
    bearer: string | null,
    cookie: string | null,
    opts?: { allowPrevious?: boolean },
  ): Promise<{ player: Player; viaCookie: boolean } | null> {
    if (bearer) {
      try {
        return { player: await this.requireByToken(bearer, opts), viaCookie: false };
      } catch (err: any) {
        const status = err && typeof err.getStatus === 'function' ? err.getStatus() : 0;
        if (cookie && cookie !== bearer && (status === 401 || status === 409)) {
          try {
            return { player: await this.requireByToken(cookie, { ...opts, viaCookie: true }), viaCookie: true };
          } catch {
            throw err;
          }
        }
        throw err;
      }
    }
    if (cookie) return { player: await this.requireByToken(cookie, { ...opts, viaCookie: true }), viaCookie: true };
    return null;
  }

  async playerFromRequest(
    bearer: string | null,
    cookie: string | null,
    opts?: { allowPrevious?: boolean },
  ): Promise<{ player: Player; viaCookie: boolean }> {
    const resolved = await this.tryPlayerFromRequest(bearer, cookie, opts);
    if (!resolved) throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
    return resolved;
  }

  async migrate(p: Player, purchases: unknown, best?: unknown): Promise<PublicProfile> {
    const repo = this.requireDb();
    const execute = async (playerRepo: Repository<Player>): Promise<PublicProfile> => {
      const fresh = (await this.loadLocked(playerRepo, p.id)) || p;
      if (fresh.migratedAt || fresh.mergedAt) return this.publicOf(fresh, p);
      if (fresh.progressResetAt) return this.publicOf(fresh, p);
      const incomingBest = clamp(Math.floor(Number(best) || 0), 0, RUN_HEIGHT_MAX);
      fresh.best = Math.max(fresh.best || 0, incomingBest);
      fresh.purchases = mergePurchases(fresh.purchases || {}, legacyLocalPurchases(sanitizePurchases(purchases)));
      fresh.migratedAt = new Date();
      await playerRepo.save(fresh);
      return this.publicOf(fresh, p);
    };
    if (repo.manager && typeof repo.manager.transaction === 'function') {
      return repo.manager.transaction(async (em) => execute(em.getRepository(Player)));
    }
    return execute(repo);
  }

  async buy(p: Player, rawKey: unknown, rawQuantity?: unknown, rawRequestId?: unknown, resetAt?: unknown): Promise<{ profile: PublicProfile; alreadyOwned?: boolean }> {
    const repo = this.requireDb();
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!Object.prototype.hasOwnProperty.call(ITEM_PRICES, key)) {
      throw new HttpException({ ok: false, error: 'INVALID_ITEM' }, HttpStatus.BAD_REQUEST);
    }
    const price = ITEM_PRICES[key];
    const bulk = rawQuantity !== undefined || rawRequestId !== undefined;
    const quantity = bulk && typeof rawQuantity === 'number' ? rawQuantity : 1;
    const requestId = bulk ? sanitizeRunId(rawRequestId) : null;
    if (bulk && (!CONSUMABLE_KEYS.some(item => item === key) || !requestId ||
        typeof rawQuantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > Math.floor(WALLET_COINS_MAX / price))) {
      throw new HttpException({ ok: false, error: 'INVALID_PURCHASE' }, HttpStatus.BAD_REQUEST);
    }

    const runBuy = async (playerRepo: Repository<Player>, orders?: Repository<ConsumablePurchase>) => {
      const fresh = (await this.loadLocked(playerRepo, p.id)) || p;
      if (fresh.mergedInto) throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
      this.requireCurrentProgress(fresh, resetAt);
      const owned = fresh.purchases || {};
      if (requestId && orders) {
        const order = await orders.findOne({ where: { playerId: fresh.id, requestId } });
        if (order) {
          if (order.key !== key || order.quantity !== quantity) {
            throw new HttpException({ ok: false, error: 'INVALID_PURCHASE' }, HttpStatus.BAD_REQUEST);
          }
          return { profile: this.toPublic(fresh) };
        }
      } else if (owned[key]) {
        return { alreadyOwned: true, profile: this.toPublic(fresh) };
      }

      const blocked = mapPurchaseBlock(key, fresh.campaign);
      if (blocked) throw new HttpException({ ok: false, ...blocked }, HttpStatus.BAD_REQUEST);
      const cost = price * quantity;
      if ((fresh.coins || 0) < cost) {
        throw new HttpException(
          { ok: false, error: 'INSUFFICIENT_COINS', needed: cost, coins: fresh.coins || 0 },
          HttpStatus.BAD_REQUEST,
        );
      }
      fresh.coins = (fresh.coins || 0) - cost;
      fresh.purchases = { ...owned, [key]: bulk ? (Number(owned[key]) || 0) + quantity : 1 };
      await playerRepo.save(fresh);
      if (requestId && orders) await orders.insert({ playerId: fresh.id, requestId, quantity, key });
      return { profile: this.toPublic(fresh) };
    };
    if (repo.manager && typeof repo.manager.transaction === 'function') {
      return repo.manager.transaction(async (em) => {
        if (requestId) await this.armFinishTx(em);
        return runBuy(em.getRepository(Player), requestId ? em.getRepository(ConsumablePurchase) : undefined);
      });
    }
    if (bulk) throw new HttpException({ ok: false, error: 'PROFILE_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    return runBuy(repo);
  }

  async useSecondLife(p: Player, rawId: unknown) {
    return this.useRunConsumable(p, rawId, SECOND_LIFE_KEY);
  }

  async useStartBoost(p: Player, rawId: unknown) {
    const result = await this.useRunConsumable(p, rawId, START_BOOST_KEY);
    return { ...result, startHeightM: result.used ? START_BOOST_HEIGHT : 0 };
  }

  async useCoolant(p: Player, rawId: unknown) {
    return this.useRunConsumable(p, rawId, COOLANT_KEY);
  }

  private withLockedRunStart<T>(p: Player, rawId: unknown,
    operation: (em: EntityManager, fresh: Player, start: RunStart | null, runId: string) => Promise<T>,
  ): Promise<T> {
    const runId = sanitizeRunId(rawId);
    if (!runId) throw new HttpException({ ok: false, error: 'INVALID_RUN_ID' }, HttpStatus.BAD_REQUEST);
    return this.requireDb().manager.transaction(async (em) => {
      await this.armFinishTx(em);
      // A concurrent beginRun may be taking a KEY SHARE lock for the run_start foreign key.
      const fresh = await this.loadLocked(em.getRepository(Player), p.id, true);
      if (!fresh || fresh.mergedInto) throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
      const start = await em.getRepository(RunStart).findOne({ where: { playerId: fresh.id, runId } });
      if (start && fresh.progressResetAt && start.startedAt < fresh.progressResetAt) this.progressStale(fresh);
      return operation(em, fresh, start, runId);
    });
  }

  async runVideoAvailable() {
    return { available: !!await rewardVideoCampaign(this.requireDb().manager, 'run_video_reward') };
  }

  private async runVideoBase(em: EntityManager, fresh: Player, runId: string) {
    const run = await em.getRepository(PlayerRun).findOne({ where: { playerId: fresh.id, runId } });
    if (run?.finishedAt && fresh.progressResetAt && run.finishedAt < fresh.progressResetAt) this.progressStale(fresh);
    if (!run?.finishedAt || run.awarded <= 0) {
      throw new HttpException({ ok: false, error: 'RUN_REWARD_PENDING' }, HttpStatus.CONFLICT);
    }
    return run.awarded;
  }

  startRunVideo(player: Player, rawRunId: unknown) {
    return this.withLockedRunStart(player, rawRunId, async (em, fresh, _start, runId) => {
      await this.runVideoBase(em, fresh, runId);
      const [receipt] = await em.query(
        'SELECT multiplier, bonus_coins FROM run_video_reward WHERE player_id = $1 AND run_id = $2',
        [fresh.id, runId],
      );
      if (receipt?.multiplier) {
        return { multiplier: receipt.multiplier, bonus: receipt.bonus_coins, profile: this.toPublic(fresh) };
      }
      const campaign = await rewardVideoCampaign(em, 'run_video_reward');
      if (!campaign) throw new HttpException({ ok: false, error: 'VIDEO_UNAVAILABLE' }, HttpStatus.NOT_FOUND);
      const viewingId = randomUUID();
      await em.query(`
        INSERT INTO run_video_reward (player_id, run_id, viewing_id, ready_at, expires_at)
        VALUES ($1, $2, $3, now() + $4::int * interval '1 second', now() + interval '15 minutes')
        ON CONFLICT (player_id, run_id) DO UPDATE SET
          viewing_id = EXCLUDED.viewing_id, ready_at = EXCLUDED.ready_at, expires_at = EXCLUDED.expires_at
      `, [fresh.id, runId, viewingId, campaign.watchSeconds]);
      await em.query('INSERT INTO run_video_view (viewing_id, player_id, run_id) VALUES ($1, $2, $3)',
        [viewingId, fresh.id, runId]);
      return { viewingId, ...campaign };
    });
  }

  claimRunVideo(player: Player, rawRunId: unknown, viewingId: unknown) {
    return this.withLockedRunStart(player, rawRunId, async (em, fresh, _start, runId) => {
      const base = await this.runVideoBase(em, fresh, runId);
      const [receipt] = await em.query(`
        SELECT viewing_id, multiplier, bonus_coins, now() BETWEEN ready_at AND expires_at AS claimable
        FROM run_video_reward WHERE player_id = $1 AND run_id = $2
      `, [fresh.id, runId]);
      if (!receipt || receipt.viewing_id !== viewingId || (!receipt.multiplier && !receipt.claimable)) {
        throw new HttpException({ ok: false, error: 'VIDEO_NOT_READY' }, HttpStatus.CONFLICT);
      }
      if (receipt.multiplier) {
        return { multiplier: receipt.multiplier, bonus: receipt.bonus_coins, profile: this.toPublic(fresh) };
      }
      const roll = randomInt(100);
      const multiplier = roll < 50 ? 2 : roll < 75 ? 3 : roll < 90 ? 4 : 5;
      const bonus = base * (multiplier - 1);
      if (fresh.coins + bonus > WALLET_COINS_MAX) {
        throw new HttpException({ ok: false, error: 'WALLET_FULL' }, HttpStatus.CONFLICT);
      }
      await em.query(`
        UPDATE run_video_reward SET multiplier = $3, bonus_coins = $4 WHERE player_id = $1 AND run_id = $2
      `, [fresh.id, runId, multiplier, bonus]);
      fresh.coins += bonus;
      await em.getRepository(Player).save(fresh);
      return { multiplier, bonus, profile: this.toPublic(fresh) };
    });
  }

  private startingBonuses(start: RunStart) {
    return STARTING_BONUS_KEYS.filter(key => key === START_BOOST_KEY ? start.startHeightM > 0 : start.coolantUsed);
  }

  reserveStartingBonuses(p: Player, rawId: unknown, rawKeys: unknown) {
    const keys = Array.isArray(rawKeys) ? STARTING_BONUS_KEYS.filter(key => rawKeys.includes(key)) : [];
    if (!Array.isArray(rawKeys) || !keys.length || keys.length !== rawKeys.length) {
      throw new HttpException({ ok: false, error: 'INVALID_STARTING_BONUSES' }, HttpStatus.BAD_REQUEST);
    }
    return this.withLockedRunStart(p, rawId, async (em, fresh, start, runId) => {
      const result = (used: typeof keys = []) => ({
        used, startHeightM: used.includes(START_BOOST_KEY) ? START_BOOST_HEIGHT : 0, profile: this.publicOf(fresh, p),
      });
      if (!start || start.startingBonusState === 'cancelled') return result();
      const active = this.startingBonuses(start);
      if (start.startingBonusState) {
        if (active.length !== keys.length || !keys.every(key => active.includes(key))) {
          throw new HttpException({ ok: false, error: 'STARTING_BONUSES_CHANGED' }, HttpStatus.BAD_REQUEST);
        }
        return result(active);
      }
      const where = { playerId: fresh.id, runId };
      if (active.length || start.secondLifeUsed || keys.some(key => !consumableStock(fresh.purchases, key)) ||
          await em.getRepository(PlayerRun).exists({ where })) return result();

      const purchases = { ...fresh.purchases };
      for (const key of keys) {
        const count = consumableStock(purchases, key) - 1;
        if (count > 0) purchases[key] = count;
        else delete purchases[key];
      }
      fresh.purchases = purchases;
      await em.getRepository(Player).save(fresh);
      await em.getRepository(RunStart).update(where, {
        startingBonusState: 'reserved',
        startHeightM: keys.includes(START_BOOST_KEY) ? START_BOOST_HEIGHT : 0,
        coolantUsed: keys.includes(COOLANT_KEY),
      });
      return result(keys);
    });
  }

  confirmStartingBonuses(p: Player, rawId: unknown) {
    return this.withLockedRunStart(p, rawId, async (em, fresh, start, runId) => {
      const state = start?.startingBonusState;
      if (state === 'reserved') {
        await em.getRepository(RunStart).update({ playerId: fresh.id, runId }, { startingBonusState: 'confirmed' });
      }
      return { confirmed: state === 'reserved' || state === 'confirmed', profile: this.publicOf(fresh, p) };
    });
  }

  cancelStartingBonuses(p: Player, rawId: unknown) {
    return this.withLockedRunStart(p, rawId, async (em, fresh, start, runId) => {
      const result = (cancelled: boolean) => ({ cancelled, profile: this.publicOf(fresh, p) });
      const state = start?.startingBonusState;
      if (state === 'cancelled') return result(true);
      const keys = start ? this.startingBonuses(start) : [];
      const where = { playerId: fresh.id, runId };
      if (state === 'confirmed' || (state !== 'reserved' && (keys.length || start?.secondLifeUsed)) ||
          await em.getRepository(PlayerRun).exists({ where })) return result(false);

      const starts = em.getRepository(RunStart);
      // Keep a tombstone even if the original run/start request has yet to arrive.
      if (!start) {
        await starts.createQueryBuilder().insert().values({ ...where, map: 'city', startingBonusState: 'cancelled' }).orIgnore().execute();
      }
      if (keys.length) {
        const purchases = { ...fresh.purchases };
        for (const key of keys) purchases[key] = consumableStock(purchases, key) + 1;
        fresh.purchases = purchases;
        await em.getRepository(Player).save(fresh);
      }
      await starts.update(where, { startingBonusState: 'cancelled', startHeightM: 0, coolantUsed: false });
      return result(true);
    });
  }

  private async useRunConsumable(p: Player, rawId: unknown, key: typeof CONSUMABLE_KEYS[number]) {
    return this.withLockedRunStart(p, rawId, async (em, fresh, start, runId) => {
      const result = (used: boolean) => ({ used, profile: this.publicOf(fresh, p) });
      const stock = consumableStock(fresh.purchases, key);
      const field = key === START_BOOST_KEY ? 'startHeightM' : key === COOLANT_KEY ? 'coolantUsed' : 'secondLifeUsed';
      if (!start || start.startingBonusState === 'cancelled' || start.startingBonusState === 'reserved') return result(false);
      if (start[field]) return result(true);
      const where = { playerId: fresh.id, runId };
      if ((start.startingBonusState && key !== SECOND_LIFE_KEY) || !stock ||
          await em.getRepository(PlayerRun).exists({ where })) return result(false);
      const purchases = { ...fresh.purchases };
      if (stock > 1) purchases[key] = stock - 1;
      else delete purchases[key];
      fresh.purchases = purchases;
      await em.getRepository(Player).save(fresh);
      await em.getRepository(RunStart).update(where, { [field]: key === START_BOOST_KEY ? START_BOOST_HEIGHT : true });
      return result(true);
    });
  }

  /**
   * Upload local map records only. Opens in the body are ignored:
   * a map is purchased, never unlocked by this endpoint.
   * Does not change coins or existing purchases.
   */
  async syncCampaign(p: Player, mapBestRaw: unknown, _openRaw?: unknown, clientEpochRaw?: unknown): Promise<PublicProfile> {
    void _openRaw;
    const repo = this.requireDb();
    const incomingEpoch = Number.isFinite(Number(clientEpochRaw)) ? Math.max(0, Math.floor(Number(clientEpochRaw))) : 0;
    const execute = async (playerRepo: Repository<Player>): Promise<PublicProfile> => {
      const fresh = (await this.loadLocked(playerRepo, p.id)) || p;
      const serverEpoch = Math.max(0, Math.floor(Number(fresh.campaignEpoch) || 0));
      if (serverEpoch > incomingEpoch) {
        throw new HttpException(
          { ok: false, error: 'CAMPAIGN_STALE', profile: this.publicOf(fresh, p) },
          HttpStatus.CONFLICT,
        );
      }
      fresh.campaign = mergeCampaign(fresh.campaign, { best: sanitizeMapBest(mapBestRaw) });
      let top = fresh.best || 0;
      for (const id of Object.keys(fresh.campaign.best || {})) top = Math.max(top, fresh.campaign.best[id] || 0);
      fresh.best = top;
      await playerRepo.save(fresh);
      return this.publicOf(fresh, p);
    };
    if (repo.manager && typeof repo.manager.transaction === 'function') {
      return repo.manager.transaction(async (em) => execute(em.getRepository(Player)));
    }
    return execute(repo);
  }

  async discoverMobs(p: Player, owner: unknown, kinds: unknown, resetAt?: unknown): Promise<PublicProfile['encyclopedia']> {
    if (owner !== p.id) {
      throw new HttpException({ ok: false, error: 'PROFILE_CHANGED' }, HttpStatus.CONFLICT);
    }
    if (!Array.isArray(kinds) || kinds.length > ENCYCLOPEDIA_MOBS.size ||
      kinds.some(kind => typeof kind !== 'string' || !ENCYCLOPEDIA_MOBS.has(kind))) {
      throw new HttpException({ ok: false, error: 'ENCYCLOPEDIA_MOBS_INVALID' }, HttpStatus.BAD_REQUEST);
    }
    return this.requireDb().manager.transaction(async em => {
      const repo = em.getRepository(Player);
      const fresh = await this.loadLocked(repo, p.id);
      if (!fresh || fresh.mergedInto) throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
      this.requireCurrentProgress(fresh, resetAt);
      const mobs = Array.from(new Set([...fresh.encyclopediaMobs, ...kinds]));
      if (mobs.length !== fresh.encyclopediaMobs.length) {
        fresh.encyclopediaMobs = mobs;
        await repo.save(fresh);
      }
      return encyclopediaOf(fresh);
    });
  }

  async finishRun(
    p: Player,
    height: unknown,
    runCoins: unknown,
    bonusCoins: unknown,
    rawRunId?: unknown,
    rawMap?: unknown,
    rawHero?: unknown,
    rawVer?: unknown,
    rawCause?: unknown,
    rawMode?: unknown,
    rawActiveMs?: unknown,
    dailyEvents?: unknown,
    showDailyProgress?: unknown,
    rawMatchId?: unknown,
    autoLevelRewards?: unknown,
    resetAt?: unknown,
    rawEliminatedAt?: unknown,
  ) {
    const repo = this.requireDb();
    const runId = sanitizeRunId(rawRunId);
    if (rawRunId !== undefined && rawRunId !== null && rawRunId !== '' && !runId) {
      throw new HttpException({ ok: false, error: 'INVALID_RUN_ID' }, HttpStatus.BAD_REQUEST);
    }
    const runMode = parseRunMode(rawMode);
    if (!runMode) {
      throw new HttpException({ ok: false, error: 'INVALID_MODE' }, HttpStatus.BAD_REQUEST);
    }

    const matchId = typeof rawMatchId === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(rawMatchId) ? rawMatchId : undefined;
    // Refresh the shared rules before taking a transaction connection from the same pool.
    const rules = runId ? await this.loadRules() : [];
    const execute = async (em: EntityManager | null) => {
      const playerRepo = em ? em.getRepository(Player) : repo;
      const runRepo = em ? em.getRepository(PlayerRun) : this.runs;
      const startRepo = em ? em.getRepository(RunStart) : this.starts;
      const susRepo = em ? em.getRepository(SuspiciousRun) : this.suspicious;
      const fresh = (await this.loadLocked(playerRepo, p.id)) || p;
      this.requireCurrentProgress(fresh, resetAt);
      const progressForRun = () => showDailyProgress === true && runId && em
        ? dailyProgressForRun(em, fresh.id, runId, matchId) : undefined;
      if (runId && runRepo) {
        const dup = await runRepo.findOne({ where: { playerId: fresh.id, runId } });
        if (dup) {
          if (dup.finishedAt && fresh.progressResetAt && dup.finishedAt < fresh.progressResetAt) {
            return { awarded: 0, duplicate: true, limited: 'DUPLICATE', profile: this.toPublic(fresh) };
          }
          return { awarded: dup.awarded, duplicate: true, limited: 'DUPLICATE', profile: this.toPublic(fresh),
            dailyProgress: dup.finishedAt ? await progressForRun() : undefined,
            levelRewards: autoLevelRewards === true && em && dup.finishedAt
              ? await em.query('SELECT level, coins, item FROM player_level_claim WHERE player_id = $1 AND auto_run_id = $2 ORDER BY level', [fresh.id, runId])
              : undefined,
            xpGained: dup.finishedAt && em && this.progressionActive(dup.finishedAt.getTime())
              ? await runXpReceipt(em, fresh.id, runId) : 0 };
        }
      }

      const claimedH = Math.max(0, Math.floor(Number(height) || 0));
      const claimedC = Math.max(0, Math.floor(Number(runCoins) || 0));
      const claimedB = Math.max(0, Math.floor(Number(bonusCoins) || 0));
      const mapIdEarly = typeof rawMap === 'string' && (MAP_IDS as readonly string[]).indexOf(rawMap) >= 0 ? rawMap : 'city';
      const finishedAt = new Date();
      const validated = await this.checkRunPlausibility(
        susRepo, startRepo, fresh.id, runId || '', mapIdEarly, claimedH, claimedC, claimedB, rawHero, rawVer, finishedAt, rules, fresh.progressResetAt,
      );
      if (validated === null) {
        if (runId && runRepo) {
          try { await runRepo.insert(runRepo.create({ playerId: fresh.id, runId, awarded: 0, mode: runMode })); }
          catch (err: any) {
            if (err && (err.code === '23505' || err.code === 'SQLITE_CONSTRAINT')) {
              const dup = await runRepo.findOne({ where: { playerId: fresh.id, runId } });
              return { awarded: dup ? dup.awarded : 0, duplicate: true, limited: 'DUPLICATE', profile: this.toPublic(fresh) };
            }
          }
        }
        return { awarded: 0, profile: this.toPublic(fresh), limited: 'REJECTED', xpGained: 0 };
      }

      const climbed = Math.max(0, claimedH - validated.startHeightM);
      const grant = awardForRun(climbed, claimedC, claimedB);
      const awarded = Math.min(grant.awarded, Math.max(0, WALLET_COINS_MAX - (fresh.coins || 0)));
      const h = clamp(claimedH, 0, RUN_HEIGHT_MAX);

      if (runId && runRepo) {
        await startRepo?.update({ playerId: fresh.id, runId, startingBonusState: 'reserved' }, { startingBonusState: 'confirmed' });
        const rec = runRepo.create({
          playerId: fresh.id,
          runId,
          awarded,
          heightM: h,
          dailyEvents: dailyRunEvents(grant.awarded, dailyEvents, validated.duration, ENCYCLOPEDIA_MOBS),
          cause: typeof rawCause === 'string' && /^(?:fall|shot|hole|whirl|left|exit|mob:[a-z0-9_-]{1,28}|shot:[a-z0-9_-]{1,27})$/.test(rawCause)
            ? rawCause : null,
          map: mapIdEarly,
          hero: clamp(Math.floor(Number(rawHero) || 0), 0, 5),
          mode: runMode,
          durationS: Math.floor(validated.duration),
          activeDurationMs: typeof rawActiveMs === 'number' && Number.isInteger(rawActiveMs)
            && rawActiveMs >= 0 && rawActiveMs <= Math.min(2147483647, Math.ceil(validated.duration * 1000) + 2000) ? rawActiveMs : null,
          eliminatedAt: typeof rawEliminatedAt === 'number' && Number.isSafeInteger(rawEliminatedAt)
            && rawEliminatedAt >= validated.startedAtMs && rawEliminatedAt <= finishedAt.getTime()
            ? new Date(rawEliminatedAt) : null,
          clientVersion: typeof rawVer === 'string' ? Array.from(rawVer.replace(/\0/g, '')).slice(0, 16).join('') : null,
          finishedAt,
        });
        try {
          await runRepo.insert(rec);
        } catch (err: any) {
          if (err && (err.code === '23505' || err.code === 'SQLITE_CONSTRAINT')) {
            const dup = await runRepo.findOne({ where: { playerId: fresh.id, runId } });
            return { awarded: dup ? dup.awarded : 0, duplicate: true, limited: 'DUPLICATE', profile: this.toPublic(fresh) };
          }
          throw err;
        }
      }

      if (em && validated.clickId) {
        await qualifyUmberstatsClick(em, validated.clickId, new Date(validated.startedAtMs), finishedAt);
      }
      const xpGained = em && runId && runRepo && !fresh.mergedInto && this.progressionActive(finishedAt.getTime())
        ? await grantXp(em, fresh.id, 'run', runId, runXp(climbed)) : 0;
      if (xpGained) fresh.xpTotal += xpGained;
      fresh.coins = (fresh.coins || 0) + awarded;
      const levelRewards: { level: number; coins: number; item: string | null }[] = [];
      if (autoLevelRewards === true && em && runId && runRepo && !fresh.mergedInto &&
          this.progressionActive(finishedAt.getTime()) && fresh.xpTotal >= LEVEL_REWARDS[0].atXp) {
        const progress = await readProgression(em, fresh.id);
        for (const reward of progress.rewards) {
          if (reward.status !== 'available' || fresh.coins + reward.coins > WALLET_COINS_MAX) continue;
          await this.awardLevel(em, fresh, reward, runId);
          levelRewards.push({ level: reward.level, coins: reward.coins, item: reward.item });
        }
      }
      if (climbed > 0) fresh.best = Math.max(fresh.best || 0, h);
      const mapId = typeof rawMap === 'string' && (MAP_IDS as readonly string[]).indexOf(rawMap) >= 0 ? rawMap : '';
      if (mapId && climbed > 0) {
        fresh.campaign = mergeCampaign(fresh.campaign, { best: { [mapId]: h } });
      }
      await playerRepo.save(fresh);
      return {
        awarded,
        profile: this.toPublic(fresh),
        limited: grant.limited,
        dailyProgress: await progressForRun(),
        levelRewards,
        xpGained,
      };
    };

    if (repo.manager && typeof repo.manager.transaction === 'function') {
      return repo.manager.transaction(async (em) => {
        await this.armFinishTx(em);
        return execute(em);
      });
    }
    return execute(null);
  }

  /**
   * Row lock on the core player row (all writers take it first), then a plain load with the 1:1 rows.
   * FOR UPDATE cannot sit on the nullable side of the eager LEFT JOINs, so the lock is a separate statement.
   */
  private async loadLocked(playerRepo: Repository<Player>, id: string, allowKeyShare = false): Promise<Player | null> {
    const mgr: any = playerRepo.manager;
    if (mgr && typeof mgr.transaction === 'function' && typeof mgr.query === 'function') {
      const lock = allowKeyShare ? 'FOR NO KEY UPDATE' : 'FOR UPDATE';
      await mgr.query(`SELECT 1 FROM "player" WHERE "id" = $1 ${lock}`, [id]);
    }
    return playerRepo.findOne({ where: { id }, relations: { tg: true, auth: true, stats: true } });
  }

  /** A stuck lock must release the pool connection instead of waiting forever. */
  private async armFinishTx(em: EntityManager) {
    if (!em || typeof em.query !== 'function') return;
    try {
      await em.query(`SET LOCAL statement_timeout = '3000'`);
      await em.query(`SET LOCAL lock_timeout = '1000'`);
    } catch {
      /* Engines without these settings still finish the transaction. */
    }
  }

  private applyMerge(target: Player, guest: Player): number {
    target.tutorialResolvedAt ??= guest.tutorialResolvedAt;
    target.avatar ??= guest.avatar;
    target.avatarNotices = [...new Set([...(target.avatarNotices ?? []), ...(guest.avatarNotices ?? [])])];
    const balance = target.coins || 0;
    const incoming = Math.min(Math.max(0, guest.coins || 0), Math.max(0, WALLET_COINS_MAX - balance));
    target.coins = balance + incoming;
    target.best = Math.max(target.best || 0, clamp(Math.floor(Number(guest.best) || 0), 0, RUN_HEIGHT_MAX));
    const purchases = mergePurchases(sanitizePurchases(target.purchases), sanitizePurchases(guest.purchases));
    for (const key of CONSUMABLE_KEYS) {
      const stock = consumableStock(target.purchases, key) + consumableStock(guest.purchases, key);
      if (stock) purchases[key] = stock;
    }
    target.purchases = purchases;
    target.heroUpgrades = mergeHeroUpgrades(target.heroUpgrades, guest.heroUpgrades);
    target.heroSkins = mergeHeroSkins(target.heroSkins, guest.heroSkins);
    target.campaign = mergeCampaign(target.campaign, guest.campaign);
    target.encyclopediaMobs = Array.from(new Set([...target.encyclopediaMobs, ...guest.encyclopediaMobs]));
    let top = target.best || 0;
    const best = (target.campaign && target.campaign.best) || {};
    for (const id of Object.keys(best)) top = Math.max(top, best[id] || 0);
    target.best = top;
    return incoming;
  }

  /** Revoke the guest token and mark the row closed so a retry cannot add coins again. */
  private closeGuest(guest: Player, targetId: string) {
    guest.mergedInto = targetId;
    guest.mergedAt = guest.mergedAt || new Date();
    guest.guestTokenHash = hashToken(newGuestToken());
    guest.coins = 0;
  }

  private async lockByIds(repo: Repository<Player>, ids: string[]): Promise<Map<string, Player>> {
    const unique = Array.from(new Set(ids.filter(Boolean))).sort();
    const out = new Map<string, Player>();
    const canLock = !!(repo.manager && typeof repo.manager.transaction === 'function');
    for (const id of unique) {
      const row = canLock ? await this.loadLocked(repo, id) : await repo.findOne({ where: { id } });
      if (row) out.set(id, row);
    }
    return out;
  }

  /** Keep the previous bearer so an in-progress finish still counts. Kick the old socket. */
  private rotateSession(p: Player): string {
    const next = newGuestToken();
    p.previousTokenHash = p.guestTokenHash;
    p.previousTokenAt = new Date();
    p.guestTokenHash = hashToken(next);
    if (p.auth) p.auth.tokenIssuedAt = new Date();
    return next;
  }

  private rotateBrowserSession(player: Player): string {
    const token = newGuestToken();
    const auth = player.auth!;
    auth.previousBrowserTokenHash = auth.browserTokenHash || null;
    auth.browserTokenHash = hashToken(token);
    return token;
  }

  async upgradeLegacyBrowserSession(player: Player, cookie: string): Promise<string | null> {
    const hash = hashToken(cookie);
    if (player.auth?.browserTokenHash || player.guestTokenHash !== hash) return null;
    const repo = this.requireDb();
    return repo.manager.transaction(async em => {
      const writable = em.getRepository(Player);
      const current = await this.loadLocked(writable, player.id);
      if (!current?.telegramId || current.auth?.browserTokenHash || current.guestTokenHash !== hash) return null;
      const token = this.rotateBrowserSession(current);
      await writable.save(current);
      return token;
    });
  }

  private updateTelegram(player: Player, tg: VerifiedTelegramInitData) {
    Object.assign(player.tg!, {
      username: tg.username,
      firstName: tg.firstName,
      lastName: tg.lastName,
      language: tg.languageCode,
      isPremium: tg.isPremium,
      updatedAt: new Date(),
    });
  }

  private requireBotToken(): string {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      throw new HttpException({ ok: false, error: 'TELEGRAM_AUTH_UNAVAILABLE' }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return botToken;
  }

  async noteSessionActivity(playerId: string, token: string | null, rawWindow: unknown, rawEvent: unknown, active: boolean) {
    if (!token) return;
    const windowId = sanitizeRunId(rawWindow) || 'legacy';
    const eventNo = typeof rawEvent === 'number' && Number.isSafeInteger(rawEvent) && rawEvent > 0 ? rawEvent : Date.now();
    await this.requireDb().manager.query(`
      WITH expired AS (
        DELETE FROM player_session_activity WHERE player_id = $1 AND (token_hash, window_id) <> ($2, $3)
          AND updated_at < statement_timestamp() - interval '5 minutes'
      )
      INSERT INTO player_session_activity (player_id, token_hash, window_id, event_no, active)
      SELECT player_id, $2, $3, $4, $5 FROM player_auth WHERE player_id = $1 AND $2 IN (token_hash, browser_token_hash)
      ON CONFLICT (player_id, token_hash, window_id) DO UPDATE
        SET event_no = EXCLUDED.event_no, active = EXCLUDED.active, updated_at = EXCLUDED.updated_at
        WHERE player_session_activity.event_no < EXCLUDED.event_no
    `, [playerId, hashToken(token), windowId, eventNo, active]);
  }

  async authTelegram(guestToken: string | null, initData: unknown, utm?: unknown, resumeOnly = false): Promise<TelegramAuthResult> {
    const verified = parseAndVerifyInitData(initData, this.requireBotToken());
    return this.completeTelegramAuth(guestToken, verified, utm, false, resumeOnly);
  }

  async authTelegramWidget(guestToken: string | null, body: unknown): Promise<TelegramAuthResult> {
    const verified = parseAndVerifyWidgetData(body, this.requireBotToken());
    return this.completeTelegramAuth(guestToken, verified, (body as Record<string, unknown>).utm, true);
  }

  /** Log out the credential actually presented. A stale browser cannot revoke a newer login. */
  async revokeSession(token: string, viaCookie = false): Promise<void> {
    const found = await this.findByToken(token, viaCookie);
    if (!found) return;
    const hash = hashToken(token);
    const repo = this.requireDb();
    await repo.manager.transaction(async em => {
      const writable = em.getRepository(Player);
      const current = await this.loadLocked(writable, found.id);
      if (!current?.auth) return;
      if (viaCookie && current.auth.browserTokenHash) {
        if (current.auth.browserTokenHash !== hash) return;
        this.rotateBrowserSession(current);
        current.auth.previousBrowserTokenHash = null;
      } else {
        if (current.guestTokenHash !== hash) return;
        this.rotateSession(current);
        current.previousTokenHash = null;
        current.previousTokenAt = null;
      }
      await writable.save(current);
    });
  }

  /**
   * Shared Mini App + widget path.
   * 1) Existing Telegram player: switch to that account, merge the browser/Mini App guest into it
   *    (coins summed, purchases union, best max), mark the guest merged.
   * 2) No Telegram player yet: bind telegram id to the current guest and keep its progress.
   *    Do not create an empty user when a guest session is present.
   */
  private async completeTelegramAuth(
    guestToken: string | null,
    verified: VerifiedTelegramInitData,
    utm?: unknown,
    viaCookie = false,
    resumeOnly = false,
  ): Promise<TelegramAuthResult> {
    const repo = this.requireDb();
    const { telegramId } = verified;
    const tokenHash = guestToken ? hashToken(guestToken) : null;
    const activeHash = (player: Player) => viaCookie ? player.auth?.browserTokenHash : player.guestTokenHash;
    const rotate = (player: Player) => viaCookie ? this.rotateBrowserSession(player) : this.rotateSession(player);
    // Only the launch parameter verified by Telegram can authorise a reward.
    const referrerId = registrationReferrer(verified.startParam);

    const execute = async (playerRepo: Repository<Player>) => {
      if (playerRepo.manager.queryRunner?.isTransactionActive) {
        await playerRepo.manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['telegram-auth:' + telegramId]);
      }
      const foundTg = await playerRepo.findOne({ where: { tg: { telegramId } } });
      const foundGuest = tokenHash ? await playerRepo.findOne({ where: viaCookie
        ? [{ auth: { tokenHash } }, { auth: { browserTokenHash: tokenHash } }]
        : { auth: { tokenHash } } }) : null;
      const mayAward = !foundTg && referrerId && (!foundGuest || foundGuest.registrationReferrer === referrerId);
      const mayMerge = foundTg && foundGuest && foundTg.id !== foundGuest.id && !foundGuest.telegramId && !foundGuest.mergedInto;
      if (this.social && (mayAward || mayMerge)) {
        await this.social.lock(playerRepo.manager);
      }
      const inviter = mayAward ? await playerRepo.findOne({ where: { id: referrerId }, loadEagerRelations: false }) : null;
      const locked = await this.lockByIds(
        playerRepo,
        [foundTg?.id, foundGuest?.id, inviter?.id, inviter?.mergedInto].filter(Boolean) as string[],
      );
      const existingByTg = (foundTg && locked.get(foundTg.id)) || foundTg || null;
      const candidate = foundGuest && locked.get(foundGuest.id);
      const guest = candidate && (candidate.guestTokenHash === tokenHash ||
        (viaCookie && candidate.auth?.browserTokenHash === tokenHash)) ? candidate : null;

      if (guest && guest.telegramId && String(guest.telegramId) !== String(telegramId)) {
        throw new HttpException({ ok: false, error: 'GUEST_ALREADY_LINKED' }, HttpStatus.CONFLICT);
      }

      if (existingByTg) {
        this.updateTelegram(existingByTg, verified);
        if (guest && guest.id === existingByTg.id && guestToken && activeHash(existingByTg) === tokenHash) {
          await playerRepo.save(existingByTg);
          return { token: guestToken, profile: this.publicOf(existingByTg), linked: false, merged: false, login: 'existing' as const, playerId: existingByTg.id, replacedSession: null };
        }
        if (resumeOnly && activeHash(existingByTg)) {
          const [activity] = await playerRepo.manager.query(`
            SELECT EXISTS (SELECT FROM player_session_activity
              WHERE player_id = $1 AND token_hash = $2 AND active
                AND updated_at > statement_timestamp() - interval '60 seconds') AS active
          `, [existingByTg.id, activeHash(existingByTg)]);
          if (activity.active) {
            throw new HttpException({ ok: false, error: 'DEVICE_REPLACED', profile: this.publicOf(existingByTg) }, HttpStatus.CONFLICT);
          }
        }
        if (guest && guest.id !== existingByTg.id && !guest.telegramId && !guest.mergedInto) {
          const mergedCoins = this.applyMerge(existingByTg, guest);
          await this.social?.mergeGuest(playerRepo.manager, guest.id, existingByTg.id);
          this.closeGuest(guest, existingByTg.id);
          const replacedSession = activeHash(existingByTg) || null;
          const nextToken = rotate(existingByTg);
          await playerRepo.save(guest);
          if (playerRepo.manager.connection?.options.type === 'postgres') {
            await finishTemporaryProfileMerge(playerRepo.manager, guest, existingByTg.id);
          }
          if (this.progressionActive()) {
            existingByTg.xpTotal = await mergedXpTotal(playerRepo.manager, existingByTg.id);
          }
          await playerRepo.save(existingByTg);
          return {
            token: nextToken,
            profile: this.publicOf(existingByTg),
            linked: false,
            merged: true,
            mergedCoins,
            login: 'merged' as const,
            playerId: existingByTg.id,
            replacedSession,
          };
        }
        const replacedSession = activeHash(existingByTg) || null;
        const nextToken = rotate(existingByTg);
        await playerRepo.save(existingByTg);
        return { token: nextToken, profile: this.publicOf(existingByTg), linked: false, merged: false, login: 'existing' as const, playerId: existingByTg.id, replacedSession };
      }

      if (guest) {
        if (guest.mergedInto) {
          throw new HttpException({ ok: false, error: 'UNAUTHORIZED' }, HttpStatus.UNAUTHORIZED);
        }
        guest.telegramId = telegramId;
        guest.telegramLinkedAt = new Date();
        guest.registrationUtm ??= registrationUtm(utm, verified.startParam);
        this.updateTelegram(guest, verified);
        const token = viaCookie ? rotate(guest) : guestToken!;
        if (viaCookie) {
          this.rotateSession(guest);
          guest.previousTokenHash = null;
          guest.previousTokenAt = null;
        }
        await playerRepo.save(guest);
        if (inviter) await creditReferral(playerRepo.manager, inviter.id, guest.id);
        return { token, profile: this.publicOf(guest), linked: true, merged: false, login: 'linked' as const, playerId: guest.id, replacedSession: null };
      }

      const token = newGuestToken();
      const created = Player.make({ guestTokenHash: hashToken(token), telegramId });
      const browserToken = viaCookie ? rotate(created) : token;
      created.registrationUtm = registrationUtm(utm, verified.startParam);
      this.updateTelegram(created, verified);
      await playerRepo.save(created);
      if (inviter && !foundGuest) await creditReferral(playerRepo.manager, inviter.id, created.id);
      return { token: browserToken, profile: this.publicOf(created), linked: true, merged: false, login: 'created' as const, playerId: created.id, replacedSession: null };
    };

    const run = async () => {
      if (repo.manager && typeof repo.manager.transaction === 'function') {
        return repo.manager.transaction(async (em) => execute(em.getRepository(Player)));
      }
      return execute(repo);
    };
    const result = await run();
    if (result.replacedSession) {
      /* Visible in the logs: which account's older tokens were just invalidated (ids shortened, no tokens). */
      console.log(`tg login: account ${String(result.playerId).slice(0, 8)} took over by a new session${result.merged ? ' (guest merged)' : ''}; prior session replaced`);
      const sessionId = hashToken(result.token);
      kickAccount(result.playerId, sessionId, result.replacedSession);
      publishAccountKick(result.playerId, sessionId, result.replacedSession);
    }
    const { playerId: _id, replacedSession: _old, ...rest } = result;
    return rest;
  }

  async noteGeo(playerId: string, ip: string) {
    if (!playerId || !this.geos) return;
    try {
      const country = countryOfIp(ip);
      const lang = country ? originLanguage(country) : null;
      /* A private address must not wipe a country learned from a public one. */
      if (typeof this.geos.query === 'function') {
        await this.geos.query(
          `INSERT INTO "player_geo" ("player_id", "last_ip", "country", "origin_language", "first_seen")
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT ("player_id") DO UPDATE SET
             "last_ip" = COALESCE(NULLIF($2, ''), "player_geo"."last_ip"),
             "country" = COALESCE($3, "player_geo"."country"),
             "origin_language" = COALESCE($4, "player_geo"."origin_language")`,
          [playerId, ip || '', country, lang],
        );
        return;
      }
      const now = new Date();
      const existing = await this.geos.findOne({ where: { playerId } });
      const row = existing || this.geos.create({ playerId, firstSeen: now });
      if (ip) row.lastIp = ip;
      if (country) {
        row.country = country;
        row.originLanguage = lang;
      }
      if (!row.firstSeen) row.firstSeen = now;
      await this.geos.save(row);
    } catch (err) {
      console.error('geo write failed');
    }
  }

  /** null = unknown token (offline guest); { replaced: true } = a token that a newer login has rotated out. */
  async identityForToken(token: string | null, viaCookie = false): Promise<{ id: string; name: string; sessionId: string; heroStars: HeroStars; heroSkins: SelectedHeroSkins } | { replaced: true } | null> {
    if (!token || !this.players) return null;
    try {
      const p = await this.requireByToken(token, { viaCookie });
      let first: string | null = null;
      let user: string | null = null;
      if (p.tg) { first = p.tg.firstName; user = p.tg.username; }
      return { id: p.id, name: displayName(first, user, p.id), sessionId: hashToken(token),
        heroStars: heroStars(p.heroUpgrades), heroSkins: selectedHeroSkins(p.heroSkins, p.purchases) };
    } catch (err) {
      if (err instanceof HttpException) {
        if (err.getStatus() === HttpStatus.CONFLICT) return { replaced: true };
        if (err.getStatus() === HttpStatus.UNAUTHORIZED) return null;
      }
      console.error('identity lookup failed');
      return null;
    }
  }

  async beginRun(p: Player, rawRunId: unknown, rawMap: unknown, rawHero: unknown, resetAt?: unknown, rawClickId?: unknown) {
    const startedAt = new Date();
    this.requireCurrentProgress(p, resetAt);
    const runId = sanitizeRunId(rawRunId);
    if (!runId || !this.starts) return;
    const map = typeof rawMap === 'string' && (MAP_IDS as readonly string[]).indexOf(rawMap) >= 0 ? rawMap : 'city';
    const hero = Math.max(0, Math.min(5, Math.floor(Number(rawHero) || 0)));
    await this.starts.createQueryBuilder().insert().values({
      playerId: p.id, runId, map, hero, startedAt, umberstatsClickId: umberstatsClickId(rawClickId),
    }).orIgnore().execute();
  }

  private async loadRules(): Promise<PlausRule[]> {
    const now = Date.now();
    if (this.ruleCache && now - this.ruleCache.at < 60_000) return this.ruleCache.rows;
    return this.ruleLoad ??= this.readRules(now).finally(() => { this.ruleLoad = null; });
  }

  private async readRules(now: number): Promise<PlausRule[]> {
    if (!this.rules) {
      if (!this.fallbackLogged) { this.fallbackLogged = true; console.error('rules_plausibility missing, conservative fallback'); }
      return plausBuckets();
    }
    try {
      const found = await this.rules.find();
      const rows: PlausRule[] = (found || []).map((r) => ({
        map: r.map,
        tSeconds: Number(r.tSeconds),
        maxCoins: Number(r.maxCoins),
        maxHeightM: Number(r.maxHeightM),
        maxTreasures: Number(r.maxTreasures),
        margin: Number(r.margin) || 1.2,
      })).filter((r) => r.map && r.tSeconds > 0);
      if (!rows.length) {
        if (!this.fallbackLogged) { this.fallbackLogged = true; console.error('rules_plausibility empty, conservative fallback'); }
        const fb = plausBuckets();
        this.ruleCache = { at: now, rows: fb };
        return fb;
      }
      this.ruleCache = { at: now, rows };
      return rows;
    } catch (err) {
      console.error('rules_plausibility read failed, conservative fallback');
      return plausBuckets();
    }
  }

  /**
   * Return server elapsed seconds for a payable run, or null for a rejected finish. Missing runId or server start is a reject,
   * same as a claim over the ceiling. The suspicious row is written on `susRepo`,
   * which is the finish transaction when one is open.
   */
  private async checkRunPlausibility(
    susRepo: Repository<SuspiciousRun> | undefined,
    startRepo: Repository<RunStart> | undefined,
    playerId: string, runId: string, map: string,
    height: number, coins: number, bonusCoins: number, rawHero: unknown, rawVer: unknown, finishedAt: Date, rules: PlausRule[],
    resetAt: Date | null,
  ): Promise<{ duration: number; startHeightM: number; startedAtMs: number; clickId?: string | null } | null> {
    const treasures = Math.ceil(Math.max(0, bonusCoins) / 25);
    const hero = Math.max(0, Math.min(5, Math.floor(Number(rawHero) || 0)));
    const ver = String(rawVer || '').slice(0, 16);
    const reject = async (
      reason: string, duration: number,
      rule?: { maxCoins: number; maxHeightM: number; maxTreasures: number },
    ) => {
      if (susRepo) {
        try {
          await susRepo.save(susRepo.create({
            id: randomUUID(),
            playerId,
            runId: (runId || '').slice(0, 64),
            map,
            hero,
            durationS: Math.max(0, Math.round(duration)),
            claimedCoins: coins,
            claimedHeight: height,
            claimedTreasures: treasures,
            maxCoins: rule ? rule.maxCoins : 0,
            maxHeight: rule ? rule.maxHeightM : 0,
            maxTreasures: rule ? rule.maxTreasures : 0,
            reason: reason.slice(0, 64),
            clientVersion: ver,
            createdAt: new Date(),
          }));
        } catch (err) {
          console.error('suspicious_runs write failed');
        }
      }
      return null;
    };

    if (!runId) return reject('NO_RUN_ID', 0);
    let start: RunStart | null;
    try {
      if (!startRepo) return reject('NO_RUN_START', 0);
      start = await startRepo.findOne({ where: { playerId, runId } });
    } catch (err) {
      console.error('run start read failed');
      return reject('NO_RUN_START', 0);
    }
    if (!start?.startedAt) return reject('NO_RUN_START', 0);
    if (resetAt && new Date(start.startedAt) < resetAt) return null;
    const startedAtMs = new Date(start.startedAt).getTime();
    const duration = Math.max(0, (finishedAt.getTime() - startedAtMs) / 1000);
    if (start.startingBonusState === 'cancelled') return reject('STARTING_BONUSES_CANCELLED', duration);
    const startHeightM = start.startHeightM || 0;
    if (startHeightM && (map !== start.map || height < startHeightM)) {
      return reject('INVALID_BOOSTED_RUN', duration);
    }
    const rule = bucketFor(rules, map, duration) || bucketFor(plausBuckets(), map, duration);
    if (!rule) return reject('NO_RUN_START', duration);
    const reasons: string[] = [];
    if (height - startHeightM > rule.maxHeightM) reasons.push('height');
    if (coins > rule.maxCoins) reasons.push('coins');
    if (treasures > rule.maxTreasures || bonusCoins > rule.maxTreasures * 25) reasons.push('treasures');
    if (!reasons.length) return { duration, startHeightM, startedAtMs, clickId: start.umberstatsClickId };
    return reject(reasons.join(','), duration, { ...rule, maxHeightM: rule.maxHeightM + startHeightM });
  }
}
