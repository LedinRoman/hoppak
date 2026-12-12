function roomErrorText(code: string) {
  switch (code) {
    case "BUSY": return t('err.busy');
    case "NOT_FOUND": return t('err.not_found');
    case "IN_GAME": return t('err.in_game');
    case "KICKED": return t('err.kicked');
    case "GEN": return t('err.reload');
    case "FULL": return t('err.full');
    case "NOT_HOST": return t('err.not_host');
    case "BAD_PID": return t('err.bad_pid');
    case "BAD_MAP": return t('err.bad_map');
    case "NOT_READY": return t('err.not_ready');
    case "NEED_PLAYERS": return t('lobby.need_players');
    case "NO_ROOM": return t('err.no_room');
    case "INTERNAL": return t('err.internal');
    case "NO_SESSION": return t('err.room_closed');
    case "RANKED_SIGN_IN": return t('league.sign_in');
    case "RANKED_CAMPAIGN": return leagueRequirement();
    case "RANKED_NO_TICKETS": return t('league.no_tickets');
    case "RANKED_ACTIVE": return t('league.active');
    case "RANKED_ROLLOVER": return t('league.rollover');
    case "RANKED_HERO": return t('league.hero_unavailable');
    case "RANKED_UNAVAILABLE": return t('league.unavailable');
    case "DUEL_SIGN_IN": return t('duel.sign_in');
    case "DUEL_CAMPAIGN": return duelRequirement();
    case "DUEL_HERO": return t('league.hero_unavailable');
    case "DUEL_ACTIVE": return t('duel.active');
    case "DUEL_UNAVAILABLE": return t('duel.unavailable');
    default: return t('err.generic');
  }
}


/* ---------------- Online multiplayer (net) ----------------
   Realtime rooms for up to 4 friends via the Хоппак server (server/, NestJS + ws).
   Protocol: server/src/protocol.ts. Everything online lives here; the shell only calls
   NET.* through small hooks (search "NET." in 04_shell.tsx and "w.net" / "p.remote" in 02_world.tsx).
   Model: every client simulates the same seeded map and only its own hero; remote heroes are
   drawn from server-relayed snapshots (20 Hz) with ~150 ms interpolation. Bots are the squad
   AI, simulated by the host client and relayed like a remote hero (`sb`). Stomped mobs and
   deaths are relayed as events; the server decides when the round ends (everybody fell). */
/* Must match server PROTOCOL_VERSION in net @ 2e6bfc0 (hello { v, s }). */
var NET_PROTO = 1;
const RANKED_TIMER_HEIGHT = 14;
const RANKED_TIMER_SPACE = RANKED_TIMER_HEIGHT + 4;
/* Use the earlier terrain when talking to a server that has not enabled the new generator yet. */
var LEGACY_ROOM_GEN = "1.0.4";
var NET_SEND_MS = 66; /* own state ~15 Hz */
var NET_DELAY_MS = 150; /* interpolation buffer */
var NET_GRACE_MS = 10000;
var NET_XS = [74, 22, 124, 48]; /* start x by slot (same as the bot squad) */
var NET_TAGS: any = { get host() { return t('net.host'); }, get ready() { return t('net.ready'); }, get wait() { return t('net.wait'); }, get off() { return t('err.connection'); } };

