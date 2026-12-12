import { HttpException, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { DUEL_MAX_RATING_GAP, DUEL_SEARCH_MAX_MS, DUEL_SEARCH_MIN_MS, duelBotRating, duelBotTier, duelSearchDelay } from './duel-rules';
import type { DuelReplay } from './duel-replay';
import { displayName } from './profile/display-name';
import { DuelService, DUEL_UNLOCK_MAP, type RatedDuelFinish } from './profile/duel.service';
import { HERO_COUNT } from './protocol';
import { RoomsService, type RankedEntrant } from './rooms.service';

type Waiting = RankedEntrant & { gen: string; since: number; until: number; rating?: number; timer?: NodeJS.Timeout };

@Injectable()
export class DuelQueue implements OnModuleDestroy {
  private readonly log = new Logger('DuelQueue');
  private readonly waiting = new Map<string, Waiting>();
  private readonly active = new Set<string>();

  constructor(private readonly rooms: RoomsService, private readonly duels: DuelService) {}

  onModuleDestroy() {
    for (const entry of this.waiting.values()) this.remove(entry);
  }

  private remove(entry: Waiting) {
    if (entry.timer) clearTimeout(entry.timer);
    if (this.waiting.get(entry.id) === entry) this.waiting.delete(entry.id);
  }

  cancel(ws: RankedEntrant['ws']) {
    for (const entry of this.waiting.values()) if (entry.ws === ws) this.remove(entry);
  }

  private schedule(entry: Waiting, until: number, now: number) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.until = until;
    entry.timer = setTimeout(() => this.match(entry, Math.max(Date.now(), until)), until - now).unref();
    this.rooms.send(entry.ws, 'duel_queue', { waiting: true, until });
  }

  async enter(entrant: RankedEntrant, gen: string) {
    const { ws, id, kind } = entrant;
    if (ws.readyState !== 1) return;
    if (ws.sess.room || this.active.has(id)) {
      this.rooms.send(ws, 'err', { code: 'DUEL_ACTIVE' });
      return;
    }
    const previous = this.waiting.get(id);
    if (previous?.ws === ws) return;
    if (previous) {
      this.remove(previous);
      this.rooms.send(previous.ws, 'duel_queue', { waiting: false });
    }
    const entry: Waiting = { ...entrant, gen, since: 0, until: 0 };
    this.waiting.set(id, entry);
    try {
      entry.rating = await this.duels.rating(id, kind);
      if (!this.valid(entry)) { this.remove(entry); return; }
      entry.since = Date.now();
      this.schedule(entry, entry.since + duelSearchDelay(), entry.since);
    } catch (error) {
      if (!this.valid(entry)) { this.remove(entry); return; }
      this.remove(entry);
      const response = error instanceof HttpException ? error.getResponse() : null;
      const code = response && typeof response === 'object' && 'error' in response ? response.error : 'DUEL_UNAVAILABLE';
      if (!response) this.log.error(error);
      this.rooms.send(ws, 'err', { code });
    }
  }

  private valid(entry: Waiting) {
    return this.waiting.get(entry.id) === entry && entry.ws.readyState === 1 && !entry.ws.sess.room &&
      !this.active.has(entry.id);
  }

  private async settle(id: string, results: RatedDuelFinish[], finishedAt: number, replay?: DuelReplay) {
    for (let attempt = 0; ; attempt++) {
      try { return await this.duels.finish(id, results, finishedAt, replay); }
      catch (error) {
        if (attempt >= 3 || error instanceof HttpException) throw error;
        await delay(500 * (attempt + 1), undefined, { ref: false });
      }
    }
  }

  private match(entry: Waiting, now: number) {
    const rating = entry.rating;
    if (!this.valid(entry)) { this.remove(entry); return; }
    if (rating === undefined || now < entry.until) return;
    let opponent: Waiting | undefined;
    let gap = DUEL_MAX_RATING_GAP;
    let nextPlayer: { readyAt: number; until: number } | undefined;
    const searchLimit = entry.since + DUEL_SEARCH_MAX_MS;
    for (const other of this.waiting.values()) {
      if (other === entry || other.gen !== entry.gen || other.rating === undefined || !this.valid(other)) continue;
      const distance = Math.abs(other.rating - rating);
      if (distance > gap || (distance === gap && opponent && other.since >= opponent.since)) continue;
      const readyAt = other.since + DUEL_SEARCH_MIN_MS;
      if (readyAt > now) {
        if (readyAt <= searchLimit && (!nextPlayer || readyAt < nextPlayer.readyAt)) {
          nextPlayer = { readyAt, until: Math.min(searchLimit, other.until) };
        }
        continue;
      }
      opponent = other;
      gap = distance;
    }
    if (!opponent && nextPlayer) {
      this.schedule(entry, randomInt(nextPlayer.readyAt, nextPlayer.until + 1), now);
      return;
    }

    const entrants = opponent ? [entry, opponent] : [entry];
    const tier = duelBotTier(rating);
    const id = randomUUID();
    const bot = opponent ? undefined : { tier, name: displayName(null, null, id), kind: randomInt(HERO_COUNT), rating: duelBotRating(tier) };
    const opponentRating = opponent?.rating ?? duelBotRating(tier);
    for (const player of entrants) {
      this.remove(player);
      this.active.add(player.id);
    }
    try {
      this.rooms.startDuel(entrants, entry.gen, id, DUEL_UNLOCK_MAP, bot, async (results, finishedAt, replay) => {
        try {
          return await this.settle(id, results.map(result => {
            const first = result.id === entry.id;
            return { ...result, rating: first ? rating : opponentRating, opponentRating: first ? opponentRating : rating };
          }), finishedAt, replay);
        } finally {
          for (const player of entrants) this.active.delete(player.id);
        }
      });
    } catch (error) {
      this.log.error(error);
      for (const player of entrants) {
        this.active.delete(player.id);
        this.rooms.send(player.ws, 'err', { code: 'DUEL_UNAVAILABLE' });
      }
    }
  }
}
