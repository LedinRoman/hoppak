const assert = require('node:assert/strict');
const fs = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

// Run with Node.js 22.13 or later.
const source = stripTypeScriptTypes(fs.readFileSync(path.join(__dirname, '../src/profile.tsx'), 'utf8'));
const tokenKey = 'hoppak_guest_token';
const cookieFlag = 'hoppak_cookie_session';
const example = (id, coins, telegramId) => ({
  id, coins, telegramId, auth: telegramId ? 'telegram' : 'guest',
  displayName: telegramId ? 'Alice' : 'Guest', best: 0, purchases: {},
  needsTutorial: !telegramId, migratedAt: '2026-11-29T00:00:00.000Z'
});
const makeStorage = seed => {
  const entries = new Map(Object.entries(seed || {}));
  return { getItem: key => entries.get(key) || null, setItem: (key, value) => entries.set(key, String(value)), removeItem: key => entries.delete(key) };
};
function makeClient(storage, responder, telegram) {
  const listeners = {};
  const logs = [];
  let latestProfile = null;
  const location = { search: '', hash: '', pathname: '/play/', protocol: 'https:', origin: 'https://hoppak.test' };
  const ctx = vm.createContext({
    URL, URLSearchParams, Date, localStorage: storage,
    window: { localStorage: storage, location, Telegram: telegram ? { WebApp: { initData: telegram } } : undefined,
      addEventListener: (name, fn) => (listeners[name] ||= []).push(fn) },
    setTimeout: () => 0, clearTimeout: () => {},
    fetch: async (url, opts) => {
      const path = new URL(url).pathname;
      const res = await responder(path, opts);
      return { status: res.status, ok: res.status >= 200 && res.status < 300, json: async () => structuredClone(res.data) };
    },
    t: key => key,
    buildClientVersion: () => 'v0.95'
  });
  vm.runInContext(source, ctx);
  const api = {
    save: () => ({ best: 0, owned: {}, mapBest: {} }),
    apply: profile => latestProfile = profile,
    say: msg => logs.push(msg)
  };
  return { p: ctx.PROFILE, init: () => ctx.PROFILE.init(api), profile: () => latestProfile, logs, event: (name, value) => (listeners[name] || []).forEach(fn => fn(value)) };
}
const ok = (data = {}) => ({ status: 200, data: { ok: true, ...data } });
const rejected = (status, error) => ({ status, data: { ok: false, error } });
async function crossTabLogout() {
  const storage = makeStorage({ [cookieFlag]: '1' });
  let cookie = true, isOffline = true;
  const requests = [];
  const alice = example('alice', 111, '11'), guest = example('fresh-guest', 0);
  const respond = (path, opts) => {
    const token = opts.headers.Authorization;
    requests.push({ path, token, cookie, body: opts.body ? JSON.parse(opts.body) : undefined });
    if (path === '/api/auth/logout') { cookie = false; return ok(); }
    if (path === '/api/profile/guest') return ok({ token: 'guest-token', profile: guest });
    if ((path === '/api/run/finish' || path === '/api/profile/buy') && isOffline) {
      throw new Error('offline during account update');
    }
    if (path.startsWith('/api/run/')) return ok({ profile: token === 'Bearer guest-token' ? guest : alice, awarded: 4 });
    if (cookie) return ok({ session: 'cookie', profile: alice });
    if (token === 'Bearer guest-token') return ok({ profile: guest });
    return rejected(401, 'UNAUTHORIZED');
  };
  const a = makeClient(storage, respond), b = makeClient(storage, respond);
  await a.init(); await b.init();
  assert.equal(b.profile().id, 'alice');
  const offlineRun = b.p.beginRun('city', 0);
  await b.p.finishRun(100, 0, 0, undefined, { runId: offlineRun, map: 'city' });
  assert.equal(b.p.getState().queueLen, 1);
  await b.p.buy('char:1', 50);
  assert.equal(b.p.getState().pendingBuysLen, 1);
  const oldActiveRun = b.p.beginRun('city', 0);
  await a.p.logoutWeb();
  assert.equal(a.profile().id, 'fresh-guest');
  assert.equal(b.p.getToken(), '');
  isOffline = false;
  await b.p.finishRun(200, 1, 0, undefined, { runId: oldActiveRun, map: 'city' });
  b.event('storage', { key: cookieFlag, newValue: null });
  b.event('storage', { key: tokenKey, newValue: 'guest-token' });
  await b.p.queue;
  assert.equal(b.profile().id, 'fresh-guest');
  assert.equal(b.p.getState().queueLen, 0);
  assert.equal(b.p.getState().pendingBuysLen, 0);
  assert.equal(JSON.parse(storage.getItem('hoppak_profile_buys'))[0].owner, 'alice');
  assert.ok(!requests.some(req => req.path === '/api/profile/buy' && req.token === 'Bearer guest-token'));
  assert.deepEqual(JSON.parse(storage.getItem('hoppak_profile_queue')).map(item => [item.runId, item.owner]), [[offlineRun, 'alice'], [oldActiveRun, 'alice']]);
  assert.ok(!requests.some(req => req.path === '/api/run/finish' && req.token === 'Bearer guest-token'));
  const newActiveRun = b.p.beginRun('city', 0);
  await b.p.finishRun(150, 1, 0, undefined, { runId: newActiveRun, map: 'city' });
  const guestFinishes = requests.filter(req => req.path === '/api/run/finish' && req.token === 'Bearer guest-token');
  assert.deepEqual(guestFinishes.map(req => req.body.runId), [newActiveRun]);
  cookie = true;
  storage.setItem(cookieFlag, '1');
  storage.setItem('hoppak_cookie_revision', 'new-cookie');
  storage.removeItem(tokenKey);
  b.event('storage', { key: 'hoppak_cookie_revision', newValue: 'new-cookie' });
  await b.p.queue;
  assert.equal(b.profile().id, 'alice');
  assert.equal(b.p.getState().queueLen, 0);
  assert.equal(b.p.getState().pendingBuysLen, 0);
  assert.deepEqual(JSON.parse(storage.getItem('hoppak_profile_queue')), []);
  console.log('PASS cross-tab logout preserves pending purchases and runs under their original profile');
}