var NET: any = (function () {
  var N: any = {
    ws: null, st: "off", /* off | connecting | online | reconnecting | error | unsupported */
    room: null, you: -1, token: "", err: "", sub: "home", code: "", startInfo: null, results: null, roundBonuses: null,
    off: 0, rtt: 0, pingT: 0, lastSend: 0, reconUntil: 0, reconTimer: 0, onOpen: null as any, probing: false,
    stats: { sent: 0, recv: 0, snaps: 0, startedAt: 0 },
    buf: {} as any, /* pid -> samples [{t,x,y,vx,vy,f,a,m,ps}] */
    events: [] as any[], api: null as any
  };
  function now() { return Date.now(); }
  function serverNow() { return now() + N.off; }
  /* Build-time origin, e.g. --define:HOP_SERVER="https://76-13-250-251.sslip.io".
     From it we derive wss://host/ws and https://host/api/health. */
  function builtinOrigin() {
    try { if (typeof HOP_SERVER !== "undefined" && HOP_SERVER) return String(HOP_SERVER).replace(/\/$/, ""); } catch (_e) {}
    return "";
  }
  function toWs(origin: string) {
    var o = String(origin || "").trim();
    if (!o) return "";
    if (o.indexOf("ws://") === 0 || o.indexOf("wss://") === 0) {
      return /\/ws\/?$/.test(o) ? o.replace(/\/$/, "") : o.replace(/\/$/, "") + "/ws";
    }
    if (o.indexOf("https://") === 0) return "wss://" + o.slice(8).replace(/\/$/, "") + "/ws";
    if (o.indexOf("http://") === 0) return "ws://" + o.slice(7).replace(/\/$/, "") + "/ws";
    return "";
  }
  function toHealth(wsUrl: string) {
    try {
      var s = String(wsUrl || "");
      if (s.indexOf("wss://") === 0) s = "https://" + s.slice(6);
      else if (s.indexOf("ws://") === 0) s = "http://" + s.slice(5);
      var u = new URL(s);
      var path = u.pathname || "";
      if (path.lastIndexOf("/ws") === path.length - 3) path = path.slice(0, -3);
      if (path.charAt(path.length - 1) === "/") path = path.slice(0, -1);
      u.pathname = path + "/api/health";
      u.search = ""; u.hash = "";
      return u.toString();
    } catch (_e) { return ""; }
  }
  function url() {
    var w: any = typeof window !== "undefined" ? window : null;
    if (!w) return "";
    try {
      var q = new URLSearchParams(w.location.search).get("server");
      if (q) return toWs(q);
      if (w.HOPPAK_SERVER) return toWs(w.HOPPAK_SERVER);
      var ls = w.localStorage && w.localStorage.getItem("hoppak.server");
      if (ls) return toWs(ls);
    } catch (_e) {}
    var built = builtinOrigin();
    if (built) return toWs(built);
    var pr = w.location && w.location.protocol;
    /* file:// (and anything that isn't http/https) has no same-host server. */
    if (pr !== "http:" && pr !== "https:") return "";
    return (pr === "https:" ? "wss://" : "ws://") + w.location.host + "/ws";
  }
  function store(k: string, v: any) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (_e) {} }
  function load(k: string) { try { return sessionStorage.getItem(k); } catch (_e) { return null; } }
  function nick() {
    var s = ""; try { s = localStorage.getItem("hoppak.nick") || ""; } catch (_e) {}
    return s;
  }
  function cleanText(s: string, max: number) {
    s = String(s || "").toUpperCase();
    var out = "";
    for (var i = 0; i < s.length && out.length < max; i++) if (FONT[s[i]] || s[i] === " ") out += s[i];
    return out.trim();
  }
  function cleanNick(s: string) {
    return String(s || "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 10);
  }
  /* Default = the player's own nickname (Telegram first name / @username, else the guest HOP-xxxx), never the hero. */
  function defaultNick() {
    var s = "";
    try { if (N.api && N.api.accountName) s = cleanNick(N.api.accountName(false)); } catch (_e) {}
    return s || CHARS[N.api ? N.api.save().char : 0].name;
  }
  function typedNick() { return cleanNick(nick()); }
  function shownNick() { return typedNick() || defaultNick(); }
  N.shownNick = shownNick;
  /* Timers that survive a blocked JS thread (iOS window.prompt, app in background): if the callback runs far later than
     scheduled, the socket/fetch events that queued meanwhile get one more full window before we call it a failure. */
  function lateSafe(fn: any, ms: number) {
    var due = now() + ms, rearmed = false, h: any = 0;
    function tick() {
      if (!rearmed && now() - due > 1500) { rearmed = true; due = now() + ms; h = setTimeout(tick, ms); return; }
      fn();
    }
    h = setTimeout(tick, ms);
    return { cancel: function () { clearTimeout(h); } };
  }
  function send(event: string, data: any) {
    if (!N.ws || N.ws.readyState !== 1) return false;
    N.ws.send(JSON.stringify({ event: event, data: data || {} }));
    N.stats.sent++;
    return true;
  }
  N.send = send;
  N.serverNow = serverNow;

  /* ---------- connection ---------- */
  function failLink(cb?: any) {
    N.st = "error"; N.err = t('err.connection'); N.linkTry = 0;
    var f = cb || N.onOpen; N.onOpen = null; if (f) f(false);
  }
  function probeHealth(hu: string, cb: any) {
    if (!hu || typeof fetch === "undefined") { cb(false); return; }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var to = lateSafe(function () { try { if (ctrl) ctrl.abort(); } catch (_e) {} }, 5000);
    var done = false;
    function finish(ok: boolean) {
      if (done) return;
      done = true; to.cancel(); cb(!!ok);
    }
    var opts: any = { method: "GET", cache: "no-store", mode: "cors" };
    if (ctrl) opts.signal = ctrl.signal;
    fetch(hu, opts).then(function (r: any) { finish(!!r && r.ok); }).catch(function () { finish(false); });
  }
  function openSocket(u: string) {
    var ws: any;
    try { ws = new WebSocket(u); } catch (_e) {
      if (N.st !== "reconnecting") failLink();
      return;
    }
    N.ws = ws;
    var opened = false;
    var to = lateSafe(function () { if (!opened) { try { ws.close(); } catch (_e) {} } }, 5000);
    ws.onopen = function () {
      opened = true; to.cancel();
      if (N.ws !== ws) return;
      /* Stay in connecting until hello confirms the protocol version.
         Old site builds at /v/<ver>/ share the same /ws; a mismatch must not crash. */
      if (N.helloTimer) N.helloTimer.cancel();
      N.helloTimer = lateSafe(function () {
        N.helloTimer = 0;
        if (N.ws !== ws) return;
        if (N.st === "reconnecting") ws.close();
        else if (N.st !== "online" && N.st !== "unsupported") rejectVersion();
      }, 2000);
    };
    ws.onmessage = function (e: any) {
      if (N.ws !== ws) return;
      N.stats.recv++;
      var m: any;
      try { m = JSON.parse(e.data); } catch (_e2) { return; }
      onMsg(m.event, m.data || {});
    };
    ws.onclose = function () {
      to.cancel();
      if (N.ws !== ws) return;
      if (N.helloTimer) { N.helloTimer.cancel(); N.helloTimer = 0; }
      N.ws = null;
      if (N.st === "unsupported") return;
      if (N.st === "reconnecting" || N.room) { startReconnect(); return; }
      if (!opened) { if (!retryLink()) failLink(); return; }
      if (N.rankedSearching) { N.rankedSearching = false; N.err = t('league.unavailable'); }
      if (N.duelSearching) { stopDuelSearch(); N.err = t('duel.unavailable'); }
      if (N.st !== "error") N.st = "off";
    };
    ws.onerror = function () {};
  }
  N.connect = function (cb?: any) {
    if (N.ws && N.ws.readyState === 1 && N.st === "online") { if (cb) cb(true); return; }
    var u = url();
    if (!u || typeof WebSocket === "undefined") {
      if (N.st === "reconnecting") {
        N.onOpen = cb || N.onOpen;
        giveUp(t('err.connection_lost'));
      } else failLink(cb);
      return;
    }
    if (N.ws && N.ws.readyState <= 1) { N.onOpen = cb || N.onOpen; return; }
    if (N.probing) { N.onOpen = cb || N.onOpen; return; }
    N.st = N.st === "reconnecting" ? "reconnecting" : "connecting";
    N.onOpen = cb || (N.st === "reconnecting" ? N.onOpen : null);
    var probe = {};
    N.probing = probe;
    probeHealth(toHealth(u), function (ok: boolean) {
      if (N.probing !== probe) return;
      N.probing = false;
      if (N.st !== "connecting" && N.st !== "reconnecting") return;
      if (!ok) {
        if (N.st !== "reconnecting" && !retryLink()) failLink();
        return;
      }
      openSocket(u);
    });
  };
  /* A single stalled TLS handshake / probe (seen on mobile and long routes to the VPS) must not end in «НЕТ СВЯЗИ»:
     try a fresh connection twice more before giving up. linkTry resets once the server says hello. */
  function retryLink() {
    if (N.st === "reconnecting" || (N.linkTry | 0) >= 2) return false;
    N.linkTry = (N.linkTry | 0) + 1;
    var cb = N.onOpen; N.onOpen = null;
    N.st = "off";
    setTimeout(function () { N.connect(cb); }, 300);
    return true;
  }
  function startReconnect() {
    if (N.st !== "reconnecting") { N.st = "reconnecting"; N.reconUntil = now() + NET_GRACE_MS; }
    if (N.reconTimer) return;
    var remaining = N.reconUntil - now();
    if (remaining <= 0) { giveUp(t('err.connection_lost')); return; }
    N.reconTimer = setTimeout(function () {
      N.reconTimer = 0;
      if (N.st !== "reconnecting") return;
      if (now() < N.reconUntil && !N.ws && !N.probing) N.connect();
      if (N.st === "reconnecting") startReconnect();
    }, Math.min(800, remaining));
  }
  function stopReconnect() {
    if (N.reconTimer) { clearTimeout(N.reconTimer); N.reconTimer = 0; }
  }
  function closeConnection() {
    N.probing = false;
    if (N.helloTimer) { N.helloTimer.cancel(); N.helloTimer = 0; }
    var ws = N.ws;
    N.ws = null;
    try { if (ws) ws.close(); } catch (_e) {}
  }
  function rejectVersion() {
    N.st = "unsupported";
    N.err = t('err.unsupported');
    N.room = null;
    stopReconnect();
    closeConnection();
    var f = N.onOpen; N.onOpen = null; if (f) f(false);
    if (N.api && N.api.phase() === "net") N.sub = "home";
  }
  function giveUp(msg: string) {
    N.st = "error"; N.err = msg; N.room = null; N.token = ""; store("hoppak.net.token", null);
    stopReconnect();
    closeConnection();
    var f = N.onOpen; N.onOpen = null; if (f) f(false);
    var w = N.api && N.api.world();
    if (w && w.net && w.phase === "play") {
      w.net = false; w.netLost = true;
      if (w.netRanked || w.netDuel) finish(w);
    }
    if (N.api && N.api.phase() === "net") N.sub = "home";
  }
  function ping() {
    N.pingT = now();
    send("ping", { c: N.pingT });
  }
  /** Test/debug hook: drop the socket as if the network blinked. */
  N.dropSocket = function () { if (N.ws) { try { N.ws.close(); } catch (_e) {} } };

  function onMsg(ev: string, d: any) {
    if (ev === "pong") {
      var tNow = now(), rtt = tNow - d.c, off = d.s + rtt / 2 - tNow;
      if (!N.rtt || rtt < N.rtt * 1.5) N.off = N.rtt ? N.off * 0.7 + off * 0.3 : off;
      N.rtt = N.rtt ? N.rtt * 0.8 + rtt * 0.2 : rtt;
    } else if (ev === "hello") {
      if (N.helloTimer) { N.helloTimer.cancel(); N.helloTimer = 0; }
      if (d.v !== NET_PROTO) { rejectVersion(); return; }
      N.roomGen = [STAGE_MOTION_GEN, WORLD_GEN, OCEAN_ONLY_STAGE_GEN, OCEAN_ONLY_WORLD_GEN,
        PRE_OCEAN_STAGE_GEN, PRE_OCEAN_WORLD_GEN, PRE_ROBOT_BOOST_STAGE_GEN, PRE_ROBOT_BOOST_WORLD_GEN,
        PRE_VOLCANO_STAGE_GEN, PRE_VOLCANO_WORLD_GEN, PRE_STARS_STAGE_GEN, PRE_STARS_WORLD_GEN,
        STAGE_STANDARD_SPRINGS_GEN, STANDARD_SPRINGS_GEN, STAGE_MAP_DIFFICULTY_GEN, MAP_DIFFICULTY_GEN,
        STAGE_SHARED_DIFFICULTY_GEN, SHARED_DIFFICULTY_GEN, TUNED_PULL_WORLD_GEN,
        COIN_BOOST_WORLD_GEN, PULL_FIELD_WORLD_GEN, RESPAWN_WORLD_GEN, BALANCED_WORLD_GEN].includes(d.g) ? d.g : LEGACY_ROOM_GEN;
      ping();
      var tok = N.token || load("hoppak.net.token");
      if (N.st === "reconnecting" && tok) send("resume", { token: tok });
      else { stopReconnect(); N.st = "online"; N.linkTry = 0; var f = N.onOpen; N.onOpen = null; if (f) f(true); }
      if (d.s && !N.rtt) N.off = d.s - now();
    } else if (ev === "ranked_queue") {
      if (N.rankedSearching) {
        N.rankedSearching = !!d.waiting;
        if (Number.isInteger(d.seats) && d.seats >= 1 && d.seats <= 4) N.rankedSeats = d.seats;
      }
    } else if (ev === "ranked_rating") {
      if (N.api && N.api.refreshLeague) N.api.refreshLeague();
    } else if (ev === "duel_queue") {
      if (N.duelSearching && d.waiting) {
        watchDuelSearch(Math.max(0, d.until - serverNow()) + 5000);
      } else stopDuelSearch();
    } else if (ev === "room") {
      var wasRecon = N.st === "reconnecting";
      if (d.duel && !wasRecon && !N.duelSearching && !N.room?.duel) { send("leave", {}); return; }
      N.room = d; N.you = d.you; N.token = d.token; store("hoppak.net.token", d.token); N.st = "online";
      if (stagingPlayArt && N.api?.phase() !== "play" && d.map) N.api?.warmRoomArt(d.map, d.players);
      if (d.ranked) N.rankedSearching = false;
      if (d.duel) stopDuelSearch();
      sessionFor(d.code);
      if (wasRecon) { stopReconnect(); N.linkTry = 0; var f = N.onOpen; N.onOpen = null; if (f) f(true); }
      if (N.api && N.api.phase() === "net" && N.sub !== "room") N.sub = "room";
      if (waitingRoom && waitingRoom.matches(d)) finishRoomRequest(d);
    } else if (ev === "start") {
      if (d.duel && !N.room?.duel) return;
      N.startInfo = d; N.results = null; N.buf = {};
      var w0 = N.api && N.api.world();
      if (d.resumed && w0 && w0.net && w0.netRound === d.round) {
        if (w0.netObjects && Array.isArray(d.depleted)) {
          N.events = N.events.filter((e: any) => e.e !== "mob" && e.e !== "coin" && e.e !== "item");
          syncNetWorldObjects(w0, d.depleted);
        }
        if (w0.netRanked && d.ranked) w0.netRanked.nextCutAt = d.ranked.nextCutAt;
        return;
      }
      if (d.resumed && ((!d.ranked && !d.duel) || serverNow() >= d.at)) { /* page reloaded mid-run: sit this round out */
        send("ev", { e: "dead", m: 0, why: "left" }); N.sub = "room"; return;
      }
      var bonuses = d.ranked ? N.rankedBonuses : N.roundBonuses;
      N.rankedBonuses = N.roundBonuses = null;
      if (N.api) N.api.startNet(d, bonuses);
    } else if (ev === "snap") {
      N.stats.snaps++;
      const tickMs = (N.api?.world()?.step ?? STEP) * 1000;
      for (var i = 0; i < d.s.length; i++) {
        var a = d.s[i], pid = a[0];
        if (pid === N.you) continue;
        var b = N.buf[pid] || (N.buf[pid] = []);
        const previous = b[b.length - 1];
        const ts = Number.isFinite(a[10]) ? Math.min(d.ts, a[10]) : d.ts;
        const t = Math.max(previous?.t || 0, ts);
        const landAge = a[9]?.[PEER_LAND_AGE] || 0;
        const previousAge = previous?.fx?.[PEER_LAND_AGE] || 0;
        const landY = a[9]?.[PEER_LAND_Y];
        const landAt = landAge > 0
          ? previousAge && landAge >= previousAge && previous.landY === landY ? previous.landAt
            : Math.max(previous ? Math.min(previous.t + 1, t) : 0, t - (landAge - 1) * tickMs)
          : undefined;
        const sample = { t, x: a[1], y: a[2], vx: a[3], vy: a[4], f: a[5], a: a[6], m: a[7], ps: a[8], fx: a[9], landAt, landY };
        if (previous?.t === t) b[b.length - 1] = sample;
        else b.push(sample);
        if (b.length > 40) b.splice(0, b.length - 40);
      }
    } else if (ev === "ev") {
      N.events.push(d);
    } else if (ev === "results") {
      N.results = d;
      if (d.duel) {
        N.api?.refreshDuels?.();
        if (d.dailyRewards?.length) PROFILE.recheck(false, true);
      }
      if (!d.ranked && !d.duel) noteResults(d);
    } else if (ev === "err") {
      if (N.rankedSearching) N.rankedSearching = false;
      if (N.duelSearching) stopDuelSearch();
      if (d.code === "GEN") {
        N.st = "update";
        N.err = t('err.reload');
        N.room = null;
        N.sub = "update";
        finishRoomRequest(null, d.code);
        return;
      }
      N.err = (d.code ? roomErrorText(d.code) : (d.msg || t('err.generic')));
      finishRoomRequest(null, d.code);
      if (d.code === "RANKED_ROLLOVER" || d.code === "RANKED_ACTIVE") N.api?.refreshLeague?.();
      if (d.code === "NO_SESSION") giveUp(t('err.room_closed'));
      if (N.api) N.api.say(cleanText(N.err, 24) || t('err.generic'));
    } else if (ev === "replaced") {
      N.leave();
      /* A newer token in storage = another tab of this same browser logged in again: same client, no banner. */
      var storedTok = "";
      try { storedTok = (typeof PROFILE !== "undefined" && PROFILE && PROFILE.getToken) ? (PROFILE.getToken() || "") : ""; } catch (_e) {}
      if (storedTok && N.sessTok && storedTok !== N.sessTok) { if (N.api) N.api.goMenu(); }
      else if (typeof PROFILE !== "undefined" && PROFILE && PROFILE.serverSaysReplaced && PROFILE.serverSaysReplaced()) { /* banner + menu via profile */ }
      else if (N.api && N.api.sessionReplaced) N.api.sessionReplaced();
      else if (N.api) N.api.goMenu();
    } else if (ev === "kicked") {
      var code = (d && d.code) || (N.room && N.room.code) || "";
      rememberKick(code);
      N.room = null; N.you = null; N.token = ""; N.startInfo = null;
      store("hoppak.net.token", null);
      N.sub = "home";
      N.st = N.ws ? "online" : "off";
      if (N.api) { N.api.goMenu(); N.api.say(t('err.kicked')); }
    }
  }
  function kickedCodes(): string[] {
    try { var raw = sessionStorage.getItem("hoppak.net.kicked"); var a = raw ? JSON.parse(raw) : []; return Array.isArray(a) ? a : []; }
    catch (_e) { return []; }
  }
  function rememberKick(code: string) {
    if (!code) return;
    var a = kickedCodes();
    if (a.indexOf(code) < 0) a.push(code);
    try { sessionStorage.setItem("hoppak.net.kicked", JSON.stringify(a)); } catch (_e) {}
  }
  function wasKicked(code: string) { return kickedCodes().indexOf(String(code || "")) >= 0; }

  /* ---------- room actions ---------- */
  function me() {
    var tok = "";
    try { tok = (typeof PROFILE !== "undefined" && PROFILE && PROFILE.getToken) ? (PROFILE.getToken() || "") : ""; } catch (_e) {}
    var plat = "web";
    try {
      var tg = (window as any).Telegram && (window as any).Telegram.WebApp;
      if (tg && tg.platform) plat = String(tg.platform).slice(0, 16);
    } catch (_e2) {}
    if (tok) N.sessTok = tok; /* the login this socket belongs to */
    return { name: shownNick(), cn: typedNick() ? 1 : 0, kind: N.api ? N.api.save().char : 0, g: N.roomGen || LEGACY_ROOM_GEN, pt: tok, v: buildClientVersion(), p: plat };
  }
  function screenNow() {
    var w = N.api && N.api.world && N.api.world();
    if (w && w.phase === "play") return (w.players && w.players[0] && !w.players[0].alive) ? "spectator" : "game";
    if (N.room) return "lobby";
    return "menu";
  }
  N.presence = function () {
    if (!N.ws) return;
    var m = me();
    send("presence", { screen: screenNow(), v: m.v, p: m.p, pt: m.pt });
  };
  if (typeof setInterval !== "undefined") setInterval(function () { try { N.presence(); } catch (_e) {} }, 30000);
  type RoomRequestDone = (room: any, error?: string) => void;
  var waitingRoom: { matches: (room: any) => boolean; done: RoomRequestDone; timer: any } | null = null;
  function finishRoomRequest(room: any, error?: string) {
    var waiting = waitingRoom;
    if (!waiting) return;
    waitingRoom = null;
    clearTimeout(waiting.timer);
    waiting.done(room, error);
  }
  function roomRequest(event: string, data: any, matches: (room: any) => boolean, done?: RoomRequestDone) {
    N.connect(function (ok: boolean) {
      if (!ok) { if (done) done(null); return; }
      N.err = "";
      if (done) waitingRoom = { matches: matches, done: done, timer: setTimeout(function () { finishRoomRequest(null); }, 5000) };
      if (!send(event, Object.assign(me(), data))) finishRoomRequest(null);
    });
  }
  N.create = function (done?: (room: any) => void) {
    var previous = N.room && N.room.instance;
    roomRequest("create", {}, function (room) { return room.instance && previous !== room.instance; }, done);
  };
  N.join = function (code: string, instance?: string, done?: RoomRequestDone) {
    if (!instance && wasKicked(code)) {
      N.err = t('err.kicked');
      if (done) done(null, "KICKED");
      else if (N.api) { N.api.goMenu(); N.api.say(N.err); }
      return;
    }
    roomRequest("join", { code: code, instance: instance }, function (room) {
      return room.code === code && (!instance || room.instance === instance) && room.phase !== "play";
    }, done);
  };
  N.leave = function () {
    N.cancelRanked();
    N.cancelDuel();
    finishRoomRequest(null);
    if (N.room) send("leave", {});
    N.room = null; N.token = ""; N.startInfo = null; N.results = null; N.roundBonuses = null; N.session = emptySession(""); store("hoppak.net.token", null);
    stopReconnect();
    if (N.st === "reconnecting") {
      N.st = "off";
      closeConnection();
      var f = N.onOpen; N.onOpen = null; if (f) f(false);
    }
  };
  N.inRoom = function () { return !!N.room; };
  N.searchRanked = function (bonuses: Record<string, boolean>) {
    if (N.rankedSearching) return;
    N.cancelDuel();
    if (N.room) N.leave();
    N.err = "";
    N.rankedSearching = true;
    N.rankedBonuses = bonuses;
    N.rankedSeats = 1;
    N.rankedSince = now();
    N.connect(function (ok: boolean) {
      if (!N.rankedSearching) return;
      if (!ok || !send("ranked_join", me())) {
        N.rankedSearching = false;
        N.err = t('league.unavailable');
      }
    });
  };
  N.cancelRanked = function () {
    if (!N.rankedSearching) return;
    N.rankedSearching = false;
    N.rankedBonuses = null;
    send("ranked_cancel", {});
  };
  N.rankedTime = function () { return Math.max(0, Math.floor((now() - N.rankedSince) / 1000)); };
  function stopDuelSearch() {
    N.duelSearching = false;
    N.duelTimeout?.cancel();
    N.duelTimeout = null;
  }
  function watchDuelSearch(timeout: number) {
    N.duelTimeout?.cancel();
    N.duelTimeout = lateSafe(() => {
      N.cancelDuel();
      N.err = t('duel.unavailable');
    }, timeout);
  }
  N.searchDuel = function () {
    if (N.duelSearching) return;
    N.cancelRanked();
    if (N.room) N.leave();
    N.err = "";
    N.duelSearching = true;
    N.duelSince = now();
    N.connect(function (ok: boolean) {
      if (!N.duelSearching) return;
      if (ok && send("duel_join", me())) watchDuelSearch(5000);
      else { stopDuelSearch(); N.err = t('duel.unavailable'); }
    });
  };
  N.cancelDuel = function () {
    if (!N.duelSearching) return;
    stopDuelSearch();
    send("duel_cancel", {});
  };
  N.duelTime = function () { return N.duelSince ? Math.max(0, Math.floor((now() - N.duelSince) / 1000)) : 0; };
  N.isHost = function () { return !!N.room && N.room.host === N.you; };
  N.chooseBotTier = function (pid: number, tier: number) {
    if (N.isHost() && N.room?.phase === "lobby" && N.st === "online") send("botTier", { pid, tier });
  };
  N.chooseMap = function (map: string) {
    if (N.isHost() && N.room.phase === "lobby" && N.api.openMaps().includes(map)) send("map", { map });
  };
  N.chooseHero = function (kind: number) {
    if (N.st !== "online" || N.room?.phase !== "lobby" || !CHARS[kind] || !N.api.heroOwned(kind)) return false;
    if (!send("hero", { kind })) return false;
    N.api.save().char = kind;
    N.api.saveNow();
    return true;
  };
  function hasOpponent(room: any) {
    return room && room.players.some(function (p: any) { return p.pid !== room.host && (p.bot || p.on); });
  }
  N.mePlayer = function () { if (!N.room) return null; for (var i = 0; i < N.room.players.length; i++) if (N.room.players[i].pid === N.you) return N.room.players[i]; return null; };
  /** Online rooms pin the logical width: the map generator depends on LW. */
  N.fixedLW = function () { return N.room ? N.room.lw : 0; };
  /* Evening score is client-side from `results` broadcasts (same session, same room).
     Server NET_LW is 180; width parity with solo (160) needs a one-line server change via Devops. */
  function emptySession(code: string) { return { code: code || "", rounds: [], wins: {}, best: {}, names: {} }; }
  N.session = emptySession("");
  function sessionFor(code: string) {
    if (!N.session || N.session.code !== (code || "")) N.session = emptySession(code);
  }
  function noteResults(d: any) {
    sessionFor(N.room ? N.room.code : (N.session && N.session.code) || "");
    if (!d || !d.ranking) return;
    for (var i = 0; i < N.session.rounds.length; i++) if (N.session.rounds[i].round === d.round) return;
    N.session.rounds.push({ round: d.round, ranking: d.ranking });
    for (var j = 0; j < d.ranking.length; j++) {
      var r = d.ranking[j];
      if (r.name) N.session.names[r.pid] = r.name;
      if (r.place === 1) N.session.wins[r.pid] = (N.session.wins[r.pid] || 0) + 1;
      var hm = r.m || 0;
      if (hm > (N.session.best[r.pid] || 0)) N.session.best[r.pid] = hm;
    }
  }
  function eveningRoundNo(S: any) {
    var n = 0;
    for (var i = 0; i < S.rounds.length; i++) {
      var r = Number(S.rounds[i] && S.rounds[i].round);
      if (r > n) n = r;
    }
    return n || S.rounds.length;
  }
  N.drawEvening = function (ctx: any, x: number, y: number) {
    var S = N.session;
    if (!S || !S.rounds || !S.rounds.length) return y;
    var pids: any[] = [];
    for (var k in S.names) pids.push(k);
    if (!pids.length) {
      for (var k2 in S.wins) if (pids.indexOf(k2) < 0) pids.push(k2);
      for (var k3 in S.best) if (pids.indexOf(k3) < 0) pids.push(k3);
    }
    pids.sort(function (a: any, b: any) {
      var wa = S.wins[a] || 0, wb = S.wins[b] || 0;
      if (wb !== wa) return wb - wa;
      return (S.best[b] || 0) - (S.best[a] || 0);
    });
    /* Round number, not the number of name rows. 9px rows so five and six names fit the lobby gap. */
    var roundNo = eveningRoundNo(S);
    var head = 12, rowH = 9, maxY = arguments.length > 3 ? arguments[3] : 0;
    var fit = pids.length;
    if (maxY > y + head) fit = Math.max(1, Math.min(pids.length, Math.floor((maxY - y - head) / rowH)));
    else if (maxY) fit = 0;
    var maxOff = Math.max(0, pids.length - fit);
    if ((N.evOff || 0) > maxOff) N.evOff = maxOff;
    if ((N.evOff || 0) < 0) N.evOff = 0;
    var off = N.evOff || 0;
    var h = head + fit * rowH;
    N.eveningState = { round: roundNo, title: t('lobby.round', { n: roundNo }), total: pids.length, fit: fit, off: off };
    box(ctx, x, y, 152, h, C.navy, C.gold);
    if (N.api && N.api.markBox) N.api.markBox("evening", x, y, 152, h);
    /* With the ↑ scroll button the header moves left and shortens so the button never covers it. */
    if (maxOff > 0) drawText(ctx, t('results.round_short', { n: roundNo }), x + 6, y + 2, C.gold, 1, "left");
    else drawText(ctx, t('results.round', { n: roundNo }), LW / 2, y + 2, C.gold, 1, "center");
    for (var i2 = 0; i2 < fit; i2++) {
      var pid = pids[off + i2], nm = drawableChars(String(S.names[pid] || t('lobby.player'))).slice(0, 10);
      var lineY = y + 12 + i2 * 9;
      drawText(ctx, nm || "Hopp", x + 6, lineY, C.cream, 1, "left");
      drawText(ctx, t('results.summary', { wins: (S.wins[pid] || 0), meters: (S.best[pid] || 0) }), x + 146, lineY, C.cream, 1, "right");
    }
    if (maxOff > 0 && N.api && N.api.btn) {
      N.api.btn("net:evup", x + 132, y + 1, 18, 11, "#1a1430", "↑", C.cream);
      N.evScroll = true;
    }
    return y + h + 4;
  };

  /* ---------- world integration ---------- */
  /** Called by the shell right after createWorld(seed, "solo", ...) for an online start. */
  N.attachWorld = function (w: any, info: any) {
    w.net = true; w.mode = "squad"; w.netRound = info.round; w.netAt = info.at; w.netDead = false;
    w.netEventTick = -1;
    w.netRanked = info.ranked || null;
    w.netDuel = info.duel === true;
    var mine: any = null, others: any[] = [];
    for (var i = 0; i < info.players.length; i++) { if (info.players[i].pid === N.you) mine = info.players[i]; else others.push(info.players[i]); }
    var me0 = w.players[0];
    if (mine) { me0.x = NET_XS[mine.slot % 4]; me0.name = mine.name; me0.pid = mine.pid; }
    var hostSim = !info.ranked && !info.duel && N.isHost();
    for (var k = 0; k < others.length; k++) {
      var o = others[k];
      var mineBot = !!(o.bot && hostSim);
      var p: any = newPlayer(k + 1, o.kind, makeLook(o.kind, "base", "none", o.skin), NET_XS[o.slot % 4], mineBot, w.legacyBalance, w.step,
        w.legacyHeroAbilities ? 0 : o.stars);
      p.bot = !!o.bot; p.remote = !mineBot; p.pid = o.pid; p.name = o.name; p.react = 1; p.bias = 0;
      p.botTier = o.botTier;
      if (mineBot && Number.isInteger(o.botTier) && o.botTier >= 0 && o.botTier <= 5) {
        p.react = [12, 9, 6, 4, 2, 1][o.botTier];
        p.botSkill = o.botTier / 5;
      }
      p.botSlot = o.slot;
      w.players.push(p);
    }
    N.lastSend = 0; N.lastBot = 0; N.events = []; N.buf = {};
    N.stats.startedAt = now();
  };
  /** True while waiting for the synchronized start moment (shell skips ticks). */
  N.waiting = function (w: any) { return !!(w && w.net && w.tick === 0 && serverNow() < w.netAt); };
  function flags(p: any) {
    var boosting = p.startBoostFlight && p.startBoostFlight.tick < START_BOOST_FLIGHT_TICKS;
    return (p.abFx > 0 || p.teleFx > 10 ? 1 : 0) | (p.squash > 3 ? 2 : 0) | (p.domeT > 0 || p.robotOverloadT > 0 ? 4 : 0) | (p.shieldT > 0 ? 8 : 0) |
      (p.rocketT > 0 || boosting ? 16 : 0) | (p.wall ? 32 : 0) | (p.dashT > 0 ? 64 : 0) | (p.knightGuardT > 0 ? 128 : 0) | (p.hookN > 0 ? 256 : 0) |
      (p.freezeT > 0 ? 512 : 0) | (p.magnetT > 0 ? 1024 : 0) | (p.wall < 0 ? 2048 : 0) |
      (p.shieldT > 0 && p.shieldT <= SHIELD_BLINK_T ? 4096 : 0) |
      /* v0.59: ninja wall ability on (8192) and its last-1.2 s blink (16384); old clients ignore both */
      (p.wallT > 0 ? 8192 : 0) | (p.wallT > 0 && p.wallT <= WALL_BLINK_T ? 16384 : 0) |
      (p.bubbleLiftT > 0 ? PLAYER_STATE_BUBBLE_LIFT : 0);
  }
  function applyFlags(w: any, p: any, ps: number) {
    p.abFx = ps & 1 ? 5 : 0; p.squash = ps & 2 ? 4 : 0;
    if (p.kind === 3) {
      var overload = p.alive && !!(ps & 4);
      if (overload !== (p.robotOverloadT > 0)) p.robotMorphAt = w.tick;
      p.robotOverloadT = overload ? 1 : 0;
    } else p.domeT = ps & 4 ? 100 : 0;
    p.shieldT = ps & 8 ? (ps & 4096 ? 40 : 120) : 0;
    p.rocketT = ps & 16 ? 10 : 0; p.wall = ps & 32 ? (ps & 2048 ? -1 : 1) : 0; p.wallT = ps & 8192 ? (ps & 16384 ? 30 : 120) : (p.wall ? 10 : 0); p.dashT = ps & 64 ? 5 : 0;
    p.knightGuardT = ps & 128 ? 1 : 0; p.hookN = 0; p.magnetT = ps & 1024 ? 100 : 0;
    if (ps & 512) {
      if (!p.freezeT) p.freezeStartedTick = w.tick;
      p.freezeT = Math.max(1, PLAYER_FREEZE_TICKS - (w.tick - p.freezeStartedTick));
    } else if (p.freezeT) {
      p.freezeT = 0;
      if (p.alive) shedPlayerFrost(w, p);
    }
    if (ps & PLAYER_STATE_BUBBLE_LIFT) {
      if (p.bubbleLiftT <= 0) p.bubbleLiftAt = w.tick;
      p.bubbleLiftT = 1;
    } else if (p.bubbleLiftT > 0) {
      if (p.alive) popBubbleLift(w, p);
      else p.bubbleLiftT = 0;
    }
  }
  function lerpX(a: number, b: number, t: number) {
    var d = b - a; if (d > LW / 2) d -= LW; if (d < -LW / 2) d += LW;
    var x = a + d * t; if (x < -PW) x += LW; if (x > LW) x -= LW; return x;
  }
  function peerTimer(a: any, b: any, now: number, tickMs: number, index: number, length: number) {
    var before = a.fx?.[index] || 0, after = b?.fx?.[index] || 0;
    if (after > before) {
      var start = b.t - (length - after) * tickMs;
      if (start > a.t - tickMs && now >= start) return Math.max(0, length - (now - start) / tickMs);
    }
    if (before && after && b.t > a.t && after <= before) {
      return lerp(before, after, clamp((now - a.t) / (b.t - a.t), 0, 1));
    }
    return Math.max(0, before - Math.max(0, now - a.t) / tickMs);
  }
  function peerCast(a: any, b: any, now: number, tickMs: number, elapsedIndex: number, lengthIndex: number) {
    var sample = a;
    if (!a.fx?.[lengthIndex] && b?.fx?.[lengthIndex] && now >= b.t - (b.fx[elapsedIndex] || 0) * tickMs) sample = b;
    var duration = sample.fx?.[lengthIndex] || 0;
    const elapsed = sample.fx?.[elapsedIndex] || 0;
    var tick = elapsed + (now - sample.t) / tickMs;
    if (sample === a && duration && b?.fx?.[lengthIndex] === duration && b.fx[elapsedIndex] >= elapsed && b.t > a.t) {
      tick = lerp(elapsed, b.fx[elapsedIndex], clamp((now - a.t) / (b.t - a.t), 0, 1));
    }
    return { sample, tick: Math.max(0, tick), duration: tick < duration ? duration : 0 };
  }
  function applyPeerPose(w: any, p: any, a: any, b: any, now: number) {
    p.netPoseKnown = true;
    const tickMs = w.step * 1000;
    p.abFx = peerTimer(a, b, now, tickMs, 0, 16);
    p.squash = peerTimer(a, b, now, tickMs, 1, 7);
    p.iceT = peerTimer(a, b, now, tickMs, 2, ICE_BOOST_T);
    p.dashT = peerTimer(a, b, now, tickMs, 3, 14);
    var hook = peerCast(a, b, now, tickMs, 4, 5);
    p.hookT = hook.tick; p.hookN = hook.duration;
    p.hookFx = peerTimer(a, b, now, tickMs, 6, 5);
    if (p.hookN > 0) {
      p.htx = hook.sample.x + (hook.sample.fx[11] || 0);
      p.hty = hook.sample.y + (hook.sample.fx[12] || 0);
      if (hook.sample === a && b?.fx?.[5] && b.fx[4] >= a.fx[4] && b.t > a.t) {
        var blend = clamp((now - a.t) / (b.t - a.t), 0, 1);
        p.htx = lerpX(p.htx, b.x + (b.fx[11] || 0), blend);
        p.hty = lerp(p.hty, b.y + (b.fx[12] || 0), blend);
      }
    }
    var tele = peerCast(a, b, now, tickMs, 7, 8);
    p.teleT = tele.tick; p.teleN = tele.duration;
    const rise = peerTimer(a, b, now, tickMs, PEER_RISE_T, 50);
    const wasRising = !!p.abilityRise;
    if (rise > 0 && (p.kind === 4 || p.kind === 5)) {
      p.abilityRise = p.abilityRise || { kind: p.kind === 4 ? "rune" : "ram" };
    } else p.abilityRise = null;
    if (p.kind === 5 && (a.fx?.[PEER_GUARD_T] != null || b?.fx?.[PEER_GUARD_T] != null)) {
      p.knightGuardT = peerTimer(a, b, now, tickMs, PEER_GUARD_T, Math.round((p.legacyBalance ? 4 : KNIGHT_GUARD_SECONDS) / w.step));
    }
    if (p.perks?.shadowRevive) {
      const shadowTime = peerTimer(a, b, now, tickMs, PEER_SHADOW_T, SECOND_LIFE_ANIM);
      p.shadowReviveAt = shadowTime > 0 ? w.tick - (SECOND_LIFE_ANIM - shadowTime) : -Infinity;
    }
    if (p.kind === 3) {
      p.robotChargeT = peerTimer(a, b, now, tickMs, PEER_ROBOT_CHARGE_T, ROBOT_CHARGE_ANIM);
      p.robotBoostT = peerTimer(a, b, now, tickMs, PEER_ROBOT_BOOST_T, ROBOT_BOOST_ANIM);
      if (p.robotBoostT > 0) {
        const before = a.fx?.[PEER_ROBOT_BOOST_T] || 0;
        const after = b?.fx?.[PEER_ROBOT_BOOST_T] || 0;
        const start = after > before ? b.t - (ROBOT_BOOST_ANIM - after) * tickMs : -Infinity;
        const launch = start > a.t - tickMs && now >= start ? b : a;
        p.robotBoostX = launch.fx?.[PEER_ROBOT_BOOST_X] ?? p.x + PW / 2;
        p.robotBoostY = launch.fx?.[PEER_ROBOT_BOOST_Y] ?? p.y + PH;
      }
    }
    const teleFx = peerTimer(a, b, now, tickMs, 9, 18);
    if (p.alive && p.kind === 4 && p.teleFx <= 0 && teleFx > 0 && (w.legacyHeroAbilities || p.perks?.fireballs)) {
      w.abilityShots.push({ kind: "mageRuneBurst", x: p.x + PW / 2, y: p.y + PH / 2,
        duration: 40, linger: 0, tick: w.tick - Math.round(18 - teleFx) });
    }
    if (p.alive && p.kind === 5 && !wasRising && p.abilityRise) {
      w.abilityShots.push({ kind: "knightImpact", x: p.x + PW / 2 + p.face * 5, y: p.y + PH * 0.65,
        duration: 30, linger: 0, tick: w.tick - Math.round(50 - rise) });
    }
    p.teleFx = teleFx;
    p.ramFx = peerTimer(a, b, now, tickMs, 10, 20);
  }
  function smoothAxis(a: number, b: number, va: number, vb: number, u: number, ticks: number) {
    var weight = u * u * (3 - 2 * u), tangent = ticks * u * (1 - u);
    return clamp(lerp(a, b, weight) + tangent * ((1 - u) * va - u * vb),
      Math.min(a, b) - 2, Math.max(a, b) + 2);
  }
  function interp(w: any, p: any, b: any[], rt: number, replay = false) {
    if (!b || !b.length) return;
    const tickMs = w.step * 1000;
    var s0 = b[0], s1: any = null;
    for (var i = 0; i < b.length; i++) { if (b[i].t <= rt) s0 = b[i]; else { s1 = b[i]; break; } }
    var x, y, vx = s0.vx, vy = s0.vy;
    if (s1 && s1.t > s0.t && s0.t <= rt) {
      var u = (rt - s0.t) / (s1.t - s0.t);
      var span = (s1.t - s0.t) / tickMs;
      var dy = Math.abs(s1.y - s0.y);
      var teleport = p.kind === 4 && s1.fx?.[9] > (s0.fx?.[9] || 0) && dy > 100;
      if (w.netObjects && (teleport || dy > 40 + span * 25)) {
        /* A teleport is a cut between locations. The cast and landing play around it. */
        x = s0.x; y = s0.y;
      } else {
        if (w.netObjects) {
          var targetX = s0.x + wrapDx(s1.x - s0.x);
          x = mod(smoothAxis(s0.x, targetX, s0.vx, s1.vx, u, span) + PW / 2, LW) - PW / 2;
          y = smoothAxis(s0.y, s1.y, s0.vy, s1.vy, u, span);
        } else {
          x = lerpX(s0.x, s1.x, u);
          y = lerp(s0.y, s1.y, u);
        }
        vx = lerp(s0.vx, s1.vx, u);
        vy = lerp(s0.vy, s1.vy, u);
        if (s1.landAt > s0.t && s1.landAt <= s1.t && s1.landY >= Math.max(s0.y, s1.y) - 1) {
          // Preserve the frame at the platform when the direction changes between snapshots.
          if (rt < s1.landAt) {
            y = lerp(s0.y, s1.landY, (rt - s0.t) / (s1.landAt - s0.t));
            vy = s0.vy;
          } else {
            y = lerp(s1.landY, s1.y, (rt - s1.landAt) / Math.max(1, s1.t - s1.landAt));
            vy = s1.vy;
          }
        }
      }
    } else if (!s1) { /* extrapolate a little (max 100 ms) using velocity in px/tick */
      var dt = Math.min(100, Math.max(0, rt - s0.t)) / tickMs;
      x = lerpX(s0.x, s0.x + s0.vx * dt, 1); y = s0.y + s0.vy * dt;
    } else { x = s0.x; y = s0.y; }
    var last = replay ? s0 : b[b.length - 1];
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.face = s0.f;
    p.maxH = Math.max(p.maxH, last.m);
    if (p.alive && !last.a) p.alive = false;
    applyFlags(w, p, s0.ps);
    const landedAt = s1?.landAt <= rt ? s1.landAt : s0.landAt;
    if (landedAt <= rt) p.netLandAt = landedAt;
    if (w.netObjects) applyPeerPose(w, p, s0, s1, rt);
    var cy = p.y - LH * 0.42; if (cy < p.camY) p.camY = cy;
  }
  const replayPose: DuelReplayInterpolator = (w, p, samples, at) => interp(w, p, samples, at, true);
  N.replayPose = replayPose;
  /** Per frame, after the local ticks: send own state, place remote heroes, apply relayed events, end the round. */
  N.frame = function (w: any) {
    if (!w || !w.net) return;
    var tNow = now(), me0 = w.players[0];
    const tickMs = w.step * 1000;
    if (tNow - N.pingT > 2000) ping();
    if (!w.netDead && !w.secondLifePending && tNow - N.lastSend >= NET_SEND_MS && w.tick > 0) {
      N.lastSend = tNow;
      send("st", { x: Math.round(me0.x * 10) / 10, y: Math.round(me0.y * 10) / 10, vx: Math.round(me0.vx * 100) / 100, vy: Math.round(me0.vy * 100) / 100, f: me0.face, a: me0.alive ? 1 : 0, m: Math.round(me0.maxH), ps: flags(me0), tk: w.tick, fx: w.netObjects ? peerPosePacket(me0, w.tick) : undefined });
    }
    if (!me0.alive && !w.netDead && !w.secondLifePending) {
      w.netDead = true;
      send("st", { x: me0.x, y: me0.y, vx: 0, vy: me0.vy, f: me0.face, a: 0, m: Math.round(me0.maxH), ps: 0, tk: w.tick });
      send("ev", { e: "dead", m: metersOf(me0), why: me0.why });
    }
    if (N.isHost() && tNow - N.lastBot >= NET_SEND_MS && w.tick > 0) {
      N.lastBot = tNow;
      var rows: any[] = [];
      for (var bpi = 0; bpi < w.players.length; bpi++) {
        var bp2 = w.players[bpi];
        if (!bp2.isBot || bp2.remote) continue;
        rows.push({ b: bp2.pid, x: Math.round(bp2.x * 10) / 10, y: Math.round(bp2.y * 10) / 10, vx: Math.round(bp2.vx * 100) / 100, vy: Math.round(bp2.vy * 100) / 100, f: bp2.face, a: bp2.alive ? 1 : 0, m: Math.round(bp2.maxH), ps: flags(bp2), fx: w.netObjects ? peerPosePacket(bp2, w.tick) : undefined });
        if (!bp2.alive && !bp2.netDead) { bp2.netDead = true; send("ev", { e: "dead", b: bp2.pid, m: metersOf(bp2), why: bp2.why || "fall" }); }
      }
      if (rows.length) send("sb", { s: rows });
    }
    // Only local simulation ticks set these markers. Remote interpolation still runs every frame.
    if (w.netEventTick !== w.tick) {
      w.netEventTick = w.tick;
      if (w.netShurikens?.length) {
        var shots = w.netShurikens.filter((s: any) => w.tick <= s.tick + s.duration).map((s: any) =>
          [Math.round(s.x), Math.round(s.y), Math.round(s.dx), Math.round(s.dy), s.duration, s.tick - w.tick]);
        w.netShurikens.length = 0;
        if (shots.length) send("ev", { e: "shuriken", shots });
      }
      for (var bi = 0; bi < w.platforms.length; bi++) {
        var bp = w.platforms[bi];
        if (bp.netTell) {
          var platformEvent = { e: "brk", id: bp.seq, k: bp.netKind || "break",
            b: bp.netKind === "overload" ? bp.netBreakerBot : undefined };
          if (send("ev", platformEvent)) bp.netTell = 0;
        }
      }
      for (var ci = 0; ci < w.coins.length; ci++) {
        var cn0 = w.coins[ci];
        if (!cn0.netTell) continue;
        var coinEvent = { e: "coin" as const, i: cn0.idx ?? ci, seq: cn0.seq };
        if (send("ev", coinEvent)) {
          cn0.netTell = 0;
          if (w.netObjects) w.netObjects.set(netWorldObjectKey(coinEvent), coinEvent);
        }
      }
      for (var ii = 0; ii < w.items.length; ii++) {
        var it0 = w.items[ii];
        if (!it0.netTell) continue;
        var itemEvent = { e: "item" as const, i: it0.idx ?? ii, seq: it0.seq };
        if (send("ev", itemEvent)) {
          it0.netTell = 0;
          if (w.netObjects) w.netObjects.set(netWorldObjectKey(itemEvent), itemEvent);
        }
      }
      for (var k = 0; k < w.monsters.length; k++) {
        var mo = w.monsters[k];
        if (mo.alive || (w.netObjects ? !mo.netGone : mo.netSent)) continue;
        var mobEvent = { e: "mob" as const, id: mobNetId(mo), delay: mo.deathFxAt > w.tick ? mo.deathFxAt - w.tick : undefined };
        if (send("ev", mobEvent)) {
          mo.netSent = true;
          mo.netGone = false;
          if (w.netObjects) w.netObjects.set(netWorldObjectKey(mobEvent), mobEvent);
        }
      }
    }
    var rt = serverNow() - NET_DELAY_MS;
    w.peerRenderTime = Math.max(rt, w.peerRenderTime || 0);
    rt = w.peerRenderTime;
    var highestCam = w.cameraY;
    for (var i = 1; i < w.players.length; i++) {
      var p = w.players[i];
      if (!p.remote) continue;
      interp(w, p, N.buf[p.pid], rt);
      if (p.alive) highestCam = Math.min(highestCam, p.camY);
    }
    /* A remote boosted player can send events from rows that are still off-screen here. */
    generateUntil(w, highestCam - 80);
    while (N.events.length) {
      var e = N.events.shift(), rp = byPid(w, e.pid);
      if (e.e === "shuriken" && w.netObjects && rp?.kind === 2) {
        var remaining = Math.round((e.ts - rt) / tickMs);
        for (const [x, y, dx, dy, duration, delay] of e.shots) {
          if (remaining + delay + duration >= 0) w.abilityShots.push({ x, y, dx, dy, duration, linger: 5, tick: w.tick + remaining + delay });
        }
      } else if (e.e === "mob") {
        if (w.netObjects) applyNetWorldObject(w, e, !!e.restore, e.fxAt ? Math.max(0, Math.round((e.fxAt - rt) / tickMs)) : 0);
        else applyMobEvent(w, e.id);
      } else if (e.e === "dead" && rp) {
        if (rp.alive) { rp.alive = false; rp.why = e.why || "fall"; spawnParts(w, rp.x + 6, rp.y + 8, 10, rp.look.hood, 2.6, 0.1); }
        rp.maxH = Math.max(rp.maxH, (e.m || 0) * PX_PER_M);
        if (w.netRanked) {
          if (rp === me0) w.netDead = true;
          if (Number.isFinite(e.nextCutAt)) w.netRanked.nextCutAt = e.nextCutAt;
          const notices = w.rankedNotices || (w.rankedNotices = []);
          const time = serverNow();
          while (notices.length && notices[0].until <= time) notices.shift();
          notices.push({ text: t('play.player_eliminated', { name: String(rp.name).slice(0, 12) }),
            until: (notices.at(-1)?.until || time) + 2200 });
        } else {
          if (w.netDuel && rp === me0) w.netDead = true;
          toast(w, t('play.player_eliminated', { name: rp.name }));
        }
      }       else if (e.e === "left" && rp) { rp.alive = false; rp.why = "left"; }
      else if (e.e === "brk" || e.e === "rst") applyPlatformEvent(w, e.id, e.e, e.k);
      else if (e.e === "coin" || e.e === "item") {
        if (w.netObjects && Number.isInteger(e.seq)) applyNetWorldObject(w, e, !!e.restore);
        else applyPickupEvent(w, e.e, e.i | 0, e.seq);
      }
    }
    /* After death, follow the watched player: their camera, and the events above (coins, mobs, platforms). */
    if (!me0.alive && !w.secondLifePending) {
      var tgt = watchOf(w);
      w.watchP = tgt;
      w.watchName = tgt?.name || "";
      w.watchBot = tgt && !w.netRanked && !w.netDuel && (tgt.bot || tgt.isBot) ? gameBotNumber(tgt) : null;
      w.watchM = tgt ? metersOf(tgt) : 0;
      if (tgt) {
        w.cameraY = tgt.camY;
        generateUntil(w, w.cameraY - 80);
      }
    }
    if (N.results && N.results.round === w.netRound && w.phase === "play") {
      var R = N.results.ranking;
      if (w.netDuel) w.duelDailyRewards = N.results.dailyRewards ?? [];
      w.eliminatedAt = R.find((row: any) => row.pid === me0.pid)?.eliminatedAt;
      for (var r = 0; r < R.length; r++) { var pp = byPid(w, R[r].pid); if (pp) pp.maxH = Math.max(pp.maxH, R[r].m * PX_PER_M); }
      finish(w);
      for (var r2 = 0; r2 < R.length; r2++) {
        var p3 = byPid(w, R[r2].pid);
        if (p3) {
          p3.place = R[r2].place;
          if (w.netRanked || w.netDuel) {
            p3.rankedHeightM = R[r2].m;
            if (w.netRanked && p3 === me0) w.rankedPoints = R[r2].points;
          }
        }
      }
    }
  };
  function byPid(w: any, pid: number) {
    if (pid === N.you) return w.players[0];
    for (var i = 1; i < w.players.length; i++) if (w.players[i].pid === pid) return w.players[i];
    return null;
  }
  function drawHudPill(ctx: Ctx, left: number, top: number, width: number, height: number, edge: string) {
    const radius = height / 2;
    const middleY = top + radius;
    ctx.beginPath();
    ctx.arc(left + radius, middleY, radius, Math.PI / 2, -Math.PI / 2);
    ctx.arc(left + width - radius, middleY, radius, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = "#151225db";
    ctx.fill();
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }

  function drawPlayStatus(api: any, top: number, label: string, detail = "", warning = false) {
    const ctx = api.ctx;
    const height = detail ? 23 : 14;
    const padding = 8;
    ctx.save();
    ctx.direction = gameDirection();
    ctx.font = localeFont(8.5, true);
    const width = clamp(Math.ceil(ctx.measureText(label).width) + padding * 2, 42, Math.min(132, LW - 46));
    const x = (LW - width) / 2;
    drawHudPill(ctx, x, top, width, height, warning ? "#ffaa958a" : "#b8bed79e");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f3ede3";
    ctx.fillText(label, LW / 2, top + (detail ? 7.5 : height / 2), width - padding * 2);
    if (detail) {
      ctx.font = localeFont(7.5, true);
      ctx.fillStyle = "#ffe0a2";
      ctx.fillText(detail, LW / 2, top + 16.5, width - padding * 2);
    }
    ctx.restore();
    return { x, y: top, w: width, h: height };
  }

  /** Draw the network HUD and return the bottom of any status below the main HUD. */
  N.overlay = function (api: any, w: any) {
    var ctx = api.ctx;
    const left = w.netAt - serverNow();
    let statusBottom = 0;
    if (w.netRanked && w.tick > 0) {
      const time = serverNow(), end = w.netRanked.endsAt;
      const deadline = w.netRanked.nextCutAt ?? end;
      const secs = Math.max(0, Math.ceil((deadline - time) / 1000));
      const clock = Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
      const urgent = secs <= 10;
      const accent = urgent ? "#ffc0ad" : "#afdcd6";
      const label = menuLabel(t(deadline < end ? "league.next_cut" : "league.match_end"));
      const direction = gameDirection();
      const flow = direction === "rtl" ? -1 : 1;
      const radius = RANKED_TIMER_HEIGHT / 2;
      const padding = 5, gap = 3, iconWidth = 6, clockWidth = 23;
      const fixedWidth = padding * 2 + iconWidth + gap * 2 + clockWidth;
      const clockY = hudY(-RANKED_TIMER_SPACE);
      const middleY = clockY + radius;

      ctx.save();
      ctx.direction = direction;
      ctx.font = localeFont(7.5, true);
      const labelWidth = Math.min(Math.ceil(ctx.measureText(label).width), api.rankedTimerMaxWidth() - fixedWidth);
      const width = fixedWidth + labelWidth;
      drawHudPill(ctx, (LW - width) / 2, clockY, width, RANKED_TIMER_HEIGHT, urgent ? "#ffaa958a" : "#b8bed773");

      const start = LW / 2 - flow * (width / 2 - padding);
      const iconX = start + flow * iconWidth / 2;
      ctx.beginPath();
      ctx.arc(iconX, middleY, iconWidth / 2, 0, Math.PI * 2);
      ctx.moveTo(iconX, middleY - 1.6);
      ctx.lineTo(iconX, middleY);
      ctx.lineTo(iconX + 1.3, middleY + 0.7);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 0.75;
      ctx.lineCap = "round";
      ctx.stroke();

      ctx.textBaseline = "middle";
      ctx.textAlign = flow === 1 ? "left" : "right";
      ctx.fillStyle = "#f3ede3";
      ctx.fillText(label, start + flow * (iconWidth + gap), middleY, labelWidth);
      ctx.direction = "ltr";
      ctx.textAlign = "center";
      ctx.font = localeFont(10.5, true);
      ctx.fillStyle = urgent ? accent : "#fff3dc";
      ctx.fillText(clock, start + flow * (iconWidth + gap * 2 + labelWidth + clockWidth / 2), middleY, clockWidth);
      ctx.restore();
      const notices = w.rankedNotices;
      while (notices?.length && notices[0].until <= time) notices.shift();
      if (notices?.length && N.st !== "reconnecting") {
        const text = notices[0].text;
        const width = Math.min(tinyWidth(text) + 12, 132);
        const y = hudY(26);
        box(ctx, Math.round((LW - width) / 2), y, width, 11, C.navy, "#8a6172");
        drawTiny(ctx, text, LW / 2, y + 3, C.cream, "center", width - 8);
        statusBottom = y + 11;
      }
    }
    const ready = !w.startBonusesPending && !w.startBonusesRetry;
    const competitive = w.netRanked || w.netDuel;
    const showCountdown = competitive ? left > 0 || (left > -380 && ready) :
      ready && (stagingPlayArt ? left > -320 : w.tick === 0);
    if (showCountdown) {
      const n = Math.max(0, Math.min(3, Math.ceil(left / (competitive ? 1000 : 500))));
      const y = competitive ? Math.round((viewY0() + viewY1()) / 2) : LH / 2;
      if (stagingPlayArt) {
        const label = n ? String(n) : t('play.start_label');
        ctx.save();
        ctx.font = localeFont(n ? 25 : 14, true);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#191128";
        ctx.fillStyle = "#fff0d6";
        ctx.strokeText(label, LW / 2, y, 100);
        ctx.fillText(label, LW / 2, y, 100);
        ctx.restore();
      } else {
        box(ctx, LW / 2 - 30, y - 24, 60, 40, C.navy, C.gold);
        drawText(ctx, n > 0 ? String(n) : t('play.go'), LW / 2, y - 14, C.gold, n > 0 ? 3 : 1, "center");
      }
    }
    if (N.st === "reconnecting") {
      const label = t('net.reconnecting');
      if (stagingPlayArt) {
        const badge = drawPlayStatus(api, hudY(26), menuLabel(label), "", true);
        return badge.y + badge.h;
      }
      box(ctx, LW / 2 - 60, 24, 120, 13, "#4a1020", C.red);
      drawText(ctx, label, LW / 2, 27, C.cream, 1, "center");
    } else if (!w.players[0].alive && !w.secondLifePending && w.phase === "play") {
      const name = String(w.watchName || "");
      const label = !name ? menuLabel(t('play.waiting')) : w.watchBot != null
        ? t('play.watch_bot', { n: w.watchBot }) : t('play.watch_player', { name });
      const top = stagingPlayArt ? hudY(w.netRanked ? 43 : 26) : w.netRanked ? hudY(64) : 24;
      const badge = drawPlayStatus(api, top, label, name ? gameMeters(w.watchM || 0) : "");
      if (name) api.markBox?.("watch", badge.x, badge.y, badge.w, badge.h);
      return badge.y + badge.h;
    } else if (w.netDuel && w.phase === "play" && !w.players[1]?.alive && w.players[1]) {
      const target = gameMeters(metersOf(w.players[1]));
      const badge = drawPlayStatus(api, hudY(26), t('duel.catch_up', { target }));
      return badge.y + badge.h;
    }
    return statusBottom;
  };

  /* ---------- online screens (shell phase "net") ---------- */
  N.open = function (api: any) {
    N.api = api; N.err = "";
    if (N.st === "update") N.st = N.ws ? "online" : "off";
    if (N.room) { N.sub = "room"; return; }
    N.sub = "home";
    N.connect(function (ok: boolean) { if (!ok) N.sub = "home"; });
  };
  N.bind = function (api: any) { N.api = api; };
  function statusLine() {
    if (N.st === "online") return { t: t('net.online'), c: C.mint };
    if (N.st === "connecting") return { t: t('net.connecting'), c: C.gold };
    if (N.st === "reconnecting") return { t: t('net.reconnecting'), c: C.gold };
    if (N.st === "off") return { t: t('net.connecting'), c: C.gold };
    if (N.st === "unsupported") return { t: N.err || t('err.unsupported'), c: C.red, two: true };
    return { t: N.err || t('err.connection'), c: C.red };
  }
  /* An idle socket that simply closed (iOS suspends the Mini App while you're in the chat; the server's 25 s ping
     then drops it) is not a network failure: reconnect quietly instead of showing a red «НЕТ СВЯЗИ». */
  function quietReconnect() {
    if (N.room || N.ws || N.probing) return;
    if (N.st === "off" || (N.st === "error" && N.sub === "home")) N.connect();
  }
  N.quietReconnect = quietReconnect;
  try {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && N.api && N.api.phase() === "net") quietReconnect();
    });
  } catch (_e) {}
  N.draw = function (api: any) {
    N.api = api;
    if (N.sub === "home" && N.st === "off") quietReconnect();
    var ctx = api.ctx, x = api.colX(), sl = statusLine();
    api.bg();
    if (N.sub === "update" || N.st === "update") return drawUpdate(api, x);
    if (N.sub === "room" && N.room) return drawRoom(api, x);
    if (N.sub === "code") return drawCode(api, x);
    var hd = api.header(t('menu.multiplayer'), 1);
    var subY = hd.bottom + 4;
    drawText(ctx, t('lobby.max_players'), LW / 2, subY, C.cream, 1, "center");
    if (sl.two) {
      box(ctx, x, subY + 14, 152, 24, C.navy, sl.c);
      if (api.markBox) api.markBox("status", x, subY + 14, 152, 24);
      drawText(ctx, t('err.unsupported_line1'), LW / 2, subY + 17, sl.c, 1, "center");
      drawText(ctx, t('err.unsupported_line2'), LW / 2, subY + 27, sl.c, 1, "center");
    } else {
      box(ctx, x, subY + 14, 152, 13, C.navy, sl.c);
      if (api.markBox) api.markBox("status", x, subY + 14, 152, 13);
      drawText(ctx, sl.t, LW / 2, subY + 17, sl.c, 1, "center");
    }
    var y = subY + (sl.two ? 48 : 38);
    api.btn("net:name", x, y, 152, 20, "#1a1430", t('lobby.name', { name: shownNick() }), C.cream, 1, C.gold);
    y += 28;
    var ok = N.st === "online";
    api.btn("net:create", x, y, 152, 30, ok ? C.mint : "#3a3450", t('lobby.create'), INK, 1);
    api.btn("net:enter", x, y + 36, 152, 30, ok ? C.gold : "#3a3450", t('lobby.enter_code'), INK, 1);
    if (!ok && N.st !== "connecting") api.btn("net:retry", x + 26, y + 72, 100, 20, C.navy, t('common.retry'));
    api.btn("net:back", x + 26, LH - 34, 100, 22, C.navy, t('common.back'));
  };
  function drawUpdate(api: any, x: number) {
    var ctx = api.ctx;
    api.header(t('menu.multiplayer'), 1);
    box(ctx, x, Math.round(LH / 2 - 40), 152, 64, C.navy, C.gold);
    drawText(ctx, t('err.reload_line1'), LW / 2, Math.round(LH / 2 - 28), C.gold, 2, "center");
    drawText(ctx, t('err.reload_line2'), LW / 2, Math.round(LH / 2 - 10), C.gold, 2, "center");
    api.btn("net:back", x + 26, LH - 34, 100, 22, C.navy, t('common.back'));
  }
  function drawCode(api: any, x: number) {
    var ctx = api.ctx;
    var hdCode = api.header(t('lobby.room_code'), 1);
    var codeY = hdCode.bottom + 4;
    for (var i = 0; i < 4; i++) {
      box(ctx, x + 14 + i * 32, codeY, 26, 30, C.navy, i === N.code.length ? C.gold : C.cream);
      if (api.markBox) api.markBox("digit" + i, x + 14 + i * 32, codeY, 26, 30);
      if (N.code[i]) drawText(ctx, N.code[i], x + 27 + i * 32, codeY + 8, C.cream, 2, "center");
    }
    var ky = codeY + 40, keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "<", "0", "OK"];
    for (var k = 0; k < 12; k++) {
      var cx = x + (k % 3) * 52, cy = ky + Math.floor(k / 3) * 34;
      var id = keys[k] === "<" ? "net:del" : keys[k] === "OK" ? "net:ok" : "net:k" + keys[k];
      api.btn(id, cx, cy, 48, 30, keys[k] === "OK" ? (N.code.length === 4 ? C.mint : "#3a3450") : "#1a1430", keys[k] === "OK" ? t('lobby.join') : keys[k], keys[k] === "OK" ? INK : C.cream, keys[k] === "OK" ? 1 : 2);
    }
    if (N.err) drawText(ctx, cleanText(N.err, 24), LW / 2, ky + 140, C.red, 1, "center");
    api.btn("net:home", x + 26, LH - 34, 100, 22, C.navy, t('common.back'));
  }
  function drawRoom(api: any, x: number) {
    var ctx = api.ctx, R = N.room, host = N.isHost(), mine = N.mePlayer();
    var y0 = api.belowBand ? api.belowBand() : 20;
    var inviteH = api.drawLobbyInvite?.(y0) || 0;
    y0 += inviteH;
    box(ctx, x, y0, 152, 34, C.navy, C.gold);
    if (api.markBox) api.markBox("room", x, y0, 152, 34);
    drawText(ctx, t('lobby.room'), LW / 2, y0 + 4, C.cream, 1, "center");
    drawText(ctx, R.code, LW / 2, y0 + 14, C.gold, 2, "center");
    if (R.instance && R.players.filter((player: any) => player.bot || player.on).length < 4 && R.phase === "lobby") api.btn("net:friends", x + 18, y0 + 35, 116, 14, "#1a1430", t('social.invite_friend'), C.cream);
    else drawText(ctx, t('lobby.share_code'), LW / 2, y0 + 38, "#9a8ab8", 1, "center");
    var sorted = R.players.slice().sort(function (a: any, b: any) { return a.slot - b.slot; });
    var row0 = y0 + 50;
    /* The invite gets its own row. Compact the player slots while it is visible. */
    var slotH = inviteH ? 30 : 36, slotGap = 2, slotStep = slotH + slotGap;
    for (var i = 0; i < 4; i++) {
      var y = row0 + i * slotStep, p = sorted[i];
      if (!p) {
        if (host) api.btn("net:addbot", x, y, 152, slotH, "#1a1430", t('lobby.add_bot'), C.cream);
        else { box(ctx, x, y, 152, slotH, "#141030", "#3a3450"); drawText(ctx, t('lobby.empty'), LW / 2, y + Math.floor((slotH - 7) / 2), "#5a4c82", 1, "center"); }
        continue;
      }
      var isMe = p.pid === N.you;
      var rim = isMe ? C.gold : p.ready || p.bot ? C.mint : !p.on ? C.red : C.cream;
      box(ctx, x, y, 152, slotH, isMe ? "#2a2050" : C.navy, rim);
      if (api.markBox) api.markBox("slot" + i, x, y, 152, slotH);
      if (inviteH) drawPortraitCrop(ctx, p.kind, x + 4, y + 2, 26);
      else drawPortrait(ctx, p.kind, x + 2, y + 2, 1);
      var heroNm = CHARS[p.kind]?.name || "";
      var slotLab = p.bot ? slotLabel(p.name || t('lobby.bot'), heroNm, host ? 84 : 104) : slotLabel(p.name, heroNm, host && !isMe ? 84 : 104);
      drawText(ctx, slotLab, x + 40, y + Math.floor((slotH - 7) / 2), C.cream, 1, "left");
      if (host && !isMe) api.btn("net:kick" + p.pid, x + 128, y + Math.floor((slotH - 15) / 2), 18, 15, "#1a1430", "X", C.cream);
    }
    var my = row0 + 4 * slotStep + 4;
    if (host) {
      api.btn("net:mprev", x, my, 20, 18, "#1a1430", "<", C.cream);
      api.btn("net:mnext", x + 132, my, 20, 18, "#1a1430", ">", C.cream);
    }
    box(ctx, x + 22, my, 108, 18, C.navy, C.cream);
    drawText(ctx, t('lobby.map', { name: mapInfo(R.map).name }), LW / 2, my + 6, C.gold, 1, "center");
    api.btn("net:hero", x, my + 22, 152, 18, "#1a1430", t('lobby.hero', { name: CHARS[api.save().char].name }), C.cream, 1, C.gold);
    var leaveY = LH - 26;
    var by = leaveY - 30;
    if (N.session && N.session.rounds && N.session.rounds.length && my + 44 < by - 16) N.drawEvening(ctx, x, my + 44, by - 2);
    if (host) {
      var others = R.players.filter(function (q: any) { return q.pid !== R.host && q.on && !q.bot; });
      var allReady = others.every(function (q: any) { return q.ready; });
      if (hasOpponent(R)) {
        api.btn("net:start", x, by, 152, 26, allReady ? C.mint : "#3a3450", allReady ? t('lobby.start') : t('lobby.waiting_ready'), INK, 1);
      } else {
        box(ctx, x, by, 152, 26, "#3a3450", C.cream);
        drawText(ctx, t('lobby.need_players'), LW / 2, by + 9, C.cream, 1, "center");
      }
    } else {
      var rd = mine && mine.ready;
      api.btn("net:ready", x, by, 152, 26, rd ? C.mint : C.gold, rd ? t('lobby.ready') : t('lobby.set_ready'), INK, 1);
    }
    if (N.st === "reconnecting") drawText(ctx, t('net.reconnecting'), LW / 2, by - 10, C.gold, 1, "center");
    api.btn("net:leave", x, leaveY, 152, 22, C.navy, t('lobby.leave'));
  }
  function slotLabel(name: string, hero: string, maxW: number) {
    var suffix = hero ? " · " + hero : "";
    var room = maxW - textWidth(suffix, 1);
    var nm = drawableChars(String(name || ""));
    while (nm.length > 1 && textWidth(nm, 1) > room) nm = nm.slice(0, -1);
    if (!nm) nm = "Hopp";
    return nm + suffix;
  }
  function watchOf(w: any) {
    var list: any[] = [];
    for (var i = 1; i < w.players.length; i++) if (w.players[i].alive) list.push(w.players[i]);
    if (!list.length) return null;
    if (w.watchP && w.watchP.alive && list.indexOf(w.watchP) >= 0) return w.watchP;
    w.watchP = list[0];
    return w.watchP;
  }
  N.cycleWatch = function (w: any, dir: number) {
    var list: any[] = [];
    for (var i = 1; i < w.players.length; i++) if (w.players[i].alive) list.push(w.players[i]);
    if (!list.length) return;
    var cur = list.indexOf(w.watchP);
    if (cur < 0) cur = 0;
    else cur = (cur + (dir < 0 ? list.length - 1 : 1)) % list.length;
    w.watchP = list[cur];
  };
  N.tap = function (id: string, api: any) {
    if (id === "net:friends") { api.friends(); return; }
    N.api = api;
    if (id === "net:menu") { api.setPhase("net"); N.open(api); return; }
    if (id === "net:back") { api.goMenu(); return; }
    if (id === "net:retry") { N.err = ""; N.connect(); return; }
    if (id === "net:evup") { N.evOff = Math.max(0, (N.evOff || 0) - 1); return; }
    if (id === "net:addbot") { send("bot", {}); return; }
    if (id.indexOf("net:kick") === 0) { send("kick", { pid: parseInt(id.slice(8), 10) }); return; }
    if (id === "net:name") {
      var cur = shownNick();
      var v = typeof window !== "undefined" && window.prompt ? window.prompt(t('lobby.name_prompt'), cur) : null;
      if (v != null) {
        var c = cleanNick(v);
        /* Saving the default back unchanged keeps following the Telegram name; anything else is the player's own. */
        var keep = c && c !== defaultNick() ? c : "";
        try { localStorage.setItem("hoppak.nick", keep); } catch (_e) {}
        if (!c && v) api.say(t('err.invalid_name'));
      }
      /* The keyboard may have resized the webview: settle the layout once it is gone. */
      if (api.relayout) { setTimeout(api.relayout, 300); setTimeout(api.relayout, 1300); }
      return;
    }
    if (id === "net:create") { if (N.st !== "online") { N.connect(); return; } N.create(); return; }
    if (id === "net:enter") { if (N.st !== "online") { N.connect(); return; } N.code = ""; N.err = ""; N.sub = "code"; return; }
    if (id === "net:home") { N.sub = "home"; N.err = ""; return; }
    if (id.indexOf("net:k") === 0) { if (N.code.length < 4) N.code += id.slice(5); N.err = ""; return; }
    if (id === "net:del") { N.code = N.code.slice(0, -1); return; }
    if (id === "net:ok") { if (N.code.length === 4) N.join(N.code); return; }
    if (id === "net:ready") {
      var m = N.mePlayer();
      if (m && m.ready) { N.roundBonuses = null; send("ready", { ready: false }); }
      else api.chooseBonuses(t('lobby.set_ready'), function (bonuses: any) {
        if (send("ready", { ready: true })) N.roundBonuses = bonuses;
      });
      return;
    }
    if (id === "net:start") {
      /* Keep a host from starting until the lobby has enough ready players. */
      var R0 = N.room, notReady = R0 && R0.players.some(function (q: any) { return q.pid !== R0.host && q.on && !q.bot && !q.ready; });
      if (!hasOpponent(R0) || notReady) return;
      api.chooseBonuses(t('lobby.start'), function (bonuses: any) {
        if (hasOpponent(N.room) && send("start", {})) N.roundBonuses = bonuses;
      });
      return;
    }
    if (id === "net:mprev" || id === "net:mnext") {
      var om = api.openMaps(), li = Math.max(0, om.indexOf(N.room.map));
      if (om.indexOf(N.room.map) < 0) om = om.concat([N.room.map]);
      send("map", { map: om[mod(li + (id === "net:mnext" ? 1 : -1), om.length)] }); return;
    }
    if (id === "net:hero") {
      var s = api.save(), k = s.char;
      for (var n = 1; n <= CHARS.length; n++) { var kk = mod(s.char + n, CHARS.length); if (api.heroOwned(kk)) { k = kk; break; } }
      s.char = k; api.saveNow(); send("hero", { kind: k }); return;
    }
    if (id === "net:leave") { N.leave(); N.sub = "home"; return; }
    if (id === "net:rematch") { api.setPhase("net"); N.sub = N.room ? "room" : "home"; return; }
  };
  /* resume a session after a page reload (iOS likes to reload backgrounded tabs) */
  N.tryResume = function (api: any) {
    N.api = api;
    if (!load("hoppak.net.token")) return;
    startReconnect();
    N.connect();
  };
  return N;
})();
