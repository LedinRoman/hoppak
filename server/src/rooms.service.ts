import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { randomBytes, randomInt } from 'crypto';
import type { WebSocket } from 'ws';
import {
  STALE_MS, HERO_COUNT, MAPS, MAX_PLAYERS, NET_LW, Phase, PlayerInfo, RECONNECT_GRACE_MS, ROOM_IDLE_MS, SNAP_HZ, START_DELAY_MS, BREAK_RESTORE_MS, ROBOT_OVERLOAD_RESTORE_MS,
  ACTIVE_WORLD_GEN, MOB_RESTORE_MS, PEER_GUARD_T, PICKUP_RESTORE_MS, POSE_LIMITS, COIN_BOOST_WORLD_GEN, PULL_FIELD_WORLD_GEN,
  MAP_DIFFICULTY_GEN, RESPAWN_WORLD_GEN, SHARED_DIFFICULTY_GEN, STANDARD_SPRINGS_GEN, TUNED_PULL_WORLD_GEN,
  LONG_HOOK_POSE_LIMITS, PEER_ROBOT_BOOST_T, PEER_ROBOT_BOOST_X, PEER_ROBOT_BOOST_Y, PEER_ROBOT_CHARGE_T, PEER_SHADOW_T,
  OCEAN_ONLY_WORLD_GEN, PRE_OCEAN_WORLD_GEN, PRE_ROBOT_BOOST_WORLD_GEN, PRE_STARS_WORLD_GEN, PRE_VOLCANO_WORLD_GEN, WORLD_GEN, WORLD_TICK_MS,
  isStageMotionGen, supportsHeroStars, worldTickMs,
} from './protocol';
import { setAccountKick } from './session-kick';
import { RANKED_CUT_MS, RANKED_DURATION_MS, RANKED_SEATS, RANKED_START_DELAY_MS, RANKED_TIERS, type RankedFinishEntry } from './ranked-rules';
import type { RankedBot, RankedBotResult } from './ranked-bots';
import { DUEL_SEATS, duelWinner, type DuelDailyReward, type DuelFinish } from './duel-rules';
import { DuelReplayRecorder, type DuelReplay } from './duel-replay';
import { HERO_IDS, type HeroStars } from './profile/hero-upgrades';
import type { SelectedHeroSkins } from './profile/hero-skins';

export type RankedEntrant = { ws: WebSocket & { sess: Sess }; id: string; session: string; name: string; kind: number; heroStars?: HeroStars; heroSkins?: SelectedHeroSkins };
type RankingRow = { pid: number; name: string; kind: number; m: number; place: number; points?: number; eliminatedAt?: number };
type PlatformKind = 'break' | 'lava' | 'bubble' | 'overload';
type RankedWorldEvent = { e: 'mob'; id: string; pid: number; fxAt?: number } | { e: 'coin' | 'item'; i: number; seq: number; pid: number };
type BotSimulator = {
  step(states: (number[] | null)[], dead: boolean[]): { pid: number; alive: boolean; why: string; state: number[]; fx?: number[] }[];
  applyPlatformEvent(id: number, event: 'brk' | 'rst', kind: PlatformKind): void;
  takePlatformBreaks(): { id: number; kind: PlatformKind }[];
  applyMobEvent(id: string): void;
  applyPickupEvent(kind: 'coin' | 'item', index: number, seq?: number): void;
  applyWorldObject(event: RankedWorldEvent, restore: boolean): void;
  takeWorldEvents(): RankedWorldEvent[];
};
type CompetitiveRound = { id: string; tier: number; timer?: NodeJS.Timeout; sim?: BotSimulator; simulated: number };

export interface Player {
  pid: number;
  slot: number;
  name: string;
  kind: number;
  heroStars?: HeroStars;
  heroSkins?: SelectedHeroSkins;
  ready: boolean;
  token: string;
  ws: WebSocket | null;
  offSince: number; // 0 = connected
  /** latest relayed state: [x, y, vx, vy, face, alive, maxH, poseFlags] */
  st: number[] | null;
  fx?: number[];
  stDirty: boolean;
  lastStAt: number;
  dead: boolean;
  eliminatedAt?: number;
  m: number; // metres reached (reported)
  suspicious: number;
  /** Host client simulates this seat. No socket. */
  bot: boolean;
  botTier?: number;
  rankedBotId?: number;
  rankedFinish?: Pick<RankedFinishEntry, 'map' | 'cause' | 'durationMs'>;
  /** Profile id when the socket presented a bearer. Two seats of one account are not allowed. */
  accountId?: string;
  /** Hash of the bearer this socket logged in with. A newer login does not close itself. */
  sessionId?: string;
}

export interface Room {
  code: string;
  instance: string;
  host: number;
  phase: Phase;
  map: string;
  lw: number;
  round: number;
  seed: number;
  startAt: number;
  players: Player[];
  nextPid: number;
  touched: number;
  snapTimer: NodeJS.Timeout | null;
  /** seq -> restore timer. Server is the source of truth for a shared red platform. */
  broken: Map<number, NodeJS.Timeout | null>;
  depleted?: Map<string, { event: RankedWorldEvent; readyAt: number }>;
  /** Empty string is a client that sent no generation (0.59). Equal values may share a room. */
  gen: string;
  ranked?: CompetitiveRound & {
    cutAt: number; endsAt: number; dead: number[];
    results?: { round: number; ranking: RankingRow[]; ranked: true };
    settle: (entries: RankedFinishEntry[], complete?: boolean, bots?: RankedBotResult[]) => Promise<Record<string, number>>;
  };
  duel?: CompetitiveRound & {
    results?: { round: number; ranking: RankingRow[]; duel: true };
    rewards?: DuelDailyReward[];
    recording?: DuelReplayRecorder;
    settle: (entries: DuelFinish[], finishedAt: number, replay?: DuelReplay) => Promise<DuelDailyReward[]>;
  };
}