async function failedLogoutKeepsSession() {
  const storage = makeStorage({ [cookieFlag]: '1' });
  const alice = example('alice', 111, '11');
  const requests = [];
  const respond = path => {
    requests.push(path);
    if (path === '/api/auth/logout') throw new Error('no network');
    return ok({ profile: alice });
  };
  const tab = makeClient(storage, respond);
  await tab.init();
  await tab.p.logoutWeb();
  assert.equal(tab.profile().id, 'alice');
  assert.equal(storage.getItem(cookieFlag), '1');
  assert.ok(!requests.includes('/api/profile/guest'));
  assert.deepEqual(tab.logs, ['err.connection']);
  console.log('PASS failed logout preserves the existing account and reveals the connection error');
}

async function offlineTelegramBoot() {
  const storage = makeStorage({ [tokenKey]: 'guest-token' });
  let online = false;
  const requests = [];
  const guest = example('guest-started-earlier', 0), telegram = example(guest.id, 0, '11');
  const respond = (path, opts) => {
    requests.push(path);
    if (!online) throw new Error('no network');
    if (path === '/api/auth/telegram') return ok({ token: 'tg-token', profile: telegram });
    return ok({ profile: opts.headers.Authorization === 'Bearer tg-token' ? telegram : guest });
  };
  const tab = makeClient(storage, respond, 'mock-init-data');
  await tab.init();
  assert.equal(tab.p.st, 'offline');
  online = true;
  tab.event('online');
  await tab.p.queue;
  assert.equal(tab.p.st, 'ready');
  assert.equal(tab.profile().auth, 'telegram');
  assert.equal(tab.p.tgTried, true);
  assert.equal(requests.filter(path => path === '/api/auth/telegram').length, 1);
  console.log('PASS restoring connectivity retries Telegram bootstrap and signs in');
}

async function offlineGuestRunStaysQueued() {
  const tab = makeClient(makeStorage(), () => { throw new Error('no network'); });
  await tab.init();
  const runId = tab.p.beginRun('city', 0);
  const world = { limited: 'HEIGHT_CAP' };
  await tab.p.finishRun(99, 1, 0, world, { runId, map: 'city' });
  assert.equal(world.limited, 'OFFLINE');
  assert.equal(tab.p.getState().queueLen, 1);
  console.log('PASS an offline first run remains queued with the offline status');
}
async function temporaryTelegramAuth() {
  const storage = makeStorage({ [tokenKey]: 'guest-token' });
  let failAuth = true;
  const guest = example('guest-started-earlier', 0), telegram = example(guest.id, 0, '11');
  const respond = (path, opts) => {
    if (path === '/api/auth/telegram') {
      if (failAuth) return rejected(503, 'TEMPORARY');
      return ok({ token: 'tg-token', profile: telegram });
    }
    return ok({ profile: opts.headers.Authorization === 'Bearer tg-token' ? telegram : guest });
  };
  const tab = makeClient(storage, respond, 'mock-init-data');
  await tab.init();
  assert.equal(tab.profile().auth, 'guest');
  assert.equal(tab.p.tgTried, false);
  failAuth = false;
  await tab.p.flush();
  assert.equal(tab.profile().auth, 'telegram');
  console.log('PASS temporary auth endpoint failure can retry without a reload');
}
async function idleWallet() {
  const storage = makeStorage({ [cookieFlag]: '1' });
  const alice = example('alice', 111, '11');
  const respond = path => path === '/api/profile/seen' ? ok() : ok({ profile: alice });
  const tab = makeClient(storage, respond);
  await tab.init();
  alice.coins += 500;
  await tab.p.recheck();
  assert.equal(tab.profile().coins, 611);
  assert.equal(tab.p.cachedCoins(), 611);
  alice.coins += 500;
  tab.p.lastCheck = 0;
  tab.p.beat();
  await tab.p.queue;
  assert.equal(tab.profile().coins, 1111);
  console.log('PASS account wallet applies a remote credit on both foreground recheck and visible heartbeat');
}
(async () => {
  await crossTabLogout();
  await failedLogoutKeepsSession();
  await offlineTelegramBoot();
  await offlineGuestRunStaysQueued();
  await temporaryTelegramAuth();
  await idleWallet();
})().catch(error => { console.error(error); process.exitCode = 1; });
