import { SNAP_HZ, type PlayerInfo } from './protocol';
import type { Player } from './rooms.service';

const TRACK_LIMIT = 12_000;
const EVENT_LIMIT = 24_000;
const WORLD_EVENTS = new Set(['brk', 'rst', 'mob', 'coin', 'item', 'shuriken', 'dead']);

type Sample = [ms: number, x: number, y: number, vx: number, vy: number, face: number,
  alive: number, height: number, flags: number, pose: number[] | null];
type ReplayPlayer = Pick<PlayerInfo, 'pid' | 'slot' | 'name' | 'kind' | 'stars' | 'skin'> & { samples: Sample[] };
type ReplayEvent = [ms: number, data: Record<string, unknown>];
type ReplayWorld = { seed: number; map: string; g: string; lw: number };
export type DuelReplay = ReplayWorld & { version: 1; duration: number; players: ReplayPlayer[]; events: ReplayEvent[] };

export class DuelReplayRecorder {
  private readonly tracks = new Map<number, { entry: ReplayPlayer; interval: number }>();
  private readonly events: ReplayEvent[] = [];

  constructor(private readonly world: ReplayWorld, private readonly startAt: number, players: PlayerInfo[]) {
    for (const { pid, slot, name, kind, stars, skin } of players) {
      this.tracks.set(pid, { entry: { pid, slot, name, kind, stars, ...(skin ? { skin } : {}), samples: [] }, interval: 0 });
    }
  }

  sample(player: Player, at: number, final = false) {
    const track = this.tracks.get(player.pid);
    const state = player.st;
    if (!track || !state || at < this.startAt) return;
    let frames = track.entry.samples;
    const previous = frames.at(-1);
    const ms = Math.max(previous?.[0] ?? 0, at - this.startAt);
    if (!final && previous && ms - previous[0] < track.interval) return;
    const [x, y, vx, vy, face, alive, height, flags] = state;
    const frame: Sample = [ms, x, y, vx, vy, face, final && player.dead ? 0 : alive, height, flags, player.fx ?? null];
    if (previous?.[0] === ms) {
      frames[frames.length - 1] = frame;
      return;
    }
    if (frames.length >= TRACK_LIMIT) {
      frames = track.entry.samples = frames.filter((_item, index) => index % 2 === 0);
      track.interval = track.interval ? track.interval * 2 : 2000 / SNAP_HZ;
    }
    frames.push(frame);
  }

  event(data: unknown, at: number) {
    if (this.events.length >= EVENT_LIMIT || !data || typeof data !== 'object' ||
      !('e' in data) || typeof data.e !== 'string' || !WORLD_EVENTS.has(data.e)) return;
    if (at < this.startAt && data.e !== 'dead') return;
    const event = { ...data };
    if ('fxAt' in event && typeof event.fxAt === 'number') event.fxAt -= this.startAt;
    this.events.push([Math.max(this.events.at(-1)?.[0] ?? 0, at - this.startAt), event]);
  }

  finish(at: number): DuelReplay {
    const players = [...this.tracks.values()].map(track => track.entry);
    const duration = Math.max(1, at - this.startAt, this.events.at(-1)?.[0] ?? 0,
      ...players.map(player => player.samples.at(-1)?.[0] ?? 0));
    return {
      ...this.world, version: 1, duration, players, events: this.events,
    };
  }
}