export class RoomError extends Error {
  constructor(public code: string, msg: string) { super(msg); }
}

/** Per-socket session data, stored on the ws object. */
export interface Sess {
  room?: Room; player?: Player; win: number; winN: number;
  accountId?: string; sessionId?: string;
  clientVersion?: string; platform?: string;
  profileCookie?: string;
}

export const stats = { msgsIn: 0, msgsOut: 0, bytesOut: 0, snaps: 0 };

@Injectable()
export class RoomsService implements OnModuleDestroy {
  private readonly log = new Logger('Rooms');
  readonly rooms = new Map<string, Room>();
  private readonly byToken = new Map<string, { room: Room; player: Player }>();
  private sweeper = setInterval(() => this.sweep(), 2000);

  constructor() {
    setAccountKick((id, keepSession, replacedSession) => this.kickAccount(id, keepSession, replacedSession));
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
    for (const r of this.rooms.values()) this.stopTimers(r);
  }

  /* ---------- helpers ---------- */
  static cleanName(s: unknown, kind: number) {
    const t = String(s ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 10);
    return t || 'ИГРОК' + (kind + 1);
  }
  static cleanGen(g: unknown) {
    if (g == null || g === '') return '';
    const s = String(g).trim().slice(0, 16);
    return /^[0-9A-Za-z._-]+$/.test(s) ? s : '';
  }
  static cleanKind(k: unknown) {
    const n = Number(k);
    return Number.isInteger(n) && n >= 0 && n < HERO_COUNT ? n : 0;
  }
  private stars(p: Player) {
    return p.heroStars?.[HERO_IDS[p.kind]] ?? 0;
  }
  info(p: Player, showBot = true): PlayerInfo {
    return { pid: p.pid, slot: p.slot, name: p.name, kind: p.kind, ready: p.ready, on: p.bot || !p.offSince,
      stars: this.stars(p) || undefined, skin: p.heroSkins?.[HERO_IDS[p.kind]],
      bot: (showBot && p.bot) || undefined, botTier: showBot ? p.botTier : undefined };
  }
  roomView(r: Room, p: Player) {
    return {
      code: r.code, instance: r.instance, you: p.pid, token: p.token, host: r.host, phase: r.phase, map: r.map, lw: r.lw, round: r.round,
      players: r.players.map(q => this.info(q, !r.duel)),
      ranked: r.ranked ? true : undefined,
      duel: r.duel ? true : undefined,
    };
  }
  send(ws: WebSocket | null, event: string, data: unknown) {
    if (!ws || ws.readyState !== 1) return;
    const s = JSON.stringify({ event, data });
    stats.msgsOut++; stats.bytesOut += s.length;
    ws.send(s);
  }
  broadcast(r: Room, event: string, data: unknown, exceptPid = -1) {
    if (event === 'ev') r.duel?.recording?.event(data, Date.now());
    for (const p of r.players) if (p.pid !== exceptPid) this.send(p.ws, event, data);
  }
  sendDuelResults(r: Room, player: Player) {
    const results = r.duel?.results;
    if (!results) return;
    const dailyRewards = results.ranking[0]?.pid === player.pid ? r.duel?.rewards : undefined;
    this.send(player.ws, 'results', { ...results, dailyRewards });
  }
  /** Each player gets the room view with its own `you`/`token`. */
  pushRoom(r: Room) {
    for (const p of r.players) this.send(p.ws, 'room', this.roomView(r, p));
  }

  private newCode() {
    for (let i = 0; i < 200; i++) {
      const c = String(randomInt(1000, 10000));
      if (!this.rooms.has(c)) return c;
    }
    throw new RoomError('BUSY', 'no free room codes');
  }
  private freeSlot(r: Room) {
    for (let s = 0; s < MAX_PLAYERS; s++) if (!r.players.some((p) => p.slot === s)) return s;
    return -1;
  }
  private placeName(name: unknown, kind: number, trusted: boolean) {
    if (!trusted) return RoomsService.cleanName(name, kind);
    const t = String(name ?? '').trim().slice(0, 16);
    return t || 'HOPP';
  }
  kickAccount(accountId: string, keepSession?: string, replacedSession?: string) {
    if (!accountId) return;
    for (const r of [...this.rooms.values()]) {
      for (const p of [...r.players]) {
        if (p.accountId !== accountId) continue;
        if (replacedSession && p.sessionId !== replacedSession) continue;
        if (keepSession && p.sessionId === keepSession) continue;
        this.log.log(`room ${r.code}: account ${accountId.slice(0, 8)} replaced by a new login (session ${String(keepSession || '').slice(0, 6)}), ${p.name} dropped`);
        this.dropReplaced(r, p);
      }
    }
  }
  private dropReplaced(r: Room, p: Player) {
    this.send(p.ws, 'replaced', {});
    try { if (p.ws) p.ws.close(4001, 'replaced'); } catch { /* ignore */ }
    const sock = p.ws as WebSocket & { sess?: Sess };
    if (sock && sock.sess) { sock.sess.room = undefined; sock.sess.player = undefined; }
    this.remove(r, p);
  }
  private addPlayer(r: Room, ws: WebSocket | null, name: unknown, kind: unknown, accountId?: string): Player {
    const k = RoomsService.cleanKind(kind);
    if (accountId) {
      for (const q of [...r.players]) if (q.accountId === accountId) this.dropReplaced(r, q);
      if (!this.rooms.has(r.code)) this.rooms.set(r.code, r);
    }
    const p: Player = {
      pid: r.nextPid++, slot: this.freeSlot(r), name: this.placeName(name, k, !!accountId), kind: k, ready: false,
      accountId: accountId || undefined,
      token: randomBytes(12).toString('base64url'), ws, offSince: 0, st: null, stDirty: false, lastStAt: 0,
      dead: false, m: 0, suspicious: 0, bot: false,
    };
    r.players.push(p);
    if (!r.players.some((q) => q.pid === r.host)) r.host = p.pid;
    this.byToken.set(p.token, { room: r, player: p });
    r.touched = Date.now();
    return p;
  }

