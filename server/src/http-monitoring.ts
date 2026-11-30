import type { Request, Response, NextFunction } from 'express';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

const LIMITS_MS = [5, 10, 25, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 30_000];
const WINDOW_MS = 30_000;
const MAX_EVENTS = 20;
const MAX_ROUTES = 100;
type Counters = { requests: number; bad: number; failed: number; aborted: number; slow: number; buckets: number[] };

function counters(): Counters {
  return { requests: 0, bad: 0, failed: 0, aborted: 0, slow: 0, buckets: Array(LIMITS_MS.length + 1).fill(0) };
}

function record(bucket: Counters, status: number, ms: number) {
  bucket.requests++;
  if (status === 499) bucket.aborted++;
  else if (status >= 500) bucket.failed++;
  else if (status >= 400) bucket.bad++;
  if (ms >= 1_000) bucket.slow++;
  const index = LIMITS_MS.findIndex(limit => ms <= limit);
  bucket.buckets[index < 0 ? LIMITS_MS.length : index]++;
}

function summarize({ buckets, ...counts }: Counters) {
  const target = Math.ceil(counts.requests * 0.95);
  let seen = 0;
  const index = buckets.findIndex(count => (seen += count) >= target);
  return { ...counts, p95_ms: target ? LIMITS_MS[index] ?? null : null, p95_overflow: !!target && index === LIMITS_MS.length };
}

export function createHttpMonitoring() {
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  let started = performance.now(), cpu = process.cpuUsage(), total = counters(), events = 0;
  const routes = new Map<string, Counters>();
  const timer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - started;
    const usage = process.cpuUsage(cpu);
    console.log(JSON.stringify({
      event: 'hoppak_http_window', at: new Date().toISOString(), seconds: Math.round(elapsed) / 1_000,
      ...summarize(total), rss_bytes: process.memoryUsage.rss(), cpu_pct: Math.round((usage.user + usage.system) / (elapsed * 10)),
      loop_p95_ms: loop.count ? Math.round(loop.percentile(95) / 1_000_000) : null,
      routes: [...routes].sort((a, b) => b[1].failed - a[1].failed || b[1].slow - a[1].slow || b[1].requests - a[1].requests)
        .map(([route, value]) => ({ route, ...summarize(value) })),
    }));
    started = now;
    cpu = process.cpuUsage();
    loop.reset();
    total = counters();
    routes.clear();
    events = 0;
  }, WINDOW_MS);
  timer.unref();

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/') || req.path === '/api/health') return next();
    const begin = performance.now();
    function finish(status: number) {
      const ms = Math.max(0, Math.round(performance.now() - begin));
      const method = /^(GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD)$/.test(req.method) ? req.method : 'OTHER';
      // Express supplies the route template. Do not write URLs, query strings, headers or bodies.
      const template = req.route?.path;
      const path = typeof template === 'string' && /^\/api\/[a-zA-Z0-9_/:.-]{1,95}$/.test(template) ? template : '/api/*';
      const route = method + ' ' + path;
      const key = routes.has(route) || routes.size < MAX_ROUTES ? route : 'OTHER';
      const bucket = routes.get(key) ?? counters();
      record(total, status, ms);
      record(bucket, status, ms);
      routes.set(key, bucket);
      if ((status >= 500 || ms >= 1_000) && events < MAX_EVENTS) {
        events++;
        console.log(JSON.stringify({ event: 'hoppak_http_incident', at: new Date().toISOString(), route, status, ms }));
      }
    }
    res.once('finish', () => finish(res.statusCode));
    res.once('close', () => { if (!res.writableFinished) finish(499); });
    next();
  };
  return { middleware };
}
