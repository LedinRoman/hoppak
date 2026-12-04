import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

export function umberstatsClickId(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9._~-]{1,128}$/.test(value) ? value : null;
}

export async function qualifyUmberstatsClick(em: EntityManager, clickId: string, startedAt: Date, finishedAt: Date) {
  await em.query(`
    INSERT INTO umberstats_click (click_id, landed_at, qualified_at) VALUES ($1, $2, $3)
    ON CONFLICT (click_id) DO UPDATE SET qualified_at = EXCLUDED.qualified_at
    WHERE umberstats_click.qualified_at IS NULL
  `, [clickId, startedAt, finishedAt]);
}

@Injectable()
export class UmberstatsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(UmberstatsService.name);
  private timer?: ReturnType<typeof setInterval>;
  private sending = false;

  constructor(@Optional() @InjectDataSource() private readonly db?: DataSource) {}

  async recordLanding(input: unknown) {
    const clickId = umberstatsClickId(input);
    if (!clickId) return false;
    if (!this.db) return false;
    await this.db.query('INSERT INTO umberstats_click (click_id) VALUES ($1) ON CONFLICT DO NOTHING', [clickId]);
    return true;
  }

  onModuleInit() {
    if (!this.db || !process.env.DATABASE_URL) return;
    const database = new URL(process.env.DATABASE_URL).pathname;
    if (database !== '/hoppak' && database !== '/hoppak_staging') return;
    this.timer = setInterval(() => { void this.sendNext(database === '/hoppak_staging'); }, 5000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async sendNext(testOnly: boolean) {
    if (this.sending || !this.db) return;
    this.sending = true;
    try {
      // Claim before contacting the vendor. An interrupted or timed-out request
      // may have been accepted, so it must not be sent again automatically.
      const [click] = await this.db.query(`
        WITH next AS (
          SELECT click_id FROM umberstats_click
          WHERE qualified_at IS NOT NULL AND attempted_at IS NULL
            AND (NOT $1::boolean OR starts_with(click_id, 'test_'))
          ORDER BY qualified_at, click_id LIMIT 1 FOR UPDATE SKIP LOCKED
        ), claimed AS (
          UPDATE umberstats_click c SET attempted_at = now()
          FROM next WHERE c.click_id = next.click_id RETURNING c.click_id
        )
        SELECT click_id FROM claimed
      `, [testOnly]);
      if (!click) return;

      const endpoint = new URL('https://umberstats.com/l');
      endpoint.searchParams.set('cid', click.click_id);
      let delivered = false;
      try {
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(3500), redirect: 'error' });
        delivered = response.ok && (await response.text()).trim().toLowerCase() !== 'ignored';
      } catch {
        this.log.warn('Umberstats callback failed');
      }
      await this.db.query(`
        UPDATE umberstats_click
        SET delivered_at = CASE WHEN $2::boolean THEN now() END, delivery_failed = NOT $2
        WHERE click_id = $1
      `, [click.click_id, delivered]);
    } catch {
      this.log.warn('Unable to process Umberstats callbacks');
    } finally {
      this.sending = false;
    }
  }
}