  /* ---------- lobby ---------- */
  create(ws: WebSocket, name: unknown, kind: unknown, gen?: unknown, accountId?: string) {
    const generation = RoomsService.cleanGen(gen);
    if (isStageMotionGen(generation) && !isStageMotionGen(ACTIVE_WORLD_GEN)) throw new RoomError('GEN', 'Обнови страницу');
    const code = this.newCode();
    const r: Room = {
      code, instance: randomBytes(8).toString('hex'), host: 0, phase: 'lobby', map: 'city', lw: NET_LW, round: 0, seed: 0, startAt: 0, players: [], nextPid: 0,
      touched: Date.now(), snapTimer: null, broken: new Map(), gen: generation,
    };
    this.rooms.set(code, r);
    const p = this.addPlayer(r, ws, name, kind, accountId);
    r.host = p.pid;
    this.log.log(`room ${code} created by ${p.name}`);
    return { room: r, player: p };
  }
  join(ws: WebSocket, code: unknown, name: unknown, kind: unknown, gen?: unknown, accountId?: string, instance?: unknown, sessionId?: string) {
    const r = this.rooms.get(String(code ?? '').trim());
    if (!r || r.ranked || r.duel || (instance != null && instance !== r.instance)) throw new RoomError('NOT_FOUND', 'Комната не найдена');
    if (RoomsService.cleanGen(gen) !== (r.gen || '')) throw new RoomError('GEN', 'Обнови страницу');
    if (r.phase === 'play') throw new RoomError('IN_GAME', 'Забег уже идёт');
    const existing = r.players.find(player => player.ws === ws || (
      !player.ws && !player.bot && !!accountId && player.accountId === accountId && player.sessionId === sessionId
    ));
    if (existing) {
      if (!existing.ws) existing.ready = false;
      existing.ws = ws;
      existing.offSince = 0;
      r.touched = Date.now();
      return { room: r, player: existing };
    }
    if (r.players.length >= MAX_PLAYERS) throw new RoomError('FULL', 'Комната заполнена');
    const p = this.addPlayer(r, ws, name, kind, accountId);
    this.log.log(`room ${r.code}: ${p.name} joined (${r.players.length}/${MAX_PLAYERS})`);
    return { room: r, player: p };
  }
  resume(ws: WebSocket, token: unknown) {
    const hit = this.byToken.get(String(token ?? ''));
    if (!hit || !this.rooms.has(hit.room.code)) throw new RoomError('NO_SESSION', 'Сессия истекла');
    const { room, player } = hit;
    if (player.ws && player.ws !== ws) try { player.ws.close(4001, 'replaced'); } catch { /* ignore */ }
    player.ws = ws; player.offSince = 0;
    room.touched = Date.now();
    this.log.log(`room ${room.code}: ${player.name} resumed`);
    return hit;
  }
  addBot(r: Room, p: Player) {
    if (p.pid !== r.host) throw new RoomError('NOT_HOST', 'Только хост');
    if (r.phase !== 'lobby') throw new RoomError('IN_GAME', 'Забег уже идёт');
    if (r.players.length >= MAX_PLAYERS) throw new RoomError('FULL', 'Комната заполнена');
    const used = new Set(r.players.map((q) => q.kind));
    let kind = 0;
    for (let k = 0; k < HERO_COUNT; k++) if (!used.has(k)) { kind = k; break; }
    /* Bots are numbered «БОТ 1..3» (lowest free number) so lobby, game and the evening score can tell them apart. */
    const usedNo = new Set(r.players.filter((q) => q.bot).map((q) => Number(String(q.name).replace(/\D+/g, '')) || 0));
    let no = 1;
    while (usedNo.has(no)) no++;
    const bot = this.addPlayer(r, null, 'БОТ ' + no, kind);
    bot.bot = true;
    bot.botTier = 0;
    bot.ready = true;
    bot.ws = null;
    this.log.log(`room ${r.code}: bot ${bot.name} added`);
    return bot;
  }
  setBotTier(r: Room, host: Player, pid: unknown, tier: unknown) {
    if (host.pid !== r.host) throw new RoomError('NOT_HOST', 'Только хост');
    if (r.phase !== 'lobby' || r.ranked || r.duel) throw new RoomError('IN_GAME', 'Забег уже идёт');
    const bot = r.players.find(player => player.pid === pid && player.bot);
    if (!bot || typeof tier !== 'number' || !Number.isInteger(tier) || tier < 0 || tier >= RANKED_TIERS.length) {
      throw new RoomError('BAD_PID', 'Не удалось изменить сложность бота');
    }
    bot.botTier = tier;
  }
  kick(r: Room, by: Player, pid: unknown) {
    if (by.pid !== r.host) throw new RoomError('NOT_HOST', 'Только хост');
    if (r.phase !== 'lobby') throw new RoomError('IN_GAME', 'Сначала дождись конца забега');
    const id = Math.floor(Number(pid));
    const t = r.players.find((q) => q.pid === id);
    if (!t || t.pid === r.host) throw new RoomError('BAD_PID', 'Некого выгнать');
    if (!t.bot && t.ws) {
      const sock = t.ws as WebSocket & { sess?: Sess };
      this.send(t.ws, 'kicked', { code: r.code, msg: 'Тебя выгнали из комнаты' });
      if (sock.sess) { sock.sess.room = undefined; sock.sess.player = undefined; }
      t.ws = null;
    }
    this.byToken.delete(t.token);
    this.remove(r, t);
  }
  setReady(r: Room, p: Player, ready: unknown) {
    if (r.phase !== 'lobby') return;
    p.ready = !!ready;
  }
  setHero(r: Room, p: Player, kind: unknown) {
    if (r.phase !== 'lobby') return;
    p.kind = RoomsService.cleanKind(kind);
  }
  setMap(r: Room, p: Player, map: unknown) {
    if (p.pid !== r.host || r.phase !== 'lobby') throw new RoomError('NOT_HOST', 'Только хост');
    if (!MAPS.includes(String(map))) throw new RoomError('BAD_MAP', 'Нет такой карты');
    r.map = String(map);
  }
  start(r: Room, p: Player) {
    if (r.ranked || r.duel) throw new RoomError('IN_GAME', r.ranked ? 'Рейтинговый матч уже запущен' : 'Дуэль уже запущена');
    if (p.pid !== r.host) throw new RoomError('NOT_HOST', 'Только хост');
    if (r.phase === 'play') throw new RoomError('IN_GAME', 'Забег уже идёт');
    if (!r.players.some((q) => q.pid !== p.pid && (q.bot || !q.offSince))) {
      throw new RoomError('NEED_PLAYERS', 'Нужно двое участников');
    }
    const others = r.players.filter((q) => q.pid !== r.host && !q.offSince && !q.bot);
    if (others.some((q) => !q.ready)) throw new RoomError('NOT_READY', 'Не все готовы');
    this.begin(r);
  }

