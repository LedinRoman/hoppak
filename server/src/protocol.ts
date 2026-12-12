import type { HeroSkin } from './profile/hero-skins';

/**
 * Хоппак realtime protocol v1.
 * Transport: plain WebSocket at /ws, every frame is JSON `{ "event": string, "data": object }`
 * (the NestJS WsAdapter format, so handlers are ordinary @SubscribeMessage methods).
 *
 * Client -> server
 *   create  { name, kind }                       -> room
 *   join    { code, name, kind, instance? }      -> room | err(NOT_FOUND|FULL|IN_GAME)
 *           A friend invite includes the room instance so a recycled code cannot open another room.
 *   resume  { token }                            -> room (+ start if a round is running) | err(NO_SESSION)
 *   ready   { ready: boolean }                   -> room (to everyone)
 *   hero    { kind }                             -> room (to everyone), lobby only
 *   map     { map }            host only         -> room
 *   start   {}                 host only         -> start (to everyone)
 *   bot     {}                 host, lobby       -> room. Fills one empty slot with a bot.
 *   botTier { pid, tier }      host, lobby       -> room. Sets a friendly bot's league difficulty.
 *   ranked_join { g, pt, kind }                  -> ranked_queue, then room and start
 *   ranked_cancel {}                            -> ranked_queue. No ticket spent while waiting.
 *   kick    { pid }            host, lobby       -> room, and `kicked` to that human
 *   st      { x, y, vx, vy, f, a, m, ps, tk, fx? }    ~15 Hz, own player state, relayed in `snap`
 *   sb      { s: st[] }        host only         bot states. Each row is a `st` plus `b` = bot pid.
 *                              The host client runs the same bot AI as «С ботами». The server only relays.
 *   ev      { e, ... }         e = dead | mob | coin | item | pick | ab | brk | shuriken
 *                              brk { id } is a shared red platform. The server remembers it and
 *                              broadcasts rst { id } to everyone after BREAK_RESTORE_MS.
 *                              In 1.0.6, the server also respawns mobs by id and pickups by seq.
 *                              The respawn event has restore: true and goes to every runner.
 *                              Unknown ev kinds are ignored, so NET protocol stays 1.
 *   leave   {}
 *   ping    { c }                                -> pong { c, s }
 *
 * Server -> client
 *   room    { code, instance, you, token, host, phase, map, lw, round, players: PlayerInfo[] }
 *   hello   { v, s, g }  current generator `g` when supported
 *   start   { round, seed, map, lw, at, g, players: PlayerInfo[], depleted? }
 *           `g` is the seeded terrain version. `depleted` lists any objects awaiting respawn.
 *   snap    { ts, s: [pid, x, y, vx, vy, f, a, m, ps, fx?, sampleAt?][] }     20 Hz while phase = play
 *   ev      { pid, e, ... }
 *   results { round, ranking: { pid, name, kind, m, place }[] }
 *           Ranked rows for humans also include points. The room assigns all four places.
 *   kicked  { code, msg }   the host removed you. Resume token is dead.
 *   err     { code, msg }
 *   pong    { c, s }
 *
 * PlayerInfo may include `bot: true`. Old clients ignore the field. NET protocol stays 1.
 * A bot does not open a socket, so the generation check on join is unchanged.
 */
export const PROTOCOL_VERSION = 1;
export const SHARED_DIFFICULTY_GEN = '1.0.10';
export const STAGE_SHARED_DIFFICULTY_GEN = '1.0.11-stage';
export const MAP_DIFFICULTY_GEN = '1.0.12';
export const STAGE_MAP_DIFFICULTY_GEN = '1.0.13-stage';
export const STANDARD_SPRINGS_GEN = '1.0.14';
export const STAGE_STANDARD_SPRINGS_GEN = '1.0.15-stage';
export const PRE_STARS_WORLD_GEN = '1.0.16';
export const PRE_STARS_STAGE_GEN = '1.0.17-stage';
export const PRE_VOLCANO_WORLD_GEN = '1.0.18';
export const PRE_VOLCANO_STAGE_GEN = '1.0.19-stage';
export const PRE_ROBOT_BOOST_WORLD_GEN = '1.0.20';
export const PRE_ROBOT_BOOST_STAGE_GEN = '1.0.21-stage';
export const PRE_OCEAN_WORLD_GEN = '1.0.22';
export const PRE_OCEAN_STAGE_GEN = '1.0.23-stage';
export const OCEAN_ONLY_WORLD_GEN = '1.0.24';
export const OCEAN_ONLY_STAGE_GEN = '1.0.25-stage';
export const WORLD_GEN = '1.0.26';
export const STAGE_MOTION_GEN = '1.0.27-stage';
export const ACTIVE_WORLD_GEN = process.env.HOP_STAGE_MOTION === '1' ? STAGE_MOTION_GEN : WORLD_GEN;
export const WORLD_TICK_MS = 20;

