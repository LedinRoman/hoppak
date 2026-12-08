import { HttpException, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { RankedService } from './profile/ranked.service';
import { RANKED_BOT_JOIN_MS, RANKED_SEARCH_MS, RANKED_SEATS, type RankedFinishEntry } from './ranked-rules';
import type { RankedBotResult } from './ranked-bots';
import { RankedEntrant, RoomsService } from './rooms.service';

type Waiting = RankedEntrant & { gen: string; since: number; seats: number; league?: Awaited<ReturnType<RankedService['queueMember']>> };

@Injectable()
export class RankedQueue implements OnModuleDestroy {
  private readonly log = new Logger('RankedQueue');
  private readonly waiting = new Map<string, Waiting>();
  private matching = false;
  private readonly timer: NodeJS.Timeout;
  private readonly maintenance?: NodeJS.Timeout;

  constructor(private readonly rooms: RoomsService, private readonly ranks: RankedService) {
    this.timer = setInterval(() => {
      if (!this.matching && this.waiting.size) void this.match();
    }, 100).unref();
    if (ranks.enabled) this.maintenance = setInterval(() => {
      void this.ranks.maintain().catch(error => this.log.error(error));
    }, 30_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    if (this.maintenance) clearInterval(this.maintenance);
  }

  private error(ws: RankedEntrant['ws'], error: unknown) {
    const response = error instanceof HttpException ? error.getResponse() : null;
    const code = response && typeof response === 'object' && 'error' in response ? response.error : 'RANKED_UNAVAILABLE';
    if (!response) this.log.error(error);
    this.rooms.send(ws, 'err', { code });
  }

  cancel(ws: RankedEntrant['ws']) {
    for (const [id, entry] of this.waiting) {
      if (entry.ws === ws) this.waiting.delete(id);
    }
  }

  async enter(entry: RankedEntrant, gen: string) {
    if (entry.ws.sess.room || entry.ws.readyState !== 1) {
      this.rooms.send(entry.ws, 'err', { code: 'RANKED_ACTIVE' });
      return;
    }
    const previous = this.waiting.get(entry.id);
    if (previous?.ws === entry.ws) return;
    if (previous) this.rooms.send(previous.ws, 'ranked_queue', { waiting: false });
    const waiting: Waiting = { ...entry, gen, since: Date.now(), seats: 1 };
    this.waiting.set(entry.id, waiting);
    try {
      waiting.league = await this.ranks.queueMember(entry.id, entry.kind);
      if (!this.valid(waiting)) return;
      this.rooms.send(entry.ws, 'ranked_queue', { waiting: true, seats: 1, until: waiting.since + RANKED_SEARCH_MS });
      if (!this.matching) void this.match();
    } catch (error) {
      if (this.waiting.get(entry.id) !== waiting) return;
      this.waiting.delete(entry.id);
      this.error(entry.ws, error);
    }
  }

  private valid(entry: Waiting) {
    return this.waiting.get(entry.id) === entry && entry.ws.readyState === 1 && !entry.ws.sess.room;
  }

  private async settle(id: string, entries: RankedFinishEntry[], complete = true, bots?: RankedBotResult[]) {
    for (let attempt = 0; ; attempt++) {
      try { return await this.ranks.finish(id, entries, complete, bots); }
      catch (error) {
        if (attempt >= 10 || error instanceof HttpException) throw error;
        await delay(500 * (attempt + 1), undefined, { ref: false });
      }
    }
  }

  private async match() {
    this.matching = true;
    try {
      const groups = new Map<string, Waiting[]>();
      for (const entry of this.waiting.values()) {
        if (!this.valid(entry)) { this.waiting.delete(entry.id); continue; }
        if (!entry.league) continue;
        if (Date.now() >= entry.league.endsAt) {
          this.waiting.delete(entry.id);
          this.rooms.send(entry.ws, 'err', { code: 'RANKED_ROLLOVER' });
          continue;
        }
        const key = `${entry.league.cycle}/${entry.league.tier}/${entry.gen}`;
        const group = groups.get(key) || [];
        group.push(entry);
        groups.set(key, group);
      }
      for (const group of groups.values()) {
        for (let offset = 0; offset < group.length; offset += RANKED_SEATS) {
          const selected = group.slice(offset, offset + RANKED_SEATS).filter(entry => this.valid(entry));
          if (!selected.length) continue;
          const first = selected[0];
          const botSeats = Math.floor((Date.now() - first.since) / RANKED_BOT_JOIN_MS);
          const seats = Math.min(RANKED_SEATS, selected.length + botSeats);
          if (seats < RANKED_SEATS) {
            for (const entry of selected) {
              if (entry.seats === seats) continue;
              entry.seats = seats;
              this.rooms.send(entry.ws, 'ranked_queue', { waiting: true, seats, until: first.since + RANKED_SEARCH_MS });
            }
            continue;
          }
          let id: string | undefined;
          try {
            const { tier, cycle } = first.league!;
            const reservation = await this.ranks.reserve(selected.map(entry => entry.id), tier, cycle);
            id = reservation.id;
            if (!selected.every(entry => this.valid(entry))) {
              await this.ranks.cancel(id);
              continue;
            }
            const matchId = id;
            for (const entry of selected) this.rooms.send(entry.ws, 'ranked_queue', { waiting: true, seats: RANKED_SEATS });
            this.rooms.startRanked(selected, first.gen, id, tier, reservation.map, reservation.bots,
              (entries, complete, bots) => this.settle(matchId, entries, complete, bots));
            for (const entry of selected) this.waiting.delete(entry.id);
          } catch (error) {
            if (id) await this.ranks.cancel(id).catch(failure => this.log.error(failure));
            for (const entry of selected) {
              if (this.waiting.get(entry.id) !== entry) continue;
              this.waiting.delete(entry.id);
              this.error(entry.ws, error);
            }
          }
        }
      }
    } finally {
      this.matching = false;
    }
  }
}