  startRanked(entrants: RankedEntrant[], gen: string, id: string, tier: number, map: string, bots: RankedBot[], settle: NonNullable<Room['ranked']>['settle']) {
    if (entrants.length + bots.length !== RANKED_SEATS) throw new Error('Expected four ranked seats');
    this.startCompetition(entrants, gen, map, bots, { ranked: { id, tier, cutAt: 0, endsAt: 0, dead: [], simulated: 0, settle } });
  }

  startDuel(entrants: RankedEntrant[], gen: string, id: string, map: string, bot: (RankedBot & { tier: number }) | undefined,
    settle: NonNullable<Room['duel']>['settle']) {
    if (entrants.length + Number(!!bot) !== DUEL_SEATS || !entrants.length) throw new Error('Expected two duel seats');
    this.startCompetition(entrants, gen, map, bot ? [bot] : [], { duel: { id, tier: bot?.tier ?? 0, simulated: 0, settle } });
  }

  private startCompetition(entrants: RankedEntrant[], gen: string, map: string, bots: RankedBot[], competition: Pick<Room, 'ranked' | 'duel'>) {
    const code = this.newCode();
    const r: Room = {
      code, instance: randomBytes(8).toString('hex'), host: 0, phase: 'lobby', map,
      lw: NET_LW, round: 0, seed: 0, startAt: 0, players: [], nextPid: 0, touched: Date.now(), snapTimer: null,
      broken: new Map(), gen, ...competition,
    };
    this.rooms.set(code, r);
    try {
      const seats = [...entrants, ...bots];
      for (let i = seats.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [seats[i], seats[j]] = [seats[j], seats[i]];
      }
      for (const entry of seats) {
        if ('ws' in entry) {
          const p = this.addPlayer(r, entry.ws, entry.name, entry.kind, entry.id);
          p.sessionId = entry.session;
          p.heroStars = entry.heroStars;
          p.heroSkins = entry.heroSkins;
          entry.ws.sess.room = r;
          entry.ws.sess.player = p;
        } else {
          const p = this.addPlayer(r, null, entry.name, entry.kind);
          p.bot = true;
          p.rankedBotId = entry.id;
          p.botTier = r.duel?.tier;
        }
      }
      this.begin(r);
    } catch (error) {
      for (const entry of entrants) {
        if (entry.ws.sess.room === r) { entry.ws.sess.room = undefined; entry.ws.sess.player = undefined; }
      }
      this.destroy(r);
      throw error;
    }
  }

  private begin(r: Room) {
    r.phase = 'play';
    r.round++;
    r.seed = randomInt(1, 0x7fffffff);
    if (isStageMotionGen(r.gen) || [WORLD_GEN, OCEAN_ONLY_WORLD_GEN, PRE_OCEAN_WORLD_GEN, PRE_ROBOT_BOOST_WORLD_GEN, PRE_VOLCANO_WORLD_GEN, PRE_STARS_WORLD_GEN,
      STANDARD_SPRINGS_GEN, MAP_DIFFICULTY_GEN, SHARED_DIFFICULTY_GEN, TUNED_PULL_WORLD_GEN,
      COIN_BOOST_WORLD_GEN, PULL_FIELD_WORLD_GEN, RESPAWN_WORLD_GEN].includes(r.gen)) {
      r.depleted = new Map();
    }
    for (const q of r.players) { q.dead = !!q.offSince; q.eliminatedAt = undefined; q.m = 0; q.st = null; q.fx = undefined; q.stDirty = false; q.suspicious = 0; }
    const competition = r.ranked ?? r.duel;
    if (competition && r.players.some(p => p.bot)) {
      const { rankedBots } = require('./ranked-sim');
      competition.sim = rankedBots(r.seed, r.map, r.lw, competition.tier, r.players, r.gen);
    }
    r.touched = Date.now();
    r.startAt = r.touched + (competition ? RANKED_START_DELAY_MS : START_DELAY_MS);
    if (r.ranked) {
      r.ranked.cutAt = r.startAt + 2 * RANKED_CUT_MS;
      r.ranked.endsAt = r.startAt + RANKED_DURATION_MS;
      this.pushRoom(r);
      r.ranked.timer = setInterval(() => this.stepRanked(r), worldTickMs(r.gen));
    } else if (r.duel) {
      r.duel.recording = new DuelReplayRecorder({ seed: r.seed, map: r.map, g: r.gen, lw: r.lw }, r.startAt,
        r.players.map(player => this.info(player, false)));
      this.pushRoom(r);
      r.duel.timer = setInterval(() => this.stepDuel(r), worldTickMs(r.gen));
    }
    this.broadcast(r, 'start', this.startView(r));
    if (r.snapTimer) clearInterval(r.snapTimer);
    r.snapTimer = setInterval(() => this.snap(r), Math.round(1000 / SNAP_HZ));
    this.log.log(`room ${r.code}: round ${r.round} started, seed ${r.seed}, map ${r.map}, ${r.players.length} players`);
  }
  startView(r: Room) {
    const ranked = r.ranked && { id: r.ranked.id, tier: r.ranked.tier, endsAt: r.ranked.endsAt, nextCutAt: this.nextRankedCut(r, r.ranked) };
    const depleted = r.depleted && [...r.depleted.values()].map(({ event }) => event);
    return { round: r.round, seed: r.seed, map: r.map, lw: r.lw, at: r.startAt, g: r.gen,
      players: r.players.map(q => this.info(q, !r.duel)), ranked,
      duel: r.duel ? true : undefined, depleted };
  }

