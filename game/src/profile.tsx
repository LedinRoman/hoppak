
/* ---------------- Player profile (guest token + server sync) ----------------
   Targets feat/profile-db @ 2284797 and supports feat/profile-server-v06
   (best, runId, /api/profile/buy, POST /api/auth/telegram). Keeps local saves
   working offline and retries Mini App login after temporary API or network failures.
   All logic lives here; 04_shell.tsx only calls PROFILE.init / finishRun / buy. */

var PROFILE: any = (function () {
  var TOKEN_KEY = "hoppak_guest_token";
  var COOKIE_FLAG = "hoppak_cookie_session";
  var COOKIE_REV_KEY = "hoppak_cookie_revision";
  var QUEUE_KEY = "hoppak_profile_queue";
  var BUYS_KEY = "hoppak_profile_buys";
  var ORDERS_KEY = "hoppak_consumable_orders";
  var STARTING_BONUS_PREFIX = "hoppak_starting_bonus:";
  var CACHE_KEY = "hoppak_profile_cache";
  var ENCY_PENDING_PREFIX = "hoppak_ency_pending:";
  var TUTORIAL_PENDING_PREFIX = "hoppak_tutorial_resolve:";
  var tutorialResolvedHere = new Set<string>();
  var tutorialSaving = new Set<string>();
  var LOCK_KEY = "hoppak_profile_locked";
  var telegramLaunch = readTelegramLaunch();
  var registrationLanding = readRegistrationLanding();
  var REQ_MS = 5000;
  var RUN_HEIGHT_MAX = 20000;
  var RUN_COINS_MAX = 15801;
  var RUN_BONUS_MAX = 2500;
  var P: any = {
    st: "idle", /* idle | syncing | ready | offline | unavailable | locked */
    profile: null as any,
    api: null as any,
    queue: null as any,
    buySupported: null as any, /* null = unknown | true | false (404 on 2284797) */
    backoffMs: 5000,
    retryTimer: 0,
    onlineBound: false,
    tgTried: false, sessionKey: "",
    live: false /* a profile was applied in this page load: the session is established */
  };

  function lsGet(k: string): string {
    try { return (typeof localStorage !== "undefined" && localStorage.getItem(k)) || ""; } catch (_e) { return ""; }
  }
  function lsSet(k: string, v: string) {
    try {
      if (typeof localStorage === "undefined") return;
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch (_e) {}
  }
  function readJson(k: string, def: any) {
    try {
      var raw = lsGet(k);
      if (!raw) return def;
      var parsed = JSON.parse(raw);
      return parsed == null ? def : parsed;
    } catch (_e) { return def; }
  }
  function writeJson(k: string, val: any) {
    try { lsSet(k, JSON.stringify(val)); } catch (_e) {}
  }

  function pendingEncy(owner: string): Set<string> {
    if (!encyPending.has(owner)) {
      var stored = readJson(ENCY_PENDING_PREFIX + owner, []);
      encyPending.set(owner, new Set(Array.isArray(stored) ? stored : []));
    }
    return encyPending.get(owner)!;
  }
  var encyPending = new Map<string, Set<string>>();
  var encyRequest: string | null = null;

  function savePendingEncy(owner: string) {
    var mobs = Array.from(pendingEncy(owner));
    if (mobs.length) writeJson(ENCY_PENDING_PREFIX + owner, mobs);
    else lsSet(ENCY_PENDING_PREFIX + owner, "");
  }

  function confirmEncy(profile: any, encyclopedia: any) {
    if (!profile || !profile.id || !encyclopedia || !encyclopedia.mobs) return;
    var mobs = Object.assign({}, profile.encyclopedia && profile.encyclopedia.mobs, encyclopedia.mobs);
    profile.encyclopedia = { mobs: mobs };
    var pending = pendingEncy(profile.id);
    var changed = false;
    for (var kind of pending) if (mobs[kind]) { pending.delete(kind); changed = true; }
    if (changed) savePendingEncy(profile.id);
  }

  function flushEncy() {
    var owner = P.live && P.profile && P.profile.id;
    if (!owner || !hasVerifiedSession() || isLocked() || encyRequest) return;
    var mobs = Array.from(pendingEncy(owner));
    if (!mobs.length) return;
    encyRequest = owner;
    var resetAt = progressMarker();
    req("POST", "/api/profile/encyclopedia", { profileId: owner, mobs: mobs, progressResetAt: resetAt }, getToken(), true).then(function (res: any) {
      encyRequest = null;
      if (!P.live || !P.profile || isLocked()) return;
      if (P.profile.id !== owner || resetAt !== progressMarker()) { flushEncy(); return; }
      if (applyProgressConflict(res) || !res.ok || !res.data || !res.data.encyclopedia) return;
      confirmEncy(P.profile, res.data.encyclopedia);
      writeJson(CACHE_KEY, P.profile);
      flushEncy();
    });
  }

  P.confirmedProfile = function () { return P.profile; };
  P.encyMobUnlocked = function (kind: string) {
    var encyclopedia = P.profile && P.profile.encyclopedia;
    return !!(encyclopedia && encyclopedia.mobs && encyclopedia.mobs[kind]);
  };
  P.encyMobSeen = function (kind: string) {
    var owner = P.profile && P.profile.id;
    return P.encyMobUnlocked(kind) || !!(owner && pendingEncy(owner).has(kind));
  };
  P.noteEncyMobs = function (mobs: string[]) {
    var owner = P.live && P.profile && P.profile.id;
    if (!owner || isLocked()) return;
    for (var kind of mobs) pendingEncy(owner).add(kind);
    savePendingEncy(owner);
    flushEncy();
  };

  function transferPendingEncy(owner: string, auth: any) {
    var next = auth.profile.id;
    if (!auth.merged || !owner || owner === next) return;
    for (var kind of pendingEncy(owner)) pendingEncy(next).add(kind);
    savePendingEncy(next);
    pendingEncy(owner).clear();
    savePendingEncy(owner);
  }

  function getToken(): string { return lsGet(TOKEN_KEY); }
  function setToken(t: string) { lsSet(TOKEN_KEY, t); }
  /* Forget a token only if it is still the stored one: another tab of this same browser may already have logged in
     again and stored a newer token, which must survive (that is the same client, not a second device). */
  function dropToken(used: string) { if (!used || getToken() === used) setToken(""); }
  function hasCookieSession(): boolean { return lsGet(COOKIE_FLAG) === "1"; }
  function setCookieSession(on: boolean) { lsSet(COOKIE_FLAG, on ? "1" : ""); }
  function hasSession(): boolean { return !!getToken() || hasCookieSession(); }
  function sessionKey(): string {
    if (hasCookieSession() && isPlainBrowser()) return "cookie:" + lsGet(COOKIE_REV_KEY);
    var token = getToken();
    return token ? "bearer:" + token : "";
  }
  function hasVerifiedSession(): boolean { return !!P.sessionKey && P.sessionKey === sessionKey(); }
  function readTelegramLaunch() {
    try {
      var fragment = String(window.location.hash || "").slice(1);
      var separator = fragment.indexOf("?");
      if (separator >= 0) fragment = fragment.slice(separator + 1);
      var hash = new URLSearchParams(fragment);
      var search = new URLSearchParams(window.location.search);
      return {
        initData: hash.get("tgWebAppData") || search.get("tgWebAppData") || "",
        platform: hash.get("tgWebAppPlatform") || search.get("tgWebAppPlatform") || "",
        miniApp: [hash, search].some(function (params) {
          return params.has("tgWebAppData") || params.has("tgWebAppPlatform");
        })
      };
    } catch (_e) { return { initData: "", platform: "", miniApp: false }; }
  }
  /* The Mini App can have launch parameters even when the SDK fails to load. */
  function isPlainBrowser(): boolean {
    if (telegramLaunch.miniApp) return false;
    try {
      var w: any = typeof window !== "undefined" ? window : null;
      var tg = w && w.Telegram && w.Telegram.WebApp;
      if (tg && (tg.initData || (tg.platform && tg.platform !== "unknown"))) return false;
    } catch (_e) {}
    return true;
  }
  function appBasePath(): string {
    try {
      var path = String((window as any).location && (window as any).location.pathname || "/");
      if (/\/stage(\/|$)/.test(path)) return "/stage/";
      if (/\/play(\/|$)/.test(path)) return "/play/";
      var ver = path.match(/^(\/v\/[^/]+)\//);
      if (ver) return ver[1] + "/";
    } catch (_e) {}
    return "/";
  }
  function widgetCallbackUrl(): string {
    var origin = "";
    try { origin = String(window.location.origin || ""); } catch (_e) {}
    return origin + appBasePath().replace(/\/$/, "") + "/tg-auth";
  }
  function readRegistrationLanding() {
    var utm: Record<string, string> = {};
    var startParam = "";
    try {
      var source = new URLSearchParams(window.location.search);
      var fragment = new URLSearchParams(window.location.hash.slice(1));
      for (var params of [source, fragment]) {
        params.forEach(function (value, name) {
          var key = name.toLowerCase();
          if (/^utm_[a-z0-9_.-]{1,60}$/.test(key) && !(key in utm) && value.trim() && Object.keys(utm).length < 32) {
            utm[key] = Array.from(value.trim()).slice(0, 512).join("");
          }
        });
        var initData = new URLSearchParams(params.get("tgWebAppData") || "");
        startParam ||= params.get("tgWebAppStartParam") || initData.get("start_param") || params.get("startapp") || "";
      }
    } catch (_e) {}
    return { utm: utm, startParam: startParam.slice(0, 2048) };
  }
  function readWidgetAuthFromUrl(): any {
    if (!isPlainBrowser()) return null;
    try {
      var loc: any = (window as any).location;
      if (!loc) return null;
      var path = String(loc.pathname || "");
      var params = new URLSearchParams(String(loc.search || "").replace(/^\?/, ""));
      var hashStr = String(loc.hash || "");
      var fromHash = /(?:^|#|&)tgAuthResult=([A-Za-z0-9\-_=]+)/.exec(hashStr);
      if (fromHash) {
        var raw = fromHash[1].replace(/-/g, "+").replace(/_/g, "/");
        var pad = raw.length % 4;
        if (pad > 1) raw += "====".slice(0, 4 - pad);
        var bytes = Uint8Array.from(window.atob(raw), char => char.charCodeAt(0));
        var obj = JSON.parse(new TextDecoder().decode(bytes));
        if (obj && obj.hash && (obj.id != null) && obj.auth_date) return widgetBody(obj);
      }
      if (params.get("hash") && params.get("id") && params.get("auth_date")) {
        return widgetBody({
          id: params.get("id"),
          first_name: params.get("first_name"),
          last_name: params.get("last_name"),
          username: params.get("username"),
          photo_url: params.get("photo_url"),
          auth_date: params.get("auth_date"),
          hash: params.get("hash")
        });
      }
      if (/\/tg-auth\/?$/.test(path) && params.get("hash")) return widgetBody({
        id: params.get("id"),
        first_name: params.get("first_name"),
        last_name: params.get("last_name"),
        username: params.get("username"),
        photo_url: params.get("photo_url"),
        auth_date: params.get("auth_date"),
        hash: params.get("hash")
      });
    } catch (_e) {}
    return null;
  }
  function widgetBody(src: any): any {
    var out: any = {};
    var keys = ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (src[k] != null && src[k] !== "") out[k] = String(src[k]);
    }
    if (!out.hash || !out.id || !out.auth_date) return null;
    return out;
  }
  function cleanWidgetUrl() {
    try {
      var loc: any = (window as any).location;
      if (!loc || !loc.replaceState && !(window as any).history) return;
      var back = appBasePath();
      try {
        var stored = (window as any).sessionStorage && (window as any).sessionStorage.getItem("hoppak_tg_return");
        if (stored && stored.charAt(0) === "/") back = stored;
      } catch (_e0) {}
      (window as any).history.replaceState({}, "", back);
    } catch (_e) {}
  }

  function profileId(): string { return P.profile?.id || ""; }
  function allEntries(key: string): any[] {
    var entries = readJson(key, []);
    return Array.isArray(entries) ? entries.filter(Boolean) : [];
  }
  function ownerEntries(key: string, owner: string): any[] {
    return allEntries(key).filter(function (entry) { return (entry.owner || "") === owner; });
  }
  function saveOwnerEntries(key: string, owner: string, entries: any[]) {
    var others = allEntries(key).filter(function (entry) { return (entry.owner || "") !== owner; });
    writeJson(key, others.concat(entries));
  }
  function getRunQueue(owner = profileId()): any[] { return ownerEntries(QUEUE_KEY, owner); }
  function setRunQueue(q: any[], owner = profileId()) {
    for (const dropped of q.slice(0, Math.max(0, q.length - 50))) clearRunStart(dropped.runId);
    saveOwnerEntries(QUEUE_KEY, owner, q.slice(-50));
  }
  function getPendingBuys(): any[] { return ownerEntries(BUYS_KEY, profileId()); }
  function setPendingBuys(b: any[]) { saveOwnerEntries(BUYS_KEY, profileId(), b); }

  var runOwners = new Map<string, string>();
  var runProgressMarkers = new Map<string, string>();
  function movePendingProgress(from: string, to: string) {
    if (!to || from === to) return;
    for (var key of [QUEUE_KEY, BUYS_KEY]) {
      var entries = allEntries(key);
      var changed = false;
      for (var entry of entries) {
        if ((entry.owner || "") !== from) continue;
        entry.owner = to;
        if (from && key === QUEUE_KEY) {
          delete entry.started;
          clearRunStart(entry.runId);
        }
        changed = true;
      }
      if (changed) writeJson(key, entries);
    }
    for (var [run, owner] of runOwners) {
      if (owner !== from) continue;
      runOwners.set(run, to);
      if (from) {
        clearRunStart(run);
      }
    }
  }

  function pruneConfirmedBuys(prof: any) {
    var owned = (prof && prof.purchases) || {};
    var buys = getPendingBuys();
    var next: any[] = [];
    var seen: any = {};
    for (var i = 0; i < buys.length; i++) {
      var it = buys[i];
      if (!it || !it.key || seen[it.key] || owned[it.key]) continue;
      seen[it.key] = 1;
      next.push(it);
    }
    if (next.length !== buys.length) setPendingBuys(next);
    return next;
  }

  function pendingSpend(): number {
    var buys = getPendingBuys();
    var tot = 0;
    for (var i = 0; i < buys.length; i++) {
      tot += Math.max(0, Math.floor(Number(buys[i] && buys[i].price) || 0));
    }
    return tot;
  }

  function queuedEst(): number {
    var q = getRunQueue();
    var tot = 0;
    for (var i = 0; i < q.length; i++) {
      const entry = q[i];
      if (!entry) continue;
      const pickups = computeAward(entry.height, entry.runCoins, entry.bonusCoins).awarded;
      tot += Math.min(pickups, Math.max(0, Math.floor(Number(entry.estAward) || 0)));
    }
    return tot;
  }

  function computeAward(height: number, runCoins: number, bonusCoins: number): any {
    var rawH = Math.max(0, Math.floor(Number(height) || 0));
    var rawC = Math.max(0, Math.floor(Number(runCoins) || 0));
    var rawB = Math.max(0, Math.floor(Number(bonusCoins) || 0));
    var c = Math.min(rawC, RUN_COINS_MAX);
    var b = Math.min(rawB, RUN_BONUS_MAX);
    var limited = "";
    if (rawH > RUN_HEIGHT_MAX) limited = "HEIGHT_CAP";
    else if (rawC > RUN_COINS_MAX) limited = "COINS_CAP";
    else if (rawB > RUN_BONUS_MAX) limited = "BONUS_CAP";
    var awarded = c + b;
    return { want: awarded, awarded: awarded, limited: limited };
  }

  function pendingBuyKeys(): any {
    var out: any = {};
    var buys = getPendingBuys();
    for (var i = 0; i < buys.length; i++) if (buys[i] && buys[i].key) out[buys[i].key] = 1;
    return out;
  }

  function readInitData(): string {
    try {
      var w: any = typeof window !== "undefined" ? window : null;
      var d = w && w.Telegram && w.Telegram.WebApp && w.Telegram.WebApp.initData;
      if (typeof d === "string" && d) return d;
    } catch (_e) {}
    // Forward the signed launch string as-is. The profile server validates it.
    return telegramLaunch.initData;
  }

  /* Retry temporary failures. Invalid or expired Telegram data needs a fresh launch. */
  /* tg-boot.js loads the Telegram SDK async and exposes window.__tgReady. */
  function waitTelegramSdk(): Promise<any> {
    try {
      var w: any = typeof window !== "undefined" ? window : null;
      if (w && w.__tgReady && typeof w.__tgReady.then === "function") return w.__tgReady;
    } catch (_e) {}
    return Promise.resolve(null);
  }

  function tryTelegramAuth(token: string): Promise<any> {
    if (isLocked()) return Promise.resolve(null);
    if (P.tgPending) return P.tgPending;
    if (P.tgTried) return Promise.resolve(null);
    var run = function () { return tryTelegramAuthNow(token); };
    var ready = readInitData() ? Promise.resolve() : waitTelegramSdk();
    P.tgPending = ready.then(run, run).then(function (r: any) { P.tgPending = null; return r; }, function (e: any) { P.tgPending = null; throw e; });
    return P.tgPending;
  }

  function tryTelegramAuthNow(token: string): Promise<any> {
    if (P.tgTried || isLocked()) return Promise.resolve(null);
    var initData = readInitData();
    if (!initData || !token) return Promise.resolve(null);
    P.tgTried = true;
    return telegramAuth(initData, token);
  }

  function telegramAuth(initData: string, token: string, resumeOnly = false) {
    var owner = P.profile && P.profile.id;
    return req("POST", "/api/auth/telegram", { initData, utm: registrationLanding.utm,
      resumeOnly, windowId: presenceWindow, eventNo: ++presenceEvent }, token).then(function (res: any) {
      if (!isLocked() && (res.status === 0 || (res.status >= 500 && res.data?.error !== "TELEGRAM_AUTH_UNAVAILABLE"))) {
        P.tgTried = false;
        retryProfile();
      }
      if (!res.ok || !res.data || !res.data.ok || !res.data.profile || !res.data.token) return null;
      setToken(res.data.token);
      lsSet(LOCK_KEY, "");
      P.st = "ready";
      transferPendingEncy(owner, res.data);
      adoptProfile(res.data.profile, res.data.merged);
      if (P.api && P.api.sessionOk) P.api.sessionOk();
      if (res.data.merged && P.api && P.api.say) P.api.say(t('profile.merged'));
      return res.data;
    });
  }

  function adoptCookieSession(res: any) {
    if (!res || !res.ok || !res.data || !res.data.ok || !res.data.profile) return null;
    setCookieSession(true);
    lsSet(COOKIE_REV_KEY, makeRunId());
    dropToken(getToken());
    lsSet(LOCK_KEY, "");
    P.st = "ready";
    transferPendingEncy(P.profile && P.profile.id, res.data);
    adoptProfile(res.data.profile, res.data.merged);
    if (P.api && P.api.sessionOk) P.api.sessionOk();
    if (res.data.merged && P.api && P.api.say) P.api.say(t('profile.merged'));
    return res.data;
  }

  function widgetAuth(token: string, payload: any) {
    payload.utm = registrationLanding.utm;
    try {
      var original = window.sessionStorage.getItem("hoppak_tg_registration_utm");
      if (original) payload.utm = { ...payload.utm, ...JSON.parse(original) };
      window.sessionStorage.removeItem("hoppak_tg_registration_utm");
    } catch (_e) {}
    return req("POST", "/api/auth/telegram-widget", payload, token || "").then(function (res: any) {
      cleanWidgetUrl();
      var adopted = adoptCookieSession(res);
      if (!adopted && P.api && P.api.say) {
        var err = res && res.data && res.data.error;
        P.api.say(err === "TELEGRAM_AUTH_UNAVAILABLE" ? t('profile.login_unavailable') : t('profile.login_failed'));
      }
      return adopted;
    }, function () {
      cleanWidgetUrl();
      if (P.api && P.api.say) P.api.say(t('profile.login_failed'));
      return null;
    });
  }

  function makeRunId(): string {
    var r = "";
    try {
      if (typeof crypto !== "undefined" && crypto.getRandomValues) {
        var u = new Uint32Array(2);
        crypto.getRandomValues(u);
        r = u[0].toString(36) + u[1].toString(36);
      }
    } catch (_e) {}
    if (!r) r = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
    return "r_" + Date.now().toString(36) + "_" + r;
  }

  function normalizeOrigin(raw: string): string {
    var o = String(raw || "").trim();
    if (!o) return "";
    if (o.indexOf("wss://") === 0) o = "https://" + o.slice(6);
    else if (o.indexOf("ws://") === 0) o = "http://" + o.slice(5);
    if (o.indexOf("https://") !== 0 && o.indexOf("http://") !== 0) return "";
    o = o.replace(/\/+$/, "");
    if (o.length > 3 && o.slice(-3) === "/ws") o = o.slice(0, -3);
    if (o.length > 4 && o.slice(-4) === "/api") o = o.slice(0, -4);
    return o.replace(/\/+$/, "");
  }

  function apiOrigin(): string {
    var w: any = typeof window !== "undefined" ? window : null;
    if (!w) return "";
    if (!isPlainBrowser()) {
      // Keep Mini App credentials on the deployed API origin.
      if (typeof HOP_API !== "undefined" && HOP_API) {
        var configured = normalizeOrigin(String(HOP_API));
        if (configured) return configured;
      }
      var protocol = w.location && w.location.protocol;
      return protocol === "https:" || protocol === "http:" ? w.location.origin : "";
    }
    try {
      var sp = new URLSearchParams(w.location.search);
      var qa = sp.get("api") || sp.get("profileApi");
      if (qa) { var qan = normalizeOrigin(qa); if (qan) return qan; }
      if (w.HOPPAK_API) { var wan = normalizeOrigin(w.HOPPAK_API); if (wan) return wan; }
      var lsa = w.localStorage && w.localStorage.getItem("hoppak.api");
      if (lsa) { var lsan = normalizeOrigin(lsa); if (lsan) return lsan; }
    } catch (_e) {}
    try {
      if (typeof HOP_API !== "undefined" && HOP_API) {
        var ban = normalizeOrigin(String(HOP_API));
        if (ban) return ban;
      }
    } catch (_e1) {}
    var isPage = false;
    try { isPage = typeof HOP_PAGE !== "undefined" && !!HOP_PAGE; } catch (_e2) {}
    if (!isPage) {
      try {
        var pr = w.location && w.location.protocol;
        if (pr === "http:" || pr === "https:") return w.location.origin;
      } catch (_e3) {}
    }
    try {
      var qs = new URLSearchParams(w.location.search).get("server");
      if (qs) { var qn = normalizeOrigin(qs); if (qn) return qn; }
      if (w.HOPPAK_SERVER) { var wn = normalizeOrigin(w.HOPPAK_SERVER); if (wn) return wn; }
      var ls = w.localStorage && w.localStorage.getItem("hoppak.server");
      if (ls) { var ln = normalizeOrigin(ls); if (ln) return ln; }
      if (isPage && typeof HOP_SERVER !== "undefined" && HOP_SERVER) {
        var bn = normalizeOrigin(String(HOP_SERVER));
        if (bn) return bn;
      }
    } catch (_e4) {}
    return "";
  }

  function req(method: string, path: string, body?: any, token?: string, keepalive = false) {
    var base = apiOrigin();
    var key = sessionKey();
    var accountData = path !== "/api/profile" && path !== "/api/profile/guest" &&
      path !== "/api/profile/ranked/minimums" && path !== "/api/profile/acquisition/umberstats" && !path.startsWith("/api/auth/");
    if (!base || typeof fetch === "undefined" || (accountData && P.live && !hasVerifiedSession())) {
      return Promise.resolve({ status: 0, ok: false, data: null });
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var to = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (_e) {} }, REQ_MS);
    var headers: any = {};
    var sendBearer = token;
    if (hasCookieSession() && isPlainBrowser() && path !== "/api/auth/telegram-widget") sendBearer = "";
    if (sendBearer) headers["Authorization"] = "Bearer " + sendBearer;
    var sameOrig = false;
    try { sameOrig = typeof window !== "undefined" && window.location && window.location.origin === base; } catch (_e0) {}
    var opts: any = {
      keepalive: keepalive,
      method: method,
      headers: headers,
      cache: "no-store",
      mode: sameOrig ? "same-origin" : "cors",
      /* Keep bearer writes tied to the bearer account. Cookies are available only on the game origin. */
      credentials: accountData && sendBearer ? "omit" : sameOrig ? "include" : "same-origin"
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(base + path, opts).then(function (r: any) {
      clearTimeout(to);
      return r.json().catch(function () { return null; }).then(function (data: any) {
        if (key !== sessionKey()) return { status: 0, ok: false, data: null };
        if (replaced(r.status, data) || (r.status === 401 && data && data.error === "UNAUTHORIZED"
          && token && P.profile && P.profile.telegramId)) {
          noteReplaced(token || "", data.profile);
        }
        return { status: r.status, ok: !!r.ok, data: data };
      });
    }).catch(function () {
      clearTimeout(to);
      return { status: 0, ok: false, data: null };
    });
  }

  function isLocked(): boolean { return P.st === "locked"; }

  function replaced(status: number, data: any): boolean {
    return !!data && ((status === 409 && data.error === "DEVICE_REPLACED")
      || (status === 401 && data.error === "SESSION_REPLACED"));
  }

  function noteReplaced(usedTok: string, profile?: any) {
    if (usedTok && usedTok !== getToken()) return;
    var wasLocked = isLocked();
    P.st = "locked";
    lsSet(LOCK_KEY, "1");
    if (P.retryTimer) { clearTimeout(P.retryTimer); P.retryTimer = 0; }
    var preserved = profile || P.profile || readJson(CACHE_KEY, null);
    if (preserved) applyProfile(preserved);
    if (!wasLocked && !P.booting && P.api?.sessionReplaced) P.api.sessionReplaced();
  }

  P.serverSaysReplaced = function () {
    noteReplaced(getToken());
    return true;
  };

  P.takeOver = function () {
    if (!isLocked() || P.takingOver) return Promise.resolve(null);
    P.takingOver = true;
    return enqueue(function () {
      return waitTelegramSdk().then(function () {
        var initData = readInitData();
        if (!initData) {
          if (isPlainBrowser()) return P.startTelegramWebLogin();
          if (P.api && P.api.say) P.api.say(t('kick.open_telegram'));
          return null;
        }
        return telegramAuth(initData, getToken()).then(function (auth: any) {
          if (!auth) {
            if (P.api && P.api.say) P.api.say(t('kick.retry'));
            return null;
          }
          return flushAll(false);
        });
      });
    }).finally(function () { P.takingOver = false; });
  };
  /* Refresh remote credits and account state without overwriting an in-flight wallet update. */
  P.recheck = function (foreground = false, immediate = false) {
    var nowMs = Date.now();
    if ((isLocked() && !foreground) || (!immediate && nowMs - (P.lastCheck || 0) < 3000)) return;
    P.lastCheck = nowMs;
    return enqueue(function () {
      if (isLocked()) return foreground && !P.takingOver ? bootstrapProfile(null) : null;
      if (!P.live) return bootstrapProfile(readWidgetAuthFromUrl());
      if (!hasVerifiedSession()) return refreshSharedSession();
      var owner = profileId();
      return req("GET", "/api/profile", undefined, getToken()).then(function (res: any) {
        if (!isLocked() && res.ok && res.data?.profile?.id === owner) {
          P.st = "ready";
          applyProfile(res.data.profile);
        }
      });
    });
  };
  /* Presence: while a session is live and the page is visible, a heartbeat every 25 s keeps last_seen_at / "online" fresh on the server.
     A replaced login returns a replacement error, so the first device also finds out here (banner through req). Hiding or closing the page
     sends an exit beacon (fetch keepalive); the next heartbeat makes the player online again. */
  var BEAT_MS = 25000;
  const presenceWindow = makeRunId();
  let presenceEvent = 0;
  function tgPlatform() {
    var platform = "";
    try { platform = String((window as any).Telegram?.WebApp?.platform || ""); } catch (_e) {}
    if (platform && platform !== "unknown") return platform.slice(0, 16);
    return (telegramLaunch.platform || platform || "web").slice(0, 16);
  }
  P.beat = function () {
    if (isLocked() || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
    if (canRetryTelegram() && P.live && hasVerifiedSession()) P.flush();
    if (!hasVerifiedSession() || !P.live || isTelegramProf(P.profile)) P.recheck();
    if (!hasVerifiedSession() || !P.live) return;
    flushEncy();
    flushTutorialResolution();
    P.flushShopAdClicks();
    req("POST", "/api/profile/seen", { v: buildClientVersion(), p: tgPlatform(), windowId: presenceWindow, eventNo: ++presenceEvent }, getToken());
  };
  P.exit = function () {
    if (!P.live || isLocked() || !hasVerifiedSession()) return;
    var tok = getToken();
    var base = apiOrigin();
    if (!hasSession() || !base || typeof fetch === "undefined") return;
    try {
      var headers: any = { "Content-Type": "application/json" };
      if (tok) headers["Authorization"] = "Bearer " + tok;
      var sameOrig = false;
      try { sameOrig = typeof window !== "undefined" && window.location && window.location.origin === base; } catch (_eO) {}
      fetch(base + "/api/profile/seen", {
        method: "POST", keepalive: true, cache: "no-store",
        credentials: sameOrig ? "include" : "same-origin",
        headers: headers,
        body: JSON.stringify({ exit: true, windowId: presenceWindow, eventNo: ++presenceEvent }),
      }).catch(function () {});
    } catch (_eX) {}
  };
  try {
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") { P.recheck(true); P.beat(); }
        else P.exit();
      });
      window.addEventListener("pagehide", function () { P.exit(); });
      setInterval(P.beat, BEAT_MS);
    }
  } catch (_eV) {}

  function isTelegramProf(p: any): boolean {
    return !!(p && (p.telegramId || p.auth === "telegram"));
  }
  function adoptProfile(prof: any, merged = false) {
    var previous = profileId() || readJson(CACHE_KEY, null)?.id || "";
    if (!previous || merged) movePendingProgress(previous, prof.id);
    if (previous && previous !== prof.id) {
      if (!merged) {
        if (P.api?.accountChanging) P.api.accountChanging();
        var save = P.api?.save?.();
        if (save) {
          save.best = 0;
          save.mapBest = {};
          save.campaignEpoch = 0;
          delete save.progressResetAt;
          save.owned = {};
        }
      }
      P.profile = null;
    }
    P.sessionKey = sessionKey();
    applyProfile(prof);
  }

  function refreshSharedSession() {
    var key = sessionKey();
    if (!key || (isLocked() && lsGet(LOCK_KEY))) return Promise.resolve(null);
    return req("GET", "/api/profile", undefined, getToken()).then(function (res: any) {
      if (!res.ok || !res.data?.profile || key !== sessionKey()) return null;
      P.st = "ready";
      adoptProfile(res.data.profile);
      if (P.api?.sessionOk) P.api.sessionOk();
      return res.data.profile;
    });
  }
  function progressMarker(): string {
    return P.profile?.progressResetAt || "";
  }

  function applyProgressConflict(res: any): boolean {
    const profile = res?.data?.profile;
    if (res?.data?.error !== "PROGRESS_STALE" || !profile || profile.id !== profileId()) return false;
    applyProfile(profile);
    return true;
  }

  function discardObsoleteProgress(owner: string, marker: string) {
    const runs = getRunQueue(owner);
    for (const run of runs) {
      if (run.progressResetAt === marker) continue;
      clearRunStart(run.runId);
    }
    setRunQueue(runs.filter(run => run.progressResetAt === marker), owner);
    saveOwnerEntries(BUYS_KEY, owner, ownerEntries(BUYS_KEY, owner).filter(order => order.progressResetAt === marker));
    const orders = consumableOrders();
    for (const key of Object.keys(orders)) {
      if (key.startsWith(owner + ":") && orders[key]?.progressResetAt !== marker) delete orders[key];
    }
    writeJson(ORDERS_KEY, orders);
    pendingEncy(owner).clear();
    savePendingEncy(owner);
    for (const key of startingBonusIntentKeys(owner)) saveStartingBonusIntent(key, "");
    for (let i = levelNotices.length - 1; i >= 0; i--) {
      if (levelNotices[i].owner === owner) levelNotices.splice(i, 1);
    }
  }

  function applyProfile(prof: any, wRef?: any, awarded?: number, limited?: string) {
    if (!prof) return;
    if (isTelegramProf(P.profile) && !isTelegramProf(prof)) {
      /* A later GET/campaign can drop the telegram 1:1 row; keep the signed-in identity.
         If the payload is a different guest, do not overwrite the Telegram session. */
      if (prof.id && P.profile.id && String(prof.id) !== String(P.profile.id)) return;
      prof = Object.assign({}, prof, {
        telegramId: P.profile.telegramId,
        displayName: P.profile.displayName,
        auth: "telegram"
      });
    }
    if (!prof.auth) prof.auth = isTelegramProf(prof) ? "telegram" : "guest";
    if (!profileId() && !readJson(CACHE_KEY, null)?.id) movePendingProgress("", prof.id);
    const previous = P.profile || readJson(CACHE_KEY, null);
    const sameOwner = previous?.id === prof.id;
    const previousMarker = sameOwner ? previous.progressResetAt || "" : "";
    const marker = prof.progressResetAt || "";
    if (marker < previousMarker) return;
    if (marker > previousMarker) discardObsoleteProgress(prof.id, marker);
    else if (sameOwner) {
      confirmEncy(prof, previous.encyclopedia);
      if (previous.heroStars && Object.keys(previous.heroStars).length) {
        const stars = Object.assign(Object.create(null), prof.heroStars);
        for (const [hero, level] of Object.entries(previous.heroStars)) {
          if (typeof level === "number" && level > (stars[hero] || 0)) stars[hero] = level;
        }
        prof.heroStars = stars;
      }
    }
    confirmEncy(prof, prof.encyclopedia);
    P.profile = prof;
    P.live = true;
    writeJson(CACHE_KEY, prof);
    pruneConfirmedBuys(prof);
    var effectiveCoins = Math.max(0, (prof.coins || 0) - pendingSpend()) + queuedEst();
    if (P.api && P.api.apply) P.api.apply(prof, wRef, awarded, effectiveCoins, limited);
    flushEncy();
    if (prof.needsTutorial === false) lsSet(TUTORIAL_PENDING_PREFIX + prof.id, "");
    else flushTutorialResolution();
    P.flushShopAdClicks();
  }

  function handleStatus(res: any): boolean {
    if (isLocked() && (!res.ok || !res.data || !res.data.ok)) return false;
    if (res.status === 503 || (res.data && res.data.error === "PROFILE_UNAVAILABLE")) {
      P.st = "unavailable";
      return false;
    }
    if (!res.ok || !res.data || !res.data.ok) {
      if (res.status === 0 || res.status >= 500) P.st = "offline";
      return false;
    }
    return true;
  }

  function scheduleRetry(delayMs: number) {
    if (isLocked() || typeof setTimeout === "undefined") return;
    if (P.retryTimer) { clearTimeout(P.retryTimer); P.retryTimer = 0; }
    var d = Math.max(250, delayMs);
    P.retryTimer = setTimeout(function () {
      P.retryTimer = 0;
      P.flush();
    }, d);
  }

  function retryProfile() {
    var wait = P.backoffMs;
    P.backoffMs = Math.min(60000, wait * 2);
    scheduleRetry(wait);
  }

  function localCampaign() {
    var s = P.api && P.api.save ? P.api.save() : null;
    var mapBest = (s && s.mapBest && typeof s.mapBest === "object") ? s.mapBest : {};
    var open: any = {};
    var owned = (s && s.owned && typeof s.owned === "object") ? s.owned : {};
    for (var k in owned) if (owned[k] && String(k).indexOf("map:") === 0) open[k] = 1;
    return {
      mapBest: mapBest,
      open: open,
      campaignEpoch: Math.max(0, Math.floor(Number(s && s.campaignEpoch) || 0))
    };
  }
  function applyCampaignProfile(res: any, fallback: any) {
    if (isLocked()) return null;
    if (res.status === 409 && res.data && res.data.error === "CAMPAIGN_STALE" && res.data.profile) {
      P.st = "ready";
      applyProfile(res.data.profile);
      return res.data.profile;
    }
    if (!handleStatus(res) || !res.data || !res.data.profile) {
      if (fallback) { P.st = "ready"; applyProfile(fallback); }
      return fallback;
    }
    P.st = "ready";
    applyProfile(res.data.profile);
    return res.data.profile;
  }
  function syncCampaign(token: string, fallback: any, bodySnap?: any) {
    var body = bodySnap || localCampaign();
    return req("POST", "/api/profile/campaign", body, token).then(function (res: any) {
      return applyCampaignProfile(res, fallback);
    });
  }
  function syncMigrate(token: string, prof: any) {
    if (isLocked()) return Promise.resolve(null);
    var s = P.api && P.api.save ? P.api.save() : null;
    var purchases = (s && s.owned && typeof s.owned === "object") ? s.owned : {};
    var best = s && typeof s.best === "number" ? Math.max(0, Math.floor(s.best)) : 0;
    var migrated = !prof || prof.migratedAt;
    var step = migrated
      ? Promise.resolve(prof)
      : req("POST", "/api/profile/migrate", { purchases: purchases, best: best }, token).then(function (res: any) {
        if (!handleStatus(res)) return null;
        return res.data.profile;
      });
    return step.then(function (ready: any) {
      if (!ready || isLocked()) return null;
      return syncCampaign(token, ready);
    });
  }

  function createGuest() {
    /* The save at the moment the request leaves. A newer save means this guest
       belongs to a wallet we already discarded, so its token must not come back. */
    var stamp = lsGet("hoppak_save");
    var startParam = registrationLanding.startParam || new URLSearchParams(readInitData()).get("start_param") || "";
    return req("POST", "/api/profile/guest", { ...registrationLanding, startParam }).then(function (res: any) {
      if (!handleStatus(res)) return null;
      if (lsGet("hoppak_save") !== stamp) return null;
      if (res.data.session === "cookie" && isPlainBrowser()) {
        setCookieSession(true);
        dropToken(getToken());
        return { token: "", profile: res.data.profile };
      }
      if (res.data.token) setToken(res.data.token);
      return { token: res.data.token || getToken(), profile: res.data.profile };
    });
  }
  function ensureProfile(deferMigration = false) {
    if (isLocked()) return Promise.resolve(null);
    var base = apiOrigin();
    if (!base || typeof fetch === "undefined") {
      P.st = "offline";
      return Promise.resolve(null);
    }
    P.st = "syncing";
    var tok = getToken();
    var finish = function (token: string, prof: any) {
      var previous = profileId() || readJson(CACHE_KEY, null)?.id;
      if (previous && previous !== prof.id) adoptProfile(prof);
      P.sessionKey = sessionKey();
      return deferMigration ? Promise.resolve(prof) : syncMigrate(token, prof);
    };
    var finishCookie = function (profile: any) {
      setCookieSession(true);
      dropToken(getToken());
      return finish("", profile);
    };
    var finishResponse = function (token: string, data: any) {
      return data.session === "cookie" && isPlainBrowser()
        ? finishCookie(data.profile) : finish(token, data.profile);
    };
    var fromCookie = function () {
      return req("GET", "/api/profile").then(function (res: any) {
        if (isLocked()) return null;
        if (res.ok && res.data && res.data.ok && res.data.profile) {
          return finishCookie(res.data.profile);
        }
        if (res.status === 401) setCookieSession(false);
        else handleStatus(res);
        return null;
      });
    };
    var recoverBrowser = function () {
      if (isTelegramProf(P.profile || readJson(CACHE_KEY, null))) {
        P.st = "offline";
        return Promise.resolve(null);
      }
      return createGuest().then(function (made: any) {
        return made ? finish(made.token, made.profile) : null;
      });
    };
    if (isPlainBrowser() && hasCookieSession()) {
      return fromCookie().then(function (prof: any) {
        if (prof || isLocked() || hasCookieSession()) return prof;
        /* A linked profile stays available for sign-in even if its cookie expired. */
        if (!tok) return recoverBrowser();
        return req("GET", "/api/profile", undefined, tok).then(function (res: any) {
          if (isLocked()) return null;
          if (!handleStatus(res) || !res.data || !res.data.profile) {
            if (res.status !== 401) return null;
            dropToken(tok);
            return recoverBrowser();
          }
          return finishResponse(tok, res.data);
        });
      });
    }
    if (tok) {
      return req("GET", "/api/profile", undefined, tok).then(function (res: any) {
        if (isLocked()) return null;
        if (replaced(res.status, res.data) || res.status === 401) {
          var newer = getToken();
          if (newer && newer !== tok && !P.adopted) {
            /* Another tab of this browser logged in again meanwhile: use its token, don't make a second guest. */
            P.adopted = true;
            return ensureProfile(deferMigration);
          }
          if (isPlainBrowser() && hasCookieSession()) {
            dropToken(tok);
            return fromCookie().then(function (prof: any) {
              if (prof || isLocked() || hasCookieSession()) return prof;
              return recoverBrowser();
            });
          }
          if (replaced(res.status, res.data)) return null;
          var cached = P.profile || readJson(CACHE_KEY, null);
          if (cached && cached.telegramId) {
            noteReplaced(tok, cached);
            return null;
          }
          dropToken(tok);
          return createGuest().then(function (made: any) {
            if (!made) return null;
            return finish(made.token, made.profile);
          });
        }
        if (!handleStatus(res)) return null;
        return finishResponse(tok, res.data);
      });
    }
    if (isPlainBrowser()) {
      return fromCookie().then(function (prof: any) {
        if (prof || isLocked()) return prof;
        return recoverBrowser();
      });
    }
    return createGuest().then(function (made: any) {
      if (!made) return null;
      return finish(made.token, made.profile);
    });
  }

  function syncRecords(tok: string): Promise<void> {
    if (isLocked() || (!tok && !hasCookieSession())) return Promise.resolve();
    return req("POST", "/api/profile/campaign", localCampaign(), tok).then(function (res: any) {
      if (isLocked()) return;
      if (res.status === 404 || res.status === 405 || res.status === 501) return;
      applyCampaignProfile(res, null);
    }, function () { return; });
  }
  function flushBuysOnce(tok: string): Promise<void> {
    if (isLocked() || P.buySupported === false) return Promise.resolve();
    var buys = getPendingBuys();
    if (!buys.length || (!tok && !hasCookieSession())) return Promise.resolve();
    var item = buys[0];
    return req("POST", "/api/profile/buy", { key: item.key, progressResetAt: item.progressResetAt }, tok).then(function (res: any) {
      if (isLocked() || replaced(res.status, res.data) || applyProgressConflict(res)) return;
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        P.buySupported = false;
        return;
      }
      if (res.status === 401) {
        dropToken(tok);
        return;
      }
      if (res.status === 400) {
        // INVALID_ITEM or INSUFFICIENT_COINS — drop the optimistic buy and put the server wallet back.
        var cur = getPendingBuys().filter(function (x: any) { return x && x.key !== item.key; });
        setPendingBuys(cur);
        var rolled = P.profile;
        if (res.data && typeof res.data.coins === "number") {
          rolled = Object.assign({}, P.profile || {}, { coins: Math.max(0, Math.floor(res.data.coins)) });
          if (!rolled.purchases) rolled.purchases = {};
        }
        if (rolled) applyProfile(rolled);
        return flushBuysOnce(tok);
      }
      if (!handleStatus(res)) return;
      P.buySupported = true;
      P.st = "ready";
      var rest = getPendingBuys().filter(function (x: any) { return x && x.key !== item.key; });
      setPendingBuys(rest);
      applyProfile(res.data.profile);
      if (rest.length) return flushBuysOnce(tok);
    });
  }

  var startInflight: any = {};
  var startDone: any = {};
  function clearRunStart(id: string) {
    delete startDone[id];
    delete startInflight[id];
  }
  const runClickIds = new Map<string, string>();
  const clickStorageKey = "hoppak_umberstats_click";
  let activeClickId = "";
  function recordAdLanding() {
    if (typeof window === "undefined" || !isPlainBrowser() || apiOrigin() !== window.location.origin) return;
    const urlClickId = new URLSearchParams(window.location.search).get("cid");
    try { activeClickId = sessionStorage.getItem(clickStorageKey) || ""; } catch (_e) {}
    if (!activeClickId && urlClickId && /^[a-zA-Z0-9._~-]{1,128}$/.test(urlClickId)) {
      activeClickId = urlClickId;
      try { sessionStorage.setItem(clickStorageKey, activeClickId); } catch (_e) {}
    }
    if (activeClickId) void req("POST", "/api/profile/acquisition/umberstats", { cid: activeClickId }, undefined, true);
  }
  function postStart(id: string, map: string, hero: number, tok: string, resetAt: string, clickId?: string) {
    return req("POST", "/api/run/start", {
      runId: id, map: map || "", hero: hero == null ? 0 : hero, progressResetAt: resetAt,
      umberstatsClickId: clickId,
    }, tok).then(function (res: any) {
      if (res?.ok && res.data?.ok && (runOwners.has(id) || getRunQueue().some(run => run.runId === id))) startDone[id] = 1;
      return res;
    });
  }
  function markStarted(runId: string) {
    startDone[runId] = 1;
    var q = getRunQueue();
    var changed = false;
    for (var i = 0; i < q.length; i++) if (q[i] && q[i].runId === runId && !q[i].started) { q[i].started = 1; changed = true; }
    if (changed) setRunQueue(q);
  }
  /** Start must land before finish, including after a reload. A 404 means an old server without the route. */
  function ensureStart(head: any, tok: string) {
    if (!head || !head.runId) return Promise.resolve("nostart");
    if (head.started) startDone[head.runId] = 1;
    if (startDone[head.runId]) return Promise.resolve("ok");
    var pending = startInflight[head.runId] || Promise.resolve(null);
    return pending.then(function (res: any) {
      if (startDone[head.runId]) { markStarted(head.runId); return "ok"; }
      if (res && (res.status === 404 || res.status === 405 || res.status === 501)) return "skip";
      if (applyProgressConflict(res)) return "reset";
      if (res && res.status === 401) return "auth";
      if (isLocked()) return "locked";
      if (!tok && !hasCookieSession()) return "later";
      return postStart(head.runId, head.map || "", head.hero, tok, head.progressResetAt || "",
        head.umberstatsClickId ?? runClickIds.get(head.runId)).then(function (again: any) {
        if (applyProgressConflict(again)) return "reset";
        if (startDone[head.runId]) { markStarted(head.runId); return "ok"; }
        if (again && (again.status === 404 || again.status === 405 || again.status === 501)) return "skip";
        if (again && again.status === 401) return "auth";
        return "later";
      });
    });
  }
  function worldOf(head: any) {
    if (!head) return null;
    const world = P.api?.world?.();
    return world?.runId === head.runId ? world : null;
  }
  function markRun(head: any, code: string) {
    var w = worldOf(head);
    if (w) w.limited = code;
  }
  function markQueued(code: string) {
    var q = getRunQueue();
    for (var i = 0; i < q.length; i++) markRun(q[i], code);
  }

  function flushRunsStep(tok: string, authRetried?: boolean): Promise<any> {
    var q = getRunQueue();
    if (!q.length) return Promise.resolve(null);
    var head = q[0];
    var body: any = {
      runId: head.runId,
      height: head.height,
      runCoins: head.runCoins,
      bonusCoins: head.bonusCoins,
      progressResetAt: head.progressResetAt,
    };
    if (head.mode) body.mode = head.mode;
    if (head.map) body.map = head.map;
    if (head.ver) body.ver = head.ver;
    if (head.cause) body.cause = head.cause;
    if (head.hero != null) body.hero = head.hero;
    if (typeof head.activeMs === "number") body.activeMs = head.activeMs;
    if (Number.isSafeInteger(head.eliminatedAt)) body.eliminatedAt = head.eliminatedAt;
    if (head.dailyEvents) body.dailyEvents = head.dailyEvents;
    if (worldOf(head)) body.dailyProgress = true;
    if (head.matchId) body.matchId = head.matchId;
    if (typeof HOP_STAGING !== "undefined" && HOP_STAGING) body.autoLevelRewards = true;

    var start = isLocked() ? Promise.resolve("locked") : ensureStart(head, tok);
    return start.then(function (started: string) {
      if (started === "reset") return null;
      if (started === "later" && !isLocked()) {
        markRun(head, "OFFLINE");
        var waitS = P.backoffMs;
        P.backoffMs = Math.min(60000, P.backoffMs * 2);
        scheduleRetry(waitS);
        return null;
      }
      return req("POST", "/api/run/finish", body, tok);
    }).then(function (res: any) {
      if (!res || replaced(res.status, res.data) || applyProgressConflict(res)) return null;
      if (res.status === 401) {
        if (isLocked()) return null;
        dropToken(tok);
        if (!authRetried) {
          return ensureProfile().then(function () {
            var nt = getToken();
            return (nt || hasCookieSession()) ? flushRunsStep(nt, true) : null;
          });
        }
        return null;
      }
      if (res.status === 429 || (res.data && res.data.error === "RATE_LIMIT")) {
        markRun(head, "FAST");
        scheduleRetry(P.backoffMs);
        return null;
      }
      if (res.status === 400) {
        var dropped = getRunQueue().filter(function (x: any) { return x && x.runId !== head.runId; });
        setRunQueue(dropped);
        if (P.profile) applyProfile(P.profile, worldOf(head), 0, "REJECTED");
        else markRun(head, "REJECTED");
        clearRunStart(head.runId);
        return dropped.length ? flushRunsStep(tok, authRetried) : null;
      }
      if (isLocked() && (!res.ok || !res.data || !res.data.ok)) return null;
      if (!handleStatus(res)) {
        markRun(head, "OFFLINE");
        var wait = P.backoffMs;
        P.backoffMs = Math.min(60000, P.backoffMs * 2);
        scheduleRetry(wait);
        return null;
      }
      P.backoffMs = 5000;
      var curQ = getRunQueue();
      if (curQ.length && curQ[0].runId === head.runId) curQ.shift();
      else curQ = curQ.filter(function (x: any) { return x && x.runId !== head.runId; });
      setRunQueue(curQ);
      if (!isLocked()) P.st = "ready";
      var done = worldOf(head);
      if (done && Array.isArray(res.data.dailyProgress)) done.dailyProgress = res.data.dailyProgress;
      if (done && res.data.profile?.progression && res.data.xpGained > 0) {
        done.careerXp = res.data.xpGained;
        done.careerProgress = res.data.profile.progression;
      }
      if (res.data.levelRewards?.length && res.data.profile?.id) {
        levelNotices.push({ owner: res.data.profile.id, rewards: res.data.levelRewards });
      }
      clearRunStart(head.runId);
      applyProfile(res.data.profile, done, res.data.awarded, res.data.limited || "");
      if (curQ.length) return flushRunsStep(tok, authRetried);
      return res.data;
    });
  }

  function flushAll(allowInit: boolean) {
    if (isLocked()) return hasVerifiedSession() ? flushRunsStep(getToken(), true) : Promise.resolve(null);
    var base = apiOrigin();
    if (!base || typeof fetch === "undefined") {
      P.st = "offline";
      return Promise.resolve(null);
    }
    if (allowInit && !P.live) return bootstrapProfile(readWidgetAuthFromUrl());
    if (allowInit && !hasVerifiedSession()) {
      return refreshSharedSession().then(function (prof: any) { return prof ? flushAll(false) : null; });
    }
    if (!hasVerifiedSession()) {
      if (getRunQueue().length || getPendingBuys().length) {
        markQueued("OFFLINE");
        retryProfile();
      }
      return Promise.resolve(null);
    }
    var tok = getToken();
    /* Records land before a queued map purchase, so the goal check sees this device's best. */
    return flushStartingBonusIntents()
      .then(function () { return syncRecords(tok); })
      .then(function () { return flushBuysOnce(tok); })
      .then(function () { return flushRunsStep(tok); });
  }

  function enqueue(fn: any) {
    var prev = P.queue || Promise.resolve(null);
    var next = prev.then(function () { return fn(); }, function () { return fn(); });
    P.queue = next;
    return next;
  }

  function canRetryTelegram(): boolean {
    return !!readInitData() && !P.tgTried && !isTelegramProf(P.profile);
  }

  function bootstrapProfile(widget: any) {
    function afterAuth(auth: any, fallback?: any) {
      return syncMigrate(getToken(), auth?.profile || P.profile || fallback).then(function (prof: any) {
        return auth && (getRunQueue().length || getPendingBuys().length) ? flushAll(false) : prof;
      });
    }
    /* The signed callback can establish a fresh session after the old cookie was rotated. */
    async function recoverLockedSession() {
      if (widget) {
        const auth = await widgetAuth(getToken(), widget);
        return auth ? afterAuth(auth) : null;
      }
      if (!readInitData() && !isPlainBrowser()) await waitTelegramSdk();
      const initData = readInitData();
      if (!initData) return flushAll(false);
      const auth = await telegramAuth(initData, getToken(), true);
      return auth ? afterAuth(auth) : null;
    }
    if (isLocked()) return recoverLockedSession();
    return ensureProfile(!!readInitData()).then(function (prof: any) {
      if (isLocked()) return recoverLockedSession();
      if (!prof) {
        if (widget) return widgetAuth(getToken(), widget).then(function (auth: any) {
          return auth ? afterAuth(auth) : null;
        });
        var cached = readJson(CACHE_KEY, null);
        if (cached && !P.profile) P.profile = cached;
        var hasQueuedProgress = getRunQueue().length || getPendingBuys().length;
        if (hasQueuedProgress) markQueued("OFFLINE");
        if (!isPlainBrowser() || hasQueuedProgress ||
            (profileId() && startingBonusIntentKeys(profileId()).size)) retryProfile();
        return null;
      }
      adoptProfile(prof);
      return flushAll(false).then(function () {
        if (isLocked()) return widget ? recoverLockedSession() : null;
        var finish = function (auth: any) { return afterAuth(auth, prof); };
        if (widget) return widgetAuth(getToken(), widget).then(finish);
        if (prof.telegramId || hasCookieSession()) return finish(null);
        return tryTelegramAuth(getToken()).then(finish);
      });
    });
  }

  P.init = function (api: any) {
    P.api = api;
    recordAdLanding();
    var cachedOwner = readJson(CACHE_KEY, null);
    if (cachedOwner?.id) {
      if (!P.profile) P.profile = cachedOwner;
      movePendingProgress("", cachedOwner.id);
    }
    if (api.legacyEncy) {
      var legacy = api.legacyEncy();
      if (legacy.length && cachedOwner && cachedOwner.id) {
        for (var kind of legacy) pendingEncy(cachedOwner.id).add(kind);
        savePendingEncy(cachedOwner.id);
        api.clearLegacyEncy();
      } else if (legacy.length) api.unassignLegacyEncy();
    }
    /* Visible before the queued ensureProfile runs, so a waiter does not treat "idle" as ready. */
    if (apiOrigin() && !isLocked()) P.st = "syncing";
    if (!P.onlineBound && typeof window !== "undefined" && window.addEventListener) {
      P.onlineBound = true;
      window.addEventListener("online", function () {
        P.backoffMs = 5000;
        P.flush();
        flushEncy();
      });
      window.addEventListener("pagehide", function (event) {
        if (event.persisted) return;
        for (var key of activeStartingBonuses) saveStartingBonusIntent(key, "cancel");
        activeStartingBonuses.clear();
      });
      window.addEventListener("storage", function (event) {
        if (![TOKEN_KEY, COOKIE_FLAG, COOKIE_REV_KEY, LOCK_KEY].includes(event.key) || hasVerifiedSession()) return;
        enqueue(function () {
          if (!hasVerifiedSession()) return refreshSharedSession().then(function (prof: any) {
            if (prof && (getRunQueue().length || getPendingBuys().length)) return flushAll(false);
          });
        });
      });
    }
    P.booting = true;
    return enqueue(function () {
      if (hasSession() && lsGet(LOCK_KEY)) {
        if (cachedOwner?.id) P.sessionKey = sessionKey();
        noteReplaced(getToken());
      }
      return bootstrapProfile(readWidgetAuthFromUrl());
    }).finally(function () {
      P.booting = false;
      if (isLocked()) P.api?.sessionReplaced?.();
      else if (P.live) P.beat();
    });
  };

  P.beginRun = function (map: string, hero: number, roomInstance?: string, round?: number) {
    if (isLocked()) return "";
    // The receipt key pairs the run ID with the player's ID on the server.
    var id = roomInstance && /^[a-f0-9]{16}$/.test(roomInstance) &&
      typeof round === "number" && Number.isSafeInteger(round) && round > 0
      ? "room_" + roomInstance + "_" + round.toString(36)
      : makeRunId();
    runOwners.set(id, profileId());
    const resetAt = progressMarker();
    runProgressMarkers.set(id, resetAt);
    if (activeClickId) runClickIds.set(id, activeClickId);
    var tok = getToken();
    if (hasVerifiedSession()) startInflight[id] = postStart(id, map || "", hero, tok, resetAt, activeClickId || undefined);
    return id;
  };

  function consumableOrders() {
    var orders = readJson(ORDERS_KEY, {});
    return orders && typeof orders === "object" && !Array.isArray(orders) ? orders : {};
  }
  function orderIndex(key: string) { return (P.profile && P.profile.id || "") + ":" + key; }
  P.pendingConsumable = function (key: string) {
    return P.profile && consumableOrders()[orderIndex(key)];
  };
  function postConsumable(path: string, body: any, tok: string) {
    return req("POST", path, body, tok).then(function (res: any) {
      return (res.status === 0 || res.status >= 500) && !isLocked() ? req("POST", path, body, tok) : res;
    });
  }

  var activeStartingBonuses = new Set<string>();
  var startingBonusIntents = new Map<string, string>();
  var startingBonusTab = makeRunId();
  try {
    var bonusTabKey = "hoppak_starting_bonus_tab";
    startingBonusTab = sessionStorage.getItem(bonusTabKey) || startingBonusTab;
    sessionStorage.setItem(bonusTabKey, startingBonusTab);
  } catch (_e) {}

  function saveStartingBonusIntent(key: string, intent: string) {
    if (intent) startingBonusIntents.set(key, intent);
    else startingBonusIntents.delete(key);
    lsSet(key, intent);
  }

  function startingBonusIntentKeys(owner: string) {
    var prefix = STARTING_BONUS_PREFIX + owner + ":";
    var keys = new Set(Array.from(startingBonusIntents.keys()).filter(key => key.startsWith(prefix)));
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var stored = localStorage.key(i);
        if (stored?.startsWith(prefix)) keys.add(stored);
      }
    } catch (_e) {}

    return keys;
  }

  async function flushStartingBonusIntents() {
    var owner = profileId();
    if (!owner || !hasVerifiedSession() || isLocked()) return;
    var prefix = STARTING_BONUS_PREFIX + owner + ":";
    for (var key of startingBonusIntentKeys(owner)) {
      if (activeStartingBonuses.has(key)) continue;
      if (profileId() !== owner || !hasVerifiedSession() || isLocked()) return;
      var intent = lsGet(key) || startingBonusIntents.get(key);
      // An unfinished setup restored in this tab belonged to its previous page.
      if (intent === "awaiting:" + startingBonusTab) {
        intent = "cancel";
        saveStartingBonusIntent(key, intent);
      }
      if (intent !== "confirm" && intent !== "cancel") continue;
      var res = await req("POST", "/api/run/" + intent + "-starting-bonuses",
        { runId: key.slice(prefix.length) }, getToken(), true);
      if (profileId() !== owner || !hasVerifiedSession() || isLocked()) return;
      if (res.ok && res.data?.ok && res.data.profile?.id === owner) {
        saveStartingBonusIntent(key, "");
        applyProfile(res.data.profile);
      } else if (applyProgressConflict(res) || [400, 404, 405].includes(res.status)) {
        saveStartingBonusIntent(key, "");
      } else {
        scheduleRetry(P.backoffMs);
        return;
      }
    }
  }
  P.buyConsumable = function (key: string, quantity: number) {
    var owner = profileId();
    return enqueue(function () {
      var tok = getToken();
      if (isLocked() || !owner || owner !== profileId() || !hasVerifiedSession()) return false;
      var index = orderIndex(key);
      var orders = consumableOrders();
      var order = orders[index] || { requestId: makeRunId(), key, quantity, progressResetAt: progressMarker() };
      orders[index] = order;
      writeJson(ORDERS_KEY, orders);
      return postConsumable("/api/profile/buy", order, tok).then(function (res: any) {
        if (applyProgressConflict(res)) return false;
        var ok = handleStatus(res) && res.data.profile;
        if (ok || res.status === 400 || res.status === 404) {
          var current = consumableOrders();
          if (current[index] && current[index].requestId === order.requestId) delete current[index];
          writeJson(ORDERS_KEY, current);
        }
        if (ok) applyProfile(res.data.profile);
        return !!ok;
      });
    });
  };

  P.useStartingBonuses = function (w: any, hero: number, keys: string[]) {
    return enqueue(async function () {
      var tok = getToken();
      var owner = profileId();
      if (isLocked() || !w.runId || w.startingBonusesAbandoned || w.paid ||
          (runOwners.has(w.runId) && runOwners.get(w.runId) !== owner)) return false;
      if (!owner || !hasVerifiedSession()) return null;
      var status = await ensureStart({ runId: w.runId, map: w.map, hero, progressResetAt: runProgressMarkers.get(w.runId) }, tok);
      if (status === "later") return null;
      if (status !== "ok" || w.startingBonusesAbandoned || w.paid || isLocked() ||
          profileId() !== owner || !hasVerifiedSession()) return false;
      var key = w.startingBonusIntent || (STARTING_BONUS_PREFIX + owner + ":" + w.runId);
      if (!w.startingBonusIntent) {
        w.startingBonusIntent = key;
        activeStartingBonuses.add(key);
        saveStartingBonusIntent(key, "awaiting:" + startingBonusTab);
      }
      var res = await postConsumable("/api/run/starting-bonuses", { runId: w.runId, keys: keys }, tok);
      if (w.startingBonusesAbandoned || !activeStartingBonuses.has(key) || isLocked() ||
          profileId() !== owner || !hasVerifiedSession()) return false;
      if (!handleStatus(res) || res.data.profile?.id !== owner || !Array.isArray(res.data.used)) return null;
      applyProfile(res.data.profile);
      var boostHeight = keys.includes(START_BOOST_KEY) ? START_BOOST_HEIGHT : 0;
      return res.data.startHeightM === boostHeight && res.data.used.length === keys.length &&
        keys.every(function (item) { return res.data.used.includes(item); }) ? true : null;
    });
  };

  P.settleStartingBonuses = function (w: any, confirm: boolean) {
    if (!confirm) w.startingBonusesAbandoned = true;
    var key = w.startingBonusIntent;
    if (!key || !activeStartingBonuses.delete(key)) return;
    saveStartingBonusIntent(key, confirm ? "confirm" : "cancel");
    enqueue(flushStartingBonusIntents);
  };

  P.useSecondLife = function (w: any, hero: number) {
    return enqueue(function () {
      var tok = getToken();
      if (isLocked() || !w.runId || !hasVerifiedSession() ||
        (runOwners.has(w.runId) && runOwners.get(w.runId) !== profileId())) return false;
      return ensureStart({ runId: w.runId, map: w.map, hero, progressResetAt: runProgressMarkers.get(w.runId) }, tok).then(function (status: string) {
        if (status !== "ok" || isLocked() || w.paid) return false;
        var body = { runId: w.runId };
        return req("POST", "/api/run/second-life", body, tok).then(function (res: any) {
          return res.status === 0 && !isLocked() && !w.paid ? req("POST", "/api/run/second-life", body, tok) : res;
        }).then(function (res: any) {
          if (!handleStatus(res) || !res.data.profile) return false;
          applyProfile(res.data.profile);
          return res.data.used === true;
        });
      });
    });
  };

  P.finishRun = function (height: number, runCoins: number, bonusCoins: number, worldRef?: any, meta?: any) {
    var h = Math.max(0, Math.floor(Number(height) || 0));
    var c = Math.max(0, Math.floor(Number(runCoins) || 0));
    var b = Math.max(0, Math.floor(Number(bonusCoins) || 0));
    var pre = meta && typeof meta.awarded === "number" ? Math.max(0, Math.floor(meta.awarded)) : computeAward(h, c, b).awarded;
    var runId = meta?.runId || "";
    var owner = runOwners.get(runId) ?? profileId();
    const resetAt = runProgressMarkers.get(runId) ?? progressMarker();
    const clickId = runClickIds.get(runId);
    runOwners.delete(runId);
    runProgressMarkers.delete(runId);
    runClickIds.delete(runId);
    if (owner === profileId() && resetAt !== progressMarker()) {
      clearRunStart(runId);
      return Promise.resolve(null);
    }
    var item: any = {
      runId: runId,
      owner: owner,
      progressResetAt: resetAt,
      umberstatsClickId: clickId,
      hero: meta && meta.hero != null ? meta.hero : 0,
      height: h,
      runCoins: c,
      bonusCoins: b,
      mode: (meta && meta.mode) || "solo",
      map: (meta && meta.map) || "",
      ver: (meta && meta.ver) || "",
      cause: (meta && meta.cause) || "",
      activeMs: worldRef && Number.isFinite(worldRef.activeTicks) ? Math.round(worldRef.activeTicks * (worldRef.step ?? STEP) * 1000) : undefined,
      eliminatedAt: worldRef?.eliminatedAt,
      dailyEvents: worldRef && worldRef.dailyEvents,
      matchId: worldRef?.netRanked?.id,
      estAward: pre,
      createdAt: Date.now()
    };
    var q = getRunQueue(owner);
    q.push(item);
    setRunQueue(q, owner);
    return enqueue(function () { return flushAll(true); });
  };

  P.buy = function (key: string, price: number) {
    if (!key || isLocked()) return Promise.resolve(null);
    var buys = getPendingBuys();
    var found = false;
    for (var i = 0; i < buys.length; i++) if (buys[i] && buys[i].key === key) { found = true; break; }
    if (!found) {
      buys.push({ owner: profileId(), key, price: Math.max(0, Math.floor(Number(price) || 0)), at: Date.now(),
        progressResetAt: progressMarker() });
      setPendingBuys(buys);
    }
    return enqueue(function () {
      if (P.buySupported === false) return null;
      var base = apiOrigin();
      if (!base || typeof fetch === "undefined") { P.st = "offline"; return null; }
      if (!hasVerifiedSession()) return flushAll(true);
      return flushBuysOnce(getToken());
    });
  };

  P.flush = function () {
    return enqueue(function () {
      if (!isLocked() && canRetryTelegram() && (!P.live || hasVerifiedSession())) return bootstrapProfile(null);
      return flushAll(true);
    });
  };

  function profileFeature(path: string, body?: any) {
    if (!hasVerifiedSession() || isLocked() || !P.live) return Promise.resolve({ ok: false, data: null });
    var owner = P.profile && P.profile.id;
    return req(body === undefined ? "GET" : "POST", path, body, getToken()).then(function (res: any) {
      if (isLocked() || !P.profile || owner !== P.profile.id) return { ok: false, data: null };
      return res;
    });
  }

  P.chestOwner = profileId;
  P.chestRequestId = makeRunId;
  P.chestState = function () { return profileFeature("/api/profile/chests"); };
  P.chestAction = function (action: "open" | "ad-start" | "ad-claim", kind: "day" | "week", owner: string, requestId: string) {
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return { ok: false, data: null };
      const send = () => profileFeature("/api/profile/chests/" + action, { owner, kind, requestId });
      let response = await send();
      if (!response.ok && (!("status" in response) || !response.status) && owner === profileId()) response = await send();
      if (response.ok && response.data?.profile?.id === owner && owner === profileId()) {
        applyProfile(response.data.profile);
      }
      return response;
    });
  };

  P.heroUpgradeState = function () {
    const owner = profileId();
    return enqueue(function () {
      if (!owner || owner !== profileId()) return { ok: false, data: null };
      return profileFeature("/api/profile/hero-upgrades");
    });
  };

  P.upgradeHero = function (hero: string, star: number, expectedCoins: number) {
    const owner = profileId();
    const progressResetAt = progressMarker();
    return enqueue(async function () {
      if (!owner || owner !== profileId() || progressResetAt !== progressMarker()) return { ok: false, data: null };
      const send = () => profileFeature("/api/profile/hero-upgrades", { owner, hero, star, expectedCoins, progressResetAt });
      let response = await send();
      if (!response.ok && !response.status && owner === profileId()) response = await send();
      if (!applyProgressConflict(response) && response.ok && response.data?.profile?.id === owner) {
        applyProfile(response.data.profile);
      }
      return response;
    });
  };

  P.resetProgressTarget = function () {
    const profile = P.profile;
    return profile && { owner: profile.id, epoch: profile.campaignEpoch || 0 };
  };

  P.resetProgress = function (target: { owner: string; epoch: number } | null) {
    return enqueue(async function () {
      if (!target || target.owner !== profileId()) return false;
      const res = await profileFeature("/api/profile/reset-progress", target);
      if (applyProgressConflict(res) || !res.ok || !res.data?.profile?.progressResetAt) return false;
      applyProfile(res.data.profile);
      return true;
    });
  };

  P.tutorialPending = function () {
    var profile = P.profile;
    if (typeof profile?.needsTutorial !== "boolean") return null;
    return profile.needsTutorial && !tutorialResolvedHere.has(profile.id) &&
      !lsGet(TUTORIAL_PENDING_PREFIX + profile.id);
  };

  P.resolveTutorial = function () {
    var profile = P.profile;
    if (!profile?.needsTutorial) return;
    tutorialResolvedHere.add(profile.id);
    lsSet(TUTORIAL_PENDING_PREFIX + profile.id, "1");
    flushTutorialResolution();
  };

  function flushTutorialResolution() {
    var profile = P.profile;
    if (!profile?.needsTutorial || !P.live || !hasSession() || isLocked()) return;
    var owner = profile.id;
    var key = TUTORIAL_PENDING_PREFIX + owner;
    if (tutorialSaving.has(owner) || (!tutorialResolvedHere.has(owner) && !lsGet(key))) return;
    tutorialSaving.add(owner);
    profileFeature("/api/profile/tutorial/resolve", { owner: owner }).then(function (res: any) {
      if (!res.ok || !res.data?.ok) return;
      lsSet(key, "");
      P.profile.needsTutorial = false;
      writeJson(CACHE_KEY, P.profile);
    }).finally(function () { tutorialSaving.delete(owner); });
  }
  P.runStats = function () { return enqueue(function () { return profileFeature("/api/profile/stats"); }); };
  var feedbackDraft: { message: string; requestId: string } | null = null;
  P.sendFeedback = async function (message: string) {
    if (feedbackDraft?.message !== message) feedbackDraft = { message, requestId: makeRunId() };
    var submission = feedbackDraft;
    var response = await profileFeature("/api/profile/feedback", submission);
    var sent = response.ok && response.data?.ok === true;
    if (sent && submission === feedbackDraft) feedbackDraft = null;
    return sent;
  };
  const shopAdPrefix = "hoppak_shop_ad_click:";
  type ShopAdClick = { id: string; owner: string; offer: string };
  const shopAdMemory = new Map<string, ShopAdClick>();
  let sendingShopAdClicks = false;

  P.recordShopAdClick = function (offer: string) {
    if (!apiOrigin() || isLocked() || (P.live && !hasVerifiedSession())) return;
    const click = { id: makeRunId(), owner: P.profile?.id || "", offer };
    shopAdMemory.set(click.id, click);
    writeJson(shopAdPrefix + click.id, click);
    P.flushShopAdClicks();
  };

  P.flushShopAdClicks = function () {
    const owner = P.profile?.id;
    if (sendingShopAdClicks || !owner || !hasVerifiedSession() || isLocked()) return;
    const pending = new Map(shopAdMemory);
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(shopAdPrefix)) continue;
        const click = readJson(key, null);
        if (click && typeof click.id === "string" && typeof click.offer === "string") pending.set(click.id, click);
      }
    } catch (_e) {}
    const clicks = [...pending.values()].filter(click => !click.owner || click.owner === owner).slice(0, 50);
    if (!clicks.length) return;
    for (const click of clicks) {
      click.owner = owner;
      writeJson(shopAdPrefix + click.id, click);
    }
    sendingShopAdClicks = true;
    profileFeature("/api/profile/shop/ad-clicks", { owner, clicks: clicks.map(({ id, offer }) => ({ id, offer })) })
      .then(function (res: any) {
        sendingShopAdClicks = false;
        if (!res.ok || !res.data?.ok) return;
        for (const click of clicks) {
          shopAdMemory.delete(click.id);
          lsSet(shopAdPrefix + click.id, "");
        }
        P.flushShopAdClicks();
      });
  };
  const shopAdRequests = new Map<string, string>();
  P.shopAdQuota = function () { return profileFeature("/api/profile/shop/ad-quota"); };
  P.startShopAd = async function (offer: string) {
    const owner = profileId();
    const key = owner + ":" + offer;
    const requestId = shopAdRequests.get(key) || makeRunId();
    shopAdRequests.set(key, requestId);
    const response = await profileFeature("/api/profile/shop/ad-start", { owner, offer, requestId });
    if (response.ok || ("status" in response && response.status >= 400 && response.status < 500)) {
      shopAdRequests.delete(key);
    }
    return response;
  };
  P.claimShopAd = async function (offer: string, requestId: string) {
    const owner = profileId();
    const claim = () => profileFeature("/api/profile/shop/ad-claim", { owner, offer, requestId });
    let result = await claim();
    if (!result.ok && (!("status" in result) || !result.status) && owner === profileId()) result = await claim();
    if (result.ok && result.data?.profile?.id === owner && owner === profileId()) applyProfile(result.data.profile);
    return result;
  };
  P.buyShopFragmentPack = function () {
    const owner = profileId(), requestId = makeRunId();
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return { ok: false, data: null };
      const buy = () => profileFeature("/api/profile/shop/fragment-pack", { owner, requestId });
      let result = await buy();
      if (!result.ok && (!("status" in result) || !result.status) && owner === profileId()) result = await buy();
      if (result.ok && result.data?.profile?.id === owner && owner === profileId()) applyProfile(result.data.profile);
      return result;
    });
  };
  P.changeShopSkin = function (hero: string, skin: string, buy: boolean) {
    const owner = profileId();
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return false;
      const result = await profileFeature("/api/profile/shop/skin", { owner, hero, skin, buy });
      if (!result.ok || result.data?.profile?.id !== owner || owner !== profileId()) return false;
      applyProfile(result.data.profile);
      return true;
    });
  };
  P.runVideoOffer = function () { return profileFeature("/api/profile/run-video"); };
  P.runVideo = function (runId: string, viewingId?: string) {
    const owner = profileId();
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return { ok: false, data: null };
      const path = viewingId ? "/api/profile/run-video/claim" : "/api/profile/run-video/start";
      const res = await profileFeature(path, { runId, viewingId });
      if (owner !== profileId()) return { ok: false, data: null };
      if (res.ok && res.data?.profile?.id === owner) applyProfile(res.data.profile);
      return res;
    });
  };

  P.dailyTasks = function (claim?: {id: number; day: string}) {
    if (!claim && P.live && !getRunQueue().length) return profileFeature("/api/profile/daily");
    var owner = profileId();
    return enqueue(async function () {
      if (claim && owner !== profileId()) return { ok: false, data: null };
      var res = await profileFeature(claim ? "/api/profile/daily/claim" : "/api/profile/daily", claim);
      if (res.ok && res.data?.profile) applyProfile(res.data.profile);
      return res;
    });
  };
  const levelNotices: { owner: string; rewards: any[] }[] = [];
  P.takeLevelRewards = function () {
    const owner = profileId();
    const rewards = levelNotices.filter(notice => notice.owner === owner).flatMap(notice => notice.rewards);
    levelNotices.length = 0;
    return rewards;
  };
  P.setAvatar = function (avatar: string) {
    const owner = profileId();
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return false;
      const res = await profileFeature("/api/profile/avatar", { owner, avatar });
      if (!res?.ok || !res.data?.profile || owner !== profileId()) return false;
      applyProfile(res.data.profile);
      return true;
    });
  };
  P.acknowledgeAvatars = function (owner: string, avatars: string[]) {
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return false;
      const res = await profileFeature("/api/profile/avatar/seen", { owner, avatars });
      if (!res?.ok || !res.data?.profile || owner !== profileId()) return false;
      applyProfile(res.data.profile);
      return true;
    });
  };
  P.progression = function (level?: number) {
    if (level === undefined) return profileFeature("/api/profile/progression");
    const owner = profileId();
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return { ok: false, data: null };
      const res = await profileFeature("/api/profile/progression/claim", { level, owner });
      if (res.ok && res.data?.profile) applyProfile(res.data.profile);
      return res;
    });
  };
  P.leaderboard = function (map: string) { return profileFeature("/api/profile/leaderboard?map=" + encodeURIComponent(map)); };
  P.ranked = function () { return profileFeature("/api/profile/ranked", {}); };
  P.duels = function () { return profileFeature("/api/profile/duels", {}); };
  P.duelHistory = function (before: string) { return profileFeature("/api/profile/duels/history", { before }); };
  P.duelReplay = function (matchId: string) { return profileFeature("/api/profile/duels/replay", { matchId }); };
  P.refillRanked = function (day: string, coins: number, single = false) {
    const owner = profileId();
    return enqueue(async function () {
      if (!owner || owner !== profileId()) return { ok: false, data: null };
      const key = "hoppak_ranked_ticket_order:" + owner;
      const requestId = single ? lsGet(key) || makeRunId() : undefined;
      if (requestId) lsSet(key, requestId);
      const body = { owner, day, coins, single, requestId };
      let res = await profileFeature("/api/profile/ranked/refill", body);
      if (requestId && res.status === 0 && owner === profileId()) {
        res = await profileFeature("/api/profile/ranked/refill", body);
      }
      if (requestId && lsGet(key) === requestId && (res.ok || (res.status >= 400 && res.status < 500))) lsSet(key, "");
      if (res.ok && res.data?.profile) applyProfile(res.data.profile);
      return res;
    });
  };
  P.rankedMinimums = function () { return req("GET", "/api/profile/ranked/minimums"); };
  P.social = function (action?: string, body?: any) {
    return profileFeature("/api/profile/social" + (action ? "/" + action : ""), body);
  };

  P.getToken = function () { return P.live && !hasVerifiedSession() ? "" : getToken(); };
  P.apiOrigin = apiOrigin;
  P.cachedCoins = function () {
    var cached = hasSession() && readJson(CACHE_KEY, null);
    return cached && typeof cached.coins === "number" ? Math.max(0, cached.coins) : 0;
  };
  P.computeAward = computeAward;
  P.noteAward = function () {};
  P.pendingBuyKeys = pendingBuyKeys;
  P.getState = function () {
    var prof = P.profile;
    return {
      st: P.st,
      profile: prof,
      tokenPresent: !!getToken() || hasCookieSession(),
      verified: P.live && hasVerifiedSession() && !isLocked(),
      queueLen: getRunQueue().length,
      pendingBuysLen: getPendingBuys().length,
      pendingSpend: pendingSpend(),
      queuedEst: queuedEst(),
      buySupported: P.buySupported,
      apiOrigin: apiOrigin(),
      tgTried: !!P.tgTried,
      telegramId: prof && prof.telegramId ? String(prof.telegramId) : "",
      auth: prof && prof.auth ? String(prof.auth) : (prof && prof.telegramId ? "telegram" : "guest"),
      displayName: prof && prof.displayName ? String(prof.displayName) : "",
      cookieSession: hasCookieSession(),
      plainBrowser: isPlainBrowser()
    };
  };
  P.isPlainBrowser = isPlainBrowser;
  P.hasCookieSession = hasCookieSession;
  P.loginTelegram = function () {
    if (isPlainBrowser()) return P.startTelegramWebLogin();
    return enqueue(function () {
      if (isLocked() || isTelegramProf(P.profile)) return null;
      P.tgTried = false;
      return bootstrapProfile(null).then(function (prof: any) {
        if (!isTelegramProf(prof) && !isLocked() && P.api?.say) P.api.say(t('kick.retry'));
        return prof;
      });
    });
  };
  P.startTelegramWebLogin = function () {
    if (!isPlainBrowser() || P.tgWebStarting) return Promise.resolve(null);
    P.tgWebStarting = true;
    try {
      if (window.sessionStorage) {
        window.sessionStorage.setItem("hoppak_tg_return", appBasePath());
        window.sessionStorage.setItem("hoppak_tg_registration_utm", JSON.stringify(registrationLanding.utm));
      }
    } catch (_e) {}
    return req("GET", "/api/auth/telegram-login").then(function (res: any) {
      if (!res.ok || !res.data || !res.data.botId) {
        P.tgWebStarting = false;
        if (P.api && P.api.say) P.api.say(t('profile.login_unavailable'));
        return;
      }
      var origin = "";
      try { origin = String(window.location.origin || ""); } catch (_e1) {}
      var url = "https://oauth.telegram.org/auth"
        + "?bot_id=" + encodeURIComponent(String(res.data.botId))
        + "&origin=" + encodeURIComponent(origin)
        + "&return_to=" + encodeURIComponent(widgetCallbackUrl());
      (window as any).location.href = url;
    }, function () {
      P.tgWebStarting = false;
      if (P.api && P.api.say) P.api.say(t('profile.login_failed'));
    });
  };
  P.logoutWeb = function () {
    if (!isPlainBrowser() || isLocked()) return Promise.resolve(null);
    return enqueue(function () {
      if (!hasVerifiedSession()) return null;
      return req("POST", "/api/auth/logout").then(function (res: any) {
        if (!res.ok || !res.data?.ok) {
          if (P.api?.say) P.api.say(t('err.connection'));
          return null;
        }
        registrationLanding = { utm: {}, startParam: "" };
        setCookieSession(false);
        dropToken(getToken());
        P.live = false;
        return createGuest().then(function (made: any) {
          if (!made) { retryProfile(); return null; }
          P.st = "ready";
          adoptProfile(made.profile);
          return made;
        });
      });
    });
  };
  return P;
})();