export function isStageMotionGen(gen: string) {
  return gen === STAGE_MOTION_GEN || gen === OCEAN_ONLY_STAGE_GEN || gen === PRE_OCEAN_STAGE_GEN ||
    gen === PRE_ROBOT_BOOST_STAGE_GEN || gen === PRE_VOLCANO_STAGE_GEN ||
    gen === PRE_STARS_STAGE_GEN || gen === STAGE_STANDARD_SPRINGS_GEN ||
    gen === STAGE_MAP_DIFFICULTY_GEN || gen === STAGE_SHARED_DIFFICULTY_GEN;
}

export function supportsHeroStars(gen: string) {
  return gen === WORLD_GEN || gen === STAGE_MOTION_GEN || gen === OCEAN_ONLY_WORLD_GEN || gen === OCEAN_ONLY_STAGE_GEN ||
    gen === PRE_OCEAN_WORLD_GEN || gen === PRE_OCEAN_STAGE_GEN || gen === PRE_ROBOT_BOOST_WORLD_GEN || gen === PRE_ROBOT_BOOST_STAGE_GEN ||
    gen === PRE_VOLCANO_WORLD_GEN || gen === PRE_VOLCANO_STAGE_GEN;
}

export function worldTickMs(gen: string) {
  return isStageMotionGen(gen) ? WORLD_TICK_MS / 1.25 : WORLD_TICK_MS;
}
export const TUNED_PULL_WORLD_GEN = '1.0.9';
export const COIN_BOOST_WORLD_GEN = '1.0.8';
export const PULL_FIELD_WORLD_GEN = '1.0.7';
export const RESPAWN_WORLD_GEN = '1.0.6';
export const BALANCED_WORLD_GEN = '1.0.5';
export const LEGACY_RANKED_GEN = '1.0.4';
/** Shared online break platforms come back after this many milliseconds. */
export const BREAK_RESTORE_MS = 2500;
export const ROBOT_OVERLOAD_RESTORE_MS = 3000;
export const MOB_RESTORE_MS = 11_000;
export const PICKUP_RESTORE_MS = 5_000;
export const PEER_GUARD_T = 16;
export const PEER_SHADOW_T = 17;
export const PEER_ROBOT_BOOST_T = 18;
export const PEER_ROBOT_BOOST_X = 19;
export const PEER_ROBOT_BOOST_Y = 20;
export const PEER_ROBOT_CHARGE_T = 21;
/** Bounds for optional visual timers, offsets and anchors in a player snapshot. */
export const POSE_LIMITS = [16, 8, 100, 14, 22, 22, 8, 10, 10, 18, 24, 180, 400, 50, 10, 1e7, 250, 61, 20, 200, 1e7, 16] as const;
export const LONG_HOOK_POSE_LIMITS: Partial<Record<number, number>> = { 4: 80, 5: 80, 12: 960 };
export const MAX_PLAYERS = 4;
export const SNAP_HZ = 20;
export const RECONNECT_GRACE_MS = 10_000;
export const ROOM_IDLE_MS = 60 * 60_000;
export const START_DELAY_MS = 1500;
/** Fixed logical world width for online rooms: the map generator depends on LW, so every client must use the same one.
 * 180 fits all current phones at x2 (360-430 css px). */
export const NET_LW = 180;
export const MAPS = ['city', 'jungle', 'ice', 'lava', 'aqua', 'space'];
export const HERO_COUNT = 6;
export const MAX_MSGS_PER_SEC = 60;
/** No state from a live runner for this long during a round = counted as fallen (AFK / frozen tab). */
export const STALE_MS = 15_000;

export type Phase = 'lobby' | 'play' | 'results';

export interface PlayerInfo {
  pid: number;
  slot: number;
  name: string;
  kind: number;
  stars?: number;
  skin?: HeroSkin;
  ready: boolean;
  on: boolean;
  bot?: boolean;
  botTier?: number;
}

export interface Msg<T = any> {
  event: string;
  data: T;
}