  private nextRankedCut(r: Room, ranked: NonNullable<Room['ranked']>) {
    const next = r.startAt + (ranked.dead.length + 2) * RANKED_CUT_MS;
    return Math.min(ranked.endsAt, Math.max(ranked.cutAt, next));
  }

  /* ---------- in-run relay ---------- */
  /** Light validation: finite numbers, sane ranges, monotone height. Cheating is future work (see README). */
  state(r: Room, p: Player, d: any) {
    let who = p;
    if (d && d.b != null) {
      if (r.ranked || r.duel) return;
      const id = Math.floor(Number(d.b));
      const bot = r.players.find((q) => q.pid === id && q.bot);
      if (p.pid !== r.host || !bot) return;
      who = bot;
    }
    if (r.phase !== 'play' || who.dead || !d) return;
    const num = (v: unknown, lo: number, hi: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : NaN;
    };
    const x = num(d.x, -40, r.lw + 40), y = num(d.y, -1e7, 1e4);
    if (Number.isNaN(x) || Number.isNaN(y)) return;
    const vx = num(d.vx, -20, 20) || 0, vy = num(d.vy, -20, 20) || 0;
    const f = Number(d.f) < 0 ? -1 : 1, a = d.a === 0 || d.a === false ? 0 : 1;
    let m = num(d.m, 0, 1e7) || 0;
    const now = Date.now();
    if (r.ranked || r.duel) {
      if (now < r.startAt || (r.ranked && now >= r.ranked.endsAt)) return;
      const maxRise = 500 + 1000 * Math.max(0, (now - r.startAt) / 1000);
      const localRise = 450 + 1000 * Math.max(0.02, (now - who.lastStAt) / 1000);
      if (-y > maxRise || (who.st && who.st[1] - y > localRise)) return;
      m = Math.max(who.m * 8, who.st?.[6] || 0, -y - 16);
    }
    if (who.st && who.lastStAt) {
      const dt = Math.max(0.02, (now - who.lastStAt) / 1000);
      // fastest legit climb (rocket) ~ 410 px/s; teleport ~ 300 px one-off. Flag, don't reject.
      if (who.st[1] - y > 900 * dt + 400) who.suspicious++;
    }
    if (m < who.m) m = who.m; // height can't go down
    who.m = Math.max(who.m, Math.floor(m / 8));
    who.st = [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(vx * 100) / 100, Math.round(vy * 100) / 100, f, a, Math.round(m), (Number(d.ps) | 0) & 0xffff];
    const modernAbilities = supportsHeroStars(r.gen);
    const stars = modernAbilities ? this.stars(who) : 0;
    who.fx = r.depleted && a && Array.isArray(d.fx)
      ? d.fx.slice(0, POSE_LIMITS.length).map((value: unknown, i: number) => {
        let limit = POSE_LIMITS[i] as number;
        if (i === PEER_GUARD_T) limit = Math.round(limit * WORLD_TICK_MS / worldTickMs(r.gen));
        if (who.kind === 1 && stars >= 2) limit = LONG_HOOK_POSE_LIMITS[i] ?? limit;
        if (i === PEER_SHADOW_T && (who.kind !== 2 || stars < 3)) return 0;
        if (i >= PEER_ROBOT_BOOST_T && i <= PEER_ROBOT_CHARGE_T && (who.kind !== 3 || stars < 3)) return 0;
        const signed = i === 11 || i === 12 || i === 15 || i === PEER_ROBOT_BOOST_X || i === PEER_ROBOT_BOOST_Y;
        return Math.round(num(value, signed ? -limit : 0, limit) || 0);
      }) : undefined;
    who.stDirty = true;
    who.lastStAt = now;
    if (!a) {
      if (r.ranked) this.rankedDeath(r, who, 'fall');
      else if (r.duel) this.duelDeath(r, who, 'fall', now);
    }
  }
  /** Host packs every bot into one message so the flood guard stays comfortable. */
  botsState(r: Room, p: Player, d: any) {
    if (p.pid !== r.host || !d || !Array.isArray(d.s)) return;
    for (const row of d.s.slice(0, MAX_PLAYERS)) this.state(r, p, row);
  }
  event(r: Room, p: Player, d: any) {
    if (r.phase !== 'play' || (r.duel && p.dead) || !d || typeof d.e !== 'string') return;
    if (r.ranked || r.duel || r.depleted) {
      const now = Date.now();
      if (now < r.startAt || (r.ranked && now >= r.ranked.endsAt)) return;
    }
    const e = d.e;
    if (e === 'dead') {
      if (r.ranked) {
        if (d.b == null) this.rankedDeath(r, p, String(d.why || 'fall').slice(0, 32));
        return;
      }
      if (r.duel) {
        if (d.b == null) this.duelDeath(r, p, String(d.why || 'fall').slice(0, 32));
        return;
      }
      let who = p;
      if (d.b != null) {
        const bot = r.players.find((q) => q.pid === Math.floor(Number(d.b)) && q.bot);
        if (p.pid !== r.host || !bot) return;
        who = bot;
      }
      if (who.dead) return;
      who.dead = true;
      who.eliminatedAt = Date.now();
      const m = Number(d.m);
      if (Number.isFinite(m)) who.m = Math.max(who.m, Math.min(1e6, Math.floor(m)));
      this.broadcast(r, 'ev', { pid: who.pid, e: 'dead', m: who.m, why: String(d.why || '').slice(0, 8) }, p.pid);
      this.maybeFinish(r);
    } else if (e === 'mob' && typeof d.id === 'string' && d.id.length < 40) {
      const delay = r.depleted && Number.isInteger(d.delay) ? Math.min(32, Math.max(0, d.delay)) : 0;
      this.shareWorldObject(r, { pid: p.pid, e, id: d.id, fxAt: delay ? Date.now() + delay * worldTickMs(r.gen) : undefined }, p.pid);
    } else if (e === 'shuriken' && r.depleted && p.kind === 2 && !p.dead && Array.isArray(d.shots)) {
      if (supportsHeroStars(r.gen) && this.stars(p) < 1) return;
      const shots = d.shots.slice(0, 20).filter((shot: unknown) =>
        Array.isArray(shot) && shot.length === 6 && shot.every(Number.isFinite) &&
        shot[0] >= 0 && shot[0] <= r.lw && Math.abs(shot[1]) <= 1e7 &&
        Math.abs(shot[2]) <= r.lw && Math.abs(shot[3]) <= 600 &&
        Number.isInteger(shot[4]) && shot[4] >= 12 && shot[4] <= 30 && Math.abs(shot[5]) <= 32);
      if (shots.length) this.broadcast(r, 'ev', { pid: p.pid, e, ts: Date.now(), shots }, p.pid);
    } else if ((e === 'pick' || e === 'ab') && typeof d.k === 'string' && d.k.length < 20) {
      this.broadcast(r, 'ev', { pid: p.pid, e, k: d.k }, p.pid);
    } else if ((e === 'coin' || e === 'item') && Number.isFinite(Number(d.i))) {
      const i = Math.floor(Number(d.i));
      if (i < 0 || i > 1e6) return;
      const seq = Number.isInteger(d.seq) && d.seq >= 0 && d.seq <= 1e6 ? d.seq : undefined;
      if (seq != null) this.shareWorldObject(r, { pid: p.pid, e, i, seq }, p.pid);
      else if (!r.depleted) this.broadcast(r, 'ev', { pid: p.pid, e, i }, p.pid);
    } else if (e === 'brk') {
      const id = Math.floor(Number(d.id));
      if (!Number.isFinite(id) || id < 0 || id > 1e7) return;
      const kind = d.k === 'lava' || d.k === 'bubble' || d.k === 'overload' ? d.k : 'break';
      if (kind === 'overload') {
        const robot = d.b == null ? p : !r.ranked && !r.duel && r.host === p.pid
          ? r.players.find(q => q.bot && q.pid === d.b) : undefined;
        if (robot?.kind !== 3 || (supportsHeroStars(r.gen) && this.stars(robot) < 1)) return;
      }
      this.breakPlatform(r, id, kind, p.pid);
    }
  }
  private shareWorldObject(r: Room, event: RankedWorldEvent, exclude?: number) {
    const sim = (r.ranked ?? r.duel)?.sim;
    if (r.depleted) {
      const key = event.e + ':' + (event.e === 'mob' ? event.id : event.seq);
      if (r.depleted.has(key) || r.depleted.size >= 1024) return;
      const restoreMs = event.e === 'mob' ? MOB_RESTORE_MS : PICKUP_RESTORE_MS;
      const readyAt = Date.now() + restoreMs * worldTickMs(r.gen) / WORLD_TICK_MS;
      r.depleted.set(key, { event, readyAt });
      sim?.applyWorldObject(event, false);
    } else if (event.e === 'mob') sim?.applyMobEvent(event.id);
    else sim?.applyPickupEvent(event.e, event.i, event.seq);
    this.broadcast(r, 'ev', event, exclude);
  }
  private restoreWorldObjects(r: Room, now = Date.now()) {
    if (!r.depleted?.size) return;
    for (const [key, { event, readyAt }] of r.depleted) {
      if (now < readyAt) continue;
      r.depleted.delete(key);
      (r.ranked ?? r.duel)?.sim?.applyWorldObject(event, true);
      this.broadcast(r, 'ev', { ...event, restore: true });
    }
  }
  private breakPlatform(r: Room, id: number, kind: PlatformKind, playerId = -1) {
    if (r.broken.has(id)) return;
    (r.ranked ?? r.duel)?.sim?.applyPlatformEvent(id, 'brk', kind);
    this.broadcast(r, 'ev', { pid: playerId, e: 'brk', id, k: kind }, playerId);
    const restoreMs = kind === 'overload' ? ROBOT_OVERLOAD_RESTORE_MS
      : kind === 'bubble' ? 1500 : kind === 'lava' ? 0 : BREAK_RESTORE_MS;
    const timer = restoreMs ? setTimeout(() => {
      if (!this.rooms.has(r.code)) return;
      r.broken.delete(id);
      (r.ranked ?? r.duel)?.sim?.applyPlatformEvent(id, 'rst', kind);
      this.broadcast(r, 'ev', { pid: playerId, e: 'rst', id, k: kind });
    }, restoreMs * worldTickMs(r.gen) / WORLD_TICK_MS) : null;
    r.broken.set(id, timer);
  }
  private snap(r: Room) {
    if (r.phase !== 'play') return;
    this.restoreWorldObjects(r);
    const s: any[] = [];
    for (const p of r.players) if (p.st && p.stDirty) {
      r.duel?.recording?.sample(p, p.lastStAt);
      s.push([p.pid, ...p.st, p.fx ?? null, p.lastStAt || Date.now()]);
      p.stDirty = false;
    }
    if (!s.length) return;
    stats.snaps++;
    this.broadcast(r, 'snap', { ts: Date.now(), s });
  }
  private maybeFinish(r: Room) {
    if (r.phase !== 'play') return;
    if (r.ranked || r.duel) return;
    if (r.players.some((p) => !p.dead)) return;
    r.phase = 'results';
    this.stopTimers(r);
    const ranking = r.players
      .slice().sort((a, b) => b.m - a.m)
      .map((p, i) => ({ pid: p.pid, name: p.name, kind: p.kind, m: p.m, place: i + 1, eliminatedAt: p.eliminatedAt }));
    this.broadcast(r, 'results', { round: r.round, ranking });
    this.log.log(`room ${r.code}: round ${r.round} results ${ranking.map((x) => x.name + ':' + x.m).join(', ')}`);
    // back to lobby for the rematch
    r.phase = 'lobby';
    /* Bots are always ready; only people re-confirm for the rematch. */
    for (const p of r.players) p.ready = !!p.bot;
    this.pushRoom(r);
  }

  private rankedDeath(r: Room, p: Player, why: string, eliminatedAt = Date.now()) {
    const ranked = r.ranked!;
    if (p.dead || r.phase !== 'play' || eliminatedAt >= ranked.endsAt) return;
    p.dead = true;
    p.eliminatedAt = eliminatedAt;
    ranked.dead.push(p.pid);
    if (p.accountId) {
      p.rankedFinish = {
        map: r.map,
        cause: why === 'left' && p.offSince ? 'disconnect' : why,
        durationMs: Math.max(0, Math.min(RANKED_DURATION_MS, p.eliminatedAt - r.startAt)),
      };
    }
    this.broadcast(r, 'ev', { pid: p.pid, e: 'dead', m: p.m, why, nextCutAt: this.nextRankedCut(r, ranked) });
  }

  private stepCompetitiveBots(r: Room, round: CompetitiveRound, until: number,
    death: (r: Room, p: Player, why: string, eliminatedAt: number) => void, finished?: () => boolean) {
    const sim = round.sim;
    if (!sim) return;
    const tickMs = worldTickMs(r.gen);
    const targetTick = Math.floor((until - r.startAt) / tickMs);
    const states = r.players.map(p => p.st);
    for (let i = 0; round.simulated < targetTick && i < 5 && !finished?.(); i++, round.simulated++) {
      const dead = r.players.map(p => p.dead);
      for (const sample of sim.step(states, dead)) {
        const p = r.players[sample.pid];
        if (p.dead) continue;
        p.st = sample.state.map(value => Math.round(value * 100) / 100);
        p.fx = r.depleted ? sample.fx : undefined;
        p.lastStAt = r.startAt + (round.simulated + 1) * tickMs;
        p.stDirty = true;
        p.m = Math.floor(sample.state[6] / 8);
        if (!sample.alive) death.call(this, r, p, sample.why || 'fall', p.lastStAt);
      }
      for (const { id, kind } of sim.takePlatformBreaks()) this.breakPlatform(r, id, kind);
      for (const event of sim.takeWorldEvents()) this.shareWorldObject(r, event);
    }
  }

  private stepRanked(r: Room, now = Date.now()) {
    const ranked = r.ranked!;
    if (r.phase !== 'play' || now < r.startAt) return;
    const timedOut = now >= ranked.endsAt;
    this.stepCompetitiveBots(r, ranked, Math.min(now, ranked.endsAt), this.rankedDeath);
    const alive = r.players.filter(p => !p.dead).sort((a, b) => b.m - a.m || (b.st?.[6] || 0) - (a.st?.[6] || 0) || a.pid - b.pid);
    while (alive.length > 1 && now >= ranked.cutAt && !timedOut) {
      const cut = (ranked.cutAt - r.startAt) / RANKED_CUT_MS - 1;
      if (alive.length > RANKED_SEATS - cut) this.rankedDeath(r, alive.pop()!, 'ranked_cut', ranked.cutAt);
      ranked.cutAt += RANKED_CUT_MS;
    }
    if (alive.length > 0 && !timedOut) return;
    const ordered = r.players.slice().sort((a, b) => b.m - a.m);
    let place = 1;
    const ranking = ordered.map((p, i) => {
      if (i > 0 && p.m < ordered[i - 1].m) place = i + 1;
      return { pid: p.pid, name: p.name, kind: p.kind, m: p.m, place, eliminatedAt: p.eliminatedAt };
    });
    r.phase = 'results';
    r.touched = now;
    this.stopTimers(r);
    const humans = ordered.flatMap((p, i) => p.accountId ? [{
      id: p.accountId, place: ranking[i].place,
      ...(p.rankedFinish ?? { map: r.map, cause: 'finish', durationMs: Math.max(0, Math.min(RANKED_DURATION_MS, now - r.startAt)) }),
    }] : []);
    const bots = ordered.flatMap((p, i) => p.rankedBotId != null ? [{ id: p.rankedBotId, place: ranking[i].place }] : []);
    void ranked.settle(humans, true, bots).then(points => {
      const rows = ranking.map((row, i) => ({ ...row, points: points[ordered[i].accountId || ''] }));
      ranked.results = { round: r.round, ranking: rows, ranked: true };
      this.broadcast(r, 'results', ranked.results);
      this.broadcast(r, 'ranked_rating', {});
    }).catch(error => {
      this.log.error(error);
      ranked.results = { round: r.round, ranking, ranked: true };
      this.broadcast(r, 'results', ranked.results);
    });
  }

  private duelDeath(r: Room, p: Player, why: string, eliminatedAt = Date.now()) {
    if (p.dead || r.phase !== 'play') return;
    p.dead = true;
    p.eliminatedAt = eliminatedAt;
    this.broadcast(r, 'ev', { pid: p.pid, e: 'dead', m: p.m, why });
  }

  private stepDuel(r: Room, now = Date.now()) {
    const duel = r.duel!;
    if (r.phase !== 'play' || now < r.startAt) return;
    const [first, second] = r.players;
    this.stepCompetitiveBots(r, duel, now, this.duelDeath, () => duelWinner(first, second) !== undefined);
    const winner = duelWinner(first, second);
    if (winner === undefined) return;
    const ordered = winner === second.pid ? [second, first] : [first, second];
    const ranking = ordered.map((p, i) => ({
      pid: p.pid, name: p.name, kind: p.kind, m: p.m, place: winner === null ? 1 : i + 1, eliminatedAt: p.eliminatedAt,
    }));
    const entries = ordered.flatMap<DuelFinish>(p => p.accountId
      ? [{
        id: p.accountId, pid: p.pid, height: p.m, opponentHeight: (p === first ? second : first).m,
        score: winner === null ? 0.5 : winner === p.pid ? 1 : 0,
      }] : []);
    for (const p of ordered) duel.recording?.sample(p, now, true);
    const replay = duel.recording?.finish(now);
    duel.recording = undefined;
    r.phase = 'results';
    r.touched = now;
    this.stopTimers(r);
    void duel.settle(entries, now, replay).catch(error => {
      this.log.error(error);
      return [];
    }).then(rewards => {
      duel.results = { round: r.round, ranking, duel: true };
      duel.rewards = rewards;
      for (const player of r.players) this.sendDuelResults(r, player);
    });
  }

  /* ---------- leaving / reconnect / cleanup ---------- */
  disconnected(ws: WebSocket, s: Sess) {
    const { room: r, player: p } = s;
    if (!r || !p || p.ws !== ws) return;
    p.ws = null;
    p.offSince = Date.now();
    this.log.log(`room ${r.code}: ${p.name} disconnected, grace ${RECONNECT_GRACE_MS / 1000}s`);
    this.pushRoom(r);
  }
  leave(s: Sess) {
    const { room: r, player: p } = s;
    if (!r || !p) return;
    this.remove(r, p);
    s.room = undefined; s.player = undefined;
  }
  private remove(r: Room, p: Player) {
    if (r.ranked) {
      this.rankedDeath(r, p, 'left', p.offSince || Date.now());
      this.byToken.delete(p.token);
      p.ws = null;
      this.pushRoom(r);
      return;
    }
    if (r.duel) {
      p.offSince ||= Date.now();
      this.duelDeath(r, p, 'left', p.offSince);
      this.byToken.delete(p.token);
      p.ws = null;
      this.pushRoom(r);
      return;
    }
    const wasHost = r.host === p.pid;
    r.players = r.players.filter((q) => q !== p);
    this.byToken.delete(p.token);
    if (wasHost) {
      for (const b of r.players.filter((q) => q.bot)) {
        r.players = r.players.filter((q) => q !== b);
        this.byToken.delete(b.token);
        this.broadcast(r, 'ev', { pid: b.pid, e: 'left' });
      }
    }
    if (!r.players.length) { this.destroy(r); return; }
    if (wasHost) {
      const live = r.players.find((q) => !q.offSince) || r.players[0];
      r.host = live.pid;
    }
    this.broadcast(r, 'ev', { pid: p.pid, e: 'left' });
    if (r.phase === 'play') this.maybeFinish(r);
    if (this.rooms.has(r.code)) this.pushRoom(r);
  }
  private destroy(r: Room) {
    this.stopTimers(r);
    for (const p of r.players) this.byToken.delete(p.token);
    this.rooms.delete(r.code);
    this.log.log(`room ${r.code} closed`);
  }
  private stopTimers(r: Room) {
    if (r.snapTimer) { clearInterval(r.snapTimer); r.snapTimer = null; }
    const competition = r.ranked ?? r.duel;
    if (competition?.timer) { clearInterval(competition.timer); competition.timer = undefined; }
    r.depleted?.clear();
    if (r.broken) {
      for (const t of r.broken.values()) if (t) clearTimeout(t);
      r.broken.clear();
    }
  }
  sweep(now = Date.now()) {
    for (const r of [...this.rooms.values()]) {
      const competition = r.ranked ?? r.duel;
      if (competition) {
        for (const p of r.players) {
          if (p.bot || p.dead) continue;
          if (p.offSince && now - p.offSince > RECONNECT_GRACE_MS) this.remove(r, p);
          else if (!p.offSince && now - Math.max(p.lastStAt, r.startAt) > STALE_MS) {
            if (r.ranked) this.rankedDeath(r, p, 'afk');
            else this.duelDeath(r, p, 'afk', now);
          }
        }
        if (r.phase === 'results' && competition.results && now - r.touched > 60_000) this.destroy(r);
        continue;
      }
      // AFK guard: a runner that stopped sending state for 15 s is counted as fallen, so the round can end
      if (r.phase === 'play' && now - r.startAt > 15_000) {
        for (const p of r.players) {
          if (!p.dead && !p.offSince && now - Math.max(p.lastStAt, r.startAt) > STALE_MS) {
            p.dead = true;
            this.broadcast(r, 'ev', { pid: p.pid, e: 'dead', m: p.m, why: 'afk' }, p.pid);
          }
        }
        this.maybeFinish(r);
      }
      for (const p of [...r.players]) {
        if (!p.bot && p.offSince && now - p.offSince > RECONNECT_GRACE_MS) {
          this.log.log(`room ${r.code}: ${p.name} dropped (no reconnect)`);
          if (r.phase === 'play' && !p.dead) p.dead = true;
          this.remove(r, p);
        }
      }
      if (this.rooms.has(r.code) && now - r.touched > ROOM_IDLE_MS) this.destroy(r);
    }
  }
}
