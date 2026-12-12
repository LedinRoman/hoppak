
/* ---------------- Game shell: screens, input, loop ---------------- */
function startHoppak(canvas: HTMLCanvasElement): any {
  var raw = canvas.getContext("2d");
  const showHitboxes = new URLSearchParams(window.location.search).get("hitboxes") === "1";
  var noop = function () {};
  if (!raw) return { destroy: noop };
  var ctx: Ctx = raw;
  var wrap = canvas.parentElement;
  const page = document.documentElement;
  const isWebsite = typeof PROFILE === "undefined" || PROFILE.isPlainBrowser();
  const useWebsiteFrame = stagingPlayArt && isWebsite;
  let telegramDesktopFrame = false;
  const stagePauseDialog = document.getElementById("pause-screen") as HTMLDialogElement | null;
  const stageTutorialDialog = document.getElementById("tutorial-screen") as HTMLDialogElement | null;
  const stageBonusStatus = document.getElementById("play-bonus-status");
  const stageBonusRetryDialog = document.getElementById("play-bonus-retry") as HTMLDialogElement | null;
  let menuBackHandler: (() => boolean) | null = null;
  let menuResultsHandler: (() => void) | null = null;
  var phase = "menu"; /* menu | shop | items | camp | ency | lobby | play | results | font */
  var world: any = null;
  var tutorialKey = "hoppak_tutorial_v1";
  var tutorialState = storageGet(tutorialKey);
  var tutorialFirstVisit = tutorialState === "pending" ||
    (!tutorialState && storageGet("hoppak_save") == null && storageGet("hoppak_char") == null);
  var initialProfileReady = typeof PROFILE === "undefined" || !PROFILE.apiOrigin();
  let profileStartup = Promise.resolve();
  let visualStartup = Promise.resolve();
  let bootLoading = stagingPlayArt && !!document.getElementById("game-loading");
  var playAfterProfile = false;
  var tutorial: { lesson: number; retry: boolean; used: boolean; stompAt: number; target: ReturnType<typeof setUpTutorialLesson> } | null = null;
  var save = loadSave();
  save.display = {
    brightness: Number.isFinite(save.display?.brightness) ? clamp(save.display.brightness, 50, 150) : 90,
    contrast: Number.isFinite(save.display?.contrast) ? clamp(save.display.contrast, 50, 150) : 100,
  };
  function applyDisplaySettings() {
    const style = document.documentElement.style;
    style.setProperty("--display-brightness", String(save.display.brightness / 100));
    style.setProperty("--display-contrast", String(save.display.contrast / 100));
  }
  applyDisplaySettings();
  const fpsCounter = document.getElementById("fps-counter");
  let fpsSince = 0, fpsFrames = 0;
  if (fpsCounter) fpsCounter.hidden = save.showFps !== true;
  if (typeof PROFILE !== "undefined" && PROFILE.apiOrigin()) save.coins = PROFILE.cachedCoins();
  var mode = "solo";
  var room: any = { round: 0 };
  var shopHero = save.char;
  const heroShopOrder = [0, 1, 2, 4, 3, 5];
  var buyingItem = "";
  var shopQuantities: Record<string, number> = {};
  type RunBonuses = Record<string, boolean>;
  var bonusPicker: { selection: RunBonuses; label: string; map: string; accept: (selection: RunBonuses) => void } | null = null;
  let cancelRunPreparation: (() => void) | null = null;
  var abHintRun = false;
  var abTap = false;
  var lastAbilityTap: any = null;
  var AB_TAP_DURATION = 180, AB_TAP_INTERVAL = 260, AB_TAP_MOVE = 16, AB_TAP_DISTANCE = 32;
  var lobbyMap = save.bg;
  var flash = "", flashT = 0, flashPh = "";
  var autoPlay = false;
  var held: any = { left: false, right: false, kl: false, kr: false };
  var pointers: any = {};
  var simHold = false; /* test hook: sim frozen (no overlay), stepped with simTicks */
  var acc = 0, uiAcc = 0, UI_STEP = 1 / 60, lastT = -1, raf = 0, running = true, driving = false, ui = 0;
  var androidCanvas = false, androidDprLimit = 2, androidLateFrames = 0;
  const androidScaleKey = "hoppak_android_solo_scale";
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const lowMemory = deviceMemory != null && deviceMemory > 0 && deviceMemory <= 4;
  let androidPlayScale = storageGet(androidScaleKey) === "1" || lowMemory || /\bRedmi 10C\b/i.test(navigator.userAgent) ? 1 : 2;
  let androidPlayLateFrames = 0;
  const soloRender = { tick: -1, x: 0, y: 0, cameraY: 0 };
  var hits: CanvasHit[] = [];
  const canvasControls = createCanvasControls(canvas, (id, value) => {
    audioUnlock();
    if (value == null) activate(id);
    else setSlider(id, volGeom.x + volGeom.w * value / 100);
  }, id => {
    if (!languageOpen || !id.startsWith("language:option:")) return;
    languageCursor = Number(id.slice("language:option:".length));
    const top = languageCursor * languageRowH;
    const lower = Math.min(languageScrollMax, Math.max(0, top + 2 * languageRowH - languageListH));
    const upper = Math.max(0, top - languageRowH);
    languageScroll = clamp(languageScroll, lower, upper);
  });
  var SCALE = 1, pScale = 1, pScaleY = 1, cssScale = 1, isWide = false, isPhone = false, phoneLand = false, lastBackdropMap = "";
  var cinemaOn = false, cinemaBtn: any = null;
  var fieldLocked = false, landPause = false, manualPause = false, lastFill = false;
  var resumeCd = 0, resumeAt = 0, abDenyT = 0, refuseT = 0, popT = -1, wasReady = false, coinT0 = -1, coinSkip = false;
  var pressId: any = null;
  var rankY: any = {};
  var rankHead: any = {};
  var confirmId: any = null, confirmAt = 0;
  var campCard = -1;
  var encyTab = "heroes";
  var encyCard = -1;
  var encyPage = 0;
  var encyScroll = 0;
  var encyScrollMax = 0;
  var encyDrag: any = null;
  var showSet = false;
  var activeDialog: HTMLDialogElement | null = null;
  var languageOptions = Object.entries(GAME_I18N_LANGUAGES);
  var languageRowH = 22;
  var languageListH = 132;
  var languageScrollMax = languageOptions.length * languageRowH - languageListH;
  var languageOpen = false;
  var languageScroll = 0;
  var languageCursor = 0;
  var languageDrag: { pointer: number; y: number; start: number; moved: boolean } | null = null;
  var languagePickerBounds: { x: number; y: number; w: number; h: number } | null = null;
  var menuLay: any = null;
  var screenLay: any[] = [];
  var resultLay: any[] = [];
  var pauseLay: any[] = [];
  var showProf = false;
  let avatarPage = false;
  var runStats: any = null, runStatsOwner = "";
  type CareerReward = { level: number; atXp: number; coins: number; item: string | null };
  type CareerProgress = { level: number; xp: number; maxLevel: number; nextReward: CareerReward | null;
    xpInLevel: number; xpForNextLevel: number | null };
  type Career = CareerProgress & {
    rewards: (CareerReward & { status: "claimed" | "available" | "locked" })[];
    badges?: string[];
  };
  let career: Career | null = null, careerOwner = "", careerRequest = 0, careerLoading = false;
  let careerClaiming: number | null = null, careerError = "", careerReturn = "menu", careerReturnProfile = false;
  let careerScroll = 0;
  let careerList: { x: number; y: number; width: number; height: number; max: number; thumb: number } | null = null;
  let careerDrag: { pointer: number; y: number; start: number; moved: boolean; scrollbar: boolean } | null = null;
  const careerRowHeight = 26;
  var boardMap = 0, boardPage = 0, boardRequest = 0, boardLoading = false, boardOwner = "", boardData: any = null;
  var dailyRows: any[] = [], dailyBusy = false, dailyClaiming: string | null = null, dailyOwner = "", dailyRequest = 0, dailyExpires = 0;
  const DAILY_REWARD_REFRESH_MS = 60_000;
  let dailyRefreshAt = 0;
  var dailyClaimError: { key: string; until: number } | null = null;
  var leagueData: any = null, leagueOwner = "", leagueLoading = false, leagueError = "", leagueRefreshAt = 0;
  var leagueRows: any[] = [], leagueRefreshPending = false;
  let shopFromLeague = false;
  var leagueScroll = 0, leagueScrollMax = 0, leagueListTop = 0, leagueListBottom = 0;
  var leagueDrag: { y: number; start: number; moved: boolean } | null = null;
  var leagueThresholds: Record<string, number> | null = null, leagueThresholdsLoading = false;
  let leagueRulesData: any = null;
  var leagueThemes: Record<string, { base: string; accent: string }> = {
    wood: { base: "#4e2d1b", accent: "#efbb77" },
    stone: { base: "#3b3c49", accent: "#cbc2cb" },
    copper: { base: "#663a29", accent: "#ffab80" },
    silver: { base: "#535e71", accent: "#d7edff" },
    gold: { base: "#665021", accent: "#ffdf7c" },
    diamond: { base: "#23395b", accent: "#a4f6fc" }
  };
  var menuTabLayer: Ctx | null = null;
  var menuTabBase = "#18172a";
  var socialModel: any = null, socialOwner = "", socialLoading = false, socialReload = false, socialMissing = false, socialBusy = false;
  var inviteOwner = "", closedInvites = new Set<string>();
  var inviteNotice: { id: string; name: string; playUntil: number } | null = null;
  const inviteNoticeHeight = 25;
  let netStatusBottom = 0;
  var socialPane = "friends", socialPage = 0, socialReturn = "menu";
  /* Tab/grid/portrait files live in game/ui/{tab,grid,portrait}. Replacing an icon is replacing that file. */
  var photoSlot: any = { url: "", cv: null, fail: false };
  var tgInsetBound = false;
  var unbindTgLifecycle: (() => void) | null = null;
  var paused = false;
  var netLW = 0;
  function where(i: number) { return [() => t('map.city.location'), () => t('map.jungle.location'), () => t('map.ice.location'), () => t('map.lava.location'), () => t('map.aqua.location'), () => t('map.space.location')][i](); }
  function to(i: number) { return [() => t('map.city.destination'), () => t('map.jungle.destination'), () => t('map.ice.destination'), () => t('map.lava.destination'), () => t('map.aqua.destination'), () => t('map.space.destination')][i](); }
  function hto(i: number) { return [() => t('hero.pilot.destination'), () => t('hero.pirate.destination'), () => t('hero.ninja.destination'), () => t('hero.robot.destination'), () => t('hero.mage.destination'), () => t('hero.knight.destination')][i](); }

  if (!stagingPlayArt) {
    warmHeroSprites();
    warmBonusSprites();
  }
  function isPageBuild() { return typeof HOP_PAGE !== "undefined" && !!HOP_PAGE; }
  function netFixedLW() {
    if (phase === "duel-replay") return duelReplayWidth;
    return (typeof NET !== "undefined" && NET && typeof NET.fixedLW === "function") ? (NET.fixedLW() || 0) : 0;
  }
  function syncBackdrop(mapId: string) {
    if (!wrap) return;
    const desktopFrame = (useWebsiteFrame && isWide) || telegramDesktopFrame;
    const theme = !desktopFrame && phase === "league" ? currentLeagueTheme() : null;
    const backdropKey = desktopFrame ? "website:" + mapId : theme?.base ?? mapId;
    if (backdropKey === lastBackdropMap) return;
    lastBackdropMap = backdropKey || "";
    if (theme) { wrap.style.background = theme.base; return; }
    if (stagingPlayArt && !desktopFrame) { wrap.style.background = "#100b21"; return; }
    const cols = skyAt(mapId, 0);
    const gradient = "linear-gradient(" + cols[0] + " 0%, " + cols[1] + " 50%, " + cols[2] + " 100%)";
    if (desktopFrame) {
      page.style.setProperty("--website-backdrop", gradient);
      wrap.style.background = cinemaOn ? "#000000" : "transparent";
    } else wrap.style.background = gradient;
  }
  /* Menu / lobby sky follows the map that is actually selected on this screen. */
  function menuMap() {
    if (world && (phase === "play" || phase === "results")) return world.map || save.bg;
    if (phase === "lobby") return lobbyMap || save.bg;
    if (phase === "leaderboard" && boardMap > 0) return MAPS[boardMap - 1].id;
    if (phase === "net" && typeof NET !== "undefined" && NET && NET.room && NET.room.map) return NET.room.map;
    return save.bg;
  }
  /* Layout viewport (the fixed #wrap), not visualViewport: in Telegram iOS the visual viewport can be shorter
     than the webview (stripes above/below) and it shrinks while the keyboard is up. */
  var stableView: any = null, shrinkSince = 0, shrinkTimer: any = 0;
  function rawViewSize() {
    if (wrap) {
      var r = wrap.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { w: r.width, h: r.height, x: 0, y: 0 };
    }
    var vv = window.visualViewport;
    if (vv && vv.width > 0 && vv.height > 0) return { w: vv.width, h: vv.height, x: vv.offsetLeft || 0, y: vv.offsetTop || 0 };
    var r2 = canvas.getBoundingClientRect();
    return { w: Math.max(1, r2.width), h: Math.max(1, r2.height), x: 0, y: 0 };
  }
  function viewSize() {
    var v = rawViewSize();
    /* A phone keyboard (name prompt) shrinks the height for a moment with the width unchanged.
       Keep the last stable size; accept the new one only if it is still there 1.2 s later. */
    if (stableView && isCoarsePointer() && Math.abs(v.w - stableView.w) < 2 && v.h < stableView.h * 0.85) {
      var nowMs = Date.now();
      if (!shrinkSince) shrinkSince = nowMs;
      if (nowMs - shrinkSince < 1200) {
        if (!shrinkTimer) shrinkTimer = setTimeout(function () { shrinkTimer = 0; resize(); }, 1250);
        return stableView;
      }
    }
    shrinkSince = 0;
    stableView = v;
    return v;
  }
  function isCoarsePointer() {
    try {
      if (window.matchMedia) {
        if (window.matchMedia("(pointer: coarse)").matches) return true;
        if (window.matchMedia("(any-pointer: coarse)").matches) return true;
      }
    } catch (_e) {}
    try { if (navigator && (navigator.maxTouchPoints || 0) > 0) return true; } catch (_e2) {}
    try { if ("ontouchstart" in window) return true; } catch (_e3) {}
    return false;
  }
  function cinemaAllowed() {
    if (sessionNote) return false;
    try {
      var tg = (window as any).Telegram && (window as any).Telegram.WebApp;
      if (tg && tg.initData) return false;
    } catch (_e) {}
    try {
      if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) return false;
    } catch (_e2) {}
    return true;
  }
  function typingTarget(e: any) {
    var el = e && e.target;
    if (!el) return false;
    var tag = String(el.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    return !!el.isContentEditable;
  }
  function paintCinemaBtn() {
    if (!cinemaBtn) return;
    var c = cinemaBtn.firstChild;
    var g = c && c.getContext && c.getContext("2d");
    if (!g) return;
    g.imageSmoothingEnabled = false;
    g.fillStyle = "#162040";
    g.fillRect(0, 0, 22, 22);
    g.fillStyle = "#f6ecd0";
    g.fillRect(0, 0, 22, 1); g.fillRect(0, 21, 22, 1); g.fillRect(0, 0, 1, 22); g.fillRect(21, 0, 1, 22);
    g.fillStyle = cinemaOn ? "#62e6be" : "#f6ecd0";
    g.fillRect(4, 4, 5, 1); g.fillRect(4, 4, 1, 5);
    g.fillRect(13, 4, 5, 1); g.fillRect(17, 4, 1, 5);
    g.fillRect(4, 17, 5, 1); g.fillRect(4, 13, 1, 5);
    g.fillRect(13, 17, 5, 1); g.fillRect(17, 13, 1, 5);
  }
  function updateDesktopLanguage() {
    document.documentElement.lang = gameLanguage();
    loadLocaleFont();
    var hintEl = document.getElementById("desk-hint");
    if (hintEl) {
      var deskHasAb = !!(CHARS[save.char] && CHARS[save.char].ab);
      hintEl.textContent = deskHasAb ? t('play.desktop_ability_hint') : t('play.desktop_hint');
    }
    if (cinemaBtn) cinemaBtn.setAttribute("aria-label", t('settings.cinema'));
  }
  function refreshGameTranslations() {
    if (typeof PROFILE === "undefined" || !PROFILE || !PROFILE.apiOrigin) return;
    loadGameTranslations(PROFILE.apiOrigin(), function () { if (running) { updateDesktopLanguage(); resize(); } });
  }
  let languageChange = 0;
  function chooseLanguage(locale: string, remember = true) {
    languageOpen = false;
    const change = ++languageChange;
    if (locale === gameLanguage()) {
      if (remember && stagingPlayArt) setGameLanguage(locale);
      return;
    }
    const apply = () => {
      if (!running || change !== languageChange) return;
      setGameLanguage(locale, remember);
      updateDesktopLanguage();
      resize();
      refreshGameTranslations();
    };
    if (GAME_I18N_BUILTIN[locale]) { apply(); return; }
    return loadBuiltinGameLanguage(locale).then(loaded => {
      if (loaded) apply();
      else if (!remember && change === languageChange && running) refreshGameTranslations();
    });
  }
  function drawLanguagePicker() {
    var anchor = languagePickerBounds;
    if (!languageOpen) return;
    if (!anchor || sessionNote || bonusPicker || phoneLand) { languageOpen = false; return; }
    var height = languageListH + 4;
    var below = anchor.y + anchor.h + 2;
    var bottom = viewY1() - 8;
    var y = clamp(below + height <= bottom ? below : anchor.y - height - 2, contentTop(), bottom - height);
    var x = anchor.x, w = anchor.w;
    var top = y + 2, end = top + languageListH;
    hits = [];
    addHit("language:close", -FIELD_OX / pScale, -FIELD_OY / pScaleY, canvas.width / pScale, canvas.height / pScaleY);
    addHit("language:panel", x, y, w, height);
    markBox("language:panel", x, y, w, height);
    box(ctx, x, y, w, height, C.navy, C.cream);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, top, w - 7, languageListH);
    ctx.clip();
    var first = Math.floor(languageScroll / languageRowH);
    for (var i = first; i < languageOptions.length; i++) {
      var rowY = top + i * languageRowH - languageScroll;
      if (rowY >= end) break;
      var [locale, label] = languageOptions[i];
      var selected = locale === gameLanguage();
      var rowFill = selected ? C.mint : (i === languageCursor ? "#32355a" : C.navy);
      rect(ctx, x + 2, rowY, w - 7, languageRowH - 1, rowFill);
      drawLocalized(ctx, label, x + 7, rowY + 6, selected ? TYPECOL.ink : TYPECOL.primary, 10, "left", w - 18);
      var id = "language:option:" + i;
      var hitY = Math.max(top, rowY), hitH = Math.min(end, rowY + languageRowH) - hitY;
      addHit(id, x + 2, hitY, w - 7, hitH, label);
      markBox(id, x + 2, hitY, w - 7, hitH);
    }
    ctx.restore();
    var thumb = Math.max(10, Math.round(languageListH * languageListH / (languageOptions.length * languageRowH)));
    rect(ctx, x + w - 4, top + Math.round((languageListH - thumb) * languageScroll / languageScrollMax), 2, thumb, C.gold);
  }
  function ensureCinemaBtn() {
    var show = cinemaAllowed() && isWide;
    if (!show) {
      if (cinemaBtn) cinemaBtn.style.display = "none";
      return;
    }
    if (!cinemaBtn && typeof document !== "undefined") {
      cinemaBtn = document.createElement("button");
      cinemaBtn.type = "button";
      cinemaBtn.id = "cinema";
      cinemaBtn.setAttribute("aria-label", t('settings.cinema'));
      cinemaBtn.style.cssText = "position:fixed;top:8px;right:8px;z-index:40;width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer;";
      var c = document.createElement("canvas");
      c.width = 22; c.height = 22;
      c.style.cssText = "width:22px;height:22px;image-rendering:pixelated;display:block;";
      cinemaBtn.appendChild(c);
      cinemaBtn.addEventListener("click", function (ev: any) {
        ev.preventDefault();
        ev.stopPropagation();
        toggleCinema();
      });
      document.body.appendChild(cinemaBtn);
    }
    if (cinemaBtn) cinemaBtn.style.display = "block";
    paintCinemaBtn();
  }
  function enterCinema() {
    if (!cinemaAllowed()) return;
    cinemaOn = true;
    try {
      var root: any = document.documentElement;
      var req = root.requestFullscreen || root.webkitRequestFullscreen;
      if (req) {
        var p = req.call(root);
        if (p && p.catch) p.catch(function () {});
      }
    } catch (_e) {}
    resize();
  }
  function exitCinema() {
    cinemaOn = false;
    try {
      var doc: any = document;
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        var exit = doc.exitFullscreen || doc.webkitExitFullscreen;
        if (exit) exit.call(doc);
      }
    } catch (_e) {}
    resize();
  }
  function toggleCinema() { if (cinemaOn) exitCinema(); else enterCinema(); }
  function androidNetPlay() { return androidCanvas && phase === "play" && world && world.net; }
  function androidLocalPlay() { return androidCanvas && fieldLocked && phase === "play" && world && !world.net; }
  function smoothLocalSolo(run: any) {
    return save.smoothMotion !== false && !run.net && run.mode === "solo";
  }
  function applyCanvasTransform() {
    ctx.setTransform(pScale, 0, 0, pScaleY, FIELD_OX, FIELD_OY);
    ctx.imageSmoothingEnabled = false;
  }
  function resize() {
    var vs = viewSize();
    var cssW = Math.max(1, vs.w), cssH = Math.max(1, vs.h);
    var dpr = Math.max(1, window.devicePixelRatio || 1);
    /* Phone = coarse/touch AND the short side is below ~540. Width alone
       would treat a landscape phone (844×390) as a desktop. */
    const coarsePointer = isCoarsePointer();
    isPhone = coarsePointer && Math.min(cssW, cssH) < 540;
    isWide = cssW >= 540 && !isPhone;
    var tgPlatform = (window as any).Telegram?.WebApp?.platform;
    const telegramDesktop = tgPlatform === "tdesktop" || tgPlatform === "macos" ||
      (!coarsePointer && !/^(ios|android|android_x)$/.test(tgPlatform || ""));
    telegramDesktopFrame = stagingPlayArt && !isWebsite && isWide && telegramDesktop;
    if (useWebsiteFrame) page.toggleAttribute("data-website-frame", isWide);
    if (stagingPlayArt && !isWebsite) page.toggleAttribute("data-telegram-desktop-frame", telegramDesktopFrame);
    androidCanvas = !isWide && (tgPlatform === "android" || /\bAndroid\b/i.test(navigator.userAgent));
    if (androidCanvas) dpr = Math.min(dpr, androidDprLimit);
    phoneLand = isPhone && cssW > cssH;
    var frameX = isWide ? 24 : 0;
    var frameY = isWide ? (cssH >= 740 ? 16 : 4) : 0;
    var availW = Math.max(160, cssW - frameX * 2);
    var availH = Math.max(240, cssH - frameY * 2);
    const inField = phase === "play" || phase === "duel-replay";
    var lw = netFixedLW() || (inField ? FIELD_W : 160);
    var lh = 346;
    if (fieldLocked) {
      lw = LW;
      if (inField) lh = LH;
    }
    var pxW: number, pxH: number, cssWpx: number, cssHpx: number;
    if (isWide) {
      if (cinemaOn) {
        var maxW = Math.max(160, cssW);
        var maxH = Math.max(240, cssH);
        var intScale = Math.max(1, Math.min(Math.floor(maxW / lw), Math.floor(maxH / lh)));
        cssScale = intScale * lh >= maxH - 1 ? intScale : Math.min(maxW / lw, maxH / lh);
        pScale = cssScale * dpr;
      } else {
        pScale = Math.max(1, Math.min(Math.floor((availW * dpr) / lw), Math.floor((availH * dpr) / lh)));
        cssScale = pScale / dpr;
      }
      pxW = Math.max(1, Math.round(lw * pScale));
      pxH = Math.max(1, Math.round(lh * pScale));
      cssWpx = lw * cssScale;
      cssHpx = lh * cssScale;
      canvas.style.position = "";
      canvas.style.left = "";
      canvas.style.top = "";
      canvas.style.boxShadow = telegramDesktopFrame ? "" : "0 0 0 2px #f6ecd0, 0 0 0 6px #162040, 0 20px 60px rgba(0,0,0,0.7)";
      canvas.style.borderRadius = telegramDesktopFrame ? "" : "4px";
      pScaleY = pScale;
    } else {
      /* Phone / narrow, 0.56 fractional nearest-neighbor. Menu/shop still fit
         the whole 346-tall UI (pads on the sides if the viewport is short and
         wide). During play (fieldLocked) the field fills the width so platforms
         reach the screen edges; any leftover height crops the top of the 346
         view (HUD uses hudY). Sim stays LW×LH; death and camera still use LH. */
      var fillWidth = fieldLocked && inField;
      if (fillWidth) {
        /* Fill the width at device-pixel scale. The Telegram safe area positions the HUD,
           while the world continues underneath it. Extra height is shown above the 346 field. */
        var devW = Math.round(availW * dpr), devH = Math.round(availH * dpr);
        var pF = devW / lw, visH;
        var insetCss = insetTopCss();
        for (var tries = 0; tries < 3; tries++) {
          cssScale = pF / dpr;
          VIEW_PAD = Math.max(0, (availW / cssScale - lw) / 2);
          VIEW_TOPPAD = Math.max(0, Math.round(insetCss / cssScale));
          visH = devH / pF - VIEW_TOPPAD;
          if (visH >= lh) { VIEW_CROP = -(visH - lh); VIEW_BOT = 0; break; }
          VIEW_CROP = 0;
          VIEW_BOT = Math.max(0, lh - visH);
          var botMax = viewBotMax(lh, world?.jumpScale);
          if (VIEW_BOT <= botMax) break;
          VIEW_CROP = Math.min(TOP_CROP_MAX, VIEW_BOT - botMax);
          VIEW_BOT = botMax;
          if (lh - VIEW_CROP - VIEW_BOT <= visH + 1e-6) break;
          /* Too short even after the crop cap: zoom out so the cropped field fits the height (side pads). */
          pF = devH / (lh - VIEW_CROP - VIEW_BOT + VIEW_TOPPAD);
        }
        cssWpx = (lw + 2 * VIEW_PAD) * cssScale;
        cssHpx = (lh - VIEW_CROP - VIEW_BOT + VIEW_TOPPAD) * cssScale;
      } else if (!inField && availH * lw > availW * lh) {
        /* Fill the viewport with the UI background, including after a run.
           Safe-area padding is applied to controls in the canvas. */
        cssScale = availW / lw;
        lh = Math.round(availH / cssScale);
        VIEW_PAD = 0; VIEW_TOPPAD = 0;
        VIEW_CROP = 0; VIEW_BOT = 0;
        cssWpx = availW;
        cssHpx = availH;
      } else {
        cssScale = Math.min(availW / lw, availH / lh);
        VIEW_PAD = Math.max(0, (availW / cssScale - lw) / 2); VIEW_TOPPAD = 0;
        VIEW_CROP = 0; VIEW_BOT = 0;
        cssWpx = (lw + 2 * VIEW_PAD) * cssScale;
        cssHpx = lh * cssScale;
      }
      var worldW = lw + 2 * VIEW_PAD;
      var worldH = lh - VIEW_CROP - VIEW_BOT + VIEW_TOPPAD;
      // In Android matches, rasterize each game pixel once and let the browser upscale the canvas.
      // The controls and safe-area layout still use CSS coordinates.
      var nativePixels = androidNetPlay();
      // Cap the backing canvas separately from the CSS size and safe-area layout.
      var rasterDpr = androidLocalPlay() ? Math.min(dpr, androidPlayScale / cssScale) : dpr;
      pxW = Math.max(1, Math.round(nativePixels ? worldW : cssWpx * rasterDpr));
      pxH = Math.max(1, Math.round(nativePixels ? worldH : cssHpx * rasterDpr));
      pScale = pxW / worldW;
      pScaleY = pxH / Math.max(1e-6, worldH);
      /* Snap the field origin to a device pixel so the clip has no 1 px sliver. */
      FIELD_OX = Math.round(VIEW_PAD * pScale);
      FIELD_OY = Math.round((-VIEW_CROP + VIEW_TOPPAD) * pScaleY);
      PHONE_INT = false;
      DEV_W = pxW; DEV_H = pxH;
      canvas.style.position = "absolute";
      canvas.style.left = Math.round(vs.x + (cssW - cssWpx) / 2) + "px";
      /* Bottom-align so a short viewport keeps the death line on screen. */
      canvas.style.top = Math.round(vs.y + (cssH - cssHpx) / (VIEW_BOT > 0 || VIEW_CROP > 0 ? 1 : 2)) + "px";
      canvas.style.boxShadow = "none";
      canvas.style.borderRadius = "0px";
    }
    // Assigning either dimension, even its current value, clears the canvas and its transform.
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    if (isWide) { VIEW_PAD = 0; VIEW_TOPPAD = 0; VIEW_CROP = 0; VIEW_BOT = 0; FIELD_OX = 0; FIELD_OY = 0; PHONE_INT = false; DEV_W = pxW; DEV_H = pxH; }
    lastFill = fieldLocked && inField && !isWide;
    netLW = netFixedLW();
    LW = lw; LH = lh; SCALE = cssScale;
    if (STAGING_UI_FONT) {
      document.documentElement.style.setProperty("--hoppak-ui-size", STAGING_UI_FONT_SIZE * cssScale + "px");
      canvas.style.setProperty("--menu-backdrop-frame-width", cssWpx + "px");
    }
    canvas.style.width = cssWpx + "px";
    canvas.style.height = cssHpx + "px";
    canvas.style.imageRendering = "pixelated";
    if (stageBonusStatus) {
      stageBonusStatus.style.insetBlockStart = Math.round(canvas.offsetTop + (hudY(28) - viewTop()) * cssScale) + "px";
    }
    var hintEl = document.getElementById("desk-hint");
    if (hintEl) {
      var deskHasAb = !!(CHARS[save.char] && CHARS[save.char].ab);
      hintEl.textContent = deskHasAb ? t('play.desktop_ability_hint') : t('play.desktop_hint');
      hintEl.style.display = (isWebsite && isWide && !cinemaOn && (cssH - LH * cssScale) >= 34) ? "block" : "none";
    }
    ensureCinemaBtn();
    applyCanvasTransform();
    (ctx as any).webkitImageSmoothingEnabled = false;
    syncBackdrop(menuMap());
    if (wrap && cinemaOn && isWide) {
      wrap.style.background = "#000000";
      wrap.setAttribute("data-cine", "1");
    } else if (wrap && wrap.getAttribute("data-cine") === "1") {
      wrap.removeAttribute("data-cine");
      lastBackdropMap = "";
      syncBackdrop(menuMap());
    }
    if (fieldLocked && phase === "play" && phoneLand && !(world && (world.netRanked || world.netDuel))) {
      if (!landPause || resumeCd > 0) { paused = true; landPause = true; resumeCd = 0; acc = 0; uiAcc = 0; lastT = -1; }
    } else if (landPause && !phoneLand) {
      landPause = false;
      if (manualPause) { paused = true; resumeCd = 0; acc = 0; uiAcc = 0; lastT = -1; }
      else startResumeCountdown();
    }
  }
  function startResumeCountdown() {
    if (phoneLand) return;
    landPause = false;
    manualPause = false;
    paused = true;
    resumeCd = 3;
    resumeAt = (typeof performance !== "undefined" ? performance.now() : Date.now());
    if (stagePauseDialog) held.kl = held.kr = false;
    acc = 0; uiAcc = 0; lastT = -1;
  }
  function heroHasAb(me: any) { var dbg: any = (window as any).__dbg; if (dbg && dbg.noAb) return false; return !!(me && CHARS[me.kind] && CHARS[me.kind].ab); }
  function showFirstTimeToast(id: string, text?: string) {
    if (!save.seen) save.seen = {};
    if (save.seen[id]) return;
    save.seen[id] = 1;
    writeSave(save);
    if (world) { toast(world, text || FIRST_TOAST[id] || id); world.toastT = 150; }
  }
  function requestAbility() {
    if (tutorial && (tutorialModal() || TUTORIAL_STEPS[tutorial.lesson] !== "ability")) return;
    audioUnlock();
    if (!world || !world.players || !world.players[0] || !world.players[0].alive) return;
    if (!heroHasAb(world.players[0])) return;
    if (abReady(world.players[0])) { abTap = true; return; }
    if (abDenyT <= 0) { abDenyT = 18; hopSfx("deny"); }
  }
  function toLogic(cx: number, cy: number) {
    var r = canvas.getBoundingClientRect();
    var rw = r.width || 1, rh = r.height || 1;
    var x = ((cx - r.left) / rw * canvas.width - FIELD_OX) / pScale;
    var y = ((cy - r.top) / rh * canvas.height - FIELD_OY) / pScaleY;
    if (phase === "play" && cy >= r.top && cy <= r.bottom && (cx < r.left || cx > r.right)) {
      x = cx < r.left ? 0 : LW;
      y = Math.max(0, Math.min(LH, y));
    }
    return { x: x, y: y };
  }
  function colX() { return Math.round((LW - 152) / 2); }
  function equippedHeroSkin(kind: number) {
    return PROFILE.confirmedProfile()?.heroSkins?.[CHARS[kind]?.id]?.selected;
  }
  function lookNow(kind = save.char) {
    return makeLook(kind, save.color, save.hat, equippedHeroSkin(kind));
  }
  function mapIdx(id: string) { for (var i = 0; i < MAPS.length; i++) if (MAPS[i].id === id) return i; return 0; }
  function mapOpen(i: number) { return i === 0 || !!save.owned["map:" + MAPS[i].id]; }
  function mapBest(i: number) { return save.mapBest[MAPS[i].id] || 0; }
  function mapGoalMet(i: number) { return i > 0 && mapOpen(i - 1) && mapBest(i - 1) >= MAPS[i - 1].goal; }
  function canOpenLeagues() { return mapGoalMet(mapIdx("ice") + 1); }
  function canOpenDuels() { return mapGoalMet(mapIdx("city") + 1); }
  function canOpenChests() { return mapGoalMet(mapIdx("lava") + 1); }
  /* Campaign goal markers and results progress are solo-only. */
  function showRunGoal() { return mode !== "squad" && !(world && world.net); }
  function openMaps() { var o: string[] = []; for (var i = 0; i < MAPS.length; i++) if (mapOpen(i)) o.push(MAPS[i].id); return o; }
  function heroOwned(i: number) { return CHARS[i].price === 0 || !!save.owned["char:" + i]; }
  function mapTip(id: string) {
    var s = mapInfo(id).special;
    return s === "ice" ? t('map.effect_ice_boost') : s === "bounce" ? t('map.effect_bounce') : s === "lava" ? t('map.effect_lava') : s === "bubble" ? t('map.effect_bubble_lift') : s === "grav" ? t('map.effect_gravity') : "";
  }
  function mapOpened(M: any) { return M.id === "jungle" ? t('map.jungle.opened') : t('map.opened', { name: M.name }); }
  function say(s: string) { flash = s; flashT = 90; flashPh = phase; }
  function addHit(id: string, x: number, y: number, w: number, h: number, label?: string, value?: number) {
    hits.push({ id, x, y, w, h, label, value });
  }
  function hitAt(x: number, y: number) {
    for (var i = hits.length - 1; i >= 0; i--) { var h = hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id; }
    return null;
  }
  function btn(id: string, x: number, y: number, w: number, h: number, fill: string, label: string, tcol?: string, sc?: number, border?: string, controlLabel = label) {
    addHit(id, x, y, w, h, controlLabel);
    markBox(id, x, y, w, h);
    var on = pressId === id;
    if (stagingPlayArt) {
      const primary = fill === C.mint || fill === C.gold || border === C.mint || border === C.gold;
      drawStageButtonFrame(ctx, x, y, w, h, primary, on);
      const text = id === "net:name" ? label : menuLabel(label);
      drawText(ctx, text, x + w / 2, y + (h - 9) / 2 + (on ? 1 : 0), tcol === TYPECOL.muted ? tcol : "#fbecd2", TYPE.M, "center", w - 6);
      return;
    }
    var fill2 = on ? mixHex(fill, "#ffffff", 0.2) : fill;
    box(ctx, x, y, w, h, fill2, border || C.cream);
    if (on) rect(ctx, x + 1, y + h - 2, w - 2, 1, "rgba(0,0,0,0.35)");
    var s = sc == null ? TYPE.M : sc;
    drawText(ctx, label, x + w / 2, y + Math.round((h - 7 * (STAGING_UI_FONT ? 1 : s)) / 2) + (on ? 1 : 0), tcol || TYPECOL.primary, s, "center", w - 6);
  }
  function telegramLinked(): boolean {
    try {
      var w: any = window as any;
      if (w.__hopTg && w.__hopTg.linked && location.protocol === "file:") return true;
      var st = (typeof PROFILE !== "undefined" && PROFILE && PROFILE.getState) ? PROFILE.getState() : null;
      return !!(st && (st.telegramId || st.auth === "telegram" || (st.profile && (st.profile.telegramId || st.profile.auth === "telegram"))));
    } catch (_e) { return false; }
  }
  function tgName(): string {
    var raw = "";
    try {
      var w: any = window as any;
      if (w.__hopTg && w.__hopTg.name && location.protocol === "file:") raw = String(w.__hopTg.name);
      else {
        var u = w.Telegram && w.Telegram.WebApp && w.Telegram.WebApp.initDataUnsafe && w.Telegram.WebApp.initDataUnsafe.user;
        if (u && u.first_name) raw = String(u.first_name);
      }
    } catch (_e) { raw = ""; }
    return glyphsOf(raw, 10);
  }
  function coinsLabel(x: number, y: number, n: number, align?: string, _showTg?: boolean) {
    var s = String(n);
    var cw = 14, gap = 2;
    try { if (typeof coinUiSize === "function") cw = coinUiSize(); } catch (_e) {}
    var tw = textWidth(s, TYPE.M);
    var w = tw + cw + gap;
    var x0 = Math.round(align === "right" ? x - w : align === "center" ? x - w / 2 : x);
    var cy = Math.round(y + hudTextCenterOffset() - cw / 2);
    drawCoin64Ui(ctx, x0, cy);
    drawTextO(ctx, s, x0 + cw + gap, y, TYPECOL.accent, "left", "#1a1030");
  }
  function hudTextCenterOffset() { return STAGING_UI_FONT ? STAGING_UI_FONT_SIZE * .43 : 3.5; }
  function menuTop() {
    return Math.round(insetTopCss() / Math.max(0.01, cssScale || 1)) + (testInsetTop || 0);
  }
  /* Nick uses the same 5×7 font as the rest of the UI, at TYPE.M. */
  function nickWidth(n: number) { return n ? n * 6 - 1 + 2 : 0; }
  function fitNick(raw: string, maxW: number) {
    var s = drawableChars(String(raw || ""));
    if (nickWidth(s.length) <= maxW) return { text: s, dots: false };
    var room = maxW - 7;
    var n = 0;
    while (n < s.length && nickWidth(n + 1) <= room) n++;
    return { text: s.slice(0, n), dots: true };
  }
  function drawNick(raw: string, x: number, y: number, maxW: number) {
    var fit = fitNick(raw, maxW);
    if (fit.text) drawTextO(ctx, fit.text, x, y, TYPECOL.muted, "left", "#1a1030");
    var pen = x + (fit.text ? fit.text.length * 6 : 0);
    if (fit.dots) {
      var dy = y + 6;
      for (var i = 0; i < 3; i++) {
        var px = pen + i * 2;
        rect(ctx, px - 1, dy, 1, 1, "#1a1030");
        rect(ctx, px + 1, dy, 1, 1, "#1a1030");
        rect(ctx, px, dy - 1, 1, 1, "#1a1030");
        rect(ctx, px, dy + 1, 1, 1, "#1a1030");
        rect(ctx, px, dy, 1, 1, "#b8ae9a");
      }
      pen += 5;
    }
    return Math.max(0, pen - x);
  }
  function glyphsOf(raw: string, max: number) {
    return drawableChars(String(raw || "").replace(/@/g, "")).slice(0, max);
  }
  function tgUser(): any {
    try {
      var w: any = window as any;
      if (w.__hopTg && w.__hopTg.name && location.protocol === "file:") return { first_name: w.__hopTg.name, username: "" };
      return w.Telegram && w.Telegram.WebApp && w.Telegram.WebApp.initDataUnsafe && w.Telegram.WebApp.initDataUnsafe.user;
    } catch (_e) { return null; }
  }
  function guestTag(): string {
    var src = "";
    try {
      var st = (typeof PROFILE !== "undefined" && PROFILE && PROFILE.getState) ? PROFILE.getState() : null;
      if (st && st.profile && st.profile.id) src = String(st.profile.id);
      else if (st && st.tokenPresent) src = "";
    } catch (_e) {}
    try {
      if (!src) src = localStorage.getItem("hoppak_guest_token") || "";
    } catch (_e2) {}
    if (!src) {
      try {
        var prev = localStorage.getItem("hoppak_guest_tag") || "";
        if (/^[0-9A-F]{4}$/.test(prev)) return prev;
      } catch (_e3) {}
      return "0000";
    }
    var h = 2166136261;
    for (var i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 16777619); }
    var tag = ("0000" + (h >>> 0).toString(16).toUpperCase()).slice(-4);
    try { localStorage.setItem("hoppak_guest_tag", tag); } catch (_e4) {}
    return tag;
  }
  function accountName(full: boolean) {
    if (telegramLinked()) {
      var state = typeof PROFILE !== "undefined" && PROFILE && PROFILE.getState();
      var profile = state && state.profile;
      var u = tgUser() || {};
      var raw = (profile && profile.displayName) || u.first_name || u.username || tgName();
      return glyphsOf(raw, full ? 16 : 24);
    }
    var tag = guestTag();
    return full ? ("Guest hopper-" + tag) : ("Hop-" + tag);
  }
  var CHIP = 15, CHIP_IN = 13;
  function quantizeChip(px: any, size: number) {
    var pts: any[] = [], i;
    for (i = 0; i < size * size; i++) pts.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
    var boxes: any[] = [pts];
    function spanOf(box: any[]) {
      var mn = [255, 255, 255], mx = [0, 0, 0], ch = 0, s = 0, a;
      for (a = 0; a < box.length; a++) for (var c = 0; c < 3; c++) { if (box[a][c] < mn[c]) mn[c] = box[a][c]; if (box[a][c] > mx[c]) mx[c] = box[a][c]; }
      for (c = 0; c < 3; c++) if (mx[c] - mn[c] > s) { s = mx[c] - mn[c]; ch = c; }
      return { span: s, ch: ch };
    }
    while (boxes.length < 12) {
      var bi = 0, best = -1;
      for (var b = 0; b < boxes.length; b++) {
        var sp = spanOf(boxes[b]);
        if (sp.span > best && boxes[b].length > 1) { best = sp.span; bi = b; }
      }
      if (best < 8) break;
      var ch = spanOf(boxes[bi]).ch;
      var box = boxes[bi].slice().sort(function (p: any, q: any) { return p[ch] - q[ch]; });
      var mid = Math.max(1, Math.floor(box.length / 2));
      boxes.splice(bi, 1, box.slice(0, mid), box.slice(mid));
    }
    var pal: any[] = [];
    for (b = 0; b < boxes.length; b++) {
      var rs = 0, gs = 0, bs = 0;
      for (a = 0; a < boxes[b].length; a++) { rs += boxes[b][a][0]; gs += boxes[b][a][1]; bs += boxes[b][a][2]; }
      var n = boxes[b].length || 1;
      pal.push([Math.round(rs / n), Math.round(gs / n), Math.round(bs / n)]);
    }
    var cv = document.createElement("canvas");
    cv.width = size; cv.height = size;
    var g = cv.getContext("2d");
    if (!g) return null;
    var im = g.createImageData(size, size);
    for (i = 0; i < size * size; i++) {
      var r = px[i * 4], gg = px[i * 4 + 1], bb = px[i * 4 + 2], bd = 1e9, pick = 0;
      for (var p = 0; p < pal.length; p++) {
        var dr = r - pal[p][0], dg = gg - pal[p][1], db = bb - pal[p][2], d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; pick = p; }
      }
      im.data[i * 4] = pal[pick][0]; im.data[i * 4 + 1] = pal[pick][1]; im.data[i * 4 + 2] = pal[pick][2]; im.data[i * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    return cv;
  }
  function pixelizeImage(img: any) {
    var sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
    var side = Math.min(sw, sh) || 1;
    var crop = Math.max(1, Math.round(side * 0.7));
    var sx0 = Math.floor((sw - side) / 2 + (side - crop) / 2);
    var sy0 = Math.floor((sh - side) / 2 + (side - crop) / 2);
    var tmp = document.createElement("canvas");
    tmp.width = crop; tmp.height = crop;
    var tg = tmp.getContext("2d");
    if (!tg) return null;
    tg.drawImage(img, sx0, sy0, crop, crop, 0, 0, crop, crop);
    var data = tg.getImageData(0, 0, crop, crop).data;
    var size = CHIP_IN, out = new Uint8ClampedArray(size * size * 4);
    for (var y = 0; y < size; y++) {
      var y0 = Math.floor(y * crop / size), y1 = Math.max(y0 + 1, Math.floor((y + 1) * crop / size));
      for (var x = 0; x < size; x++) {
        var x0 = Math.floor(x * crop / size), x1 = Math.max(x0 + 1, Math.floor((x + 1) * crop / size));
        var r = 0, g = 0, b = 0, n = 0;
        for (var yy = y0; yy < y1; yy++) for (var xx = x0; xx < x1; xx++) {
          var ii = (yy * crop + xx) * 4;
          r += data[ii]; g += data[ii + 1]; b += data[ii + 2]; n++;
        }
        n = n || 1; r /= n; g /= n; b /= n;
        r = (r - 128) * 1.15 + 128; g = (g - 128) * 1.15 + 128; b = (b - 128) * 1.15 + 128;
        var avg = (r + g + b) / 3;
        r = avg + (r - avg) * 1.25; g = avg + (g - avg) * 1.25; b = avg + (b - avg) * 1.25;
        var o = (y * size + x) * 4;
        out[o] = clamp(Math.round(r), 0, 255); out[o + 1] = clamp(Math.round(g), 0, 255); out[o + 2] = clamp(Math.round(b), 0, 255); out[o + 3] = 255;
      }
    }
    return quantizeChip(out, size);
  }
  function accountPhoto() {
    if (!telegramLinked()) return null;
    var u = tgUser();
    var url = u && u.photo_url ? String(u.photo_url) : "";
    if (!url) return null;
    if (photoSlot.url === url) return photoSlot.fail ? null : photoSlot.cv;
    photoSlot = { url: url, cv: null, fail: false };
    try {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var cv = pixelizeImage(img);
          if (!cv) { if (photoSlot.url === url) photoSlot.fail = true; return; }
          if (photoSlot.url === url) photoSlot.cv = cv;
        } catch (_err) { if (photoSlot.url === url) photoSlot.fail = true; }
      };
      img.onerror = function () { if (photoSlot.url === url) photoSlot.fail = true; };
      img.src = url;
    } catch (_e) { photoSlot.fail = true; }
    return null;
  }
  var SIL = ["..##..", ".####.", "..##..", "######", ".####.", ".#..#.", ".#..#."];
  function drawSil(x: number, y: number, sc: number) {
    for (var r = 0; r < SIL.length; r++) for (var c = 0; c < 6; c++) if (SIL[r][c] === "#") rect(ctx, x + c * sc, y + r * sc, sc, sc, "#c4b8a4");
  }
  function drawBang(x: number, y: number) {
    var stem = [[0, 0], [0, 1], [0, 3]];
    var i, k;
    for (i = 0; i < stem.length; i++) {
      var px = x + stem[i][0], py = y + stem[i][1];
      for (k = 0; k < 4; k++) rect(ctx, px + [ -1, 1, 0, 0 ][k], py + [ 0, 0, -1, 1 ][k], 1, 1, "#1a1030");
    }
    for (i = 0; i < stem.length; i++) rect(ctx, x + stem[i][0], y + stem[i][1], 1, 1, "#a89068");
  }
  function drawChip(x: number, y: number, photo: any, bang: boolean) {
    rect(ctx, x, y, CHIP, CHIP, "#1a1030");
    rect(ctx, x + 1, y + 1, CHIP - 2, CHIP - 2, "#241838");
    if (photo) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(photo, x + 1, y + 1, CHIP_IN, CHIP_IN);
      ctx.restore();
      rect(ctx, x, y, CHIP, 1, "#1a1030");
      rect(ctx, x, y + CHIP - 1, CHIP, 1, "#1a1030");
      rect(ctx, x, y, 1, CHIP, "#1a1030");
      rect(ctx, x + CHIP - 1, y, 1, CHIP, "#1a1030");
    } else if (uiImgReady("menu_icon_profile")) drawUiPx(ctx, "menu_icon_profile", x + 1, y + 1, 1);
    else drawSil(x + 4, y + 3, 1);
    if (bang) drawBang(x + CHIP - 4, y + 1);
  }
  /* Wallet row on every screen except the run. Coins stay top-right. Account is the quieter chip and 3×5 nick. */
  function drawWallet() {
    if (phase === "play") return;
    if (!showWalletChip() && !showWalletCoins()) return;
    var top = menuTop();
    var s = String(save.coins);
    var w = textWidth(s, TYPE.M) + 9;
    var x = LW - 4 - w;
    var coinX = x - 3;
    var rowY = 1 + top;
    /* No plate behind the wallet count: icon + outlined number only. */
    if (showWalletCoins()) coinsLabel(LW - 4, rowY + 3, save.coins, "right");
    menuLay = menuLay || {};
    if (showWalletCoins()) menuLay.coins = { x: coinX, y: rowY, w: w + 6, h: CHIP };
    if (!showWalletChip()) return;
    var linked = telegramLinked();
    var photo = accountPhoto();
    drawChip(3, rowY, linked ? photo : null, !linked);
    var nickX = 3 + CHIP + 2;
    var nickMax = Math.max(8, coinX - nickX - 2);
    var nickW = drawNick(accountName(false), nickX, rowY + 4, nickMax);
    var minSide = Math.max(24, Math.ceil(44 / Math.max(0.01, cssScale || 1)));
    var hitW = Math.min(coinX - 2, nickX + Math.max(0, nickW));
    var logoTop = phase === "menu" && menuLay && menuLay.logo ? menuLay.logo.y : belowBand();
    var hitH = Math.max(24, Math.min(minSide, logoTop - top));
    addHit("acct", 0, top, Math.max(hitH, hitW), hitH, showSet ? undefined : t('profile.title'));
    menuLay.chip = { x: 3, y: rowY, w: CHIP, h: CHIP };
    menuLay.hit = { x: 0, y: top, w: Math.max(hitH, hitW), h: hitH };
  }
  function drawPrice(x: number, y: number, amount: number, color: string, align: string, label?: string, maxWidth = Infinity) {
    var marker = "\ue000";
    // Older server catalogs still put a bullet before the coin amount.
    var caption = label ? t(label, { n: marker }).replace(/●/g, " ") : marker;
    var pieces = caption.split(marker), prefix = pieces[0].trim(), suffix = (pieces[1] || "").trim();
    var prefixW = prefix ? textWidth(prefix, TYPE.M) + 4 : 0;
    var suffixW = suffix ? textWidth(suffix, TYPE.M) + 4 : 0;
    var coin = 12, num = String(amount), numW = textWidth(num, TYPE.M);
    var width = prefixW + coin + 2 + numW + suffixW;
    if (width > maxWidth) {
      prefix = suffix = "";
      prefixW = suffixW = 0;
      width = coin + 2 + numW;
    }
    var left = Math.round(align === "right" ? x - width : x - width / 2);
    if (prefix) drawText(ctx, prefix, left, y, color, TYPE.M, "left");
    drawCoin64Ui(ctx, left + prefixW, y - 2, coin);
    drawText(ctx, num, left + prefixW + coin + 2, y, color, TYPE.M, "left");
    if (suffix) drawText(ctx, suffix, left + width - suffixW + 4, y, color, TYPE.M, "left");
  }
  function drawAdButton(id: string, x: number, y: number, w: number, h: number) {
    var label = t('shop.watch_ad');
    if (textWidth(label, TYPE.M) > w - 10) label = t('shop.ad_short');
    btn("shop:ad:" + id, x, y, w, h, "#24384c", label, TYPECOL.primary, TYPE.M, C.mint);
  }
  function drawBuy(id: string, x: number, y: number, w: number, h: number, price: number) {
    var lack = save.coins < price;
    if (lack && (phase === "shop" || phase === "items")) {
      drawAdButton(id, x, y, w, h);
      return;
    }
    var on = pressId === id;
    var wait = !lack && confirmId === id && Date.now() < confirmAt;
    var lab = lack ? (w < 100 ? 'shop.need_short' : 'shop.need') : wait ? 'shop.confirm' : 'shop.buy';
    addHit(id, x, y, w, h, t(lab, { n: lack ? price - save.coins : price }).replace(/●/g, "").trim());
    markBox(id, x, y, w, h);
    var fill = lack ? "#5a5668" : C.mint;
    if (on) fill = mixHex(fill, "#ffffff", 0.2);
    if (stagingPlayArt) drawStageButtonFrame(ctx, x, y, w, h, !lack, on);
    else {
      box(ctx, x, y, w, h, fill, lack ? "#8a8498" : C.cream);
      if (on) rect(ctx, x + 1, y + h - 2, w - 2, 1, "rgba(0,0,0,0.35)");
    }
    drawPrice(x + w / 2, y + Math.round((h - 7 * TYPE.M) / 2) + (on ? 1 : 0),
              lack ? price - save.coins : price, lack ? TYPECOL.muted : stagingPlayArt ? "#fbecd2" : TYPECOL.ink, "center", lab, w - 6);
  }
  function tryBuy(id: string, price: number, apply: any) {
    if (save.coins < price) return;
    if (confirmId === id && Date.now() < confirmAt) { confirmId = null; apply(); writeSave(save); }
    else { confirmId = id; confirmAt = Date.now() + 2000; }
  }
  function usesProfileWallet() { return typeof PROFILE !== "undefined" && !!PROFILE.apiOrigin(); }
  var SECOND_LIFE_ITEM = { id: "second-life", key: SECOND_LIFE_KEY, stock: "secondLife", price: SECOND_LIFE_PRICE, text: "second_life" };
  var START_BOOST_ITEM = { id: "start-boost", key: START_BOOST_KEY, stock: "startBoost", price: START_BOOST_PRICE, text: "start_boost" };
  var COOLANT_ITEM = { id: "coolant", key: COOLANT_KEY, stock: "coolant", price: COOLANT_PRICE, text: "coolant" };
  var SHOP_ITEMS = [START_BOOST_ITEM, SECOND_LIFE_ITEM, COOLANT_ITEM];
  type ShopItem = typeof SECOND_LIFE_ITEM;

  function shopItemPrice(item: ShopItem) {
    return usesProfileWallet() ? Number(PROFILE.profile && PROFILE.profile[item.stock + "Price"]) || 0 : item.price;
  }
  function shopItemStock(item: ShopItem) {
    var purchases = usesProfileWallet() && PROFILE.profile && PROFILE.profile.purchases;
    return Math.max(0, Math.floor(Number(usesProfileWallet() ? purchases && purchases[item.key] : save[item.stock]) || 0));
  }
  function shopItemQuantity(item: ShopItem, price: number) {
    var max = price ? Math.max(1, Math.floor(save.coins / price)) : 1;
    return clamp(shopQuantities[item.id] || 1, 1, max);
  }
  function buyShopItem(item: ShopItem) {
    var price = shopItemPrice(item);
    if (!price || buyingItem) return;
    var quantity = shopItemQuantity(item, price);
    var submit = function () {
      if (!usesProfileWallet()) {
        save.coins -= price * quantity;
        save[item.stock] = shopItemStock(item) + quantity;
        shopQuantities[item.id] = 1;
        return;
      }
      buyingItem = item.id;
      var onBought = function (ok: boolean) {
        buyingItem = "";
        if (ok) shopQuantities[item.id] = 1;
        else if (phase === "items") say(t('shop.item_buy_failed'));
      };
      PROFILE.buyConsumable(item.key, quantity).then(onBought, function () { onBought(false); });
    };
    if (usesProfileWallet() && PROFILE.pendingConsumable(item.key)) submit();
    else tryBuy("items:" + item.id, price * quantity, submit);
  }
  function chooseRunBonuses(label: string, accept: (selection: RunBonuses) => void, map = menuMap()) {
    if (!SHOP_ITEMS.some(function (item) { return shopItemStock(item) > 0; })) { accept({}); return; }
    bonusPicker = { selection: {}, label, map, accept };
  }
  function prepareRunBonuses(run: any, selection?: RunBonuses) {
    if (!selection) return;
    var hero = run.players[0].kind;
    if (selection[SECOND_LIFE_ITEM.id] && shopItemStock(SECOND_LIFE_ITEM)) {
      run.useSecondLife = function () {
        var stock = shopItemStock(SECOND_LIFE_ITEM);
        if (!stock) return false;
        if (usesProfileWallet()) return PROFILE.useSecondLife(run, hero);
        save.secondLife = stock - 1;
        writeSave(save);
        return true;
      };
    }
    var starting = [START_BOOST_ITEM, COOLANT_ITEM].filter(function (item) {
      return selection[item.id] && shopItemStock(item) > 0;
    });
    if (usesProfileWallet()) {
      if (starting.length) {
        run.startingItems = starting;
        requestStartingBonuses(run, hero);
      }
    } else if (starting.length) {
      for (var item of starting) {
        save[item.stock] = shopItemStock(item) - 1;
        applyStartingBonus(run, item);
      }
      writeSave(save);
    }
  }
  function applyStartingBonus(run: any, item: ShopItem) {
    if (item.key === COOLANT_KEY) run.players[0].coolant = true;
    else {
      applyStartBoost(run);
      hopSfx("spring");
    }
  }
  function requestStartingBonuses(run: any, hero: number) {
    run.startBonusesRetry = false;
    run.startBonusesPending = true;
    var items: ShopItem[] = run.startingItems;
    PROFILE.useStartingBonuses(run, hero, items.map(item => item.key)).catch(function () { return null; }).then(function (used: boolean | null) {
      run.startBonusesPending = false;
      if (world !== run || phase !== "play" || run.paid) return;
      if (used !== true) {
        run.startBonusesRetry = used === null || !!run.startingBonusIntent;
        return;
      }
      PROFILE.settleStartingBonuses(run, true);
      for (var item of items) applyStartingBonus(run, item);
    });
  }
  function cancelPendingStartingBonuses(run: any) {
    if (!run || (!run.startBonusesPending && !run.startBonusesRetry)) return false;
    PROFILE.settleStartingBonuses(run, false);
    return true;
  }
  function runBonusNotice(run: any) {
    if (run.secondLifePending || run.secondLifeFlash > run.tick) {
      return { item: SECOND_LIFE_ITEM, key: run.secondLifePending ? "second_life.checking" : "second_life.title" };
    }
    if (run.startBonusesPending) {
      return run.startingItems.some((item: ShopItem) => item.key === COOLANT_KEY)
        ? { item: COOLANT_ITEM, key: "run_bonuses.checking" }
        : { item: START_BOOST_ITEM, key: "start_boost.checking" };
    }
    const flight = run.players[0].startBoostFlight;
    if (flight || run.startBoostNotice > run.tick) {
      const key = flight && flight.tick < START_BOOST_FLIGHT_TICKS ? "start_boost.flying" : "start_boost.active";
      return { item: START_BOOST_ITEM, key };
    }
    return null;
  }
  function runCoinsCollected(w: any) { return (w.runCoins || 0) + (w.bonusCoins || 0); }
  const runArtWaitMs = 10_000;
  function warmRunArt(map: string, kinds: number[], priority: ArtPriority) {
    if (stagingPlayArt) void Promise.allSettled(stageRunArt(map, kinds, visualStartup, priority));
  }
  function warmRoomArt(map: string, players: { kind: number }[], priority: ArtPriority = "low") {
    if (stagingPlayArt) warmRunArt(map, players.map(player => player.kind), priority);
  }
  function prepareRunStart(map: string, start: () => void, { training = false, squad = false } = {}) {
    cancelRunPreparation?.();
    if (!stagingPlayArt || (training && tutorialArtReady)) { start(); return; }
    const assets = training ? stageTutorialArt(visualStartup)
      : stageRunArt(map, squad ? CHARS.map((_hero, kind) => kind) : [save.char], visualStartup, "high");
    const previous = phase;
    const finish = () => {
      if (cancelRunPreparation !== cancel) return;
      cancel();
      if (running && !sessionNote && phase === previous) start();
    };
    const timer = window.setTimeout(finish, runArtWaitMs);
    function cancel() {
      window.clearTimeout(timer);
      cancelRunPreparation = null;
    }
    cancelRunPreparation = cancel;
    void Promise.allSettled(assets).then(finish);
  }
  function startSquad(seed?: number, bonuses?: RunBonuses) {
    /* Bot-only run. Online rooms will call a net start later; keep this off the lobby draw path. */
    const map = lobbyMap;
    prepareRunStart(map, () => {
      mode = "squad";
      startRun(seed != null ? seed : (((Date.now() + ((room && room.round) || 0) * 40503) >>> 0)), map, bonuses);
    }, { squad: true });
  }
  function startNet(info: any, bonuses?: RunBonuses) { /* net: synchronized online run, seed + map come from the server */
    if (sessionNote) return;
    warmRoomArt(info.map, info.players, "high");
    mode = "solo";
    bonusPicker = null;
    if (info.ranked && currentLeagueTheme()) leagueData.activeMatch = true;
    startRun(info.seed, info.map, bonuses, info);
  }
  function profileHeroStars(kind: number): number {
    return PROFILE.confirmedProfile()?.heroStars?.[CHARS[kind].id] || 0;
  }
  function startRun(seed?: number, mapId?: string, bonuses?: RunBonuses, netInfo?: any, training = false) {
    if (sessionNote) return;
    cancelRunPreparation?.();
    cancelPendingStartingBonuses(world);
    androidPlayLateFrames = 0;
    soloRender.tick = -1;
    /* Menus may be taller than 346 on tall phones; the field is always FIELD_W×346 before the world exists. */
    phase = "play"; fieldLocked = false; resize();
    var s = seed != null ? seed : ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
    const seat = netInfo?.players?.find((player: { pid: number }) => player.pid === NET.you);
    const kind = training ? 0 : seat?.kind ?? save.char;
    const stars = training ? 0 : netInfo ? seat?.stars || 0 : profileHeroStars(kind);
    const skin = training ? undefined : seat?.skin ?? equippedHeroSkin(kind);
    world = createWorld(s, mode, kind, makeLook(kind, save.color, save.hat, skin),
      mapId || (mode === "squad" ? lobbyMap : save.bg), netInfo ? netInfo.g || "" : WORLD_GEN, !!netInfo, stars);
    world.training = training;
    if (stagingPlayArt) preparePlayBackdrops(world.map);
    if (netInfo) NET.attachWorld(world, netInfo);
    var mi = mapIdx(world.map);
    world.recM = mapBest(mi);
    world.goalM = MAPS[mi].goal || 0;
    phase = "play";
    rankY = {};
    paused = false;
    landPause = false;
    fieldLocked = true;
    acc = 0; uiAcc = 0; lastT = -1;
    held.left = held.right = false;
    pointers = {}; abTap = false; lastAbilityTap = null; pressId = null;
    resumeCd = 0; landPause = false; manualPause = false; abDenyT = 0; refuseT = 0; popT = -1; wasReady = false; coinT0 = -1; coinSkip = false;
    try { canvas.focus(); } catch (_e) {}
    VIEW_SHIFT = 0;
    if (training) {
      abHintRun = false;
      held.kl = held.kr = false;
      resize();
      return;
    }
    if (!world.netDuel && typeof PROFILE !== "undefined" && PROFILE && PROFILE.beginRun) {
      var friendlyRoom = netInfo && !netInfo.ranked ? NET.room?.instance : undefined;
      world.runId = PROFILE.beginRun(world.map, kind, friendlyRoom, netInfo?.round);
    }
    stampRunMode(world);
    prepareRunBonuses(world, bonuses);
    abHintRun = !!(world.players[0] && heroHasAb(world.players[0]) && !(save.seen && save.seen.abHint));
    if (abHintRun) {
      if (!save.seen) save.seen = {};
      save.seen.abHint = 1;
      writeSave(save);
    }
    resize();
  }
  function payout() {
    if (!world || world.paid || world.training || world.netDuel) return;
    world.paid = true;
    if (cancelPendingStartingBonuses(world)) return;
    var me = world.players[0];
    var mtr = metersOf(me);
    var runC = world.runCoins || 0;
    var bonC = world.bonusCoins || 0;
    var climbed = Math.max(0, mtr - (world.startHeightM || 0));
    var plan = (typeof PROFILE !== "undefined" && PROFILE && PROFILE.computeAward)
      ? PROFILE.computeAward(climbed, runC, bonC)
      : { awarded: Math.max(0, runC) + Math.max(0, bonC), limited: "" };
    var roomLeft = Math.max(0, plan.awarded);
    world.earnB = Math.min(Math.max(0, bonC), roomLeft);
    world.earnC = Math.max(0, roomLeft - world.earnB);
    world.earned = plan.awarded;
    world.limited = plan.limited || "";
    world.coinFrom = save.coins;
    var mi = mapIdx(world.map);
    world.prevMapBest = mapBest(mi);
    world.newBest = climbed > 0 && mtr > (world.prevMapBest || 0);
    if (world.newBest) save.mapBest[world.map] = mtr;
    save.coins += world.earned;
    coinT0 = -1; coinSkip = false;
    if (climbed > 0 && mtr > save.best) save.best = mtr;
    world.best = save.best;
    writeSave(save);
    if (typeof PROFILE !== "undefined" && PROFILE) {
      /* Exiting mid-flight still closes the consumed boost at its recorded starting height. */
      var cause = me && me.why ? me.why : (me && me.alive ? "exit" : "fall");
      if (cause === "shot" && me.shotMob) cause += ":" + me.shotMob;
      PROFILE.finishRun(Math.max(mtr, world.startHeightM || 0), runC, bonC, world, {
        mode: world.runMode || "solo",
        map: world.map,
        ver: buildClientVersion(),
        awarded: world.earned,
        runId: world.runId || "",
        hero: me ? me.kind : save.char,
        cause
      });
    }
  }
  function enterResults() {
    closeLeaveMatchDialog();
    payout();
    phase = "results";
    menuResultsHandler?.();
  }
  var sessionNote = false;
  function onSessionReplaced() {
    sessionNote = true;
    bonusPicker = null;
    pressId = null;
    held.kl = held.kr = false;
    NET.leave();
    goMenu();
  }
  function onSessionOk() {
    if (!sessionNote) return;
    sessionNote = false;
    resize();
  }
  function goMenu() {
    closeLeaveMatchDialog();
    cancelRunPreparation?.();
    NET.cancelRanked();
    NET.cancelDuel();
    duelReplay = null;
    duelReplayWidth = 0;
    /* Same payout as a finished run: map record, profile best, and the usual coins. No second pay once world.paid. */
    if (phase === "play" && world && !cancelPendingStartingBonuses(world) && !world.netRanked) payout();
    bonusPicker = null; tutorial = null; shopFromLeague = false;
    phase = "menu"; world = null; showSet = false; showProf = false; campCard = -1; encyCard = -1; paused = false; landPause = false; manualPause = false; fieldLocked = false; resize();
    // In the staged menu, automatic onboarding is offered at startup only.
    if (!stagingPlayArt) offerTutorial();
  }

  function showTutorialLesson(lesson: number) {
    prepareRunStart("city", () => {
      mode = "solo";
      startRun(325, "city", undefined, undefined, true);
      var step = TUTORIAL_STEPS[lesson];
      tutorial = { lesson, retry: false, used: false, stompAt: 0,
        target: setUpTutorialLesson(world, step) };
      if (step) world.players[0].vy = JUMP_V * world.jumpScale;
    }, { training: true });
  }
  function shouldOfferTutorial() {
    if (!initialProfileReady || !running || phase !== "menu" || showSet || showProf ||
        sessionNote || NET.st === "reconnecting" || NET.room) return false;
    var pending = typeof PROFILE !== "undefined" ? PROFILE.tutorialPending() : null;
    return pending ?? (tutorialFirstVisit && save.best === 0 && !Object.keys(save.owned).length);
  }
  function offerTutorial() {
    if (bootLoading || !shouldOfferTutorial()) return false;
    storageSet(tutorialKey, "pending");
    tutorialFirstVisit = false;
    showTutorialLesson(0);
    return true;
  }
  function tutorialModal() {
    return tutorial && (tutorial.retry || tutorial.lesson >= TUTORIAL_STEPS.length);
  }
  function tutorialFinishText() {
    return t('tutorial.finish_goal', { n: mapInfo("city").goal.toLocaleString(gameLanguage()) });
  }
  function tutorialAction(id: string) {
    if (id === "tutorial:open" && phase === "menu" && showSet) {
      showSet = false;
      showTutorialLesson(0);
    } else if (tutorial?.retry && id === "tutorial:next") {
      showTutorialLesson(tutorial.lesson);
    } else if (tutorial && (id === "tutorial:exit" || id === "tutorial:play")) {
      storageSet(tutorialKey, tutorial.lesson === TUTORIAL_STEPS.length ? "completed" : "skipped");
      if (typeof PROFILE !== "undefined") PROFILE.resolveTutorial();
      tutorialFirstVisit = false;
      goMenu();
      if (id === "tutorial:play") activate("start");
    }
  }
  function updateTutorial() {
    if (!tutorial) return;
    var p = world.players[0], step = TUTORIAL_STEPS[tutorial.lesson], target = tutorial.target?.target;
    if (!p.alive || (step === "stomp" && !target.alive && !p.kills)) { tutorial.retry = true; return; }
    if (step === "stomp" && p.kills && !tutorial.stompAt) tutorial.stompAt = world.tick;
    if (step === "ability" && p.dashT > 0) tutorial.used = true;
    var done = step === "coin" ? target.taken :
      step === "stomp" ? tutorial.stompAt > 0 && world.tick - tutorial.stompAt >= 24 :
      step === "ability" ? tutorial.used && p.dashT === 0 :
      p.baseY === target.y;
    if (done) showTutorialLesson(tutorial.lesson + 1);
  }
  function drawTutorial() {
    if (!tutorial || paused) return;
    var count = TUTORIAL_STEPS.length, step = TUTORIAL_STEPS[tutorial.lesson];
    var finished = tutorial.lesson === count;
    var modal = finished || tutorial.retry;
    if (modal && stageTutorialDialog) { hits = []; return; }
    var title = finished ? t('tutorial.ready') : t('tutorial.' + step + '.title');
    const steeringLesson = save.oneFingerSteering === true && (step === "right" || step === "left");
    var body = finished ? tutorialFinishText() : tutorial.retry ? t('tutorial.fallen') : t('tutorial.' + step + (steeringLesson ? '.drag' : '.body'));
    var controlTip = !modal && step === "ability"
      ? t(save.abilityGesture === "doubleTap" ? "tutorial.double_tap" : "tutorial.swipe") : "";
    if (!stagingPlayArt && controlTip) { body += " " + controlTip; controlTip = ""; }
    var lines = typeLines(body, "M", 132);
    var controls = controlTip ? typeLines(controlTip, "M", 113) : [];
    var lineHeight = localizedTextEnabled(body) ? 11 : 10;
    var x = colX(), h = 29 + lines.length * lineHeight + (controls.length ? 7 + controls.length * lineHeight : 0) + (modal ? 27 : 0);
    var y = modal ? Math.round((Math.max(hudY(24), viewY0()) + viewY1() - h) / 2) : hudY(29);
    if (modal) {
      hits = [];
      dimView(ctx, stagingPlayArt ? "rgba(16,10,32,0.56)" : "rgba(8,6,20,0.55)");
    }
    box(ctx, x, y, 152, h, stagingPlayArt ? "#211831" : C.navy, stagingPlayArt ? "#816c94" : C.gold);
    var align = gameDirection() === "rtl" ? "right" : "left";
    const rtl = align === "right";
    if (!finished) {
      drawTiny(ctx, (tutorial.lesson + 1) + " / " + count, rtl ? x + 8 : x + 144, y + 6, C.gold, rtl ? "left" : "right");
    }
    if (stagingPlayArt && !modal) {
      for (let i = 0; i < count; i++) {
        const segment = rtl ? x + 132 - i * 15 : x + 8 + i * 15;
        const color = i < tutorial.lesson ? "#8aac9a" : i === tutorial.lesson ? "#c8ad86" : "#5b486a";
        rect(ctx, segment, y + 8, 12, 2, color);
      }
    }
    var textX = align === "right" ? x + 144 : x + 8;
    drawText(ctx, title, textX, y + (finished ? 9 : 15), TYPECOL.accent, TYPE.M, align, 136);
    lines.forEach(function (line, i) {
      drawText(ctx, line, textX, y + 26 + i * lineHeight, TYPECOL.primary, TYPE.M, align, 136);
    });
    if (controls.length) {
      const tipY = y + 32 + lines.length * lineHeight;
      rect(ctx, x + 8, tipY - 3, 136, 1, "#665477");
      drawAbIcon(CHARS[world.players[0].kind], rtl ? x + 131 : x + 8, tipY, 12);
      controls.forEach((line, i) => drawText(ctx, line, textX + (align === "right" ? -18 : 18),
        tipY + i * lineHeight, TYPECOL.primary, TYPE.M, align, 113));
    }
    if (modal) {
      var buttons = y + h - 23;
      btn(finished ? "tutorial:play" : "tutorial:next", x + 6, buttons, 68, 17, C.mint,
        finished ? t('menu.play_label') : t('tutorial.retry'), TYPECOL.ink);
      btn("tutorial:exit", x + 78, buttons, 68, 17, C.navy, finished ? t('common.menu') : t('tutorial.skip'));
    } else {
      var target = tutorial.target;
      if (target && !tutorial.stompAt) {
        var markerY = Math.round(target.y - world.cameraY - VIEW_SHIFT) - 9;
        if (markerY > y + h + 2 && markerY < viewY1() - 12) {
          const arrowY = markerY - 1;
          ctx.save();
          if (stagingPlayArt && (step === "right" || step === "left")) {
            const platform = target.target;
            ctx.globalAlpha = 0.32;
            rect(ctx, platform.x + 1, markerY + 14, platform.w - 2, 1, "#e2c098");
          }
          ctx.globalAlpha = 0.72;
          rect(ctx, target.x - 4, arrowY, 9, 2, C.gold);
          rect(ctx, target.x - 2, arrowY + 2, 5, 2, C.gold);
          rect(ctx, target.x, arrowY + 4, 1, 2, C.gold);
          ctx.restore();
        }
      }
    }
  }

  function shopTap(key: string, confirmation = "hero:act") {
    if (key.indexOf("char:") !== 0) return;
    var i = parseInt(key.slice(5), 10);
    if (isNaN(i) || i < 0 || i >= CHARS.length) return;
    if (heroOwned(i)) { save.char = i; writeSave(save); }
    else tryBuy(confirmation, CHARS[i].price, function () {
      save.coins -= CHARS[i].price; save.owned["char:" + i] = 1; save.char = i; say(t('shop.purchased'));
      if (typeof PROFILE !== "undefined" && PROFILE) PROFILE.buy("char:" + i, CHARS[i].price);
    });
  }

  function openGameDialog(dialog: HTMLDialogElement) {
    if (activeDialog?.open) return;
    const opener = document.activeElement;
    activeDialog = dialog;
    dialog.addEventListener("close", function () {
      dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
      if (running && document.hasFocus()) (opener instanceof HTMLElement && opener.isConnected ? opener : canvas).focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  function openLeaveMatchDialog() {
    if (activeDialog?.open || document.hidden) return;
    const match = world;
    const title = t(match.netDuel ? "duel.leave_confirm" : "league.leave_confirm");
    const dialog = createGameDialog(title);
    dialog.id = "leave-match-dialog";
    if (STAGING_UI_FONT) {
      dialog.removeAttribute("style");
      dialog.className = "play-prompt menu-dialog";
    }
    const heading = document.createElement("h1");
    heading.textContent = title;
    const actions = document.createElement("form");
    actions.method = "dialog";
    actions.className = "play-prompt-actions";
    const stay = document.createElement("button");
    stay.type = "submit";
    stay.value = "stay";
    stay.autofocus = true;
    stay.className = "menu-button menu-button--wide menu-button--play";
    stay.textContent = menuLabel(t("play.resume"));
    const leave = document.createElement("button");
    leave.type = "submit";
    leave.value = "leave";
    leave.className = "menu-button menu-button--wide menu-button--danger";
    leave.textContent = menuLabel(t("lobby.leave"));
    actions.append(stay, leave);
    dialog.append(heading, actions);
    dialog.addEventListener("close", () => {
      if (dialog.returnValue !== "leave" || phase !== "play" || world !== match || match.phase !== "play") return;
      NET.leave();
      goMenu();
    }, { once: true });
    releasePlayInputs();
    openGameDialog(dialog);
  }

  function closeLeaveMatchDialog() {
    if (activeDialog?.id === "leave-match-dialog" && activeDialog.open) activeDialog.close();
  }

  function activate(id: string | null) {
    if (!id) return;
    cancelRunPreparation?.();
    if (sessionNote) {
      if (id === "session:takeover" && typeof PROFILE !== "undefined" && PROFILE) PROFILE.takeOver();
      return;
    }
    if (id.startsWith("tutorial:")) { tutorialAction(id); return; }
    if (id === "set:feedback" && phase === "menu" && showSet) {
      openGameDialog(createFeedbackDialog());
      return;
    }
    if (bonusPicker) {
      var picker = bonusPicker;
      if (id === "bonus:cancel") bonusPicker = null;
      else if (id === "bonus:confirm") {
        bonusPicker = null;
        picker.accept(picker.selection);
      } else if (id.indexOf("bonus:toggle:") === 0) {
        var bonus = SHOP_ITEMS.find(function (item) { return "bonus:toggle:" + item.id === id; });
        if (bonus && shopItemStock(bonus) > 0) picker.selection[bonus.id] = !picker.selection[bonus.id];
      }
      return;
    }
    if (id.indexOf("net:") === 0) { NET.tap(id, netApi); return; }
    if (id === "invite:close" && inviteNotice && !socialBusy) { dismissGameInvite(inviteNotice.id); return; }
    if (id === "invite:join" && inviteNotice && !socialBusy && phase !== "play" && !NET.rankedSearching && !NET.duelSearching) { acceptGameInvite(inviteNotice.id); return; }
    if (id.indexOf("friend:") === 0 && phase === "friends") { friendTap(id); return; }
    if (id.indexOf("board:") === 0 && phase === "leaderboard") { boardTap(id); return; }
    if (id.indexOf("league:") === 0 && phase === "league") { leagueTap(id); return; }
    if (id === "duel:open") { openDuels(); return; }
    if (phase === "duels") {
      if (id === "duel:back") { goMenu(); return; }
      if (id === "duel:cancel") {
        if (NET.room?.duel) NET.leave();
        else NET.cancelDuel();
        return;
      }
      if (id === "duel:search") { NET.searchDuel(); return; }
    }
    if (phase === "duel-replay" && id === "duel:replay:back") { closeDuelReplay(); return; }
    if (id === "results:share" && phase === "results") {
      shareRunResult();
      return;
    }
    if (id === "rematch" && world && world.netRanked) { NET.leave(); goMenu(); openLeague(); return; }
    if (id === "rematch" && world?.netDuel) {
      NET.leave();
      goMenu();
      if (openDuels()) NET.searchDuel();
      return;
    }
    if (world && world.netRound && (id === "rematch" || id === "menu")) { if (id === "menu") { NET.leave(); goMenu(); } else NET.tap("net:rematch", netApi); return; }
    if (id === "start") {
      if (!initialProfileReady) {
        playAfterProfile = true;
        say(t('net.connecting'));
        return;
      }
      if (offerTutorial()) return;
      const map = save.bg;
      chooseRunBonuses(t('menu.play_label'), bonuses => prepareRunStart(map, () => {
        mode = "solo";
        startRun(undefined, map, bonuses);
      }));
      return;
    }
    if (id === "camp") { phase = "camp"; campCard = -1; return; }
    if (id.indexOf("camp:") === 0) { campTap(id.slice(5)); return; }
    if (id === "hero:prev" || id === "hero:next") {
      const direction = id === "hero:prev" ? -1 : 1;
      shopHero = heroShopOrder[mod(heroShopOrder.indexOf(shopHero) + direction, heroShopOrder.length)];
      return;
    }
    if (id === "hero:menu") { showSet = false; showProf = false; phase = "shop"; return; }
    if (id.indexOf("hero:") === 0 && id !== "hero:act") {
      var hi = parseInt(id.slice(5), 10);
      if (!isNaN(hi) && hi >= 0 && hi < CHARS.length) shopHero = hi;
      return;
    }
    if (id === "hero:act") { shopTap("char:" + shopHero); return; }
    if (id === "lmap:prev" || id === "lmap:next") {
      var om = openMaps(), li = Math.max(0, om.indexOf(lobbyMap));
      lobbyMap = om[mod(li + (id === "lmap:next" ? 1 : -1), om.length)]; return;
    }
    if (id === "shop" || id === "tab:shop") { openShop(); return; }
    if (id.startsWith("shop:ad:") && (phase === "shop" || phase === "items")) {
      var offer = id.slice("shop:ad:".length);
      if (offer === "hero:act") offer = "hero:" + CHARS[shopHero].id;
      else offer = offer.replace(/^items:/, "item:");
      PROFILE.recordShopAdClick(offer);
      say(t('shop.ads_soon'));
      return;
    }
    if (id.indexOf("items:") === 0 && phase === "items") {
      var parts = id.split(":"), item = SHOP_ITEMS.find(function (it) { return it.id === parts[1]; });
      if (!item || buyingItem) return;
      if (!parts[2]) buyShopItem(item);
      else {
        var price = shopItemPrice(item);
        var qty = shopItemQuantity(item, price);
        shopQuantities[item.id] = Math.max(1, qty + (parts[2] === "more" ? 1 : -1));
        shopQuantities[item.id] = shopItemQuantity(item, price);
        confirmId = null;
      }
      return;
    }
    if (id === "bonuses:retry" && phase === "play" && world.startBonusesRetry) { requestStartingBonuses(world, world.players[0].kind); return; }
    if (id === "ency") { showSet = false; showProf = false; phase = "ency"; encyCard = -1; encyPage = 0; encyScroll = 0; return; }
    if (id.indexOf("ency:tab:") === 0) {
      encyTab = id.slice(9); encyCard = -1; encyPage = 0; encyScroll = 0;
      if (encyTab === "leagues") loadLeagueThresholds();
      return;
    }
    if (id === "ency:league-retry") { loadLeagueThresholds(); return; }
    if (id.indexOf("ency:card:") === 0) { var ei = parseInt(id.slice(10), 10); if (!isNaN(ei)) encyCard = ei; return; }
    if (id === "chests" && phase === "menu") { phase = "chests"; return; }
    if (id === "daily") {
      phase = "daily";
      if (dailyOwner !== profileOwner() || !dailyExpires || Date.now() >= dailyExpires) dailyRows = [];
      refreshDaily();
      return;
    }
    if (phase === "daily" && id === "daily:reload") { refreshDaily(); return; }
    if (phase === "daily" && id.startsWith("daily:claim:")) {
      const task = dailyRows.find(row => id === dailyClaimButtonId(row));
      if (!dailyBusy && task && !task.claimed && task.progress >= task.target) refreshDaily({ day: task.day, id: task.id });
      return;
    }
    if (id === "tab:leagues") { openLeague(); return; }
    if (id === "prof:progression" || id === "results:progression") { openCareer(); return; }
    if (phase === "progression" && id.startsWith("progression:")) { careerTap(id); return; }
    if (id === "prof:leaderboard") { openLeaderboard(); return; }
    if (id === "tab:friends") { openFriends(); return; }
    if (id === "tab:home") { showSet = false; showProf = false; if (phase !== "menu") goMenu(); return; }
    if (id === "mp" || id === "create") {
      if (openMaps().indexOf(lobbyMap) < 0) lobbyMap = save.bg;
      room = room || { round: 0 }; phase = "lobby"; return;
    }
    if (id === "acct") { showSet = false; avatarPage = false; showProf = !showProf; if (showProf) { updateRunStats(); refreshCareer(); } return; }
    if (id === "set:language" && phase === "menu" && showSet) {
      languageOpen = true;
      languageCursor = Math.max(0, languageOptions.findIndex(option => option[0] === gameLanguage()));
      languageScroll = clamp(languageCursor * languageRowH, 0, languageScrollMax);
      return;
    }
    if (languageOpen && id === "language:close") { languageOpen = false; return; }
    if (languageOpen && id.startsWith("language:option:")) {
      var locale = languageOptions[Number(id.slice("language:option:".length))]?.[0];
      if (locale) chooseLanguage(locale);
      return;
    }
    if (id === "set:gesture:swipe" || id === "set:gesture:doubleTap") {
      save.abilityGesture = id === "set:gesture:swipe" ? "swipe" : "doubleTap";
      save.abilityGestureChosen = true;
      lastAbilityTap = null;
      writeSave(save);
      return;
    }
    if (id === "set:prof") { showSet = false; avatarPage = false; showProf = true; updateRunStats(); refreshCareer(); return; }
    if (showProf && id === "prof:avatars") { avatarPage = true; return; }
    if (showProf && id === "prof:avatars:back") { avatarPage = false; return; }
    if (id === "prof:close" || id === "prof:out") { showProf = false; avatarPage = false; return; }
    if (id === "prof:login") {
      if (typeof PROFILE !== "undefined" && PROFILE && PROFILE.loginTelegram) PROFILE.loginTelegram();
      return;
    }
    if (id === "prof:logout") {
      if (typeof PROFILE !== "undefined" && PROFILE && PROFILE.logoutWeb) PROFILE.logoutWeb();
      return;
    }
    if (id === "prof:card") return;
    if (id === "set") { showSet = !showSet; showProf = false; return; }
    if (id === "vol:mute") {
      setAudioOn(!audioOn);
      save.audioOn = audioOn; save.musicOn = audioOn; save.sfx = audioOn; save.vol = masterVol;
      writeSave(save);
      if (audioOn) hopSfx("tick");
      return;
    }
    if (id === "vib") { vibOn = !vibOn; save.vib = vibOn; writeSave(save); if (vibOn) hopVib(18); return; }
    if (id === "menu") { goMenu(); return; }
    if (id === "back") {
      if (phase === "items" && shopFromLeague) {
        shopFromLeague = false;
        if (canOpenLeagues()) { openLeague(); return; }
      }
      if (phase === "ency" && encyCard >= 0) { encyCard = -1; return; }
      showSet = false; campCard = -1; encyCard = -1; phase = "menu"; return;
    }
    if (id === "go") { chooseRunBonuses(t('lobby.start'), function (bonuses) { startSquad(undefined, bonuses); }); return; }
    if (id === "pause") {
      if (phase === "play" && (world.netRanked || world.netDuel)) {
        openLeaveMatchDialog();
      } else if (phase === "play" && !paused && !world.secondLifePending && !world.startBonusesPending && !world.startBonusesRetry) {
        paused = true; manualPause = true; lastAbilityTap = null; acc = 0; uiAcc = 0; lastT = -1;
      }
      return;
    }
    if (id === "resume") { startResumeCountdown(); return; }
    if (id === "font") { phase = "font"; return; }
    if (id === "rematch") {
      chooseRunBonuses(t('results.restart'), function (bonuses) {
        if (mode === "squad") {
          room.round = (room.round || 0) + 1;
          startSquad((Date.now() + room.round * 40503) >>> 0, bonuses);
        } else {
          const map = save.bg;
          prepareRunStart(map, () => startRun(undefined, map, bonuses));
        }
      });
    }
  }
  function campTap(key: string) {
    if (key === "play") return;
    if (key === "open" || key.indexOf("open:") === 0) {
      var i2 = key.indexOf("open:") === 0 ? parseInt(key.slice(5), 10) : nextClosable();
      if (i2 < 0 || isNaN(i2)) return;
      unlockMap(i2, key === "open" ? "camp:open" : ("camp:open:" + i2));
      return;
    }
    var i = parseInt(key, 10);
    if (isNaN(i) || i < 0 || i >= MAPS.length) return;
    var M = MAPS[i];
    flashT = 0;
    /* A tap only highlights an open map. ИГРАТЬ on the menu starts that map. */
    if (mapOpen(i)) { if (save.bg !== M.id) { save.bg = M.id; writeSave(save); } return; }
    if (!mapOpen(i - 1)) { say(t('map.unlock_previous')); return; }
    if (!mapGoalMet(i)) { say(t('map.goal_prev', { n: MAPS[i - 1].goal })); return; }
  }
  function nextClosable() {
    for (var i = 1; i < MAPS.length; i++) if (!mapOpen(i) && mapGoalMet(i)) return i;
    return -1;
  }
  function unlockMap(i: number, buyId?: string) {
    var M = MAPS[i];
    if (mapOpen(i) || !mapGoalMet(i)) return;
    tryBuy(buyId || ("camp:open:" + i), M.price, function () {
      save.coins -= M.price; save.owned["map:" + M.id] = 1; save.bg = M.id; say(mapOpened(M));
      if (typeof PROFILE !== "undefined" && PROFILE) PROFILE.buy("map:" + M.id, M.price);
    });
  }
  function remoteAlpha(friendlyMatch: boolean): number { return friendlyMatch ? REMOTE_ALPHA - 0.12 : REMOTE_ALPHA; }
  function recomputeHold() {
    var l = false, r = false;
    if (phase === "play" && !paused) for (var k in pointers) {
      var q = pointers[k];
      var pb = pauseBox();
      if (q.x >= pb.x && q.y >= pb.y && q.y < pb.y + pb.h) continue;
      const direction = q.steerX === null ? (q.x < LW / 2 ? -1 : 1) : q.steerDirection;
      if (direction < 0) l = true;
      if (direction > 0) r = true;
    }
    held.left = l; held.right = r;
  }
  var volGeom = { x: 0, w: 1 };
  function setSlider(id: string, x: number) {
    setVolumeLevel((x - volGeom.x) / Math.max(1, volGeom.w));
  }
  function setVolumeLevel(level: number) {
    var v = Math.round(clamp(level, 0, 1) * 10) / 10;
    if (v > 0 && !audioOn) setAudioOn(true);
    setMasterVol(v);
    save.vol = masterVol; save.music = masterVol; save.sfxVol = masterVol;
    save.audioOn = audioOn; save.musicOn = audioOn; save.sfx = audioOn;
    writeSave(save);
  }
  function volRow(id: string, x: number, y: number, w: number, label: string, vol: number, on: boolean) {
    drawText(ctx, label, x, y, on ? TYPECOL.primary : TYPECOL.muted, TYPE.M, "left");
    var state = on ? t('common.on') : t('common.off');
    btn(id + ":mute", x + w - 36, y - 2, 36, 12, on ? C.mint : "#1a1430", state, on ? TYPECOL.ink : TYPECOL.primary,
      undefined, undefined, label + " " + state);
    var bx = x, bw = w, by = y + 12;
    addHit(id, bx, by, bw, 8, label, Math.round((on ? vol : 0) * 100));
    volGeom = { x: bx, w: bw };
    rect(ctx, bx, by, bw, 5, "#120c28");
    var fw = Math.max(0, Math.round(bw * (on ? vol : 0)));
    if (fw > 0) rect(ctx, bx, by, fw, 5, C.mint);
    rect(ctx, bx, by, bw, 1, on ? C.cream : "#5a5668");
    rect(ctx, bx + Math.min(bw - 1, fw), by - 1, 1, 7, C.gold);
  }
  function onPtrDown(e: any) {
    if (phase === "duel-replay") return;
    e.preventDefault();
    const pointer = e.pointerId ?? 1;
    if (phase === "progression" && careerDrag && careerDrag.pointer !== pointer) return;
    canvasControls.blur();
    if (e.pointerType === "mouse") audioUnlock();
    try { canvas.focus(); } catch (_e) {}
    try { if (e.pointerId != null) (e.currentTarget || ptrRoot).setPointerCapture(e.pointerId); } catch (_e) {}
    var loc = toLogic(e.clientX, e.clientY);
    var id = hitAt(loc.x, loc.y);
    pressId = id;
    if (languageOpen) {
      if (id !== "language:close") languageDrag = { pointer: e.pointerId, y: loc.y, start: languageScroll, moved: false };
      return;
    }
    if (phase !== "play" || paused || id === "ab" || id === "pause") lastAbilityTap = null;
    if (id === "vol") { setSlider(id, loc.x); return; }
    if (phase === "results") coinSkip = true;
    if (phase === "progression" && careerList?.max && careerListContains(loc)) {
      const list = careerList;
      const scrollbar = loc.x >= list.x + list.width - 6;
      if (scrollbar) {
        const travel = list.height - list.thumb;
        const thumbY = list.y + travel * careerScroll / list.max;
        if (loc.y < thumbY || loc.y > thumbY + list.thumb) {
          setCareerScroll((loc.y - list.y - list.thumb / 2) * list.max / Math.max(1, travel));
        }
        pressId = null;
      }
      careerDrag = { pointer, y: loc.y, start: careerScroll, moved: scrollbar, scrollbar };
      return;
    }
    if (phase === "ency" && encyTab !== "leagues" && encyCard < 0 && id !== "back" && !(id && id.indexOf("ency:tab:") === 0)) {
      encyDrag = { y: loc.y, s0: encyScroll, moved: false };
    }
    if (phase === "league" && leagueScrollMax && loc.y >= leagueListTop && loc.y < leagueListBottom) {
      leagueDrag = { y: loc.y, start: leagueScroll, moved: false };
    }
    if (phase !== "play") return;
    if (tutorialModal() || id?.startsWith("tutorial:")) return;
    if (paused || world.startBonusesRetry) return;
    if (id === "ab" || id === "pause") return;
    var active = Object.keys(pointers);
    if (active.length) {
      lastAbilityTap = null;
      for (var i = 0; i < active.length; i++) pointers[active[i]].gesture = false;
    }
    pointers[e.pointerId != null ? e.pointerId : 1] = {
      x: loc.x, y: loc.y, sx: loc.x, sy: loc.y,
      sxCss: e.clientX, syCss: e.clientY, t0: e.timeStamp || Date.now(),
      steerX: save.oneFingerSteering === true && e.pointerType === "touch" ? e.clientX : null,
      steerDirection: 0,
      gesture: e.pointerType === "touch" && !active.length
    };
    recomputeHold();
  }
  function tryAbilitySwipe(p: any, e: any) {
    if (!p.gesture) return;
    var dy = p.syCss - e.clientY, dx = e.clientX - p.sxCss;
    if ((e.timeStamp || Date.now()) - p.t0 > 300 || dy < 30 || dy <= 1.5 * Math.abs(dx)) return;
    p.gesture = false;
    requestAbility();
  }
  function onPtrMove(e: any) {
    if (phase === "duel-replay") return;
    var loc = toLogic(e.clientX, e.clientY);
    if (languageOpen) {
      if (languageDrag?.pointer === e.pointerId) {
        var distance = languageDrag.y - loc.y;
        if (Math.abs(distance) > 3) languageDrag.moved = true;
        if (languageDrag.moved) languageScroll = clamp(languageDrag.start + distance, 0, languageScrollMax);
      }
      return;
    }
    if (pressId === "vol") { setSlider(pressId, loc.x); return; }
    if (phase === "progression" && careerDrag && careerList) {
      if (careerDrag.pointer !== (e.pointerId ?? 1)) return;
      const distance = loc.y - careerDrag.y;
      if (Math.abs(distance) > 3) careerDrag.moved = true;
      if (careerDrag.moved) {
        const list = careerList;
        const offset = careerDrag.scrollbar ? distance * list.max / Math.max(1, list.height - list.thumb) : -distance;
        setCareerScroll(careerDrag.start + offset);
      }
      return;
    }
    if (phase === "ency" && encyDrag && encyCard < 0) {
      var ddy = encyDrag.y - loc.y;
      if (Math.abs(ddy) > 3) encyDrag.moved = true;
      encyScroll = Math.max(0, Math.min(encyScrollMax, encyDrag.s0 + ddy));
    }
    if (phase === "league" && leagueDrag) {
      var dy = leagueDrag.y - loc.y;
      if (Math.abs(dy) > 3) leagueDrag.moved = true;
      leagueScroll = clamp(leagueDrag.start + dy, 0, leagueScrollMax);
    }
    if (phase !== "play" || paused) return;
    var pid = e.pointerId != null ? e.pointerId : 1;
    var p = pointers[pid];
    if (!p) return;
    p.x = loc.x; p.y = loc.y;
    if (p.steerX !== null) {
      const dx = e.clientX - p.steerX;
      const direction = Math.sign(dx);
      // Track the farthest point so a short drag back can reverse on either half.
      if (Math.abs(dx) >= 6 || (direction !== 0 && direction === p.steerDirection)) {
        p.steerDirection = direction;
        p.steerX = e.clientX;
        lastAbilityTap = null;
        if (save.abilityGesture === "doubleTap") p.gesture = false;
      }
    }
    if (save.abilityGesture === "swipe") tryAbilitySwipe(p, e);
    else if (p.gesture && Math.hypot(e.clientX - p.sxCss, e.clientY - p.syCss) > AB_TAP_MOVE) {
      p.gesture = false;
      lastAbilityTap = null;
    }
    recomputeHold();
  }
  function onPtrUp(e: any) {
    if (phase === "duel-replay") return;
    if (e.type === "pointerup" && e.pointerType !== "mouse") audioUnlock();
    var pid = e.pointerId != null ? e.pointerId : 1;
    if (languageOpen) {
      if (languageDrag && languageDrag.pointer !== e.pointerId) return;
      var loc = toLogic(e.clientX, e.clientY);
      var id = hitAt(loc.x, loc.y);
      if (e.type !== "pointercancel" && id && id === pressId && !languageDrag?.moved) activate(id);
      languageDrag = null;
      pressId = null;
      return;
    }
    if (phase === "progression" && careerDrag && careerDrag.pointer !== pid) return;
    if (e.type === "pointercancel") {
      careerDrag = null;
      delete pointers[pid];
      recomputeHold();
      lastAbilityTap = encyDrag = pressId = null;
      leagueDrag = null;
      return;
    }
    var loc = toLogic(e.clientX, e.clientY);
    var id = hitAt(loc.x, loc.y);
    if (phase === "play") {
      var sw = pointers[pid];
      if (sw && world && world.net && world.players[0] && !world.players[0].alive && typeof NET !== "undefined" && NET.cycleWatch) {
        var sdx = loc.x - sw.sx, sdy = loc.y - sw.sy;
        if (Math.abs(sdx) >= 18 && Math.abs(sdx) > Math.abs(sdy)) NET.cycleWatch(world, sdx < 0 ? -1 : 1);
      }
      if (tutorial && id?.startsWith("tutorial:") && pressId === id) activate(id);
      else if (world.startBonusesRetry && !paused) { if ((id === "bonuses:retry" || id === "menu") && pressId === id) activate(id); }
      else if (paused) { if (id === "resume" || id === "menu" || (id === "vol:mute" && pressId === id)) activate(id); }
      else if (id === "pause" && pressId === "pause") activate("pause");
      else if (id === "ab" && pressId === "ab") requestAbility();
      else if (sw) {
        if (save.abilityGesture === "swipe") {
          if (!id) tryAbilitySwipe(sw, e);
        } else {
          var now = e.timeStamp || Date.now();
          var first = lastAbilityTap;
          lastAbilityTap = null;
          if (sw.gesture && !id && now - sw.t0 <= AB_TAP_DURATION
            && Math.hypot(e.clientX - sw.sxCss, e.clientY - sw.syCss) <= AB_TAP_MOVE) {
            if (first && sw.t0 - first.t <= AB_TAP_INTERVAL
              && Math.hypot(e.clientX - first.x, e.clientY - first.y) <= AB_TAP_DISTANCE) requestAbility();
            else lastAbilityTap = { t: now, x: e.clientX, y: e.clientY };
          }
        }
      }
      delete pointers[pid];
      recomputeHold();
    } else if (pressId === "vol") {
      if (id === pressId) setSlider(pressId, loc.x);
    } else if (id && id === pressId && !encyDrag?.moved && !leagueDrag?.moved && !careerDrag?.moved) activate(id);
    careerDrag = null;
    encyDrag = null;
    leagueDrag = null;
    pressId = null;
  }
  function onKey(e: any, down: boolean) {
    if (activeDialog?.open || stagePauseDialog?.open || stageTutorialDialog?.open || stageBonusRetryDialog?.open) return;
    var k = e.key;
    if (sessionNote) {
      if (down && !e.repeat && (k === "Enter" || k === " ")) activate("session:takeover");
      return;
    }
    if (bonusPicker) {
      if (down && !e.repeat && (k === "Enter" || k === "Escape")) {
        activate(k === "Enter" ? "bonus:confirm" : "bonus:cancel");
        e.preventDefault();
      }
      return;
    }
    if (languageOpen) {
      if (down && (k === "Escape" || k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ")) {
        e.preventDefault();
        if (k === "Escape") languageOpen = false;
        else if (k === "Enter" || k === " ") chooseLanguage(languageOptions[languageCursor][0]);
        else {
          languageCursor = clamp(languageCursor + (k === "ArrowDown" ? 1 : -1), 0, languageOptions.length - 1);
          var row = languageCursor * languageRowH;
          languageScroll = clamp(languageScroll, Math.max(0, row + languageRowH - languageListH), row);
          requestAnimationFrame(() => { if (languageOpen) canvasControls.focus("language:option:" + languageCursor); });
        }
      }
      return;
    }
    if (phase === "menu" && (showSet || showProf)) {
      if (down && k === "Escape") {
        activate(showSet ? "set" : "prof:close");
        e.preventDefault();
      }
      return;
    }
    if ((k === "f" || k === "F" || k === "а" || k === "А") && !typingTarget(e)) {
      if (down && cinemaAllowed()) { toggleCinema(); e.preventDefault(); }
      return;
    }
    if (k === "Escape" && cinemaOn && !typingTarget(e)) {
      if (down) { exitCinema(); e.preventDefault(); }
      return;
    }
    if (down) audioUnlock();
    if (tutorial && down && !e.repeat && (k === "Escape" || (tutorialModal() && k === "Enter"))) {
      tutorialAction(k === "Escape" ? "tutorial:exit" : tutorial.lesson === TUTORIAL_STEPS.length ? "tutorial:play" : "tutorial:next");
      e.preventDefault();
      return;
    }
    if (phase === "play" && world && world.net && world.players[0] && !world.players[0].alive && (k === "ArrowLeft" || k === "ArrowRight") && typeof NET !== "undefined" && NET.cycleWatch) {
      if (down) NET.cycleWatch(world, k === "ArrowLeft" ? -1 : 1);
      e.preventDefault();
      return;
    }
    if (phase === "duel-replay") {
      if (down && k === "Escape") { e.preventDefault(); closeDuelReplay(); }
      return;
    }
    if (k === "ArrowLeft" || k === "a" || k === "A" || k === "ф" || k === "Ф") { held.kl = down; e.preventDefault(); return; }
    if (k === "ArrowRight" || k === "d" || k === "D" || k === "в" || k === "В") { held.kr = down; e.preventDefault(); return; }
    if (!down) return;
    const shortcut = !e.metaKey && !e.ctrlKey && !e.altKey && document.hasFocus();
    const pauseKey = shortcut && (k === "Escape" || (e.code === "KeyP" && !world?.netRanked && !world?.netDuel));
    if (phase === "play" && paused && (k === " " || k === "Enter" || pauseKey)) {
      if (!e.repeat && (landPause || resumeCd <= 0)) startResumeCountdown();
      e.preventDefault(); return;
    }
    if (phase === "play" && (k === " " || k === "ArrowUp" || k === "w" || k === "W" || k === "ц" || k === "Ц" || k === "Shift")) { requestAbility(); e.preventDefault(); return; }
    if (pauseKey && phase === "play") {
      e.preventDefault();
      if (!e.repeat) activate("pause");
      return;
    }
    if (k === "Escape" && phase !== "menu" && phase !== "play") {
      const onlineBack = NET.sub === "code" ? "net:home" : NET.room ? "net:leave" : "net:back";
      const back: Record<string, string> = {
        results: "menu", league: "league:back", duels: duelSearchActive() ? "duel:cancel" : "duel:back",
        leaderboard: "board:back", friends: "friend:back", net: onlineBack,
        progression: "progression:back"
      };
      activate(back[phase] || "back");
      e.preventDefault();
      return;
    }
    if (phase === "progression" && careerList?.max) {
      const page = Math.max(careerRowHeight, careerList.height - careerRowHeight);
      const steps: Record<string, number> = {
        ArrowUp: -careerRowHeight, ArrowDown: careerRowHeight, PageUp: -page, PageDown: page,
        Home: -careerList.max, End: careerList.max,
      };
      if (typeof steps[k] === "number") {
        setCareerScroll(careerScroll + steps[k]);
        e.preventDefault();
        return;
      }
    }
    if (phase === "shop" && (k === "ArrowLeft" || k === "ArrowRight")) activate(k === "ArrowLeft" ? "hero:prev" : "hero:next");
    if ((k === "Enter" || k === " ") && phase === "menu") activate("start");
    if ((k === "Enter" || k === " ") && phase === "results") activate("rematch");
  }
  let tiltDirection = 0;
  function dirNow() {
    var l = held.left || held.kl, r = held.right || held.kr;
    if (l || r) return Number(r) - Number(l);
    return save.tiltSteering === true ? tiltDirection : 0;
  }
  function collectInputs() {
    var inputs: any = {};
    for (var i = 0; i < world.players.length; i++) {
      var p = world.players[i];
      if (p.isBot || autoPlay) inputs[p.id] = { dir: botDir(p, world), ab: botWantsAb(world, p) };
      else inputs[p.id] = { dir: dirNow() };
      if (!p.isBot && abTap) { inputs[p.id].ab = true; abTap = false; }
    }
    return inputs;
  }

  /* ---------- screens ---------- */
  var TITLE = { face: "#ffe9a8", outline: "#2a1840", shadow: "#6a3cb4" };
  var MENU_CAM = function () { return -LH + 70; };
  /* Chip row is y = 1+menuTop, height CHIP. Plaques start 4 px under that, same gap as the logo. */
  function bandBottom() { return menuTop() + 1 + CHIP; }
  function belowBand() { return bandBottom() + 4; }
  /* Coins + account only on the main menu; coins also on the shop. Other screens hide the bar so titles can move up. */
  function showWalletChip() { return phase === "menu"; }
  function showWalletCoins() { return phase === "menu" || phase === "shop" || phase === "items"; }
  function contentTop() {
    if (showWalletChip() || showWalletCoins()) return belowBand();
    return menuTop() + 4;
  }
  function markBox(id: string, x: number, y: number, w: number, h: number) {
    screenLay.push({ id: id, x: x, y: y, w: w, h: h });
  }
  function header(title: string, sc: number, offset = 0) {
    var y = contentTop() + offset;
    var h = 7 * sc + 10;
    var w = textWidth(title, sc) + 16;
    var x = Math.round(LW / 2 - w / 2);
    box(ctx, x, y, w, h, C.navy, C.cream);
    drawText(ctx, title, LW / 2, y + 5, TYPECOL.primary, sc, "center");
    markBox("header", x, y, w, h);
    if (phase === "results") pushRes("header", x, y, w, h);
    return { x: x, y: y, w: w, h: h, bottom: y + h };
  }
  function drawSessionNote() {
    hits = [];
    dimView(ctx, "rgba(8,6,20,0.78)");
    var w = Math.min(176, LW - 8);
    var x = Math.round((LW - w) / 2);
    var y = Math.round(LH / 2 - 42);
    box(ctx, x, y, w, 84, C.navy, C.gold);
    drawText(ctx, t('kick.locked1'), LW / 2, y + 8, TYPECOL.accent, TYPE.M, "center");
    drawText(ctx, t('kick.locked2'), LW / 2, y + 19, TYPECOL.accent, TYPE.M, "center");
    drawText(ctx, accountName(true), LW / 2, y + 34, TYPECOL.primary, TYPE.M, "center");
    btn("session:takeover", x + 8, y + 50, w - 16, 28, C.navy, "", undefined, undefined, undefined,
      t('kick.takeover1') + " " + t('kick.takeover2'));
    drawText(ctx, t('kick.takeover1'), LW / 2, y + 55, TYPECOL.primary, TYPE.M, "center");
    drawText(ctx, t('kick.takeover2'), LW / 2, y + 66, TYPECOL.primary, TYPE.M, "center");
    drawFlash();
  }
  function drawFlash() {
    if (flashT <= 0) return;
    if (phase !== flashPh) { flashT = 0; return; }
    var unlock = /открыт|unlock|opened/i.test(flash);
    var sc = TYPE.M, fy = LH - 64, fh = 13;
    if (unlock && phase === "camp") {
      if (campCard >= 0) { fy = Math.round(LH / 2 - 70) + 84; fh = 16; }
      else { fy = 36; fh = 22; } /* under the title, in the tip-plaque row */
    } else if (unlock) { fy = 36; fh = 16; }
    var flines = typeLines(flash, "M", LW - 24);
    if (flines.length > 1) fh = Math.max(fh, 6 + flines.length * 10);
    var w = Math.min(LW - 8, 16 + Math.max.apply(null, flines.map(function (ln: string) { return textWidth(ln, sc); })));
    ctx.globalAlpha = Math.min(1, flashT / 20);
    box(ctx, Math.round(LW / 2 - w / 2), fy, w, fh, C.navy, C.gold);
    for (var fi = 0; fi < flines.length; fi++) {
      drawText(ctx, flines[fi], LW / 2, fy + 4 + fi * 10, TYPECOL.accent, sc, "center");
    }
    ctx.globalAlpha = 1;
  }
  function plaque() {
    var x = colX();
    box(ctx, x, 48, 152, 14, C.navy, C.gold);
    coinsLabel(x + 4, 51, save.coins, undefined, true);
    drawText(ctx, t('score.record', { n: save.best || 0 }), x + 148, 51, TYPECOL.primary, TYPE.M, "right");
  }
  function telegramLoginAvailable() {
    try {
      var st = typeof PROFILE !== "undefined" && PROFILE && PROFILE.getState && PROFILE.getState();
      return !!(st?.apiOrigin && (st.auth !== "telegram" ||
        (st.plainBrowser && !st.verified && st.st !== "syncing")));
    } catch (_e) { return false; }
  }
  function webLogoutAvailable() {
    try {
      var st = typeof PROFILE !== "undefined" && PROFILE && PROFILE.getState && PROFILE.getState();
      return !!(st?.plainBrowser && st.verified && st.cookieSession && st.auth === "telegram");
    } catch (_e) { return false; }
  }
  function profileOwner(): string { return PROFILE && PROFILE.profile && PROFILE.profile.id || ""; }
  function updateRunStats() {
    PROFILE.runStats().then(function (res: any) {
      if (res.ok && res.data && res.data.stats) { runStats = res.data.stats; runStatsOwner = profileOwner(); }
    });
  }
  function runTimeText(ms: number | null) {
    if (ms == null) return "-";
    var s = Math.floor(ms / 1000), hours = Math.floor(s / 3600), mins = Math.floor(s / 60) % 60;
    var sec = ("0" + s % 60).slice(-2);
    return hours ? hours + ":" + ("0" + mins).slice(-2) + ":" + sec : mins + ":" + sec;
  }
  function profileCareer(): CareerProgress | null { return PROFILE.profile?.progression || null; }
  function careerForOwner(): Career | null { return careerOwner === profileOwner() ? career : null; }
  function careerFraction(progress: CareerProgress): number {
    return progress.xpForNextLevel ? progress.xpInLevel / progress.xpForNextLevel : 1;
  }
  function careerXpLabel(progress: CareerProgress): string {
    return progress.xpForNextLevel ? progress.xpInLevel + "/" + progress.xpForNextLevel + " XP" : t("progression.max");
  }
  function rewardItem(reward: CareerReward) { return SHOP_ITEMS.find(item => item.key === reward.item); }

  function setCareerScroll(value: number) { careerScroll = clamp(value, 0, careerList?.max ?? 0); }
  function careerListContains({ x, y }: { x: number; y: number }): boolean {
    const list = careerList;
    return !!list && x >= list.x && x < list.x + list.width && y >= list.y && y < list.y + list.height;
  }

  async function refreshCareer(level?: number, focusReward = false) {
    const owner = profileOwner();
    if (!owner || !profileCareer() || (careerOwner === owner && careerClaiming !== null)) return;
    const request = ++careerRequest;
    if (careerOwner !== owner) { career = null; careerScroll = 0; }
    const initialScroll = careerScroll;
    careerOwner = owner;
    careerLoading = true;
    careerClaiming = level ?? null;
    careerError = "";
    try {
      const res = await PROFILE.progression(level).catch(() => null);
      if (request !== careerRequest || owner !== profileOwner()) return;
      if (res?.ok && res.data?.progression) {
        const fresh: Career = res.data.progression;
        career = fresh;
        if (focusReward && initialScroll === careerScroll) {
          const target = fresh.rewards.findIndex(reward => reward.status === "available");
          careerScroll = (target >= 0 ? target : (fresh.nextReward?.level ?? fresh.maxLevel) - 2) * careerRowHeight;
        }
      } else {
        careerError = !level ? "shop.unavailable_short" :
          res?.data?.error === "WALLET_FULL" ? "daily.wallet_full" : "daily.claim_failed";
      }
    } finally {
      if (request === careerRequest) { careerLoading = false; careerClaiming = null; }
    }
  }

  function openCareer() {
    if (!profileCareer()) return;
    careerReturn = phase;
    careerReturnProfile = showProf;
    showProf = false;
    phase = "progression";
    refreshCareer(undefined, true);
  }

  function careerTap(id: string) {
    if (id === "progression:back") {
      careerDrag = null;
      phase = careerReturn;
      showProf = careerReturnProfile;
      return;
    }
    if (id === "progression:retry") { refreshCareer(undefined, true); return; }
    const model = careerForOwner();
    if (!model) return;
    if (id.startsWith("progression:claim:")) {
      const level = Number(id.slice("progression:claim:".length));
      if (!careerLoading && model.rewards.some(reward => reward.level === level && reward.status === "available")) {
        refreshCareer(level);
      }
    }
  }

  function drawProfileCareer(progress: CareerProgress, x: number, y: number) {
    const level = t("progression.level", { n: progress.level });
    const label = t("progression.title") + " " + level;
    addHit("prof:progression", x, y, 136, 45, label);
    markBox("prof:progression", x, y, 136, 45);
    box(ctx, x, y, 136, 45, pressId === "prof:progression" ? "#332645" : "#211b36", C.gold);
    drawText(ctx, level, x + 5, y + 4, TYPECOL.primary, TYPE.M, "left", 56);
    drawText(ctx, careerXpLabel(progress), x + 131, y + 4, TYPECOL.accent, TYPE.M, "right", 71);
    bar(x + 5, y + 15, 126, 2, careerFraction(progress), C.gold);
    if (progress.nextReward) {
      drawTiny(ctx, t("progression.next_reward"), x + 5, y + 22, TYPECOL.muted, "left", 79);
      coinsLabel(x + 131, y + 21, progress.nextReward.coins, "right");
      const item = rewardItem(progress.nextReward);
      if (item) drawItemIcon64(item.stock, x + 82, y + 19, 10);
    } else {
      drawTiny(ctx, progress.xp + " XP", x + 5, y + 22, TYPECOL.muted, "left");
    }
    drawTiny(ctx, t("progression.title"), x + 5, y + 33, TYPECOL.mint, "left", 112);
    drawText(ctx, ">", x + 129, y + 32, TYPECOL.accent, TYPE.M, "right");
  }

  function drawCareer() {
    careerList = null;
    drawMenuBackdrop(menuMap());
    dimView(ctx, "rgba(18,14,44,0.48)");
    const x = colX();
    let y = header(t("progression.title"), TYPE.M).bottom + 6;
    const backY = Math.min(viewY1() - 24, LH - 34 - Math.round(insetBottomUiCss() / Math.max(.01, cssScale || 1)));
    btn("progression:back", x + 26, backY, 100, 22, C.navy, t("common.back"));
    const model = careerForOwner();
    if (!model) {
      drawText(ctx, careerLoading ? "…" : t("shop.unavailable_short"), LW / 2, y + 10, TYPECOL.muted, TYPE.M, "center");
      if (!careerLoading) btn("progression:retry", x + 26, y + 28, 100, 22, C.navy, t("common.retry"));
      return;
    }
    box(ctx, x, y, 152, 33, C.navy, C.gold);
    drawText(ctx, t("progression.level", { n: model.level }), x + 6, y + 5, TYPECOL.primary, TYPE.M, "left", 80);
    drawText(ctx, model.xp + " XP", x + 146, y + 5, TYPECOL.accent, TYPE.M, "right", 61);
    bar(x + 6, y + 17, 140, 3, careerFraction(model), C.gold);
    drawTiny(ctx, careerXpLabel(model), LW / 2, y + 23, TYPECOL.primary, "center", 140);
    y += 39;
    drawText(ctx, t("progression.rewards"), x + 2, y, TYPECOL.accent, TYPE.M, "left", 148);
    y += 12;
    const total = model.rewards.length * careerRowHeight;
    const height = Math.min(total, backY - y - (careerError ? 17 : 6));
    if (careerError) drawTiny(ctx, t(careerError), LW / 2, backY - 13, TYPECOL.danger, "center", 146);
    if (height <= 0) return;
    const max = total - height;
    const thumb = Math.min(height, Math.max(14, Math.round(height * height / total)));
    const rowWidth = max ? 145 : 152;
    careerList = { x, y, width: 152, height, max, thumb };
    setCareerScroll(careerScroll);
    markBox("progression:list", x, y, 152, height);
    const bottom = y + height;
    const first = Math.floor(careerScroll / careerRowHeight);
    const last = Math.min(model.rewards.length, Math.ceil((careerScroll + height) / careerRowHeight));

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, rowWidth, height);
    ctx.clip();
    for (let i = first; i < last; i++) {
      const rowY = y + i * careerRowHeight - Math.round(careerScroll);
      const reward = model.rewards[i];
      const available = reward.status === "available";
      const claimed = reward.status === "claimed";
      const level = t("progression.level", { n: reward.level });
      const item = rewardItem(reward);
      const cardHeight = careerRowHeight - 2;
      box(ctx, x, rowY, rowWidth, cardHeight, C.navy, available ? C.mint : "#6d5a80");
      const visibleTop = Math.max(rowY, y);
      const visibleBottom = Math.min(rowY + cardHeight, bottom);
      if (visibleBottom > visibleTop) {
        markBox("progression:reward:" + reward.level, x, visibleTop, rowWidth, visibleBottom - visibleTop);
      }
      drawTiny(ctx, level, x + 5, rowY + 3, claimed ? TYPECOL.muted : TYPECOL.primary, "left", 85);
      coinsLabel(x + 35, rowY + 12, reward.coins, "right");
      if (item) {
        drawItemIcon64(item.stock, x + 39, rowY + 10, 11);
        drawTiny(ctx, t(item.text + ".title"), x + 51, rowY + 12, TYPECOL.primary, "left", 38);
      }
      const actionY = rowY + 3, actionHeight = careerRowHeight - 8;
      if (available && !careerLoading && actionY >= y && actionY + actionHeight <= bottom) {
        const claim = t("daily.claim");
        const controlLabel = claim + " " + level + (item ? " " + t(item.text + ".title") : "");
        btn("progression:claim:" + reward.level, x + rowWidth - 52, actionY, 47, actionHeight, C.mint, claim,
          TYPECOL.ink, TYPE.M, C.mint, controlLabel);
      } else {
        const status = claimed ? t("daily.claimed") : careerClaiming === reward.level ? "…" :
          available ? t("daily.claim") : reward.atXp + " XP";
        drawTiny(ctx, status, x + rowWidth - 5, rowY + 7, claimed ? TYPECOL.mint : TYPECOL.muted, "right", 48);
      }
    }
    ctx.restore();

    if (max) {
      rect(ctx, x + 148, y, 4, height, "#211b36");
      rect(ctx, x + 148, y + Math.round((height - thumb) * careerScroll / max), 4, thumb, C.gold);
    }
  }

  function drawProfileCard() {
    hits = [];
    screenLay = [];
    dimView(ctx, "rgba(8,6,20,0.62)");
    addHit("prof:out", -40, -40, LW + 80, LH + 80);
    var x = colX();
    var linked = telegramLinked();
    var login = !linked && telegramLoginAvailable();
    var webLogout = linked && webLogoutAvailable();
    const progress = profileCareer();
    var h = (linked ? 162 : 174) + (login || webLogout ? 22 : 0) + (progress ? 46 : 0);
    var y = Math.min(Math.max(belowBand(), menuTop() + 28, 70), Math.max(belowBand(), viewY1() - h - 5));
    addHit("prof:card", x, y, 152, h);
    box(ctx, x, y, 152, h, C.navy, C.cream);
    markBox("profile", x, y, 152, h);
    drawText(ctx, t('profile.title'), LW / 2, y + 6, TYPECOL.accent, TYPE.M, "center");
    var photo = linked ? accountPhoto() : null;
    var av = 28;
    if (photo) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(photo, x + 9, y + 23, CHIP_IN * 2, CHIP_IN * 2);
      ctx.restore();
    } else {
      rect(ctx, x + 8, y + 22, av, av, "#241838");
      if (uiImgReady("menu_icon_profile")) drawUiPx(ctx, "menu_icon_profile", x + 9, y + 23, 2);
      else drawSil(x + 16, y + 28, 2);
    }
    rect(ctx, x + 8, y + 22, av, 1, "#1a1030");
    rect(ctx, x + 8, y + 22 + av - 1, av, 1, "#1a1030");
    rect(ctx, x + 8, y + 22, 1, av, "#1a1030");
    rect(ctx, x + 8 + av - 1, y + 22, 1, av, "#1a1030");
    var name = accountName(true);
    drawText(ctx, name, x + 40, y + 24, TYPECOL.primary, TYPE.M, "left");
    var entryY = y + 54;
    drawText(ctx, linked ? t('profile.telegram') : t('profile.temporary'), x + 8, entryY, TYPECOL.primary, TYPE.M, "left");
    if (!linked) drawText(ctx, t('profile.local_progress'), x + 8, entryY + 12, TYPECOL.muted, TYPE.M, "left");
    var stats = runStatsOwner === profileOwner() ? runStats : null;
    var sy = entryY + (linked ? 16 : 26);
    var measures = [[t('profile.runs'), stats ? String(stats.runs) : "-"],
      [t('profile.record'), t('unit.meters', { n: stats ? stats.best : save.best || 0 })],
      [t('profile.longest'), runTimeText(stats && stats.longestMs)]];
    rect(ctx, x + 8, sy, 136, 36, "#211b36");
    rect(ctx, x + 8, sy, 136, 1, "#5a4a72");
    markBox("profileStats", x + 8, sy, 136, 36);
    for (var i = 0; i < measures.length; i++) {
      var rowY = sy + 5 + i * 10;
      drawText(ctx, measures[i][0], x + 13, rowY, TYPECOL.primary, TYPE.M, "left");
      drawText(ctx, measures[i][1], x + 139, rowY, i === 1 ? TYPECOL.accent : C.mint, TYPE.M, "right");
    }
    if (progress) drawProfileCareer(progress, x + 8, sy + 40);
    btn("prof:leaderboard", x + 8, y + h - (login || webLogout ? 60 : 40), 136, 16, C.navy, t('leaderboard.title'));
    if (login) btn("prof:login", x + 8, y + h - 40, 136, 16, C.gold, t('profile.login_telegram'));
    if (webLogout) btn("prof:logout", x + 8, y + h - 40, 136, 16, C.navy, t('profile.logout'));
    btn("prof:close", x + 26, y + h - 22, 100, 16, C.navy, t('common.close'));
  }
  function openLeaderboard() {
    showProf = showSet = false;
    phase = "leaderboard";
    boardMap = boardPage = 0;
    loadLeaderboard();
  }
  function dailyClaimButtonId(task: { day: string; id: number }) {
    return "daily:claim:" + task.day + ":" + task.id;
  }
  async function refreshDaily(claim?: { day: string; id: number }, background = false) {
    const request = ++dailyRequest, owner = profileOwner();
    const isCurrent = () => request === dailyRequest && owner === profileOwner();
    const now = Date.now();
    if (dailyOwner !== owner || dailyExpires <= now) {
      dailyRows = [];
      dailyExpires = 0;
    }
    dailyRefreshAt = now + DAILY_REWARD_REFRESH_MS;
    dailyOwner = owner; dailyBusy = true; dailyClaiming = claim ? dailyClaimButtonId(claim) : null;
    dailyClaimError = null;
    try {
      let res = await PROFILE.dailyTasks(claim).catch(() => null);
      if (!isCurrent()) return;
      const error = res?.data?.error || res?.data?.message;
      if (claim && !res?.ok && error === "DAILY_TASK_NOT_READY") {
        res = await PROFILE.dailyTasks().catch(() => null);
        if (!isCurrent()) return;
      }
      if (res?.ok && Array.isArray(res.data?.tasks)) {
        dailyRows = res.data.tasks;
        dailyExpires = dailyRows.length ? Date.parse(dailyRows[0].day + "T00:00:00+03:00") + 86400000 : 0;
        if (claim && phase === "daily" && res.data.xpGained > 0) say("+" + res.data.xpGained + " XP");
      } else if (claim) {
        dailyClaimError = {
          key: error === "WALLET_FULL" ? "daily.wallet_full" : "daily.claim_failed",
          until: Date.now() + 6500
        };
      } else if (!background) {
        dailyRows = [];
        dailyExpires = 0;
      }
    } finally {
      if (request === dailyRequest) { dailyBusy = false; dailyClaiming = null; }
    }
  }

  function hasDailyReward(entering: boolean) {
    const owner = profileOwner();
    if (!initialProfileReady || !PROFILE.live || !owner) return false;
    const now = Date.now(), sameOwner = dailyOwner === owner;
    const stale = now >= dailyRefreshAt || (dailyExpires > 0 && now >= dailyExpires);
    if ((!sameOwner || entering || stale) && !(sameOwner && dailyBusy)) void refreshDaily(undefined, true);
    return sameOwner && dailyExpires > now && dailyRows.some(task => !task.claimed && task.progress >= task.target);
  }

  function dailyTimeLeft(now: number) {
    const day = 24 * 60 * 60;
    const moscowSeconds = Math.floor(now / 1000) + 3 * 60 * 60;
    const seconds = day - moscowSeconds % day;
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(value => String(value).padStart(2, "0")).join(":");
  }

  function resultDailyTasks(run: any) {
    const cached = dailyOwner === profileOwner() && Date.now() < dailyExpires ? dailyRows : [];
    return run.dailyProgress ?? run.dailyTasks ?? cached.filter(task => task.progress < task.target);
  }

  function refreshResultTasks() {
    const run = world, owner = profileOwner();
    if (!run || run.dailyProgress || !PROFILE.live) return;
    // The finish receipt carries progress. The daily endpoint also covers rejected or queued finishes.
    PROFILE.dailyTasks().then(result => {
      if (world !== run || owner !== profileOwner() || !result?.ok || !Array.isArray(result.data?.tasks)) return;
      run.dailyTasks = result.data.tasks.filter(task => task.progress < task.target);
    }).catch(() => {});
  }

  function dailyTitle(task: any) {
    if (gameLanguage() === "ru") return task.title_ru;
    const target = task.objective === "height" ? gameMeters(task.target) : task.target.toLocaleString(gameLanguage());
    const parts = [menuLabel(t("daily." + task.objective)), target];
    if (task.mob_id) parts.push(menuLabel(t("mob." + task.mob_id)));
    if (task.hero_id) parts.push(menuLabel(t("hero." + task.hero_id + ".name")));
    if (task.map_id) parts.push(menuLabel(t("map." + task.map_id + ".name")));
    if (task.booster_key) parts.push(menuLabel(t(task.booster_key.slice(5).replace(/-/g, "_") + ".title")));
    if (task.scope === "run") parts.push(menuLabel(t("daily.run")));
    return parts.join(" · ");
  }

  function drawDaily() {
    drawMenuBackdrop(menuMap());
    dimView(ctx, "rgba(18,14,44,0.45)");
    const x = colX(), width = 152;
    let y = header(t("daily.title"), TYPE.M).bottom + 6;
    const backY = Math.min(viewY1() - 24, LH - 34 - Math.round(insetBottomUiCss() / Math.max(.01, cssScale || 1)));
    btn("back", x + 26, backY, 100, 22, C.navy, t("common.back"));
    const now = Date.now();
    if (dailyOwner !== profileOwner() || (!dailyBusy && dailyExpires && now >= dailyExpires)) {
      dailyRows = []; refreshDaily();
    }
    if (dailyClaimError && now < dailyClaimError.until) {
      const lines = typeLines(t(dailyClaimError.key), "S", width - 8);
      markBox("daily:claim-error", x, y, width, 14);
      lines.forEach((line, i) => drawTiny(ctx, line, LW / 2, y + i * 7, TYPECOL.danger, "center"));
    } else {
      drawText(ctx, t("daily.refresh_in", { time: dailyTimeLeft(now) }),
        LW / 2, y, TYPECOL.accent, TYPE.M, "center", width - 8);
    }
    y += 14;
    if (!dailyRows.length) {
      drawText(ctx, dailyBusy ? "…" : t("shop.unavailable_short"), LW / 2, y + 10, TYPECOL.muted, TYPE.M, "center");
      if (!dailyBusy) btn("daily:reload", x + 26, y + 25, 100, 22, C.navy, t("common.retry"));
      return;
    }
    const left = x + 8, right = x + width - 8;
    const titles = dailyRows.map(dailyTitle);
    function layout(role: string) {
      const lineH = typeH(role) + 4;
      const rows = titles.map(title => typeLines(title, role, right - left));
      const heights = rows.map(lines => lines.length * lineH + (role === "M" ? 42 : 38));
      return { role, lineH, rows, heights, height: heights.reduce((a, b) => a + b, 0) };
    }
    let list = layout("M");
    if (list.height > backY - y - 4) list = layout("S");
    box(ctx, x, y, width, list.height, C.navy, C.cream);
    dailyRows.forEach((task, i) => {
      const h = list.heights[i], bottom = y + h;
      if (i) rect(ctx, left, y, right - left, 1, "#51415f");
      markBox("daily:task:" + task.id, x, y, width, h);
      list.rows[i].forEach((line, j) => uiText(ctx, line, left, y + 6 + j * list.lineH, TYPECOL.primary, list.role));
      const actionY = bottom - 20, statsY = actionY - 10;
      uiText(ctx, task.progress + " / " + task.target, left, statsY, TYPECOL.muted, "M");
      coinsLabel(right, statsY, task.reward_coins, "right");
      const complete = task.progress >= task.target;
      const barW = complete ? 66 : right - left;
      rect(ctx, left, actionY + 7, barW, 3, "#534567");
      rect(ctx, left, actionY + 7, Math.round(barW * task.progress / task.target), 3, C.mint);
      if (task.claimed) {
        drawText(ctx, t("daily.claimed"), right, actionY + 4, TYPECOL.mint, TYPE.M, "right", 64);
      } else if (complete) {
        const id = dailyClaimButtonId(task);
        const claiming = dailyClaiming === id;
        btn(id, right - 65, actionY, 65, 16, claiming ? "#534567" : C.mint,
          claiming ? "…" : t("daily.claim"), claiming ? TYPECOL.primary : TYPECOL.ink);
      }
      y = bottom;
    });
  }
  function loadLeaderboard() {
    if (boardMap && !mapOpen(boardMap - 1)) boardMap = boardPage = 0;
    var owner = profileOwner(), request = ++boardRequest;
    boardOwner = owner;
    boardData = null;
    boardLoading = true;
    if (!initialProfileReady) return;
    PROFILE.leaderboard(boardMap ? MAPS[boardMap - 1].id : "all").then(function (res: any) {
      if (request !== boardRequest) return;
      boardLoading = false;
      if (phase !== "leaderboard" || owner !== profileOwner()) return;
      if (res.ok && res.data) boardData = res.data.leaderboard;
      else if (boardMap && res.data?.error === "LEADERBOARD_MAP_LOCKED") {
        boardMap = boardPage = 0;
        loadLeaderboard();
      }
    });
  }
  function boardTap(id: string) {
    if (id === "board:back") {
      goMenu();
      if (stagingPlayArt) showProf = true;
    }
    else if (id === "board:reload") loadLeaderboard();
    else if (id === "board:map-prev" || id === "board:map-next") {
      var step = id === "board:map-next" ? 1 : -1;
      do { boardMap = mod(boardMap + step, MAPS.length + 1); }
      while (boardMap && !mapOpen(boardMap - 1));
      boardPage = 0;
      loadLeaderboard();
    } else if (id === "board:prev" || id === "board:next") {
      boardPage = Math.max(0, boardPage + (id === "board:next" ? 1 : -1));
    }
  }
  function drawLeaderboardRow(row: any, x: number, y: number) {
    box(ctx, x, y, 152, 16, row.me ? "#243b4b" : C.navy, row.me ? C.mint : "#5a4a72");
    drawText(ctx, String(row.place), x + 38, y + 4, TYPECOL.accent, TYPE.M, "right");
    drawText(ctx, glyphsOf(row.name, 10), x + 45, y + 4, TYPECOL.primary, TYPE.M, "left");
    drawText(ctx, t('unit.meters', { n: row.height }), x + 147, y + 4, TYPECOL.primary, TYPE.M, "right");
  }
  function drawLeaderboard() {
    drawMenuBackdrop(menuMap());
    dimView(ctx, "rgba(18,14,44,0.32)");
    var x = colX(), y = header(t('leaderboard.title'), TYPE.L).bottom + 4;
    var backY = Math.min(viewY1() - 24, LH - 34 - Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1)));
    btn("board:back", x + 26, backY, 100, 22, C.navy, t('common.back'));
    btn("board:map-prev", x, y, 20, 20, C.navy, "<");
    btn("board:map-next", x + 132, y, 20, 20, C.navy, ">");
    box(ctx, x + 24, y, 104, 20, C.navy, C.cream);
    drawText(ctx, boardMap ? MAPS[boardMap - 1].name : t('leaderboard.overall'), LW / 2, y + 7, TYPECOL.accent, TYPE.M, "center");
    y += 24;
    var board = boardOwner === profileOwner() ? boardData : null;
    if (!board) {
      drawText(ctx, t(boardLoading ? 'leaderboard.loading' : 'leaderboard.unavailable'), LW / 2, y + 8, TYPECOL.muted, TYPE.M, "center");
      if (!boardLoading) btn("board:reload", x + 26, y + 24, 100, 19, C.navy, t('common.retry'));
      return;
    }
    if (!board.entries.length) {
      drawText(ctx, t('leaderboard.empty'), LW / 2, y + 8, TYPECOL.muted, TYPE.M, "center");
      return;
    }
    var listEnd = backY - (board.self ? 42 : 22);
    var pageSize = Math.max(1, Math.floor((listEnd - y) / 18));
    var pages = Math.max(1, Math.ceil(board.entries.length / pageSize));
    boardPage = Math.min(boardPage, pages - 1);
    var selfVisible = false;
    for (var i = boardPage * pageSize; i < Math.min(board.entries.length, (boardPage + 1) * pageSize); i++, y += 18) {
      var row = board.entries[i];
      drawLeaderboardRow(row, x, y);
      if (row.me) selfVisible = true;
    }
    if (pages > 1) {
      if (boardPage > 0) btn("board:prev", x + 24, listEnd, 22, 15, C.navy, "<");
      if (boardPage + 1 < pages) btn("board:next", x + 106, listEnd, 22, 15, C.navy, ">");
      drawText(ctx, (boardPage + 1) + "/" + pages, LW / 2, listEnd + 4, TYPECOL.primary, TYPE.M, "center");
    }
    if (board.self && !selfVisible) drawLeaderboardRow(board.self, x, backY - 20);
  }
  function openShop(fromLeague = false) {
    showSet = showProf = false;
    shopFromLeague = fromLeague;
    phase = "items";
  }
  function openLeague() {
    if (!canOpenLeagues()) { say(leagueRequirement()); return; }
    showProf = showSet = false;
    phase = "league";
    NET.err = "";
    leagueScroll = 0;
    loadLeague();
  }
  type DuelAvatar = { id: string; goal: number; earned: boolean };
  type DuelHistoryPage = {
    history?: { id?: string; outcome: "win" | "loss" | "draw"; opponent: string; finishedAt: number;
      height?: number | null; opponentHeight?: number | null; replayPid?: number | null }[];
    historyCursor?: string | null;
  };
  type DuelProgress = DuelHistoryPage & {
    wins: number;
    resetsAt: number;
    totals?: { duels: number; wins: number };
    milestones: { goal: number; icon?: string; reached: boolean; reward: { coins: number; fragments: number } | null }[];
    avatarRewards?: DuelAvatar[];
  };
  let duelData: DuelProgress | null = null;
  let duelLoading = false;
  let duelRefreshPending = false;
  let duelHistoryRequest: { owner: string; before: string } | null = null;
  let duelHistoryError = false;
  let duelOwner = "";
  let duelError = "";
  let duelReplayError = "";
  let duelReplayWidth = 0;
  let duelReplay: ReturnType<typeof createDuelReplay> | null = null;
  function duelSearchActive() {
    return NET.duelSearching || (NET.room?.duel && !NET.startInfo);
  }
  function openDuels() {
    if (!canOpenDuels()) { say(duelRequirement()); return false; }
    showProf = showSet = false;
    phase = "duels";
    NET.err = "";
    duelData = null;
    duelHistoryRequest = null;
    duelHistoryError = false;
    duelError = "";
    duelReplayError = "";
    loadDuels();
    return true;
  }
  async function openDuelReplay(matchId: string) {
    const owner = profileOwner();
    const entry = duelOwner === owner && duelData?.history?.find(item => item.id === matchId);
    if (!entry || entry.replayPid == null || phase !== "duels" || duelSearchActive()) return false;
    duelReplayError = "";
    try {
      const response = await PROFILE.duelReplay(matchId);
      if (owner !== profileOwner() || phase !== "duels" || duelSearchActive() || sessionNote) return false;
      const data: DuelReplayData | undefined = response.ok ? response.data?.replay : undefined;
      if (!data || data.version !== 1 || data.players.length !== 2 || !Number.isFinite(data.duration)) {
        duelReplayError = t("duel.replay_unavailable");
        return false;
      }
      if (stagingPlayArt) {
        const art = Promise.allSettled(stageRunArt(data.map, data.players.map(player => player.kind), visualStartup, "high"));
        let timer = 0;
        const deadline = new Promise<void>(resolve => { timer = window.setTimeout(resolve, runArtWaitMs); });
        await Promise.race([art, deadline]);
        window.clearTimeout(timer);
        if (owner !== profileOwner() || phase !== "duels" || duelSearchActive() || sessionNote) return false;
      }
      NET.leave();
      duelReplayWidth = data.lw;
      phase = "duel-replay";
      fieldLocked = false;
      paused = false;
      resize();
      duelReplay = createDuelReplay(data, entry.replayPid, NET.replayPose);
      world = duelReplay.world();
      VIEW_SHIFT = 0;
      fieldLocked = true;
      resize();
      return true;
    } catch {
      if (owner === profileOwner()) {
        if (phase === "duel-replay") closeDuelReplay();
        if (phase === "duels") duelReplayError = t("duel.replay_unavailable");
      }
      return false;
    }
  }
  function closeDuelReplay() {
    duelReplay = null;
    duelReplayWidth = 0;
    phase = "duels";
    world = null;
    fieldLocked = false;
    resize();
  }
  async function loadOlderDuels(before: string, retry = false) {
    const owner = profileOwner();
    if (phase !== "duels" || duelOwner !== owner || !before || duelData?.historyCursor !== before ||
      duelLoading || duelHistoryRequest || (duelHistoryError && !retry)) return;
    const request = { owner, before };
    duelHistoryRequest = request;
    duelHistoryError = false;
    try {
      const result = await PROFILE.duelHistory(before);
      const current = duelData;
      if (duelHistoryRequest !== request || owner !== profileOwner() || current?.historyCursor !== before) return;
      const page: DuelHistoryPage | undefined = result.ok ? result.data : undefined;
      if (!Array.isArray(page?.history) || page.historyCursor === before) { duelHistoryError = true; return; }
      duelData = {
        ...current,
        history: [...(current.history ?? []), ...page.history],
        historyCursor: page.historyCursor,
      };
    } catch {
      if (duelHistoryRequest === request && owner === profileOwner()) duelHistoryError = true;
    } finally {
      if (duelHistoryRequest === request) duelHistoryRequest = null;
    }
  }
  async function loadDuels() {
    if (!initialProfileReady || duelLoading) return;
    const owner = profileOwner();
    if (duelOwner !== owner) {
      duelData = null;
      duelHistoryRequest = null;
      duelHistoryError = false;
      duelError = "";
    }
    duelOwner = owner;
    duelLoading = true;
    try {
      const result = await PROFILE.duels();
      if (owner !== profileOwner()) return;
      const data: DuelProgress | null = result.ok ? result.data?.duels : null;
      if (data) {
        const previous = duelData?.history ?? [];
        const last = data.history?.at(-1)?.id;
        const overlap = last ? previous.findIndex(item => item.id === last) : -1;
        duelData = data.history && overlap >= 0 && overlap < previous.length - 1
          ? { ...data, history: [...data.history, ...previous.slice(overlap + 1)], historyCursor: duelData?.historyCursor }
          : data;
      }
      duelError = data ? "" : t('duel.progress_unavailable');
    } catch {
      if (owner === profileOwner()) duelError = t('duel.progress_unavailable');
    } finally {
      duelLoading = false;
      if (duelRefreshPending) { duelRefreshPending = false; loadDuels(); }
    }
  }
  function currentLeagueTheme() {
    return leagueOwner === profileOwner() && leagueData ? leagueThemes[leagueData.tier] : null;
  }
  function leagueMatchInProgress() {
    return (leagueOwner === profileOwner() && leagueData?.activeMatch === true) || NET.err === t("league.active");
  }
  function leagueCover(tier: string) {
    return Object.hasOwn(leagueThemes, tier) ? stageArtUrl("menu/art/leagues/" + tier + ".webp") : "";
  }
  function leagueArt(): HTMLImageElement | undefined {
    return currentLeagueTheme() ? UI_IMGS["menu_league_" + leagueData.tier] : undefined;
  }
  function loadLeague() {
    if (!initialProfileReady || leagueLoading) return;
    var owner = profileOwner();
    if (owner !== leagueOwner) { leagueData = null; leagueRows = []; leagueOwner = owner; }
    leagueLoading = true;
    leagueError = "";
    leagueRefreshAt = Date.now() + (leagueData?.cycleUpdating || leagueMatchInProgress() ? 3000 : 10000);
    PROFILE.ranked().then(function (res: any) {
      leagueLoading = false;
      var refresh = leagueRefreshPending;
      leagueRefreshPending = false;
      if (owner !== profileOwner()) return;
      if (res.ok && res.data && res.data.ranked) {
        leagueData = res.data.ranked;
        if (currentLeagueTheme()) loadLeagueArt(leagueData.tier);
        if (!leagueCycleUpdating(leagueData, Date.now()) && NET.err === t('league.rollover')) NET.err = "";
        if (leagueData.activeMatch === false && NET.err === t("league.active")) NET.err = "";
        if (phase === "league" && leagueMatchInProgress()) {
          bonusPicker = null;
          leagueRefreshAt = Date.now() + 3000;
        }
        const entries: any[] = leagueData.entries;
        const bottom: any[] = leagueData.bottom ?? leagueData.demotions ?? [];
        const own = entries.find(entry => entry.me);
        const byPlace = new Map<number, any>();
        for (const entry of [...entries.slice(0, 5), ...bottom.slice(-5)]) byPlace.set(entry.place, entry);
        if (own) byPlace.set(own.place, own);
        leagueRows = Array.from(byPlace.values()).sort((a, b) => a.place - b.place);
        leagueThresholds = leagueData.minimums;
        leagueRulesData = leagueData.rules ?? leagueRulesData;
      }
      else if (res.data?.error === "RANKED_ACTIVE") {
        NET.err = t("league.active");
        if (phase === "league") bonusPicker = null;
        leagueRefreshAt = Date.now() + 3000;
      } else {
        leagueError = res.data?.error === "RANKED_CAMPAIGN" ? leagueRequirement() : t("league.unavailable");
      }
      if (refresh && phase === "league") loadLeague();
    });
  }
  function leagueTap(id: string) {
    if (id === "league:back") goMenu();
    else if (id === "league:cancel") { NET.cancelRanked(); loadLeague(); }
    else if (id === "league:retry") loadLeague();
    else if (id === "league:shop" && leagueData?.tickets === 0 && leagueOwner === profileOwner() &&
        !leagueMatchInProgress() && !leagueError && !leagueCycleUpdating(leagueData, Date.now())) {
      openShop(true);
    }
    else if (id === "league:search" && leagueData && leagueOwner === profileOwner() && leagueData.tickets &&
        !leagueMatchInProgress() && !leagueError && !leagueCycleUpdating(leagueData, Date.now())) {
      chooseRunBonuses(t('league.play'), bonuses => {
        if (!leagueMatchInProgress()) NET.searchRanked(bonuses);
      });
    }
  }
  function leagueCycleUpdating(data: any, now: number) { return data.cycleUpdating || now >= data.cycleEndsAt; }
  function leagueTime(ms: number, now: number) {
    var minutes = Math.max(0, Math.ceil((ms - now) / 60000));
    var days = Math.floor(minutes / 1440);
    var hours = Math.floor(minutes / 60) % 24;
    var parts = [];
    if (days) parts.push(t('league.time_days', { n: days }));
    if (hours) parts.push(t('league.time_hours', { n: hours }));
    if (!days) parts.push(t('league.time_minutes', { n: minutes % 60 }));
    return parts.join(" ");
  }
  function leagueUpArrow(x: number, y: number, color: string) {
    rect(ctx, x + 2, y, 1, 1, color);
    rect(ctx, x + 1, y + 1, 3, 1, color);
    rect(ctx, x, y + 2, 5, 1, color);
    rect(ctx, x + 2, y + 3, 1, 3, color);
  }
  function drawLeagueRow(entry: any, x: number, y: number, h: number, accent: string) {
    var up = entry.movement > 0, green = "#abff95";
    var rim = up ? green : entry.movement < 0 ? TYPECOL.danger : entry.me ? C.gold : "#5a4a72";
    var fill = up ? "#185b35" : entry.movement < 0 ? "#4d2535" : entry.me ? "#243b4b" : C.navy;
    box(ctx, x, y, 152, h, fill, rim);
    var ty = y + Math.floor((h - typeH("M")) / 2);
    if (up) leagueUpArrow(x + 4, y + Math.floor((h - 6) / 2), green);
    if (entry.me) drawText(ctx, "▶", x + 28, ty, C.gold, TYPE.M, "left");
    drawText(ctx, entry.place, x + 27, ty, up ? green : accent, TYPE.M, "right");
    drawText(ctx, glyphsOf(entry.name, 12), x + 34, ty, TYPECOL.primary, TYPE.M, "left");
    drawText(ctx, entry.rating, x + 146, ty, up ? green : TYPECOL.primary, TYPE.M, "right");
  }
  function drawLeague() {
    if (stagingPlayArt && wrap?.inert) return;
    var theme = currentLeagueTheme();
    var art = leagueArt();
    if (art) {
      var scale = Math.max(canvas.width / art.naturalWidth, canvas.height / art.naturalHeight);
      var w = Math.ceil(art.naturalWidth * scale), h = Math.ceil(art.naturalHeight * scale);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(art, Math.floor((canvas.width - w) / 2), Math.floor((canvas.height - h) / 2), w, h);
      ctx.restore();
    } else if (theme) dimView(ctx, theme.base);
    else drawMenuBackdrop(menuMap());
    dimView(ctx, theme ? "rgba(17,14,25,0.24)" : "rgba(18,14,44,0.32)");
    leagueScrollMax = 0;
    var x = colX();
    var data = leagueOwner === profileOwner() ? leagueData : null;
    if (data) {
      var tickets = data.tickets + "/" + data.ticketLimit;
      var right = x + 152, top = menuTop();
      var ticket = UI_IMGS.menu_icon_ticket;
      if (ticket) drawUiPx(ctx, "menu_icon_ticket", right - textWidth(tickets, TYPE.M) - ticket.naturalWidth - 3, top);
      drawTextO(ctx, tickets, right, top + 4, TYPECOL.accent, "right", "#1a1030");
    }
    var y = header(t('menu.leagues'), TYPE.L, data ? 15 : 0).bottom + 4;
    var backY = Math.min(viewY1() - 24, LH - 34 - Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1)));
    if (!NET.rankedSearching) btn("league:back", x, backY, 152, 22, C.navy, t('common.back'));
    if (leagueMatchInProgress()) {
      if (Date.now() >= leagueRefreshAt) loadLeague();
      const lines = typeLines(t("league.active_notice"), "M", 148);
      lines.forEach((line, i) => drawText(ctx, line, LW / 2, backY - 5 - (lines.length - i) * 11,
        TYPECOL.primary, TYPE.M, "center"));
      return;
    }
    if (!data) {
      drawText(ctx, leagueLoading ? t('league.loading') : (leagueError || t('league.unavailable')),
        LW / 2, y + 8, TYPECOL.muted, TYPE.M, "center");
      if (!leagueLoading) btn("league:retry", x + 26, y + 24, 100, 19, C.navy, t('common.retry'));
      return;
    }
    var now = Date.now();
    var cycleUpdating = leagueCycleUpdating(data, now);
    if (!NET.rankedSearching && now >= leagueRefreshAt) loadLeague();
    var accent = theme ? theme.accent : TYPECOL.accent;
    box(ctx, x, y, 152, 32, C.navy, accent);
    drawText(ctx, t('league.' + data.tier) + "-" + data.group, x + 5, y + 4, accent, TYPE.M, "left");
    drawText(ctx, String(data.rating), x + 146, y + 4, accent, TYPE.M, "right");
    drawTiny(ctx, t('league.ticket_refill'), x + 5, y + 15, TYPECOL.primary, "left");
    drawText(ctx, leagueTime(data.ticketsResetAt, now), x + 146, y + 14, accent, TYPE.M, "right");
    drawTiny(ctx, t('league.standings_update'), x + 5, y + 23, TYPECOL.primary, "left");
    drawText(ctx, leagueTime(data.cycleEndsAt, now), x + 146, y + 22, accent, TYPE.M, "right");
    y += 36;
    if (NET.rankedSearching) {
      box(ctx, x, y, 152, 28, C.navy, C.gold);
      var elapsed = NET.rankedTime();
      drawText(ctx, t('league.searching', { n: elapsed }), x + 7, y + 10, TYPECOL.primary, TYPE.M, "left");
      drawText(ctx, NET.rankedSeats + "/4", x + 145, y + 10, accent, TYPE.M, "right");
      btn("league:cancel", x + 20, y + 34, 112, 22, C.navy, t('league.cancel'));
      return;
    }
    if (data.tickets && !leagueError && !cycleUpdating) {
      btn("league:search", x, y, 152, 25, C.mint, t('league.play'), INK);
    } else if (!leagueError && !cycleUpdating) {
      drawTiny(ctx, t("league.no_tickets"), LW / 2, y + 1, TYPECOL.primary, "center", 146);
      y += 10;
      btn("league:shop", x, y, 152, 25, C.gold, t("league.buy_in_shop"), TYPECOL.ink, TYPE.M, C.gold);
    } else {
      box(ctx, x, y, 152, 25, C.navy, C.cream);
      drawText(ctx, cycleUpdating ? t('league.rollover') : (leagueError || t('league.no_tickets')), LW / 2, y + 9, TYPECOL.muted, TYPE.M, "center");
    }
    y += 29;
    if (NET.err && !(cycleUpdating && NET.err === t('league.rollover'))) {
      drawTiny(ctx, NET.err.slice(0, 34), x + 5, y, TYPECOL.danger, "left");
      y += 9;
    }
    var rows = leagueRows;
    var rowStep = clamp(Math.floor((backY - 5 - y) / Math.max(1, rows.length)), 12, 16);
    var rowsH = rows.length * rowStep;
    leagueListTop = y;
    leagueListBottom = Math.max(y, Math.min(y + rowsH, backY - 5));
    leagueScrollMax = Math.max(0, rowsH - (leagueListBottom - y));
    leagueScroll = clamp(leagueScroll, 0, leagueScrollMax);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, 153, leagueListBottom - y); ctx.clip();
    var rowY = y - Math.round(leagueScroll);
    for (var i = 0; i < rows.length; i++) {
      if (rowY + rowStep > y && rowY < leagueListBottom) drawLeagueRow(rows[i], x, rowY, rowStep - 2, accent);
      rowY += rowStep;
    }
    ctx.restore();
    if (leagueScrollMax && leagueListBottom > y) {
      var visible = leagueListBottom - y;
      var thumb = Math.max(5, Math.floor(visible * visible / rowsH));
      rect(ctx, x + 151, y + Math.round((visible - thumb) * leagueScroll / leagueScrollMax), 1, thumb, accent);
    }
  }
  function socialView() { return socialOwner === profileOwner() ? socialModel : null; }
  function syncInvites(owner: string, invites: any[]) {
    if (inviteOwner !== owner) {
      inviteOwner = owner;
      inviteNotice = null;
      closedInvites.clear();
    }
    closedInvites.forEach(function (id) {
      if (!invites.some(function (invite: any) { return invite.id === id; })) closedInvites.delete(id);
    });
    var next = invites.find(function (invite: any) { return !closedInvites.has(invite.id); });
    if (next && inviteNotice && next.id === inviteNotice.id) return;
    inviteNotice = next ? { id: next.id, name: next.name, playUntil: Date.now() + 15000 } : null;
  }
  function refreshFriends(force?: boolean, inboxOnly?: boolean) {
    if (socialLoading) { if (force) socialReload = true; return; }
    if (!PROFILE.live) return;
    var owner = profileOwner();
    socialLoading = true;
    PROFILE.social(inboxOnly ? "invites" : undefined).then(function (res: any) {
      if (owner !== profileOwner()) return;
      if (inboxOnly) {
        if (res.ok && res.data && Array.isArray(res.data.invites)) syncInvites(owner, res.data.invites);
        return;
      }
      socialMissing = res.status === 404;
      if (!res.ok || !res.data || !res.data.social) return;
      var data = res.data.social;
      syncInvites(owner, data.invites);
      data.requests = data.incoming.map(function (p: any) { return { ...p, kind: "incoming" }; })
        .concat(data.outgoing.map(function (p: any) { return { ...p, kind: "outgoing" }; }));
      socialModel = data;
      socialOwner = owner;
    }).finally(function () {
      socialLoading = false;
      if (socialReload) { socialReload = false; refreshFriends(); }
    });
  }
  function openFriends() {
    socialReturn = phase === "net" && NET.room ? "net" : "menu";
    showProf = showSet = false;
    phase = "friends";
    socialPane = "friends";
    socialPage = 0;
    refreshFriends();
  }
  function showInvitedRoom() { showProf = showSet = false; phase = "net"; NET.sub = "room"; resize(); }
  function socialFailure(code: string) {
    switch (code) {
      case "SOCIAL_LIMIT": return t('social.limit');
      case "SOCIAL_REQUEST_LIMIT": return t('social.request_limit');
      case "SOCIAL_INVALID_CODE": return t('social.invalid_code');
      case "SOCIAL_NOT_FOUND": return t('social.not_found');
      case "SOCIAL_SELF": return t('social.self');
      case "SOCIAL_INVITE_EXPIRED": return t('social.expired');
      case "SOCIAL_NOT_FRIEND": return t('social.not_friend');
      case "SOCIAL_OFFLINE": return t('social.friend_offline');
      default: return t('social.unavailable');
    }
  }
  function sendSocial(action: string, body: any): Promise<any> {
    return PROFILE.social(action, body).then(function (res: any) {
      if (res.ok && res.data && res.data.ok) return res.data;
      say(socialFailure(res.data && res.data.error));
      return null;
    });
  }
  function runSocial(action: string, body: any, success?: string) {
    socialBusy = true;
    sendSocial(action, body).then(function (data: any) {
      if (data && success) say(t(data.accepted ? 'social.accepted' : success));
      refreshFriends(true);
    }).finally(function () { socialBusy = false; });
  }
  function inviteFriend(peer: string) {
    var data = socialView();
    if (!data || !data.friends.some(function (p: any) { return p.id === peer && p.online; })) return;
    socialBusy = true;
    function sendToRoom(room: any) {
      if (!room || !room.instance || room.phase !== "lobby" || room.players.filter((player: any) => player.bot || player.on).length >= 4) {
        socialBusy = false;
        say(t('social.room_unavailable'));
        return;
      }
      socialReturn = "net";
      sendSocial("invite", { peer: peer, roomCode: room.code, roomInstance: room.instance }).then(function (data: any) {
        if (data && phase === "friends") { showInvitedRoom(); say(t('social.invited')); }
        else if (!data) refreshFriends(true);
      }).finally(function () { socialBusy = false; });
    }
    if (NET.room) sendToRoom(NET.room);
    else NET.create(sendToRoom);
  }
  function dismissGameInvite(invite: string) {
    closedInvites.add(invite);
    if (inviteNotice && inviteNotice.id === invite) inviteNotice = null;
    PROFILE.social("invite/dismiss", { invite: invite }).then(function () { refreshFriends(true); });
  }
  function acceptGameInvite(invite: string) {
    var from = phase, owner = profileOwner();
    socialBusy = true;
    sendSocial("invite/open", { invite: invite }).then(function (data: any) {
      if (!data || phase !== from || owner !== profileOwner()) { socialBusy = false; refreshFriends(); return; }
      function joined(room: any, error?: string) {
        socialBusy = false;
        if (phase !== from || owner !== profileOwner()) return;
        if (!room || room.phase === "play") {
          if (error === "NOT_FOUND") dismissGameInvite(invite);
          say(error || room?.phase === "play" ? roomErrorText(error || "IN_GAME") : t('social.room_unavailable'));
          return;
        }
        showInvitedRoom();
        dismissGameInvite(invite);
      }
      if (NET.room && NET.room.instance === data.roomInstance) joined(NET.room);
      else NET.join(data.roomCode, data.roomInstance, joined);
    });
  }
  function friendTap(id: string) {
    var parts = id.split(":"), action = parts[1], peer = parts[2], data = socialView();
    if (action === "back") { if (!socialBusy) { if (socialReturn === "net" && NET.room) showInvitedRoom(); else goMenu(); } return; }
    if (action === "retry") { refreshFriends(true); return; }
    if (action === "friends" || action === "requests") { socialPane = action; socialPage = 0; refreshFriends(); return; }
    if (action === "prev" || action === "next") { socialPage = Math.max(0, socialPage + (action === "next" ? 1 : -1)); return; }
    if (!data || socialBusy) return;
    if (action === "add") {
      var code = window.prompt && window.prompt(t('social.code_prompt'), "");
      if (code && code.trim()) {
        socialPane = "requests"; socialPage = 0;
        runSocial("request", { code: code }, 'social.requested');
      }
    } else if (action === "referral" && data.referral) {
      openGameDialog(createReferralDialog(data.referral));
    } else if (action === "copy") {
      var showCode = function () { if (window.prompt) window.prompt(t('social.your_code'), data.code); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(data.code).then(function () { say(t('social.copied')); }, showCode);
      } else showCode();
    } else if (action === "invite") inviteFriend(peer);
    else if (action === "accept") runSocial("accept", { peer: peer }, 'social.accepted');
    else if (action === "remove") {
      if (data.friends.some(function (p: any) { return p.id === peer; }) && !window.confirm(t('social.remove_confirm'))) return;
      runSocial("remove", { peer: peer });
    }
  }
  function drawFriends() {
    drawMenuBackdrop(menuMap());
    dimView(ctx, "rgba(18,14,44,0.32)");
    var x = colX(), head = header(t('menu.friends'), TYPE.L), y = head.bottom + 4;
    const invite = visibleInviteNotice();
    if (invite) {
      drawInviteNotice(invite, y);
      y += inviteNoticeHeight + 4;
    }
    var backY = Math.min(viewY1() - 24, LH - 34 - Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1)));
    var data = socialView(), busy = socialBusy || socialLoading;
    btn("friend:back", x + 26, backY, 100, 22, C.navy, t('common.back'));
    if (!data) {
      drawText(ctx, t(busy ? 'social.loading' : 'social.unavailable'), LW / 2, y + 16, TYPECOL.primary, TYPE.M, "center");
      if (!busy) btn("friend:retry", x + 26, y + 34, 100, 22, C.navy, t('common.retry'));
      drawFlash();
      return;
    }
    box(ctx, x, y, 152, 27, C.navy, C.cream);
    drawTiny(ctx, t('social.your_code'), x + 6, y + 4, TYPECOL.muted, "left");
    drawText(ctx, data.code, x + 6, y + 13, TYPECOL.accent, TYPE.M, "left");
    btn("friend:copy", x + 76, y + 5, 70, 17, C.navy, t('social.copy'));
    btn("friend:add", x, y + 31, 152, 19, C.mint, t('social.add'), INK);
    y += 54;
    if (data.referral) {
      btn("friend:referral", x, y, 152, 19, C.navy, t('social.referral'));
      y += 23;
    }
    var friends = socialPane === "friends", requests = data.incoming.length;
    btn("friend:friends", x, y, 74, 19, friends ? "#2a2050" : C.navy, data.friends.length + "/" + data.limit, friends ? TYPECOL.accent : TYPECOL.primary);
    var requestLabel = t('social.requests') + (requests ? " " + requests : "");
    btn("friend:requests", x + 78, y, 74, 19, friends ? C.navy : "#2a2050", requestLabel, requests || !friends ? TYPECOL.accent : TYPECOL.primary);
    y += 23;
    var rows = friends ? data.friends : data.requests;
    var pageSize = Math.max(1, Math.floor((backY - y - 21) / 27));
    var pages = Math.max(1, Math.ceil(rows.length / pageSize));
    socialPage = Math.min(socialPage, pages - 1);
    if (!rows.length) drawText(ctx, t(friends ? 'social.no_friends' : 'social.no_requests'), LW / 2, y + 10, TYPECOL.muted, TYPE.M, "center");
    for (var i = socialPage * pageSize; i < Math.min(rows.length, (socialPage + 1) * pageSize); i++, y += 27) {
      var row = rows[i], kind = row.kind || "friend";
      box(ctx, x, y, 152, 24, C.navy, "#5a4a72");
      drawText(ctx, glyphsOf(row.name, 13), x + 5, y + 5, TYPECOL.primary, TYPE.M, "left");
      var status = kind === "friend" ? (row.online ? "online" : "offline") : "row_" + kind;
      drawTiny(ctx, t('social.' + status), x + 5, y + 15, row.online ? TYPECOL.mint : TYPECOL.muted, "left");
      var action = kind === "incoming" ? "accept" : "invite";
      if (kind === "incoming" || row.online) btn("friend:" + action + ":" + row.id, x + 88, y + 4, 43, 16, C.mint,
        t('social.' + action), INK, undefined, undefined, t('social.' + action) + " " + row.name);
      btn("friend:remove:" + row.id, x + 134, y + 4, 14, 16, C.navy, "X", undefined, undefined, undefined,
        t('social.remove_confirm') + " " + row.name);
    }
    if (pages > 1) {
      var navY = backY - 20;
      if (socialPage > 0) btn("friend:prev", x + 24, navY, 22, 15, C.navy, "<");
      if (socialPage + 1 < pages) btn("friend:next", x + 106, navY, 22, 15, C.navy, ">");
      drawText(ctx, (socialPage + 1) + "/" + pages, LW / 2, navY + 4, TYPECOL.primary, TYPE.M, "center");
    }
    drawFlash();
  }
  function visibleInviteNotice() {
    if (stagingPlayArt || inviteOwner !== profileOwner() || showSet || showProf || tutorial || sessionNote || bonusPicker || phoneLand || NET.rankedSearching) return null;
    return inviteNotice;
  }
  function drawInviteNotice(invite: NonNullable<typeof inviteNotice>, y: number, playing = false, height = inviteNoticeHeight) {
    var x = colX();
    var width = playing ? 118 : 152;
    x += Math.round((152 - width) / 2);
    const compact = height < inviteNoticeHeight;
    box(ctx, x, y, width, height, C.navy, C.gold);
    drawText(ctx, glyphsOf(invite.name, 13), x + 5, y + (compact ? 7 : 4), TYPECOL.primary, TYPE.M, "left");
    if (!compact) drawTiny(ctx, t('social.row_invite'), x + 5, y + 15, TYPECOL.accent, "left");
    markBox("invite:notice", x, y, width, height);
    if (playing) return;
    addHit("invite:notice", x, y, width, height);
    const actionY = y + Math.floor((height - 17) / 2);
    btn("invite:join", x + 88, actionY, 43, 17, socialBusy ? C.navy : C.mint, t('social.join'), socialBusy ? TYPECOL.muted : INK,
      undefined, undefined, t('social.join') + " " + invite.name);
    btn("invite:close", x + 134, actionY, 14, 17, C.navy, "X", undefined, undefined, undefined,
      t('common.close') + " " + t('social.row_invite'));
  }
  function uiImgReady(key: string) {
    var im = UI_IMGS[key];
    return !!(im && im.complete && im.naturalWidth);
  }
  function drawTabIcon(g: Ctx, key: string, x: number, y: number, dim?: boolean) {
    if (dim) g.globalAlpha = 0.45;
    drawUiPx(g, uiImgReady("menu_icon_tab_" + key) ? "menu_icon_tab_" + key : "bar_" + key, x, y, 1);
    if (dim) g.globalAlpha = 1;
  }
  /* 5×7 padlock, meant for the top-right corner of a 16×16 tab icon — not a replacement for it. */
  function drawTabLock(g: Ctx, x: number, y: number) {
    x = Math.round(x); y = Math.round(y);
    rect(g, x + 1, y, 3, 1, INK);
    rect(g, x, y + 1, 1, 2, INK); rect(g, x + 4, y + 1, 1, 2, INK);
    rect(g, x, y + 3, 5, 4, INK);
    rect(g, x + 1, y + 4, 3, 2, C.cream);
    rect(g, x + 2, y + 4, 1, 2, INK);
  }
  function drawGridCell(id: string, x: number, y: number, w: number, h: number, icon: string, label: string, dim?: boolean) {
    addHit(id, x, y, w, h, label);
    markBox(id, x, y, w, h);
    var cellKey = dim ? "menu_cell_dim" : "menu_cell_idle";
    if (!drawNineSlice(ctx, cellKey, x, y, w, h, UI_SLICE.cell)) {
      box(ctx, x, y, w, h, dim ? "#12101c" : C.navy, dim ? "#5a4a72" : C.cream);
    }
    var pad = 4, gap = 4, iconS = 16;
    var ix = x + pad, iy = y + Math.floor((h - iconS) / 2);
    var iconKey = "menu_icon_" + icon;
    if (dim) ctx.globalAlpha = 0.45;
    drawUiPx(ctx, uiImgReady(iconKey) ? iconKey : icon, ix, iy, 1);
    if (dim) ctx.globalAlpha = 1;
    var tx = ix + iconS + gap, tw = (x + w - pad) - tx;
    var col = dim ? TYPECOL.muted : TYPECOL.primary;
    var size = 8.5, lineHeight = 10;
    label = menuLabel(label);
    var lines = localizedLines(label, tw, function (line) { return localizedWidth(line, size); }, false);
    if (lines.length > 2) lines = [label];
    var ly = y + (h - size * 0.86 - lineHeight * (lines.length - 1)) / 2;
    for (var i = 0; i < lines.length; i++) drawLocalized(ctx, lines[i], tx, ly + i * lineHeight, col, size, "left", tw);
  }
  /* Visible height of the menu/shop hero at scale `sc` (1 art px = 0.5 game px for 64-px sheets). */
  function heroArtH(id: string, sc: number) {
    var spr = heroSprite(id);
    if (spr && typeof HERO64 !== "undefined" && HERO64[id]) return (spr.naturalHeight || spr.height) * 0.5 * sc;
    return SPR_CH * sc;
  }
  function heroCellH() {
    var sprH = 0;
    try {
      var spr = heroSprite((CHARS[save.char] || CHARS[0]).id);
      if (spr) sprH = spr.naturalHeight || spr.height || 0;
    } catch (_e) {}
    if (typeof ART64 !== "undefined" && ART64.cell && ART64.cell.h) return Math.max(ART64.cell.h, sprH);
    return sprH || 68;
  }
  /* Canvas scale in device px per game px (drawJumper's fine path uses getTransform().a). */
  function menuScaleA() {
    var mt: any = ctx.getTransform ? ctx.getTransform() : null;
    if (mt && mt.a > 0) return mt.a;
    return pScale || ((cssScale || 1) * Math.max(1, (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1));
  }
  /* Pick the largest whole device-px-per-art-px size that still leaves a visible jump (minHop)
     inside budget. Prefer a readable hero (do not spend the whole budget on hop and leave a speck)
     and cap hop at 26, the start-screen amplitude. Same k rounding as drawJumper(..., fine). */
  function heroFitHop(budget: number) {
    var a = menuScaleA(), fh = heroCellH();
    var kCap = Math.max(1, Math.round(a * 0.5 * 2));
    function hh(k: number) { return fh * k / a; }
    var minHop = 16, targetHop = 26;
    var k = kCap;
    while (k > 1 && hh(k) + minHop > budget) k--;
    /* Prefer a readable hero: k=2 with a 12 px hop beats a 10 px speck with a 26 px hop. */
    if (k === 1 && kCap >= 2 && hh(2) + 10 <= budget) k = 2;
    var hop = Math.min(targetHop, Math.max(0, budget - hh(k)));
    if (hop < 8) hop = Math.max(8, budget - hh(k));
    return { sc: (2 * k) / a, k: k, h: hh(k), hop: hop };
  }
  function heroFit(budget: number, roomHop: number) {
    var r = heroFitHop(Math.max(0, budget));
    if (roomHop > r.hop && r.k > 1) {
      var r2 = heroFitHop(budget); /* already prefers minHop=16 */
      return r2;
    }
    return r;
  }
  var lastHop: any = { where: "", hop: 0, room: 0, sc: 2, k: 1, h: 0, platY: 0, budget: 0 };
  /* In-game 64 px grass platform (drawPlat64), tinted for the current world.
     Visual height below the landing row is ~8 game px (aqua 8.5). */
  function menuPlatBelow(map?: string) {
    var id = mapInfo(map || (save && save.bg) || "city").id;
    var key = "normal_" + (typeof ART64 !== "undefined" && ART64.plat && ART64.plat["normal_" + id] ? id : "city");
    var m = (typeof ART64 !== "undefined" && ART64.plat) ? ART64.plat[key] : null;
    return m ? Math.round((m.h - (m.land || 1)) * 0.5) : 8;
  }
  function menuPlatW(sc: number) {
    var cellW = (typeof ART64 !== "undefined" && ART64.cell && ART64.cell.w) ? ART64.cell.w : 72;
    var heroW = cellW * 0.5 * sc;
    return Math.round(Math.min(120, Math.max(24, heroW + 6)));
  }
  function drawMenuPlat(x: number, y: number, w: number, map?: string) {
    var id = mapInfo(map || (save && save.bg) || "city").id;
    var ok = false;
    applyPlatContrast(ctx, function () {
      if (typeof drawPlat64 === "function" && drawPlat64(ctx, { type: "normal", w: w }, x, y, w, id, 0)) ok = true;
      else {
        rect(ctx, x, y, w, 5, C.wood); rect(ctx, x, y + 4, w, 2, C.woodD); rect(ctx, x, y, w, 1, C.edge);
        ok = false;
      }
    }, id);
    return ok;
  }
  function menuFrame() {
    var top = menuTop();
    var bot = Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1));
    /* ИГРАТЬ keeps the prod 34px button and at least 10px of air. Squeeze the logo and the grid, not these gaps. */
    var playGap = 10, playH = 34, pickH = 22, gridH = 26, tabH = 36, gridGap = 4;
    var logoSc = TYPE.XL;
    function stack() {
      var tabY = LH - bot - tabH;
      var gridY = tabY - playGap - (gridH * 2 + gridGap);
      var playY = gridY - playGap - playH;
      var pickY = playY - playGap - pickH;
      var logoY = top + 25;
      var tagY = logoY + 7 * logoSc + 4;
      var tagBot = tagY + 9;
      var platY = pickY - (menuPlatBelow() + 3);
      return { tabY: tabY, gridY: gridY, playY: playY, pickY: pickY, logoY: logoY, tagY: tagY, tagBot: tagBot, platY: platY };
    }
    var L = stack();
    /* Need a real jump (the hero must leave the ground), not just pose frames in place.
       Telegram safe-area + content-safe-area insets on a phone used to leave platY - cellH
       <= tagBot, so demoHop's room was clamped to 0. Squeeze the logo/grid first, then
       shrink the hero to a smaller whole device-px size rather than killing the hop. */
    function gap() { return L.platY - (L.tagBot + 2); }
    function need() { var f = heroFitHop(1000); return f.h + 26; }
    if (gap() < need()) { logoSc = TYPE.L; L = stack(); }
    if (gap() < need()) { gridGap = 2; pickH = 20; L = stack(); }
    var previewTop = L.tagBot + 2;
    var fit = heroFitHop(Math.max(16, gap()));
    var hopRoom = fit.hop;
    return {
      top: top, bot: bot, logoY: L.logoY, logoSc: logoSc, tagY: L.tagY, tagBot: L.tagBot,
      previewTop: previewTop,
      platY: L.platY, heroTop: L.platY - fit.h - hopRoom, heroSc: fit.sc, heroK: fit.k, heroH: fit.h, hopRoom: hopRoom,
      pickY: L.pickY, pickH: pickH, playY: L.playY, playH: playH,
      gridY: L.gridY, gridH: gridH, gridGap: gridGap, tabY: L.tabY, tabH: tabH, playGap: playGap
    };
  }
  function drawMenuBackdrop(map: string, shade?: number) {
    if (!wrap?.hasAttribute("data-menu-backdrop")) {
      drawBg(ctx, MENU_CAM(), ui, map, true, shade);
      return;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function drawMenu() {
    if (wrap?.inert && !sessionNote && !showProf && !showSet && !phoneLand) return;
    drawMenuBackdrop(save.bg, 12);
    dimView(ctx, "rgba(18,14,44,0.06)");
    var x = colX();
    const invite = visibleInviteNotice();
    var L = menuFrame();
    const compactNoticeHeight = 21;
    const inviteTop = L.top + CHIP + 3;
    const roomAboveHero = Math.floor(L.heroTop) - inviteTop - 3;
    const topNoticeHeight = Math.min(inviteNoticeHeight, roomAboveHero);
    const inviteY = invite && topNoticeHeight >= compactNoticeHeight
      ? Math.min(L.tagBot + 2, Math.floor(L.heroTop) - topNoticeHeight - 3) : null;
    var logoKey = (L.logoSc === TYPE.XL && uiImgReady("menu_logo_x2")) ? "menu_logo_x2" : (uiImgReady("menu_logo") ? "menu_logo" : "");
    var logoW = logoKey === "menu_logo_x2" ? 136 : logoKey === "menu_logo" ? 68 : bigWidth(t('menu.title'), L.logoSc);
    var logoH = logoKey === "menu_logo_x2" ? 30 : logoKey === "menu_logo" ? 15 : 7 * L.logoSc;
    var logoX = Math.round((LW - logoW) / 2);
    /* Anchor the logo above the existing tagline so hop room / hero / platform stay as they are. */
    var logoY = logoKey ? L.tagY - 3 - logoH : L.logoY;
    const showLogo = inviteY == null || logoY + logoH <= inviteY || logoY >= inviteY + topNoticeHeight;
    const showTag = inviteY == null || L.tagBot <= inviteY || L.tagY >= inviteY + topNoticeHeight;
    if (showLogo) {
      if (logoKey) drawUiPx(ctx, logoKey, logoX, logoY, 1);
      else drawBig(ctx, t('menu.title'), LW / 2, L.logoY, TITLE.face, L.logoSc, "center", TITLE.outline, TITLE.shadow);
    }
    if (showTag) drawTextO(ctx, t('menu.tagline'), LW / 2, L.tagY, TYPECOL.primary, "center");
    menuLay = {
      chip: { x: 3, y: 1 + L.top, w: CHIP, h: CHIP },
      coins: { x: 0, y: 1 + L.top, w: 0, h: CHIP },
      logo: { x: logoX, y: logoY, w: logoW, h: showLogo ? logoH : 0 },
      tag: { x: Math.round(LW / 2 - textWidth(t('menu.tagline'), TYPE.M) / 2) - 1, y: L.tagY - 1, w: textWidth(t('menu.tagline'), TYPE.M) + 2, h: showTag ? 9 : 0 },
      logoSc: L.logoSc,
      safeTop: L.top,
      safeBottom: L.bot
    };
    var mi = mapIdx(save.bg), M = MAPS[mi], bestM = mapBest(mi);
    var sub = M.goal && bestM < M.goal
      ? t('menu.map_progress', { name: M.name, n: bestM, goal: M.goal })
      : t('menu.map_best', { name: M.name, n: bestM });
    var platY = L.platY;
    var mPlatW = menuPlatW(L.heroSc), mPlatX = Math.round(LW / 2 - mPlatW / 2), mPlatH = menuPlatBelow();
    drawMenuPlat(mPlatX, platY, mPlatW);
    var heroId = (CHARS[save.char] || CHARS[0]).id;
    var mh = demoHop(lookNow(), L.hopRoom), hop = mh.hop, pose = mh.pose;
    var heroY = menuHeroY(heroId, pose, L.heroSc, platY - hop);
    drawJumper(ctx, jumperXForCenter(LW / 2, heroId, pose, L.heroSc), heroY, lookNow(), 1, pose, ui % 170 < 6, true, L.heroSc, true);
    lastHop = { where: "menu", hop: hop, room: L.hopRoom, sc: L.heroSc, k: L.heroK, h: L.heroH, platY: platY, budget: platY - L.previewTop, platW: mPlatW };
    markBox("hero", LW / 2 - 18, platY - hop - L.heroH, 36, L.heroH);
    markBox("plat", mPlatX, platY, mPlatW, mPlatH);
    if (invite && inviteY != null) drawInviteNotice(invite, inviteY, false, topNoticeHeight);
    var pickW = 120;
    var pickX = x + Math.round((152 - pickW) / 2);
    var pickSt = pressId === "hero:menu" ? "pressed" : "idle";
    addHit("hero:menu", pickX, L.pickY, pickW, L.pickH, t('menu.choose_hero'));
    markBox("hero:menu", pickX, L.pickY, pickW, L.pickH);
    if (!drawNineSlice(ctx, "menu_btn_sec_" + pickSt, pickX, L.pickY, pickW, L.pickH, UI_SLICE.btn_sec)) {
      btn("hero:menu", pickX, L.pickY, pickW, L.pickH, "#1a1430", "", TYPECOL.primary, TYPE.M, C.gold);
    }
    /* Glyph is 7 px; floor so leftover pad sits below and the label is not stuck to the bottom edge. */
    drawText(ctx, t('menu.choose_hero'), pickX + pickW / 2, L.pickY + Math.floor((L.pickH - 7) / 2) + (pickSt === "pressed" ? 1 : 0), TYPECOL.primary, TYPE.M, "center", pickW - 6);
    var playSt = pressId === "start" ? "pressed" : "idle";
    addHit("start", x, L.playY, 152, L.playH, t('menu.play_label'));
    markBox("start", x, L.playY, 152, L.playH);
    if (stagingPlayArt) drawStageButtonFrame(ctx, x, L.playY, 152, L.playH, true, playSt === "pressed");
    else if (!drawNineSlice(ctx, "menu_btn_play_" + playSt, x, L.playY, 152, L.playH, UI_SLICE.btn_play)) {
      box(ctx, x, L.playY, 152, L.playH, C.mint, C.cream);
    }
    var playDy = playSt === "pressed" ? 1 : 0;
    const playColor = stagingPlayArt ? TYPECOL.primary : TYPECOL.ink;
    const playLabel = stagingPlayArt ? menuLabel(t('menu.play_label')) : t('menu.play_label');
    drawBig(ctx, playLabel, LW / 2, L.playY + 4 + playDy, playColor, TYPE.L, "center");
    drawText(ctx, sub, LW / 2, L.playY + 23 + playDy, playColor, TYPE.M, "center");
    var hgap = 4;
    var gw = 74;
    var gx2 = x + gw + hgap;
    var gridY = L.gridY, gridH = L.gridH, gridGap = L.gridGap;
    if (invite && inviteY == null) {
      // Share the space below Play with the grid while leaving the hero and tabs in place.
      gridGap = 3;
      const noticeY = L.playY + L.playH + gridGap;
      drawInviteNotice(invite, noticeY, false, compactNoticeHeight);
      gridY = noticeY + compactNoticeHeight + gridGap;
      gridH = Math.floor((L.tabY - gridY - 2 * gridGap) / 2);
    }
    var gy2 = gridY + gridH + gridGap;
    drawGridCell("camp", x, gridY, gw, gridH, "grid_map", t('menu.maps'));
    drawGridCell("net:menu", gx2, gridY, gw, gridH, "grid_multiplayer", t('menu.multiplayer'));
    drawGridCell("ency", x, gy2, gw, gridH, "grid_encyclopedia", t('menu.encyclopedia'));
    drawGridCell("daily", gx2, gy2, gw, gridH, "grid_quests", t('daily.title'));
    var tabs = [
      { id: "tab:shop", key: "shop", label: t('shop.title'), lock: false },
      { id: "tab:leagues", key: "leagues", label: t('menu.leagues'), lock: !canOpenLeagues() },
      { id: "tab:home", key: "home", label: t('menu.home'), lock: false },
      { id: "tab:friends", key: "friends", label: t('menu.friends'), lock: false },
      { id: "set", key: "settings", label: t('menu.options'), lock: false }
    ];
    var activeTab = showSet ? "set" : phase === "menu" && !showProf ? "tab:home" : "";
    function tabTextColor(tab: typeof tabs[number]) {
      return tab.lock ? "#a59ab9" : tab.id === activeTab ? TYPECOL.primary : "#d4cadf";
    }
    // Compose the strip on one pixel grid, including the side space of short portrait viewports.
    var fullWidth = isPhone && !phoneLand;
    var barX = fullWidth ? -FIELD_OX / pScale : 0;
    var barW = fullWidth ? canvas.width / pScale : LW;
    var tw = Math.round(barW / tabs.length);
    var stripW = tw * tabs.length, stripH = LH - L.tabY;
    var tabScale = barW / stripW;
    if (!menuTabLayer) menuTabLayer = document.createElement("canvas").getContext("2d");
    var g = menuTabLayer || ctx;
    if (menuTabLayer) {
      if (g.canvas.width !== stripW) g.canvas.width = stripW;
      if (g.canvas.height !== stripH) g.canvas.height = stripH;
      g.imageSmoothingEnabled = false;
    } else {
      ctx.save();
      ctx.translate(barX, L.tabY);
      ctx.scale(tabScale, 1);
    }
    rect(g, 0, 0, stripW, stripH, menuTabBase);
    for (var ti = 0; ti < tabs.length; ti++) {
      var tb = tabs[ti];
      var tx = ti * tw;
      var hitX = barX + tx * tabScale, hitW = tw * tabScale;
      var on = tb.id === activeTab;
      addHit(tb.id, hitX, L.tabY, hitW, L.tabH, tb.label);
      markBox(tb.id === "set" ? "tab:settings" : tb.id, hitX, L.tabY, hitW, L.tabH);
      var tabKey = tb.lock ? "menu_tab_locked" : (on ? "menu_tab_active" : "menu_tab_normal");
      if (!drawNineSlice(g, tabKey, tx, 0, tw, L.tabH, UI_SLICE.tab)) {
        rect(g, tx, 0, tw, L.tabH, on ? "#24356a" : (tb.lock ? "#0c0a14" : "#100c22"));
        if (on) rect(g, tx, 1, tw, 2, C.cream);
        rect(g, tx, 0, tw, 1, INK);
        if (ti > 0) rect(g, tx, 0, 1, L.tabH, INK);
      }
      drawTabIcon(g, tb.key, tx + Math.floor((tw - 16) / 2), 4, !!tb.lock);
      if (tb.key === "friends") {
        var social = socialView();
        if (social && social.incoming.length) rect(g, tx + tw - 7, 3, 4, 4, C.gold);
      }
      if (tb.lock) {
        var lockX = tx + tw - 8, lockY = 2;
        if (uiImgReady("menu_icon_lock")) drawUiPx(g, "menu_icon_lock", lockX, lockY, 1);
        else drawTabLock(g, lockX, lockY);
      }
    }
    if (menuTabLayer) ctx.drawImage(g.canvas, barX, L.tabY, barW, stripH);
    else ctx.restore();
    // Draw shaped text at the screen canvas scale, after the pixel-art strip.
    var tabW = barW / tabs.length;
    for (var ti = 0; ti < tabs.length; ti++) {
      drawLocalized(ctx, menuLabel(tabs[ti].label), barX + (ti + 0.5) * tabW, L.tabY + 24,
        tabTextColor(tabs[ti]), 7.5, "center", tabW - 4);
    }
    if (showSet) {
      hits = [];
      screenLay = [];
      dimView(ctx, "rgba(8,6,20,0.62)");
      var py0 = contentTop();
      box(ctx, x, py0, 152, 238, C.navy, C.cream);
      markBox("settings", x, py0, 152, 238);
      drawText(ctx, t('settings.title'), LW / 2, py0 + 6, TYPECOL.accent, TYPE.M, "center");
      volRow("vol", x + 8, py0 + 20, 136, t('settings.volume'), masterVol, audioOn);
      btn("vib", x + 8, py0 + 46, 136, 20, vibOn ? C.mint : "#1a1430", t('settings.vibration', { state: vibOn ? t('common.on') : t('common.off') }), vibOn ? TYPECOL.ink : TYPECOL.primary);
      var languageY = py0 + 70;
      languagePickerBounds = { x: x + 8, y: languageY, w: 136, h: 20 };
      var languageLabel = t('settings.language', { mode: gameLanguageLabel() });
      btn("set:language", x + 8, languageY, 136, 20, C.navy, "", undefined, undefined, languageOpen ? C.gold : C.cream, languageLabel);
      drawText(ctx, languageLabel, x + 15, languageY + 6, TYPECOL.primary, TYPE.M, "left", 110);
      rect(ctx, x + 132, languageY + 8, 5, 1, TYPECOL.primary);
      rect(ctx, x + 133, languageY + 9, 3, 1, TYPECOL.primary);
      rect(ctx, x + 134, languageY + 10, 1, 1, TYPECOL.primary);
      drawText(ctx, t('settings.ability_gesture'), x + 8, py0 + 94, TYPECOL.primary, TYPE.M, "left");
      var swipeOn = save.abilityGesture === "swipe";
      btn("set:gesture:swipe", x + 8, py0 + 106, 67, 20, swipeOn ? C.mint : C.navy, t('settings.swipe_up'), swipeOn ? TYPECOL.ink : TYPECOL.primary);
      btn("set:gesture:doubleTap", x + 77, py0 + 106, 67, 20, swipeOn ? C.navy : C.mint, t('settings.double_tap'), swipeOn ? TYPECOL.primary : TYPECOL.ink);
      btn("set:prof", x + 8, py0 + 130, 136, 20, "#1a1430", t('profile.title'), TYPECOL.primary);
      btn("tutorial:open", x + 8, py0 + 154, 136, 20, C.navy, t('settings.tutorial'));
      var optionY = py0 + 178;
      btn("set:feedback", x + 8, optionY, 136, 20, C.navy, t('feedback.title'));
      btn("set", x + 26, optionY + 24, 100, 16, C.navy, t('common.close'));
      uiText(ctx, buildVersionText(), LW / 2, optionY + 44, TYPECOL.muted, "M", "center");
    }
    drawFlash();
  }
  function drawBgSwatch(x: number, y: number, w: number, h: number, id: string, c?: Ctx) {
    c = c || ctx;
    var sk = skyAt(id, 0);
    for (var i = 0; i < h; i += 2) rect(c, x, y + i, w, 2, i < h / 2 ? mixHex(sk[0], sk[1], i / (h / 2)) : mixHex(sk[1], sk[2], (i - h / 2) / (h / 2)));
    var pt = MAP_PLAT[id] || MAP_PLAT.city;
    rect(c, x + 4, y + 18, 16, 3, pt.n); rect(c, x + 4, y + 18, 16, 1, pt.edge);
    if (id === "city") {
      rect(c, x + 2, y + h - 9, 5, 9, "#221852"); rect(c, x + 8, y + h - 13, 6, 13, "#1c1444"); rect(c, x + 15, y + h - 8, 6, 8, "#221852");
      rect(c, x + 10, y + h - 10, 1, 1, "#ffd060");
    } else if (id === "jungle") {
      rect(c, x, y + h - 6, w, 6, "#2a4e36"); rect(c, x + 5, y + 11, 14, 3, "#ff6848");
    } else if (id === "ice") {
      rect(c, x, y + h - 7, w, 7, "#6eb8e8"); rect(c, x, y + h - 7, w, 2, "#ffffff");
    } else if (id === "lava") {
      rect(c, x, y + h - 6, w, 6, "#4a1830"); rect(c, x + 3, y + h - 6, w - 6, 2, "#ff7828");
    } else if (id === "aqua") {
      rect(c, x, y + h - 5, w, 5, "#d8b46c"); rect(c, x + 6, y + 10, 5, 5, "#ff6ec8");
    } else {
      rect(c, x + 5, y + 7, 6, 6, "#e88a62"); rect(c, x + 3, y + 10, 10, 1, "#fff0b4");
    }
  }
  function drawMapThumb(x: number, y: number, w: number, h: number, id: string, locked: boolean) {
    /* Integer scale, centred, never clipped, never smoothed.
       Lock is already in the _locked art — do not draw a second lock on top. */
    x = Math.round(x); y = Math.round(y);
    w = Math.round(w); h = Math.round(h);
    var im = UI_IMGS["mapthumb_" + id + (locked ? "_locked" : "_open")] || null;
    if (im && im.complete && im.naturalWidth) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if ((ctx as any).webkitImageSmoothingEnabled !== undefined) (ctx as any).webkitImageSmoothingEnabled = false;
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      var sw = im.naturalWidth, sh = im.naturalHeight;
      /* Integer scale that fits inside the frame; never force 1x if that would overflow. */
      var k = Math.floor(Math.min(w / sw, h / sh) + 1e-6);
      var dw, dh;
      if (k >= 1) { dw = sw * k; dh = sh * k; }
      else { dw = sw; dh = sh; } /* clip handles overflow; no fractional scale */
      var dx = x + Math.floor((w - dw) / 2), dy = y + Math.floor((h - dh) / 2);
      ctx.drawImage(im, 0, 0, sw, sh, dx, dy, dw, dh);
      ctx.restore();
      return;
    }
    var off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(w));
    off.height = Math.max(1, Math.round(h));
    var g = off.getContext("2d");
    if (g) {
      g.imageSmoothingEnabled = false;
      if ((g as any).webkitImageSmoothingEnabled !== undefined) (g as any).webkitImageSmoothingEnabled = false;
      drawBgSwatch(0, 0, off.width, off.height, id, g);
      if (locked) {
        var img = g.getImageData(0, 0, off.width, off.height), d = img.data, pi, r, gv, b, lum;
        for (pi = 0; pi < d.length; pi += 4) {
          r = d[pi]; gv = d[pi + 1]; b = d[pi + 2];
          lum = 0.3 * r + 0.59 * gv + 0.11 * b;
          d[pi] = Math.max(32, Math.round(lum * 0.48 + 28));
          d[pi + 1] = Math.max(28, Math.round(lum * 0.42 + 24));
          d[pi + 2] = Math.max(48, Math.round(lum * 0.58 + 40));
        }
        g.putImageData(img, 0, 0);
      }
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if ((ctx as any).webkitImageSmoothingEnabled !== undefined) (ctx as any).webkitImageSmoothingEnabled = false;
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.drawImage(off, x, y);
      ctx.restore();
    }
    box(ctx, x, y, w, h, "transparent", locked ? "#3a3058" : C.cream);
  }
  /* Keep the 80×116 detail art at native size where it fits. Shrink smoothly with the available space. */
  function drawMapDetailThumb(x: number, y: number, maxW: number, maxH: number, id: string, locked: boolean) {
    var w = 80, h = 116;
    var scale = Math.min(1, maxW / w, maxH / h);
    var dw = Math.floor(w * scale), dh = Math.floor(h * scale);
    var dx = x + Math.floor((maxW - dw) / 2), dy = y + Math.floor((maxH - dh) / 2);
    var im = UI_IMGS["mapdetail_" + id + (locked ? "_locked" : "_open")];
    if (!(im && im.complete && im.naturalWidth)) {
      drawMapThumb(dx, dy, dw, dh, id, locked);
      return;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if ((ctx as any).webkitImageSmoothingEnabled !== undefined) (ctx as any).webkitImageSmoothingEnabled = false;
    ctx.drawImage(im, dx, dy, dw, dh);
    ctx.restore();
  }
  function drawItemIcon64(key: string, x: number, y: number, size: number) {
    var icon = fx64Sheet(key);
    if (icon) ctx.drawImage(icon, x, y, size, size);
  }
  function drawBonusPicker(picker: NonNullable<typeof bonusPicker>) {
    hits = [];
    dimView(ctx, "rgba(8,6,20,0.64)");
    var h = 76 + SHOP_ITEMS.length * 30;
    var x = colX(), y = Math.round((viewY0() + viewY1() - h) / 2);
    box(ctx, x, y, 152, h, C.navy, C.gold);
    drawText(ctx, t('run_bonuses.title'), LW / 2, y + 10, TYPECOL.accent, TYPE.L, "center");
    for (var i = 0; i < SHOP_ITEMS.length; i++) {
      var item = SHOP_ITEMS[i], stock = shopItemStock(item), checked = stock > 0 && !!picker.selection[item.id];
      var rowY = y + 29 + i * 30, id = "bonus:toggle:" + item.id;
      if (stock) { addHit(id, x + 7, rowY, 138, 26, t(item.text + ".title")); markBox(id, x + 7, rowY, 138, 26); }
      box(ctx, x + 7, rowY, 138, 26, checked ? "#1a403f" : "#221c38", checked ? C.mint : "#685b79");
      drawItemIcon64(item.stock, x + 9, rowY + 3, 20);
      drawText(ctx, t(item.text + ".title"), x + 32, rowY + 4, stock ? TYPECOL.primary : TYPECOL.muted, TYPE.M, "left");
      drawTiny(ctx, t('shop.stock', { n: stock }), x + 32, rowY + 15, checked ? TYPECOL.mint : TYPECOL.muted, "left");
      box(ctx, x + 125, rowY + 7, 12, 12, checked ? C.mint : "#1a1430", checked ? C.mint : "#685b79");
      if (checked) {
        rect(ctx, x + 128, rowY + 12, 2, 3, INK);
        rect(ctx, x + 130, rowY + 13, 2, 3, INK);
        rect(ctx, x + 132, rowY + 10, 2, 4, INK);
      }
    }
    btn("bonus:cancel", x + 7, y + h - 38, 42, 24, C.navy, t('common.back'));
    btn("bonus:confirm", x + 53, y + h - 38, 92, 24, C.mint, picker.label, TYPECOL.ink);
  }
  function drawItemShop() {
    drawMenuBackdrop(save.bg);
    dimView(ctx, "rgba(18,14,44,0.32)");
    var hd = header(t('shop.title'), TYPE.L);
    var x = colX(), y = hd.bottom + 5;
    var bottomInset = Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1));
    var backY = LH - 34 - bottomInset;
    var descriptions = SHOP_ITEMS.map(function (item) { return typeLines(t(item.text + ".shop_description"), "M", 140); });
    var lineCount = descriptions.reduce((total, lines) => total + lines.length, 0);
    var gaps = 5 * (SHOP_ITEMS.length - 1), available = backY - y - 4;
    var compact = 69 * SHOP_ITEMS.length + 9 * lineCount + gaps > available;
    var dense = compact && 45 * SHOP_ITEMS.length + 8 * lineCount + gaps > available;
    var row = dense ? 16 : compact ? 18 : 20, lineStep = compact ? 8 : 9;
    var titleBand = dense ? 20 : 23, cardPad = dense ? 3 : 4, cardGap = dense ? 3 : 5;
    for (var i = 0; i < SHOP_ITEMS.length; i++) {
      var item = SHOP_ITEMS[i], id = "items:" + item.id;
      var description = descriptions[i], price = shopItemPrice(item), count = shopItemStock(item);
      var pending = usesProfileWallet() && PROFILE.pendingConsumable(item.key);
      var quantity = String(pending ? pending.quantity : shopItemQuantity(item, price));
      var quantityY = y + titleBand + description.length * lineStep;
      var buttonY = compact ? quantityY : quantityY + row + 2;
      var quantityX = x + (compact ? 6 : 77), controlW = compact ? 16 : 18;
      var countW = compact ? Math.max(20, tinyWidth(quantity) + 4) : 32;
      var countX = quantityX + controlW + countW / 2, plusX = quantityX + controlW + countW;
      var buyX = compact ? plusX + controlW + 4 : x + 6, buyW = x + 146 - buyX;
      var h = buttonY + row + cardPad - y;
      box(ctx, x, y, 152, h, C.navy, C.cream);
      drawItemIcon64(item.stock, x + 5, y + 2, titleBand - 3);
      var title = t(item.text + ".title"), stock = t('shop.stock', { n: count });
      var stockTextWidth = Math.max(1, textWidth(stock, TYPE.M));
      var stockWidth = Math.min(compact ? 53 : 69, stockTextWidth);
      var titleWidth = compact ? 114 - stockWidth : 118;
      var titleSize = TYPE.M * Math.min(1, titleWidth / Math.max(1, textWidth(title, TYPE.M)));
      drawText(ctx, title, x + 28, y + 8 + Math.round(3 * (TYPE.M - titleSize)), TYPECOL.accent, titleSize, "left", titleWidth);
      for (var n = 0; n < description.length; n++) drawText(ctx, description[n], x + 6, y + titleBand - 1 + n * lineStep, TYPECOL.primary, TYPE.M, "left");
      var textY = quantityY + Math.floor((row - 7) / 2);
      var stockSize = TYPE.M * stockWidth / stockTextWidth;
      var stockY = (compact ? y + 8 : textY) + Math.round(3 * (TYPE.M - stockSize));
      drawText(ctx, stock, x + (compact ? 146 : 6), stockY, TYPECOL.mint, stockSize, compact ? "right" : "left", stockWidth);
      var listedPrice = price || item.price;
      if (!pending && !buyingItem && save.coins < listedPrice) {
        drawPrice(x + 49, buttonY + Math.floor((row - 7) / 2), listedPrice, TYPECOL.accent, "right");
        drawAdButton(id, x + 55, buttonY, 91, row);
      } else if (price && !buyingItem) {
        if (!pending) {
          btn(id + ":less", quantityX, quantityY, controlW, row, C.navy, "-", Number(quantity) > 1 ? TYPECOL.primary : TYPECOL.muted);
          btn(id + ":more", plusX, quantityY, controlW, row, C.navy, "+",
            save.coins >= (Number(quantity) + 1) * price ? TYPECOL.primary : TYPECOL.muted);
        }
        if (textWidth(quantity, TYPE.M) > countW - 2) drawTiny(ctx, quantity, countX, textY + 1, TYPECOL.primary, "center");
        else drawText(ctx, quantity, countX, textY, TYPECOL.primary, TYPE.M, "center");
        if (pending) {
          btn(id, buyX, buttonY, buyW, row, "#183d46", t(compact ? 'shop.retry' : 'shop.retry_purchase'));
        } else drawBuy(id, buyX, buttonY, buyW, row, price * Number(quantity));
      } else {
        var label = buyingItem === item.id ? t('second_life.buying') :
          !price ? t(compact ? 'shop.unavailable_short' : 'second_life.unavailable') : t('shop.wait');
        box(ctx, buyX, buttonY, buyW, row, "#342b4b", "#685b79");
        drawText(ctx, label, buyX + buyW / 2, buttonY + Math.floor((row - 7) / 2), TYPECOL.muted, TYPE.M, "center");
      }
      y += h + cardGap;
    }
    btn("back", x + 26, backY, 100, 22, C.navy, t('common.back'));
    drawFlash();
  }
  function drawShop() {
    drawMenuBackdrop(save.bg);
    dimView(ctx, "rgba(18,14,44,0.32)");
    var x = colX();
    /* If the card would be too short for a readable jumping hero, tighten the title and grid first. */
    var shopBotPeek = Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1));
    var backPeek = LH - 34 - shopBotPeek;
    var y0est = belowBand() + (7 * TYPE.L + 10) + 4 + (34 * 2 + 4) + 4;
    var tightShop = backPeek - 6 - y0est < 140;
    var hdShop = header(t('shop.title'), tightShop ? TYPE.M : TYPE.L);
    var pw = 34, gap = tightShop ? 2 : 4, cols = 3, rows = 2;
    var sx = Math.round(LW / 2 - (cols * pw + (cols - 1) * gap) / 2);
    var heroY = hdShop.bottom + 4;
    markBox("heroes", sx, heroY, cols * pw + (cols - 1) * gap, rows * pw + (rows - 1) * gap);
    for (const [position, k] of heroShopOrder.entries()) {
      var col = position % cols, row = Math.floor(position / cols);
      var bx = sx + col * (pw + gap), by = heroY + row * (pw + gap);
      var own = heroOwned(k), sel = k === shopHero, on = save.char === k;
      addHit("hero:" + k, bx, by, pw, pw, CHARS[k].name);
      box(ctx, bx, by, pw, pw, sel ? "#2a2050" : C.navy, sel ? C.gold : own ? C.cream : "#5a4a72");
      ctx.imageSmoothingEnabled = false;
      drawPortrait(ctx, k, bx + 1, by + 1, 1, !own);
      if (on) {
        var qx = bx + pw - 9, qy = by + 1;
        rect(ctx, qx, qy, 7, 7, C.mint);
        rect(ctx, qx + 1, qy + 3, 2, 1, INK); rect(ctx, qx + 2, qy + 4, 2, 1, INK);
        rect(ctx, qx + 4, qy + 2, 1, 1, INK); rect(ctx, qx + 5, qy + 1, 1, 1, INK);
      }
    }
    var i = shopHero, H2 = CHARS[i], own2 = heroOwned(i), on2 = save.char === i;
    var shopBot = Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1));
    var backY = LH - 34 - shopBot;
    /* v1.0 w14: pack hero + platform + text as a group and size the card to that
       group, so a tall slot does not leave a navy void above a bottom-aligned hero.
       k is the largest whole device-px-per-art-px size that still fits after the
       type-scale text block and a visible hop reserve. If k is capped, shrink the
       card to the content and centre it between the grid and the back button. */
    var slotTop = heroY + rows * pw + (rows - 1) * gap + 4;
    var slotBot = backY - 6;
    var slotH = Math.max(90, slotBot - slotTop);
    var btnH = 22, platH = menuPlatBelow() + 2;
    var padTop = 4, padMid = 4, padBot = 4;
    /* v1.0 w19: one step up the type scale when it still fits (name XL, chip L,
       desc M). If that would shrink the hero or hop reserve, fall back.
       Dark plate + 1px ink outline for contrast. Roles stay on the fixed scale. */
    var nameRole = "L", chipRole = "M", descRole = "M";
    function shopTextH(nameR: string, chipR: string, descR: string) {
      return typeH(nameR) + 1 + (typeH(chipR) + 4) + 1 + typeH(descR) + 1 + typeH(descR) + 2 + typeH("M");
    }
    var textH = shopTextH(nameRole, chipRole, descRole);
    var aShop = menuScaleA();
    if (pScale && pScale > aShop) aShop = pScale;
    if (!(aShop > 0)) aShop = 1;
    var fhShop = heroCellH();
    var hi: number;
    for (hi = 0; hi < CHARS.length; hi++) {
      try {
        var sprI = heroSprite(CHARS[hi].id);
        var sH = sprI ? (sprI.naturalHeight || sprI.height || 0) : 0;
        if (sH > fhShop) fhShop = sH;
      } catch (_e) {}
    }
    if (typeof ART64 !== "undefined" && ART64.cell && ART64.cell.h) fhShop = Math.max(ART64.cell.h, fhShop);
    function shopHh(kShop: number) { return fhShop * kShop / aShop; }
    function shopChrome(tH: number) { return padTop + platH + padMid + tH + padMid + btnH + padBot; }
    var minHop = 10, typHop = 8, targetHop = 26;
    function shopPick(nameR: string, chipR: string, descR: string, hopFloor: number) {
      var tH = shopTextH(nameR, chipR, descR);
      var av = slotH - shopChrome(tH);
      if (av < shopHh(1) + hopFloor && descR !== "S") {
        descR = "S";
        tH = shopTextH(nameR, chipR, descR);
        av = slotH - shopChrome(tH);
      }
      av = Math.max(16, av);
      var maxH = Math.min(av - hopFloor, Math.max(8, Math.round(slotH * 0.45)));
      var k = 1;
      while (shopHh(k + 1) <= maxH && shopHh(k + 1) + hopFloor <= av) k++;
      var room = av - shopHh(k);
      var hop = Math.min(targetHop, Math.max(0, room));
      return { nameR: nameR, chipR: chipR, descR: descR, textH: tH, k: k, hop: hop, avail: av, room: room };
    }
    var fitBase = shopPick("L", "M", "M", minHop);
    var fitTry = shopPick("XL", "L", "M", typHop);
    var fitMid = shopPick("XL", "M", "M", typHop);
    /* Prefer a larger type if the hero size k does not drop and typHop px of hop remain. */
    var pick = (fitTry.k >= fitBase.k && fitTry.room >= typHop) ? fitTry : fitMid;
    if (!(pick.k >= fitBase.k && pick.room >= typHop)) pick = fitBase;
    nameRole = pick.nameR; chipRole = pick.chipR; descRole = pick.descR;
    textH = pick.textH;
    var avail = pick.avail;
    var kShop = pick.k;
    var hopRoom = pick.hop;
    var fit = { sc: (2 * kShop) / aShop, k: kShop, h: shopHh(kShop), hop: hopRoom };
    var contentH = shopChrome(textH) + fit.h + hopRoom;
    var ch = Math.min(slotH, contentH);
    var y0 = slotTop + Math.round((slotH - ch) / 2);
    markBox("card", x, y0, 152, ch);
    box(ctx, x, y0, 152, ch, on2 ? "#2a2050" : C.navy, on2 ? C.gold : own2 ? C.cream : "#6a5a8a");
    var byb = y0 + ch - btnH - padBot;
    var groupH = hopRoom + fit.h + platH + padMid + textH;
    var groupSpace = byb - padMid - (y0 + padTop);
    var groupTop = y0 + padTop;
    if (groupSpace > groupH) groupTop = y0 + padTop + Math.round((groupSpace - groupH) / 2);
    var platTop = groupTop + hopRoom + fit.h;
    var textTop = platTop + platH + padMid;
    var budget = platTop - (y0 + 1);
    var cellW = (typeof ART64 !== "undefined" && ART64.cell && ART64.cell.w) ? ART64.cell.w : 72;
    var heroW = cellW * 0.5 * fit.sc;
    var platW = Math.round(Math.min(152 - 16, Math.max(20, heroW + 6)));
    var platX = Math.round(LW / 2 - platW / 2);
    drawMenuPlat(platX, platTop, platW);
    const look = lookNow(i);
    var mh = demoHop(look, hopRoom), pose = mh.pose, hop = mh.hop;
    if (hop > hopRoom) hop = hopRoom;
    drawJumper(ctx, jumperXForCenter(LW / 2, H2.id, pose, fit.sc), menuHeroY(H2.id, pose, fit.sc, platTop - hop), look, 1, pose, ui % 170 < 6, true, fit.sc, true, !own2);
    lastHop = { where: "shop", hop: hop, room: hopRoom, sc: fit.sc, k: fit.k, h: fit.h, platY: platTop, budget: budget, platW: platW, y0: y0, ch: ch, textH: textH, name: nameRole, chip: chipRole, desc: descRole, slotH: slotH };
    var ny = textTop;
    var by0 = ny + typeH(nameRole) + 1;
    var badgeH = typeH(chipRole) + 4;
    var tw = uiWidth(H2.abName, chipRole) + 10;
    box(ctx, Math.round(x + 4), textTop - 1, 144, textH + 2, "#140c1c", "#0c0818");
    box(ctx, Math.round(LW / 2 - tw / 2), by0, tw, badgeH, "#3a4ac8", C.cream);
    function shopTextO(s: string, tx: number, ty: number, col: string, role: string) {
      if (role === "S") { uiText(ctx, s, tx, ty, col, role, "center"); return; }
      var sc = TYPE[role] || 1, o = "#0c0818";
      drawText(ctx, s, tx - 1, ty, o, sc, "center");
      drawText(ctx, s, tx + 1, ty, o, sc, "center");
      drawText(ctx, s, tx, ty - 1, o, sc, "center");
      drawText(ctx, s, tx, ty + 1, o, sc, "center");
      drawText(ctx, s, tx, ty, col, sc, "center");
    }
    shopTextO(H2.name, LW / 2, ny, TYPECOL.primary, nameRole);
    shopTextO(H2.abName, LW / 2, by0 + Math.max(1, Math.round((badgeH - typeH(chipRole)) / 2)), TYPECOL.primary, chipRole);
    var desc1 = by0 + badgeH + 1;
    var desc2 = desc1 + typeH(descRole) + 1;
    shopTextO(H2.abDesc[0], LW / 2, desc1, TYPECOL.primary, descRole);
    shopTextO(H2.abDesc[1], LW / 2, desc2, TYPECOL.primary, descRole);
    var chgY = Math.min(textTop + textH - typeH("M") - 1, desc2 + typeH(descRole) + 2);
    drawChargeLine(LW / 2, chgY, H2, TYPECOL.primary);
    markBox("cardText", x + 4, textTop, 144, textH);
    markBox("cardBtn", x + 10, byb, 132, btnH);
    if (on2) btn("hero:act", x + 10, byb, 132, 22, "#2a2050", t('shop.selected'), TYPECOL.accent, TYPE.M, TYPECOL.accent);
    else if (own2) btn("hero:act", x + 10, byb, 132, 22, C.mint, t('shop.select'), TYPECOL.ink);
    else drawBuy("hero:act", x + 10, byb, 132, 22, H2.price);
    btn("back", x + 26, backY, 100, 22, C.navy, t('common.back'));
    drawFlash();
  }
  function bar(x: number, y: number, w: number, h: number, f: number, col: string) {
    rect(ctx, x, y, w, h, "#1a1430");
    rect(ctx, x, y, Math.max(0, Math.round(w * clamp(f, 0, 1))), h, col);
  }
  function drawCamp() {
    drawMenuBackdrop(save.bg);
    /* Keep the current map background; a stronger dim/desaturate overlay lowers contrast without a new solid fill. */
    dimView(ctx, "rgba(18,14,44,0.56)");
    var x = colX();
    var hdCamp = header(t('campaign.title'), TYPE.L);
    var tipY = hdCamp.bottom + 4;
    box(ctx, x, tipY, 152, 22, "#1a1430", C.mint);
    markBox("tip", x, tipY, 152, 22);
    drawText(ctx, t('campaign.reach'), LW / 2, tipY + 3, TYPECOL.primary, TYPE.M, "center");
    drawText(ctx, t('campaign.unlock'), LW / 2, tipY + 13, TYPECOL.mint, TYPE.M, "center");
    var top = tipY + 26, bot = LH - 40, rh = Math.min(42, Math.floor((bot - top) / MAPS.length));
    for (var i = 0; i < MAPS.length; i++) {
      var M = MAPS[i], y = top + i * rh, open = mapOpen(i), can = !open && mapGoalMet(i), locked = !open && !can;
      var bd = save.bg === M.id ? C.gold : open ? C.cream : can ? C.mint : "#4a3a6a";
      var mapLabel = open ? M.name : t(locked && !mapOpen(i - 1) ? 'map.unlock_previous' : 'map.goal_prev', { n: MAPS[i - 1]?.goal || 0 });
      addHit("camp:" + i, x, y, 152, rh - 3, mapLabel);
      markBox("map" + i, x, y, 152, rh - 3);
      box(ctx, x, y, 152, rh - 3, open ? (save.bg === M.id ? "#2a2050" : C.navy) : "#120c1c", bd);
      if (open) {
        var thumbH = Math.min(29, Math.max(1, rh - 3));
        var thumbY = y + Math.round(((rh - 3) - thumbH) / 2);
        drawMapThumb(x + 3, thumbY, 20, thumbH, M.id, false);
        drawText(ctx, (i + 1) + ". " + M.name, x + 28, y + 3, TYPECOL.primary, TYPE.M, "left");
        var b = mapBest(i);
        if (M.goal) {
          drawText(ctx, (b >= M.goal ? "✓ " : "") + t('score.goal', { n: M.goal }), x + 28, y + 13, b >= M.goal ? TYPECOL.mint : TYPECOL.accent, TYPE.M, "left");
          drawText(ctx, b + "/" + M.goal, x + 148, y + 3, TYPECOL.primary, TYPE.M, "right");
          bar(x + 28, y + rh - 11, 107, 5, b / M.goal, b >= M.goal ? C.mint : C.gold);
        } else drawText(ctx, t('score.record', { n: b }), x + 28, y + 15, TYPECOL.accent, TYPE.M, "left");
      } else {
        /* Locked / unbought maps stay unnamed; sketch thumb when Advisor files arrive. */
        var thumbHl = Math.min(29, Math.max(1, rh - 3));
        var thumbYl = y + Math.round(((rh - 3) - thumbHl) / 2);
        drawMapThumb(x + 3, thumbYl, 20, thumbHl, M.id, true);
        drawText(ctx, (i + 1) + ". " + t('map.locked'), x + 28, y + 3, TYPECOL.muted, TYPE.M, "left");
        if (can) {
          drawBuy("camp:open:" + i, x + 28, y + rh - 20, 120, 16, M.price);
        } else {
          var gLines = typeLines(t('map.goal_prev', { n: MAPS[i - 1].goal }), "M", 118);
          for (var gi = 0; gi < gLines.length && gi < 2; gi++) {
            drawText(ctx, gLines[gi], x + 28, y + 13 + gi * 9, TYPECOL.muted, TYPE.M, "left");
          }
          drawPrice(x + 148, y + 3, M.price, TYPECOL.accent, "right");
        }
      }
    }
    btn("back", x + 26, LH - 34, 100, 22, C.navy, t('common.back'));
    drawFlash();
  }
  const encyMobOrder = new Map<string, number>();
  for (const map of MAPS) {
    const encounters = [...(map.mobs || [])].sort((a, b) => a[1] - b[1]);
    for (const [kind] of encounters) {
      if (!encyMobOrder.has(kind)) encyMobOrder.set(kind, encyMobOrder.size);
    }
  }
  const ENCY_MOBS = ["blob", "trash", "bat", "hole", "ufo", "frog", "parrot", "snake", "monkey",
    "penguin", "owl", "frost", "wind", "armadillo", "salamander", "ashray", "cinderspirit",
    "crab", "ray", "bob", "puffer", "whirl", "alien", "comet"].sort((a, b) =>
      (encyMobOrder.get(a) ?? encyMobOrder.size) - (encyMobOrder.get(b) ?? encyMobOrder.size));
  /* Neutral preview frames. */
  var ENCY_MOB_FRAME: any = { blob: 0, trash: 0, bat: 1, hole: 0, ufo: 0, frog: 0, parrot: 1, owl: 1 };
  var ENCY_ART = 64;
  var encyArtCache: any = {};
  function encyMobUnlocked(kind: string) {
    return typeof PROFILE !== "undefined" && PROFILE && PROFILE.encyMobUnlocked(kind);
  }
  function encyDesc(kind: string, id: string) {
    return (typeof encyBlurbText === "function") ? encyBlurbText(kind, id) : "";
  }
  function encyAppearances(kind: string) {
    var out: any[] = [];
    for (var i = 0; i < MAPS.length; i++) {
      var M = MAPS[i];
      var list = M.mobs || [];
      for (var j = 0; j < list.length; j++) if (list[j][0] === kind) out.push({ id: M.id, name: M.name, h: list[j][1] });
    }
    return out;
  }
  function encyAppearanceText(appearance: { name: string; h: number }) {
    return t("ency.appears", { name: appearance.name, n: appearance.h.toLocaleString(gameLanguage()) });
  }
  function encyMobVariants(kind: string): EncyMobVariant[] | undefined {
    if (kind === "blob") {
      return Array.from({ length: SLIME_VARIANT_COUNT }, (_, i) => ({ frame: i * SLIME_VARIANT_FRAMES }));
    }
    if (kind === "trash") {
      return Array.from({ length: MOB_SPRITES.trash?.n || 0 }, (_, frame) => ({ frame }));
    }
    if (kind === "bat") {
      return encyAppearances(kind).map(appearance => ({
        frame: ENCY_MOB_FRAME.bat, map: appearance.id, caption: encyAppearanceText(appearance),
      }));
    }
  }
  function encyItems(section = encyTab) {
    var prof = typeof PROFILE !== "undefined" && PROFILE && PROFILE.confirmedProfile();
    var owned = (prof && prof.purchases) || {};
    if (section === "heroes") {
      var hs: any[] = [];
      for (var i = 0; i < CHARS.length; i++) hs.push({ type: "hero", i: i, open: CHARS[i].price === 0 || !!owned["char:" + i] });
      return hs;
    }
    if (section === "maps") {
      var best = (prof && prof.campaign && prof.campaign.best) || {};
      return MAPS.map(function (M, i) { return { type: "map", i: i, M: M, open: i === 0 || !!owned["map:" + M.id], best: best[M.id] || 0 }; });
    }
    if (section === "bonuses") return BONUSES.map(function (B) { return { type: "bonus", B: B, open: true }; });
    var ms: any[] = [];
    for (var j = 0; j < ENCY_MOBS.length; j++) ms.push({ type: "mob", kind: ENCY_MOBS[j], i: j, open: encyMobUnlocked(ENCY_MOBS[j]) });
    return ms;
  }
  /* Discover mobs when they enter the current camera view. */
  function noteEncyEncounters() {
    if (!world || !world.monsters || typeof PROFILE === "undefined" || !PROFILE) return;
    var cam = world.cameraY || 0;
    var fw = LW || 160;
    var encountered: string[] | null = null;
    for (var i = 0; i < world.monsters.length; i++) {
      var mo = world.monsters[i];
      if (!mo || !mo.kind || ENCY_MOBS.indexOf(mo.kind) < 0) continue;
      if (PROFILE.encyMobSeen(mo.kind)) continue;
      var top = mo.y, bot = mo.y + (mo.h || 0);
      if (bot < cam - 8 || top > cam + LH + 8) continue;
      if (mo.x + (mo.w || 0) < -8 || mo.x > fw + 8) continue;
      if (!encountered) encountered = [];
      if (encountered.indexOf(mo.kind) < 0) encountered.push(mo.kind);
    }
    if (encountered) PROFILE.noteEncyMobs(encountered);
  }
  function encyNoSmooth(g: any) {
    g.imageSmoothingEnabled = false;
    if (g.webkitImageSmoothingEnabled !== undefined) g.webkitImageSmoothingEnabled = false;
  }
  function encyBBox(cv: any, aMin?: number) {
    var g = cv.getContext("2d");
    if (!g) return null;
    var img = g.getImageData(0, 0, cv.width, cv.height).data;
    var minX = cv.width, minY = cv.height, maxX = -1, maxY = -1, x, y, a, cut = aMin || 0;
    for (y = 0; y < cv.height; y++) for (x = 0; x < cv.width; x++) {
      a = img[(y * cv.width + x) * 4 + 3];
      if (a > cut) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }
  function encyUiSprite(kind: string, locked: boolean) {
    var key = "ency:" + kind + (locked ? ":L" : ":O");
    if (encyArtCache[key]) return encyArtCache[key];
    var im = UI_IMGS["ency_" + kind];
    if (!(im && im.complete && im.naturalWidth)) return null;
    var out = document.createElement("canvas");
    out.width = im.naturalWidth;
    out.height = im.naturalHeight;
    var g = out.getContext("2d");
    if (!g) return null;
    encyNoSmooth(g);
    g.drawImage(im, 0, 0);
    if (locked) tintSilhouette(out);
    encyArtCache[key] = out;
    return out;
  }
  function encyArtAlign(kind: string, typ?: string) {
    /* Mobs are centred so short/wide sprites (slime, frog) are not stuck at the bottom of a tall card. Heroes stay footed. */
    if (typ === "mob") return "center";
    if (kind === "parrot" || kind === "bat" || kind === "ufo") return "center";
    return "bottom";
  }
  function encyItemName(it: any) {
    if (!it.open) return t('map.locked');
    if (it.type === "hero") return CHARS[it.i].name;
    if (it.type === "mob") return MOBS[it.kind].name;
    if (it.type === "bonus") return it.B.name || t('ency.bonus.bigcoin');
    return it.M.name;
  }
  function encyGridName(it: any, maxW: number) {
    var name = encyItemName(it);
    if (hudWidth(name, "S") <= maxW) return name;
    if (it.open && it.type === "mob") {
      switch (it.kind) {
        case "armadillo": name = t('ency.short.armadillo'); break;
        case "ashray": name = t('ency.short.ashray'); break;
        case "cinderspirit": name = t('ency.short.cinderspirit'); break;
        case "frost": name = t('ency.short.frost'); break;
        case "hole": name = t('ency.short.hole'); break;
      }
      if (hudWidth(name, "S") <= maxW) return name;
    }
    name = hudChars(name).trim();
    var end = 0;
    while (end < name.length && hudWidth(name.slice(0, end + 1) + "...", "S") <= maxW) end++;
    return name.slice(0, end).trim() + "...";
  }
  function encyBonusCanvas(kind: string) {
    var key = "bonus:" + kind;
    if (encyArtCache[key]) return encyArtCache[key];
    var out = document.createElement("canvas");
    out.width = out.height = ENCY_ART;
    var g = out.getContext("2d");
    if (!g) return null;
    encyNoSmooth(g);
    g.scale(2, 2);
    if (!drawBonusSprite(g, kind, ENCY_ART / 4, ENCY_ART / 4)) return null;
    encyArtCache[key] = out;
    return out;
  }
  function encyItemArt(it: any) {
    if (it.type === "hero") return encyHeroCanvas(it.i, 1, !it.open);
    if (it.type === "bonus") return encyBonusCanvas(it.B.id);
    return encyMobCanvas(it.kind, !it.open);
  }
  type EncyMobVariant = { frame: number; map?: string; caption?: string };
  function encyMobCanvas(kind: string, locked: boolean, variant?: EncyMobVariant) {
    /* The legacy grid uses the 64-pixel art scale, including for high-resolution mobs. */
    const art = OCEAN_MOB_ART[kind] || mapMobSprite(kind, variant?.map);
    const sheet = MOB_SPRITES[art];
    if (!sheet) return null;
    const chosenFrame = variant?.frame ?? ENCY_MOB_FRAME[kind] ?? 0;
    const fi = chosenFrame < (sheet.n || 1) ? chosenFrame : 0;
    const key = "m:" + art + ":" + fi + (locked ? ":L" : ":O");
    if (encyArtCache[key]) return encyArtCache[key];
    const cv = mobSpriteSource(art);
    if (!cv) return null;
    const fw = sheet.fw, fh = sheet.fh, cols = sheet.cols || sheet.n || 1;
    var out = document.createElement("canvas");
    const scale = !stagingPlayArt && sheet.smooth ? sheet.scale * 2 : 1;
    out.width = fw * scale;
    out.height = fh * scale;
    var g = out.getContext("2d");
    if (!g) return null;
    encyNoSmooth(g);
    if (scale < 1) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
    }
    g.drawImage(cv, fi % cols * fw, Math.floor(fi / cols) * fh, fw, fh, 0, 0, out.width, out.height);
    if (locked) tintSilhouette(out);
    encyArtCache[key] = out;
    return out;
  }
  function encyHeroCanvas(kind: number, _scale: number, locked: boolean) {
    /* In-game 64-px hero sheet, idle cell at native size (72×68). Same cell for every hero, including knight. */
    var id = (CHARS[kind] || CHARS[0]).id;
    var key = "h:" + id + ":art" + (locked ? ":L" : ":O");
    if (encyArtCache[key]) return encyArtCache[key];
    var spr = heroSprite(id);
    var sw = spr ? (spr.width || spr.naturalWidth || 0) : 0;
    var sh = spr ? (spr.height || spr.naturalHeight || 0) : 0;
    if (!spr || sw < 1 || sh < 1) return null;
    var PL = posesFor(id);
    var fi = PL.indexOf("idle");
    if (fi < 0) fi = 0;
    var fw = Math.floor(sw / PL.length), fh = sh;
    if (fw < 1 || fh < 1) return null;
    var out = document.createElement("canvas");
    out.width = fw;
    out.height = fh;
    var g = out.getContext("2d");
    if (!g) return null;
    encyNoSmooth(g);
    g.drawImage(spr, fi * fw, 0, fw, fh, 0, 0, fw, fh);
    if (locked) tintSilhouette(out);
    encyArtCache[key] = out;
    return out;
  }
  /* Largest integer scale that fits in maxW×maxH. If 1 is already too big, go one
     divisor smaller (2, 3, …) so dest is still an integer number of source pixels. */
  function encyIntegerFit(sw: number, sh: number, maxW: number, maxH: number) {
    var mul, div, dw, dh;
    if (sw <= maxW && sh <= maxH) {
      mul = 1;
      while (sw * (mul + 1) <= maxW && sh * (mul + 1) <= maxH) mul++;
      return { dw: sw * mul, dh: sh * mul };
    }
    for (div = 2; div <= 8; div++) {
      dw = Math.floor(sw / div);
      dh = Math.floor(sh / div);
      if (dw >= 1 && dh >= 1 && dw <= maxW && dh <= maxH) return { dw: dw, dh: dh };
    }
    dw = Math.max(1, Math.min(maxW, sw));
    dh = Math.max(1, Math.min(maxH, sh));
    return { dw: dw, dh: dh };
  }
  /* Largest integer scale that fits (never fractional). Uses the opaque bbox so leftover
     mobs (32×32) and Advisor sprites (e.g. 55×23 slime) read at a similar visual size. */
  /* Encyclopedia draw: same pixel grid as gameplay (1 art px = 0.5 game/UI px).
     mul=1 is the grid (gameplay size: hero 36×34, mob 32×32). mul=2 is the detail card
     (native art: 72×68 / 64×64), exactly 2× the grid, integer, no second resample. */
  var ENCY_ART_PX = 0.5;
  function encyDrawArt(cv: any, x: number, y: number, w: number, h: number, pad?: number, _align?: string, mul?: number) {
    if (!cv) return;
    if (pad == null) pad = 0;
    if (mul == null || mul < 1) mul = 1;
    var innerW = Math.max(1, w - pad * 2), innerH = Math.max(1, h - pad * 2);
    var dw = Math.round(cv.width * ENCY_ART_PX * mul);
    var dh = Math.round(cv.height * ENCY_ART_PX * mul);
    if (dw > innerW || dh > innerH) {
      var div = 2;
      while (div <= 8 && (Math.round(cv.width * ENCY_ART_PX * mul / div) > innerW || Math.round(cv.height * ENCY_ART_PX * mul / div) > innerH)) div++;
      if (div <= 8) { dw = Math.max(1, Math.round(cv.width * ENCY_ART_PX * mul / div)); dh = Math.max(1, Math.round(cv.height * ENCY_ART_PX * mul / div)); }
    }
    var dx = x + pad + Math.floor((innerW - dw) / 2);
    var dy = y + pad + Math.floor((innerH - dh) / 2);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    encyNoSmooth(ctx);
    ctx.drawImage(cv, 0, 0, cv.width, cv.height, dx, dy, dw, dh);
    ctx.restore();
  }
  function encyBtn(id: string, x: number, y: number, w: number, h: number, label: string) {
    addHit(id, x, y, w, h, label);
    markBox(id, x, y, w, h);
    var on = pressId === id;
    box(ctx, x, y, w, h, on ? mixHex(C.navy, "#ffffff", 0.2) : C.navy, C.cream);
    var ty = y + Math.round((h - HUD_M.height) / 2) + (on ? 1 : 0);
    hudText(ctx, label, x + w / 2, ty, HUDCOL.main, "M", "center");
  }
  function encyOpenCount(items: any[]) {
    var n = 0, i;
    for (i = 0; i < items.length; i++) if (items[i].open) n++;
    return n;
  }
  var ENCY_COLS = 2, ENCY_PAD = 3;
  function encyHintMode() {
    try {
      var m = (window as any).__encyScrollHint;
      if (m === "A" || m === "B" || m === "C" || m === "D" || m === "BD" || m === "E" || m === "F" || m === "G") return m;
    } catch (_e) {}
    return "B";
  }
  function encyNudgePx() {
    try {
      var n = (window as any).__encyNudge;
      if (typeof n === "number" && isFinite(n)) return Math.round(n);
    } catch (_e) {}
    return 0;
  }
  function encyForcedScroll() {
    try {
      var n = (window as any).__encyScroll;
      if (typeof n === "number" && isFinite(n)) return Math.round(n);
    } catch (_e) {}
    return null;
  }
  function drawEncyScrollBar(x: number, top: number, viewH: number) {
    var bx = x + 153, bh = viewH, by = top;
    rect(ctx, bx, by, 2, bh, "#1A1030");
    var ratio = viewH / (viewH + encyScrollMax);
    var thumbH = Math.max(8, Math.round(bh * ratio));
    var thumbY = by;
    if (encyScrollMax > 0) thumbY = by + Math.round((bh - thumbH) * (encyScroll / encyScrollMax));
    rect(ctx, bx, thumbY, 2, thumbH, HUDCOL.secondary);
  }
  function drawEncyPeekFade(x: number, bot: number, w: number) {
    var i, bands = 5, band = 2;
    for (i = 0; i < bands; i++) {
      ctx.fillStyle = "rgba(18,14,44," + (0.10 + i * 0.11) + ")";
      ctx.fillRect(x, bot - (bands - i) * band, w, band);
    }
  }
  function drawEncyChevron(cx: number, cy: number) {
    var col = HUDCOL.secondary, dx, dy, row;
    var rows = [[-3, -2, -1, 0, 1, 2, 3], [-2, -1, 0, 1, 2], [-1, 0, 1], [0]];
    for (dy = 0; dy < rows.length; dy++) {
      row = rows[dy];
      for (dx = 0; dx < row.length; dx++) rect(ctx, cx + row[dx], cy + dy, 1, 1, col);
    }
  }
  function drawEncyCard(it: any, i: number, x: number, y: number, w: number, h: number, nameBand: number) {
    var open = !!it.open;
    var hid = "ency:card:" + i;
    addHit(hid, x, y, w, h, encyItemName(it));
    markBox(hid, x, y, w, h);
    box(ctx, x, y, w, h, open ? C.navy : "#120c1c", open ? C.cream : "#4a3a6a");
    var artH = Math.max(20, h - nameBand);
    var innerX = x + ENCY_PAD, innerY = y + ENCY_PAD;
    var innerW = w - ENCY_PAD * 2, innerArt = Math.max(8, artH - ENCY_PAD);
    if (it.type === "map") {
      /* Same size as the map-select screen: native 20×29, scale 1, integer, no smoothing. */
      var tw = 20, th = 29;
      var tx = x + Math.round((w - tw) / 2);
      var ty = y + Math.round((artH - th) / 2);
      if (ty < y + 2) ty = y + 2;
      drawMapThumb(tx, ty, tw, th, it.M.id, !open);
    } else {
      var kind = it.type === "hero" ? (CHARS[it.i] || CHARS[0]).id : it.kind;
      encyDrawArt(encyItemArt(it), innerX, innerY, innerW, innerArt, 0, encyArtAlign(kind, it.type));
    }
    var name = encyGridName(it, w - 4);
    hudText(ctx, name, x + w / 2, y + artH + 1, open ? HUDCOL.main : HUDCOL.secondary, "S", "center");
  }
  function drawEncyGrid(x: number, top: number, bot: number, clipBot?: number) {
    var items = encyItems();
    var cols = ENCY_COLS, gap = 4;
    var cw = Math.floor((152 - gap) / 2);
    var nameBand = HUD_S.line + 3;
    var viewH = bot - top;
    var totalRows = Math.max(1, Math.ceil(items.length / cols));
    var hint = encyHintMode();
    var peek = 0;
    if (totalRows > 3) {
      if (hint === "A") peek = 8;
      else if (hint === "B" || hint === "BD") peek = 22;
      else if (hint === "C") peek = 12;
      else if (hint === "D") peek = 16;
      else peek = 16;
    }
    /* 3 visible rows: medium 1x art (heroes 30x38, mobs in the frog size class) sits centred in the card. */
    var ch = Math.floor((viewH - peek - 2 * gap) / 3);
    if (ch < nameBand + 20) ch = nameBand + 20;
    var contentH = totalRows * ch + Math.max(0, totalRows - 1) * gap;
    encyScrollMax = Math.max(0, contentH - viewH);
    var forced = encyForcedScroll();
    if (forced != null) encyScroll = forced;
    if (encyScroll > encyScrollMax) encyScroll = encyScrollMax;
    if (encyScroll < 0) encyScroll = 0;
    var nudge = encyNudgePx();
    var scroll = encyScroll + nudge;
    ctx.save();
    /* Clip through the bar (not past it) so the peeking row slides under the bar and not into the bottom margin. */
    var clipTo = (clipBot != null ? clipBot : bot);
    ctx.beginPath(); ctx.rect(x, top, 152, Math.max(0, clipTo - top)); ctx.clip();
    var i, col, row, cx, cy;
    var visA = -1, visB = -1;
    for (i = 0; i < items.length; i++) {
      col = i % cols;
      row = (i / cols) | 0;
      cx = x + col * (cw + gap);
      cy = top + row * (ch + gap) - scroll;
      if (cy + ch <= top || cy >= bot) continue;
      /* A fully visible card, or at least half of it, counts for the G range. */
      if (cy >= top - 2 && cy + ch <= bot + 2) {
        if (visA < 0) visA = i;
        visB = i;
      } else if (cy < bot && cy + ch > top) {
        var shown = Math.min(bot, cy + ch) - Math.max(top, cy);
        if (shown >= ch * 0.5) {
          if (visA < 0) visA = i;
          visB = i;
        }
      }
      drawEncyCard(items[i], i, cx, cy, cw, ch, nameBand);
    }
    ctx.restore();
    (window as any).__encyVis = { a: visA, b: visB, n: items.length, rows: totalRows, ch: ch, gap: gap, scroll: scroll };
    if (encyScrollMax > 0 || hint === "F") {
      if (hint === "A") drawEncyScrollBar(x, top, viewH);
      if (hint === "B" || hint === "BD") drawEncyPeekFade(x, bot, 152);
      if (hint === "C") drawEncyChevron(x + 76, bot - 7);
      if (hint === "F") drawEncyDots(x, top, viewH, totalRows, ch, gap, scroll);
    }
  }
  function drawEncyDots(x: number, top: number, viewH: number, totalRows: number, ch: number, gap: number, scroll: number) {
    var bx = x + 154, i, cur;
    var step = ch + gap;
    cur = step > 0 ? Math.round(scroll / step) : 0;
    if (cur < 0) cur = 0;
    if (cur > totalRows - 1) cur = totalRows - 1;
    var dh = 3, sp = 5;
    var totalH = totalRows * sp - (sp - dh);
    var y0 = top + Math.round((viewH - totalH) / 2);
    for (i = 0; i < totalRows; i++) {
      var dy = y0 + i * sp;
      var on = i === cur;
      rect(ctx, bx, dy, dh, dh, on ? HUDCOL.accent : HUDCOL.secondary);
      if (on) {
        rect(ctx, bx - 1, dy, 1, dh, HUDCOL.outline);
        rect(ctx, bx + dh, dy, 1, dh, HUDCOL.outline);
        rect(ctx, bx, dy - 1, dh, 1, HUDCOL.outline);
        rect(ctx, bx, dy + dh, dh, 1, HUDCOL.outline);
      }
    }
  }
  function drawEncyDetail(x: number, top: number, bot: number) {
    var items = encyItems();
    var it = items[encyCard];
    if (!it) { encyCard = -1; return; }
    var open = !!it.open;
    var h = bot - top;
    box(ctx, x, top, 152, h, open ? "#1a1430" : "#120c1c", open ? C.cream : "#4a3a6a");
    markBox("encyDetail", x, top, 152, h);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, top, 152, h); ctx.clip();
    var pad = ENCY_PAD, gap = 4;
    var name = encyItemName(it);
    var titleW = 152 - pad * 2;
    var tightTitle = name.split(" ").some(function (word) { return hudWidth(word, "M") > titleW; }) ? 1 : 0;
    var nameLines = hudLines(name, "M", titleW, tightTitle);
    var body: string[] = [], extra: string[] = [], bi;
    const hero = open && it.type === "hero" ? CHARS[it.i] : null;
    const cooldown = hero ? heroCooldownText(hero) : "";
    if (!open) {
      if (it.type === "map" && it.i > 0) {
        body = hudLines(t('ency.map.need_m', { n: MAPS[it.i - 1].goal }), "S", 152 - pad * 2);
        extra.push(t('ency.map.need_prev'));
      } else if (it.type === "mob") {
        body = hudLines(t('ency.meet'), "S", 152 - pad * 2);
      } else if (it.type === "hero") {
        body = hudLines(t('ency.hero.unlock'), "S", 152 - pad * 2);
      }
    } else if (hero) {
      body = hudLines(hero.type + " · " + hero.abName, "S", 152 - pad * 2);
      extra.push(encyDesc("hero", hero.id));
    } else if (it.type === "mob") {
      body = hudLines(encyDesc("mob", it.kind), "S", 152 - pad * 2);
      var apps = encyAppearances(it.kind);
      for (bi = 0; bi < apps.length; bi++) extra.push(encyAppearanceText(apps[bi]));
    } else if (it.type === "bonus") {
      body = hudLines(t('ency.bonus.' + it.B.id + '_effect', { n: BIGCOIN }), "S", 152 - pad * 2);
      if (it.B.t) extra.push(t('ency.bonus.duration', { n: (it.B.t * STEP).toLocaleString(gameLanguage()) }));
    } else {
      var md = encyDesc("map", it.M.id);
      if (md) body = hudLines(md, "S", 152 - pad * 2);
      if (it.M.goal) extra.push(t('score.goal', { n: it.M.goal }));
      extra.push(t('score.record', { n: it.best }));
    }
    extra = extra.flatMap(function (line) { return hudLines(line, "S", titleW); });
    var textH = nameLines.length * HUD_M.line + body.length * HUD_S.line + extra.length * HUD_S.line + (extra.length ? 2 : 0);
    if (cooldown) textH += HUD_S.line + 2;
    // Map cards share space for the title, four description lines, goal and record.
    if (it.type === "map") textH = Math.max(textH, HUD_M.line + 6 * HUD_S.line + 2);
    var artBoxH = Math.max(40, h - pad - gap - textH - pad);
    var artBoxW = 152 - pad * 2;
    var artY = top + pad;
    if (it.type === "map") {
      drawMapDetailThumb(x + pad, artY, artBoxW, artBoxH, it.M.id, !open);
    } else {
      /* The knight occupies less of its idle cell. Compensate in the detail card. */
      var detailScale = it.type === "hero" && CHARS[it.i].id === "knight" ? 2.25 : 2;
      encyDrawArt(encyItemArt(it), x + pad, artY, artBoxW, artBoxH, 0, "center", detailScale);
    }
    var ty = artY + artBoxH + gap, li;
    for (li = 0; li < nameLines.length; li++) {
      hudText(ctx, nameLines[li], LW / 2, ty + li * HUD_M.line, open ? HUDCOL.main : HUDCOL.secondary, "M", "center", tightTitle);
    }
    ty += nameLines.length * HUD_M.line;
    for (li = 0; li < body.length; li++) {
      hudText(ctx, body[li], LW / 2, ty + li * HUD_S.line, open ? HUDCOL.main : HUDCOL.secondary, "S", "center");
    }
    ty += body.length * HUD_S.line + (extra.length ? 2 : 0);
    for (li = 0; li < extra.length; li++) {
      hudText(ctx, extra[li], LW / 2, ty + li * HUD_S.line, HUDCOL.accent, "S", "center");
    }
    if (cooldown) drawChargeLine(LW / 2, ty + extra.length * HUD_S.line + 2, hero, HUDCOL.accent);
    ctx.restore();
  }
  function drawEncy() {
    drawMenuBackdrop(save.bg);
    dimView(ctx, "rgba(18,14,44,0.34)");
    var x = colX();
    var ty = contentTop();
    var title = t('ency.title');
    var tw = hudWidth(title, "M") + 12;
    var titlePad = localizedTextEnabled(title) ? 6 : 3;
    var th = HUD_M.height + 2 * titlePad;
    var hx = Math.round(LW / 2 - tw / 2);
    box(ctx, hx, ty, tw, th, C.navy, C.cream);
    hudText(ctx, title, LW / 2, ty + titlePad, HUDCOL.main, "M", "center");
    markBox("header", hx, ty, tw, th);
    var tabs = [
      { id: "heroes", label: t('ency.heroes') },
      { id: "mobs", label: t('ency.mobs') },
      { id: "maps", label: t('ency.maps') },
      { id: "bonuses", label: t('ency.bonuses') },
      { id: "leagues", label: t('menu.leagues') }
    ];
    var gap = 2, tabY = ty + th + 4;
    var fullRow = tabs.every(tab => tinyWidth(tab.label) <= Math.floor((152 + gap) / tabs.length) - gap - 4);
    var tabH = fullRow ? HUD_S.height + 4 : 17;
    for (var ti = 0; ti < tabs.length; ti++) {
      var tb = tabs[ti];
      var lastRow = !fullRow && ti >= 3;
      var slot = lastRow ? ti - 3 : ti;
      var step = (152 + gap) / (fullRow ? tabs.length : lastRow ? 2 : 3);
      var tx = x + Math.round(slot * step), tabW = x + Math.round((slot + 1) * step) - tx - gap;
      var rowY = tabY + (lastRow ? tabH + gap : 0);
      var on = encyTab === tb.id;
      var hid = "ency:tab:" + tb.id;
      var textColor = on ? HUDCOL.accent : HUDCOL.main;
      if (!fullRow) {
        var size = TYPE.M * Math.min(1, (tabW - 6) / Math.max(1, textWidth(tb.label, TYPE.M)));
        btn(hid, tx, rowY, tabW, tabH, on ? "#2a2050" : "#1a1430", tb.label, textColor, size, on ? C.gold : C.cream);
      } else {
        addHit(hid, tx, rowY, tabW, tabH, tb.label);
        markBox(hid, tx, rowY, tabW, tabH);
        box(ctx, tx, rowY, tabW, tabH, on ? "#2a2050" : "#1a1430", on ? C.gold : C.cream);
        drawTiny(ctx, tb.label, tx + tabW / 2, rowY + Math.floor((tabH - 5) / 2), textColor, "center");
      }
    }
    var items = encyTab === "leagues" ? [] : encyItems();
    var top = tabY + (fullRow ? tabH : 2 * tabH + gap) + 4;
    var hint = encyHintMode();
    if (encyCard < 0 && encyTab !== "bonuses" && encyTab !== "leagues") {
      if (hint === "G") {
        var vis = (window as any).__encyVis;
        var ga = (vis && vis.a >= 0) ? vis.a + 1 : 1;
        var gb = (vis && vis.b >= 0) ? vis.b + 1 : Math.min(6, items.length);
        hudText(ctx, t('ency.page_count', { from: ga, to: gb, total: items.length }), LW / 2, top, HUDCOL.secondary, "S", "center");
      } else {
        hudText(ctx, t('ency.opened', { n: encyOpenCount(items), total: items.length }), LW / 2, top, HUDCOL.secondary, "S", "center");
      }
      top += HUD_S.line + 2;
      if (hint === "E" && items.length > 6) {
        var ew = hudWidth("Ещё", "S");
        hudText(ctx, "Ещё", LW / 2 - 4, top, HUDCOL.secondary, "S", "center");
        drawEncyChevron(LW / 2 + Math.round(ew / 2) + 1, top + 2);
        top += HUD_S.line + 1;
      }
    }
    var btnH = 22;
    var barLip = 3;
    var barH = btnH + barLip * 2;
    /* Bottom gap matches the column's side margin, plus the Mini App home-indicator inset. */
    var sidePad = x;
    var botSafe = Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1));
    var botPad = sidePad + botSafe;
    var barY = LH - botPad - barH;
    /* Clip and layout above the Back bar, with a 4 px gap, so the last row never overlaps the button. */
    var bot = barY - 4;
    if (encyTab === "leagues") drawLeagueThresholds(x, top);
    else if (encyCard >= 0) drawEncyDetail(x, top, bot);
    else drawEncyGrid(x, top, bot, bot);
    /* The full-width bar is the Back button: one frame, centred label, press on the whole bar.
       The peeking row is clipped under this bar (drawn after the grid). */
    encyBtn("back", x, barY, 152, barH, t('common.back'));
    drawFlash();
  }
  function loadLeagueThresholds() {
    if (leagueThresholds || leagueThresholdsLoading) return;
    leagueThresholdsLoading = true;
    PROFILE.rankedMinimums().then(function (res: any) {
      leagueThresholdsLoading = false;
      if (res.ok && res.data && res.data.minimums) {
        leagueThresholds = res.data.minimums;
        leagueRulesData = res.data.rules ?? leagueRulesData;
      }
    });
  }
  function drawLeagueThresholds(x: number, y: number) {
    hudText(ctx, t('league.minimums'), LW / 2, y + 4, HUDCOL.accent, "S", "center");
    y += 18;
    if (!leagueThresholds) {
      drawText(ctx, t(leagueThresholdsLoading ? 'league.loading' : 'league.unavailable'), LW / 2, y + 8, TYPECOL.muted, TYPE.M, "center");
      if (!leagueThresholdsLoading) btn("ency:league-retry", x + 26, y + 24, 100, 19, C.navy, t('common.retry'));
      return;
    }
    for (var key of Object.keys(leagueThemes)) {
      box(ctx, x, y, 152, 15, C.navy, leagueThemes[key].accent);
      drawText(ctx, t('league.' + key), x + 5, y + 4, TYPECOL.primary, TYPE.M, "left");
      drawText(ctx, String(leagueThresholds[key]), x + 146, y + 4, leagueThemes[key].accent, TYPE.M, "right");
      y += 17;
    }
    var lines = typeLines(leagueRequirement(), "M", 140);
    box(ctx, x, y + 3, 152, 10 + lines.length * 9, C.navy, "#5a4a72");
    for (var i = 0; i < lines.length; i++) drawText(ctx, lines[i], LW / 2, y + 8 + i * 9, TYPECOL.primary, TYPE.M, "center");
  }

  function drawLobby() { /* UI only: bot lobby now, online room UI can hook here later */
    drawMenuBackdrop(menuMap());
    dimView(ctx, "rgba(18,14,44,0.32)");
    var x = colX();
    var hdLobby = header(t('lobby.with_bots'), TYPE.M);
    var ps = lobbyNames();
    var row0 = hdLobby.bottom + 4;
    var slotH = 36, slotGap = 2;
    for (var i = 0; i < ps.length; i++) {
      var y = row0 + i * (slotH + slotGap);
      markBox("slot" + i, x, y, 152, slotH);
      box(ctx, x, y, 152, slotH, i === 0 ? "#2a2050" : C.navy, i === 0 ? C.gold : C.cream);
      ctx.imageSmoothingEnabled = false;
      drawPortrait(ctx, ps[i].kind, x + 2, y + 2, 1);
      drawText(ctx, ps[i].name, x + 40, y + 6, TYPECOL.primary, TYPE.M, "left");
      drawText(ctx, ps[i].tag, x + 40, y + 18, i === 0 ? TYPECOL.accent : TYPECOL.muted, TYPE.M, "left");
      drawText(ctx, CHARS[ps[i].kind].abName, x + 148, y + 14, TYPECOL.muted, TYPE.M, "right");
    }
    var my = row0 + 4 * (slotH + slotGap) + 6;
    btn("lmap:prev", x, my, 20, 18, "#1a1430", "<", TYPECOL.primary);
    btn("lmap:next", x + 132, my, 20, 18, "#1a1430", ">", TYPECOL.primary);
    box(ctx, x + 22, my, 108, 18, C.navy, C.cream);
    drawText(ctx, t('lobby.map', { name: mapInfo(lobbyMap).name }), LW / 2, my + 6, TYPECOL.accent, TYPE.M, "center");
    btn("go", x, Math.max(my + 28, LH - 66), 152, 26, C.mint, t('lobby.start'), TYPECOL.ink, TYPE.L);
    btn("back", x + 26, LH - 34, 100, 22, C.navy, t('common.back'));
  }
  function lobbyNames() {
    var out: any[] = [{ kind: save.char, look: lookNow(), name: CHARS[save.char].name, tag: t('lobby.you') }];
    var bk = botKinds(save.char);
    for (var k = 0; k < bk.length; k++) out.push({ kind: bk[k], look: makeLook(bk[k], "base", "none"), name: t('lobby.bot_number', { n: k + 1 }), tag: CHARS[bk[k]].name });
    return out;
  }

  /* v1.0 menu hop (start screen, shop): time-based, float height (drawJumper snaps it to the device pixel),
     ground beat squash -> crouch, then a parabola with the 64-px transition frames up -> apex -> fstart -> fall. */
  function menuNow() { return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now(); }
  /* v1.0 menu demo jump: the game's own jump on a tiny demo platform - 50 Hz sim with GRAVITY / JUMP_V and the
     landing squash, poses from animPose (same 64-px state machine and frames as in play). Only the height is
     scaled to the room the menu has (shape and timing are the game's); drawn interpolated between sim ticks
     and snapped to device pixels by drawJumper. */
  // Let the menu sprite stay planted for each ground pose before the next bounce.
  const demoGroundTicks = 4;
  var demoP: any = { y: 0, prevY: 0, vy: JUMP_V, squash: demoGroundTicks, look: null }, demoAcc = 0, demoLast = -1;
  function demoHop(look: any, room: number) {
    var now = menuNow();
    if (demoLast < 0 || now - demoLast > 250) { demoLast = now; demoAcc = 0; }
    demoAcc += (now - demoLast) / 1000; demoLast = now;
    if (!demoP.look || demoP.look.id !== look.id) demoP.look = look;
    var n = 0;
    while (demoAcc >= STEP && n < 10) {
      demoAcc -= STEP; n++;
      demoP.prevY = demoP.y;
      if (demoP.squash > 0) { demoP.squash--; continue; }
      demoP.vy = Math.min(demoP.vy + GRAVITY, 6.5);
      demoP.y += demoP.vy;
      if (demoP.vy > 0 && demoP.y >= 0) {
        demoP.y = 0;
        demoP.squash = demoGroundTicks;
        demoP.vy = JUMP_V;
        animSt?.delete(demoP);
      }
    }
    if (demoP.squash > 0) {
      return { hop: 0, pose: demoP.squash > demoGroundTicks / 2 ? "squash" : "crouch" };
    }
    var yi = demoP.prevY + (demoP.y - demoP.prevY) * clamp(demoAcc / STEP, 0, 1);
    return { hop: Math.max(0, -yi) / JUMP_H * room, pose: animPose(demoP, now) };
  }
  function menuHeroY(id: string, pose: string, scale: number, feet: number) {
    // Pose cells can have different transparent padding under the feet.
    const box = spriteFrameBox(id, pose);
    const padding = box ? (box.fh - box.maxY - 1) * heroArtH(id, scale) / box.fh : 0;
    return feet - 16 * scale + padding;
  }
  const menuHeroAnchors = new Map<string, number>();
  const menuPoses = ["squash", "crouch", "up", "apex", "fstart", "fall"];
  function drawMenuHero(target: Ctx, center: number, feet: number, room: number, still: boolean,
      heroIndex?: number, scale = 6, frame?: { hop: number; pose: string }, previewSkin?: string) {
    const kind = heroIndex ?? save.char;
    const look = previewSkin === undefined ? lookNow(kind) : makeLook(kind, undefined, undefined, previewSkin);
    const sample = frame || (still ? { hop: 0, pose: "idle" } : demoHop(look, room));
    if (stagingPlayArt && !heroSprite(look.id)) return { ...sample, hero: look.id };
    const key = look.id + ":" + scale;
    let offset = menuHeroAnchors.get(key);
    if (offset === undefined) {
      offset = Math.round(menuPoses.reduce((sum, pose) => sum + jumperXForCenter(0, look.id, pose, scale), 0) / menuPoses.length);
      menuHeroAnchors.set(key, offset);
    }
    const x = still ? jumperXForCenter(center, look.id, "idle", scale) : center + offset;
    const locked = heroIndex !== undefined && !heroOwned(heroIndex);
    drawJumperRaw(target, x, menuHeroY(look.id, sample.pose, scale, feet - sample.hop), look, 1,
      sample.pose, false, true, scale, "play", locked, 0, heroIndex === undefined ? "home" : true);
    return { ...sample, hero: look.id };
  }
  function menuHop(periodMs: number, H: number) {
    var ph = (menuNow() % periodMs) / periodMs, G = 0.14;
    if (ph < G) return { hop: 0, pose: ph < G * 0.5 ? "squash" : "crouch" };
    var sF = (ph - G) / (1 - G), v = 1 - 2 * sF;
    return { hop: H * 4 * sF * (1 - sF), pose: v > 0.4 ? "up" : v > -0.2 ? "apex" : v > -0.5 ? "fstart" : "fall" };
  }
  function poseOf(p: any) {
    if (!(p.domeT > 0) && (p.abFx > 0 || p.poundT > 0 || p.dashT > 0 || p.hookN > 0 || p.wall || p.teleFx > 10)) return "ability";
    if (p.squash > 3) return "squash";
    if (p.vy < -2.2) return "up";
    if (p.vy > 1.5) return "fall";
    return "idle";
  }
  /* v1.0 render-only animation state machine for the 64-px heroes (physics untouched; whole-frame swaps).
     land: squash(land) ~35 ms -> crouch ~35 ms -> up(rise);  rising: up while vy < -0.6 (enter at < -1.2);
     top: apex (|vy| small) -> fstart ~80 ms -> fall (enter at vy > 0.9, leave below 0.3);
     every non-forced change waits ANIM_HOLD ms; landing and abilities switch at once. */
  var ANIM_HOLD = 70, ANIM_SQ = 35, ANIM_CR = 35, ANIM_FS = 80;
  var animSt: any = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function hookCastTicks(p: any) { return Math.min(5, Math.ceil(p.hookN * 0.3)); }
  /* v1.0 ability phases (render-only, frames ability/ab2/ab3/ab4 of the 64-px sheet):
     pirate hook: throw -> grab -> pull -> hit (by hookT/hookN); mage tele: cast -> out -> in (teleT) -> land (teleFx);
     knight guard: raise shield -> hold -> impact -> rise. */
  function abSub(p: any, landAge: number) {
    if (p.remote && !p.netPoseKnown) return null; /* Legacy clients relay only the ability flags. */
    var id = p.look && p.look.id;
    if (id === "pirate") {
      if (p.hookN > 0) {
        var cast = hookCastTicks(p);
        return p.hookT < cast ? "ability" : p.hookT < cast + 2 ? "ab2" : "ab3";
      }
      if (p.hookFx > 0) return "ab4";
      return "none";
    }
    if (id === "mage") {
      if (p.teleN > 0) return p.teleT <= 3 ? "ability" : p.teleT <= 6 ? "ab2" : "ab3";
      if (p.abilityRise?.kind === "rune") return "ab3";
      if (p.teleFx > 0) return "ab4";
      return "none";
    }
    if (id === "knight") {
      if (stagingPlayArt && !p.legacyBalance) {
        if (p.abilityRise?.kind === "ram") return "guard-launch";
        if (p.knightGuardT > 0) {
          if (p.abFx > 6) return "guard-activate";
          if (landAge < ANIM_SQ + ANIM_CR || p.squash > 3) return "guard-land";
          return p.vy < -0.65 ? "guard-rise" : "guard-fall";
        }
      }
      if (p.knightGuardT > 0) return p.abFx > 10 ? "ab2" : "ability";
      if (p.ramFx > 14) return "ab3";
      if (p.abilityRise?.kind === "ram" || (p.ramFx > 0 && (p.vy || 0) < -1)) return "ab4";
      return "none";
    }
    return null;
  }
  function animPose(p: any, now: number, tempo = 1) {
    var raw = poseOf(p);
    var id = p.look && p.look.id;
    if (!animSt || !(typeof HERO64 !== "undefined" && HERO64[id])) return raw;
    const landAge = p.remote && p.netLandAt <= now ? (now - p.netLandAt) * tempo : Infinity;
    const contact = landAge < ANIM_SQ + ANIM_CR ? landAge < ANIM_SQ ? "squash" : "crouch" : "";
    var sub = abSub(p, landAge);
    /* A phased ability supplies its own active/recovery poses. */
    if (sub === "none" && raw === "ability") raw = (p.squash || 0) > 3 ? "squash" : "idle";
    var a = animSt.get(p);
    if (!a) {
      var initial = sub && sub !== "none" ? sub : contact || (raw === "idle" ? "apex" : raw);
      a = { pose: initial, t: now, sq: p.squash || 0 };
      animSt.set(p, a);
      return a.pose;
    }
    var dt = (now - a.t) * tempo, vy = p.vy || 0;
    var landed = (p.squash || 0) > a.sq && (p.squash || 0) >= 4;
    a.sq = p.squash || 0;
    var air = vy < -1.2 ? "up" : vy > 0.9 ? "fstart" : "apex";
    var next = a.pose, forced = false;
    if (sub && sub !== "none") { next = sub; forced = true; }
    else if (raw === "ability") { next = "ability"; forced = true; }
    else if (contact) { next = contact; forced = true; }
    else if (landed && landAge === Infinity) { next = "squash"; forced = true; }
    else switch (a.pose) {
      case "ability": case "ab2": case "ab3": case "ab4":
      case "guard-activate": case "guard-rise": case "guard-fall": case "guard-land": case "guard-launch":
        next = air; forced = true; break;
      case "squash": if (dt >= ANIM_SQ) { next = "crouch"; forced = true; } break;
      case "crouch": if (dt >= ANIM_CR) { next = air; forced = true; } break;
      case "up": if (vy > -0.6) next = vy > 0.9 ? "fstart" : "apex"; break;
      case "apex": if (vy > 0.9) next = "fstart"; else if (vy < -1.2) next = "up"; break;
      case "fstart": if (dt >= ANIM_FS) { next = vy > 0.3 ? "fall" : vy < -1.2 ? "up" : "apex"; forced = true; } break;
      case "fall": if (vy < -1.2) next = "up"; else if (vy < 0.3) next = "apex"; break;
      default: next = air;
    }
    if (next !== a.pose && (forced || dt >= ANIM_HOLD)) { a.pose = next; a.t = now; }
    return a.pose;
  }
  function goalLine(y: number, label: string) {
    if (y < -8 || y > LH + 8) return;
    var yy = Math.round(y);
    for (var x = viewX0(); x < LW + VIEW_PAD; x += 4) { var on = ((x - viewX0()) >> 2) % 2 === 0; rect(ctx, x, yy, 4, 1, on ? C.cream : "#162040"); rect(ctx, x, yy + 1, 4, 1, on ? "#162040" : C.cream); }
    var tw = textWidth(label, TYPE.M) + 6;
    rect(ctx, 3, yy - 11, tw + 2, 11, INK); rect(ctx, 4, yy - 10, tw, 9, "#162040");
    drawText(ctx, label, 4 + tw / 2, yy - 9, TYPECOL.accent, TYPE.M, "center");
  }
  function recLine(y: number, label: string) {
    if (y < -8 || y > LH + 8) return;
    var yy = Math.round(y);
    ctx.globalAlpha = 0.7;
    for (var x = viewX0(); x < LW + VIEW_PAD; x += 2) rect(ctx, x, yy, 1, 1, C.cream);
    ctx.globalAlpha = 1;
    var tw = textWidth(label, TYPE.M) + 6, lx = LW - tw - 5;
    rect(ctx, lx - 1, yy - 11, tw + 2, 11, INK); rect(ctx, lx, yy - 10, tw, 9, "#162040");
    drawText(ctx, label, lx + tw / 2, yy - 9, TYPECOL.primary, TYPE.M, "center");
  }
  function drawReadyPip(me: any, sy: number) {
    var dbg: any = (window as any).__dbg || {}; var pp = dbg.ring && dbg.ring.pop != null ? dbg.ring.pop : popT;
    if (!heroHasAb(me) || pp < 0 || pp >= 36) return;
    var x = Math.round(me.x + PW / 2) - 2, y = Math.round(sy) - 9;
    rect(ctx, x + 1, y, 1, 1, "#3a6848"); rect(ctx, x, y + 1, 3, 1, "#3a6848"); rect(ctx, x + 1, y + 2, 1, 1, "#3a6848"); rect(ctx, x + 1, y + 1, 1, 1, "#d8e8d0");
  }
  /* v1.0: one copy only, placed by its centre; near an edge it overhangs into the side pad / off screen
     instead of showing two halves (left + right) at once. Render-only, sim wrap unchanged. */
  function wrapDrawX(x: number, wdt: number) {
    var c = x + wdt / 2;
    return c < 0 ? x + LW : c >= LW ? x - LW : x;
  }
  function withWrapX(x: number, wdt: number, fn: any) { fn(wrapDrawX(x, wdt)); }
  function drawFaceMark(x: number, y: number, look: any, alive: boolean) {
    x = Math.round(x); y = Math.round(y);
    var hood = (look && look.hood) || "#c890ff";
    var skin = (look && look.skin) || "#f0c8a0";
    rect(ctx, x, y, 8, 8, "#000000");
    rect(ctx, x + 1, y + 1, 6, 3, hood);
    rect(ctx, x + 1, y + 4, 6, 3, skin);
    rect(ctx, x + 2, y + 5, 1, 1, "#000000");
    rect(ctx, x + 5, y + 5, 1, 1, "#000000");
    if (!alive) rect(ctx, x + 1, y + 1, 6, 6, "rgba(0,0,0,0.45)");
  }
  function drawRankColumn(w: any) {
    if (!w || w.mode !== "squad" || !w.players || w.players.length < 2) return;
    var list = w.players.slice().sort(function (a: any, b: any) {
      var dm = metersOf(b) - metersOf(a);
      return dm || (a.id - b.id);
    });
    var watching = !!(w.net && w.players[0] && !w.players[0].alive);
    var watch = watching ? w.watchP : null;
    var pb = pauseBox();
    /* Keep the watched portrait clear of the network status under the main HUD. */
    var x = pb.x + pb.w - 13, y0 = hudY(26), step = 14;
    if (watching) y0 = Math.max(y0, 48);
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var target = y0 + i * step;
      var cur = rankY[p.id];
      if (cur == null) cur = target;
      var next = cur + (target - cur) * 0.35;
      if (Math.abs(target - next) < 1) next = target;
      rankY[p.id] = next;
      var iy = Math.round(next);
      var isWatch = !!(watch && (p === watch || p.id === watch.id || (watch.pid != null && p.pid === watch.pid)));
      var mark = watching ? isWatch : p.id === 0;
      if (watching && !isWatch) ctx.globalAlpha = 0.45;
      drawFaceMark(x, iy, p.look, !!p.alive);
      ctx.globalAlpha = 1;
      if (mark) {
        rect(ctx, x - 1, iy - 1, 10, 1, C.gold);
        rect(ctx, x - 1, iy + 8, 10, 1, C.gold);
        rect(ctx, x - 1, iy, 1, 8, C.gold);
        rect(ctx, x + 8, iy, 1, 8, C.gold);
        /* Small left marker so the watched portrait is obvious at a glance. */
        rect(ctx, x - 4, iy + 3, 2, 2, C.gold);
      }
      if (!p.alive) {
        for (var d = 1; d < 11; d++) {
          rect(ctx, x + d, iy + d, 1, 1, "#a84848");
          rect(ctx, x + 11 - d, iy + d, 1, 1, "#a84848");
        }
      }
    }
  }
  const abilityHudIconSize = 18, abilityHudIconGap = 3, abilityHudCoolantWidth = 12;
  function drawPlay(replaying = false) {
    hits = [];
    var w = world, i;
    var reviveAge = w.tick - w.secondLifeAt;
    /* Render-only: snap the camera to a device pixel, as 0.56 did with world-pixel sprite rounds, to avoid shimmer under fractional scale. Physics/camY stay untouched. */
    var me0 = w.players[0];
    var flight = me0 && me0.startBoostFlight;
    var reviving = w.tick < w.secondLifeLaunch;
    const smoothSolo = smoothLocalSolo(w) && !paused && !simHold &&
      !flight && !reviving && me0?.alive && soloRender.tick === w.tick &&
      Math.abs(me0.y - soloRender.y) <= PH * 2 && Math.abs(w.cameraY - soloRender.cameraY) <= PH * 2;
    var blend = (flight || smoothSolo) && !paused && !simHold ? clamp(acc / w.step, 0, 1) : 1;
    if (reviving) VIEW_SHIFT = Math.min(VIEW_BOT, w.secondLifeViewShift);
    else if (VIEW_BOT > 0 && me0) {
      /* Look-down: keep the hero's feet >= 20 px above the visible bottom; snap down at once, ease back up 2 px/frame. */
      var lookT = Math.max(0, Math.min(VIEW_BOT, me0.y + PH - w.cameraY + 20 - viewBottom()));
      VIEW_SHIFT = lookT >= VIEW_SHIFT ? lookT : Math.max(lookT, VIEW_SHIFT - 2);
    } else VIEW_SHIFT = 0;
    /* Keep the platform fixed in the world even if Telegram changes its insets during the animation. */
    const cameraY = flight ? lerp(flight.prevCam, w.cameraY, blend) :
      smoothSolo ? lerp(soloRender.cameraY, w.cameraY, blend) : w.cameraY;
    var eye = reviving ? w.secondLifeY - PH - reviveScreenCenterY() : cameraY + VIEW_SHIFT;
    var cam = Math.round(eye * pScaleY) / pScaleY;
    const screenTop = viewTop();
    const worldTop = cam + screenTop, viewEnd = cam + viewY1();
    THREAT = w.players[0] && w.players[0].alive ? { x: w.players[0].x, y: w.players[0].y, w: PW, h: PH } : null;
    var shx = w.shake > 0 ? (w.tick % 2 ? 1 : -1) * Math.ceil(w.shake / 3) : 0;
    ctx.save();
    ctx.translate(shx, 0);
    drawBg(ctx, cam, w.tick, w.map, false, 0, me0 ? me0.maxH / PX_PER_M : 0);
    ctx.save();
    /* Clip in device pixels (ceil left / floor right) so a fractional scale cannot leak a 1 px sliver into the pads. */
    var mclip = ctx.getTransform();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var x0 = Math.ceil(mclip.e - shx * mclip.a + viewX0() * mclip.a - 1e-9);
    var y0 = Math.max(0, Math.floor(mclip.f + screenTop * mclip.d + 1e-9));
    var x1 = Math.floor(mclip.e - shx * mclip.a + (LW + VIEW_PAD) * mclip.a + 1e-9);
    var y1 = Math.floor(mclip.f + viewY1() * mclip.d + 1e-9);
    ctx.beginPath();
    ctx.rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    ctx.clip();
    ctx.setTransform(mclip.a, mclip.b, mclip.c, mclip.d, mclip.e, mclip.f);
    const wind = w.map === "ice" ? visibleWind(w.monsters, cam, me0) : null;
    if (wind && w.freezeMobT <= 0) drawWindField(ctx, wind, cam);
    const limitPull = w.tunedPullFields && (w.map === "space" || w.map === "aqua") && viewEnd - worldTop > PULL_MIN_GAP - 64;
    const pull = limitPull ? visiblePullHazard(w.monsters, worldTop, viewEnd, me0) : null;
    const sceneBlend = !paused && !simHold ? clamp(acc / w.step, 0, 1) : 1;
    const motionBlend = w.freezeMobT > 0 ? 1 : sceneBlend;
    if (w.modernOcean) {
      for (const mob of w.monsters) {
        if (!mob.alive || !mob.oceanCurrent || (limitPull && mob !== pull)) continue;
        const y = mob.y + mob.h / 2;
        if (y + TUNED_WHIRL_RADIUS < worldTop || y - TUNED_WHIRL_RADIUS > viewEnd) continue;
        drawOceanWhirlField(ctx, mob, cam, motionBlend);
      }
    }
    applyPlatContrast(ctx, function () {
      for (i = 0; i < w.platforms.length; i++) {
        var pl = w.platforms[i];
        if (pl.y >= worldTop - 32 && pl.y <= viewEnd + 16) drawPlatform(ctx, pl, cam, w.map, w.tick);
      }
    }, w.map);
    if (showRunGoal() && w.goalM) goalLine(-w.goalM * PX_PER_M - cam, t('score.goal', { n: w.goalM }));
    if (w.recM) recLine(-w.recM * PX_PER_M - cam, t('score.record_line', { n: w.recM }));
    if (showRunGoal() && w.goalM) { var gy = -w.goalM * PX_PER_M - cam; if (gy > viewY0() + 8 && gy < viewY1() - 8) showFirstTimeToast("goal"); }
    if (w.recM) { var ry = -w.recM * PX_PER_M - cam; if (ry > viewY0() + 8 && ry < viewY1() - 8) showFirstTimeToast("record"); }
    for (i = 0; i < w.platforms.length; i++) {
      var brk = w.platforms[i];
      if (brk.type === "break" && !brk.broken) {
        var by2 = brk.y - cam;
        if (by2 > viewY0() + 8 && by2 < viewY1() - 8) { showFirstTimeToast("break"); break; }
      }
    }
    applyCoinContrast(ctx, function () {
      for (let index = 0; index < w.coins.length; index++) {
        const coin = w.coins[index];
        if (!coin.taken && coin.y > worldTop - 8 && coin.y < viewEnd + 4) {
          withWrapX(coin.x, 14, (x: number) => drawCoin64(ctx, x, Math.round(coin.y - cam), w.tick + index * 3));
        }
      }
    });
    for (i = 0; i < w.items.length; i++) {
      var it = w.items[i];
      if (it.y < worldTop - 30 || it.y > viewEnd + 29) continue;
      withWrapX(it.x, 14, function (xx: number) {
        var ox = it.x; it.x = xx; drawItem(ctx, it, cam, w.tick); it.x = ox;
      });
    }
    applyMobContrast(ctx, function () {
      for (i = 0; i < w.monsters.length; i++) {
        var mo = w.monsters[i];
        if (mo.b === "wind" && mo !== wind) continue;
        if (mo.b === "pull" && limitPull && mo !== pull) continue;
        if (mo.deathFxAt) mo = { ...mo, alive: true };
        var mw = (MOBS[mo.kind] && MOBS[mo.kind].w) || 12;
        const animate = mo.alive && (mo.kind === "ashray" || mo.kind === "cinderspirit" ||
          (w.map === "aqua" && (mo.kind === "whirl" || OCEAN_MOB_ART[mo.kind])));
        const mobBlend = animate ? motionBlend : 1;
        const ashray = mo.alive && mo.kind === "ashray" ? ashrayDrawView(mo, mobBlend) : undefined;
        withWrapX(ashray?.x ?? mo.x, mw, function (xx: number) {
          const ox = mo.x;
          mo.x = xx;
          drawMob(ctx, mo, cam, w.map, w.freezeMobT > 0, w.step, mobBlend, ashray);
          mo.x = ox;
        });
      }
    }, w.map);
    for (i = 0; i < w.bullets.length; i++) {
      var bu = w.bullets[i];
      if (bu.y < worldTop - 9 || bu.y > viewEnd + 9) continue;
      withWrapX(bu.x - 2, 5, function (xx: number) {
        var ox = bu.x; bu.x = xx + 2; drawBullet(ctx, bu, cam); bu.x = ox;
      });
    }
    if (flight && flight.tick < START_BOOST_FLIGHT_TICKS) drawStartBoostStreaks(cam, -me0.vy);
    for (var abilityShot of w.abilityShots) drawAbilityShot(ctx, abilityShot, cam, w.tick);
    for (i = 0; i < w.particles.length; i++) {
      var pt = w.particles[i];
      if (pt.y + pt.s < worldTop || pt.y > viewEnd + 1) continue;
      ctx.globalAlpha = clamp(pt.life / pt.max, 0, 1);
      withWrapX(pt.x, pt.s, function (xx: number) { rect(ctx, xx, pt.y - cam, pt.s, pt.s, pt.col); });
    }
    ctx.globalAlpha = 1;
    const waveAge = reviveAge / SECOND_LIFE_TIME_SCALE;
    if (waveAge >= 0 && waveAge < 20) drawSecondLifeWave(w.secondLifeX, w.secondLifeY - cam, waveAge);
    for (var wi = 0; wi < w.players.length; wi++) {
      var wp = w.players[wi];
      drawNinjaWalls(ctx, wp, wp.y - cam, cam, w.tick, wp.id === 0 && !wp.remote, LH);
    }
    const friendlyMatch = w.net && !w.netRanked && !w.netDuel;
    const friendlyElapsedMs = friendlyMatch ? NET.serverNow() - w.netAt : 0;
    const showLocalMarker = !friendlyMatch || (friendlyElapsedMs >= 0 && friendlyElapsedMs < 10_000);
    var tags: any[] = [];
    for (var pi = w.players.length - 1; pi >= 0; pi--) {
      var p = w.players[pi];
      var inFlight = p.id === 0 && flight;
      var sx = inFlight ? lerp(flight.prevX, p.x, blend) : p.x;
      var sy = (inFlight ? lerp(p.prevY, p.y, blend) : p.y) - cam;
      if (p === me0 && smoothSolo) {
        sx = soloRender.x + wrapDx(p.x - soloRender.x) * blend;
        sy = lerp(soloRender.y, p.y, blend) - cam;
      }
      if (sy < screenTop - 22 || sy > viewY1() + 10) continue;
      const ownHero = replaying ? p.pid === duelReplay?.ownPid : p.id === 0;
      const showSkin = ownHero || save.showOtherPlayerSkins;
      const shadowAge = w.tick - p.shadowReviveAt;
      if (p.alive && shadowAge >= 0 && shadowAge < SECOND_LIFE_ANIM) {
        drawShadowRevive(p, wrapDrawX(p.x, PW), sy, shadowAge, showSkin);
        continue;
      }
      if (p.id === 0 && p.alive && reviveAge >= 0 && reviveAge < SECOND_LIFE_ANIM) {
        drawSecondLifeHero(p, wrapDrawX(p.x, PW), sy, reviveAge);
        continue;
      }
      var blink = (w.tick + p.id * 41) % 170 < 6;
      const peerTime = p.remote && w.peerRenderTime;
      var pose = p.alive ? animPose(p, peerTime || w.tick * STEP * 1000, peerTime ? STEP / w.step : 1) : "fall";
      if (inFlight) pose = flight.tick < START_BOOST_FLIGHT_TICKS ? "up" : "squash";
      if (p.alive && p.bubbleLiftT > 0 && p.squash <= 3) pose = "idle";
      const ownLivingHero = !replaying && p.id === 0 && p.alive;
      const measureTop = ownLivingHero && w.mode === "squad" && showLocalMarker;
      var drawHeroAt = function (xx: number) {
        var ox = p.x; p.x = xx;
        let spriteTop: number | undefined;
        /* Render-only: while clinging, face into the field. p.face is used by dash/kick/net, so sim stays as-is. */
        var faceDraw = p.wall === -1 ? 1 : p.wall === 1 ? -1 : p.face;
        drawFxBack(p, sy, cam, pose, faceDraw, w.tick, sceneBlend);
        ctx.save();
        ctx.globalAlpha = !replaying && p.id !== 0 ? remoteAlpha(friendlyMatch) : 1; /* own hero always opaque */
        if (!(w.pullFields && !p.alive && (p.why === "hole" || (w.modernOcean && p.why === "whirl")))) {
          if (p.pullShrink > 0) {
            const x = p.x + PW / 2, y = sy + PH / 2;
            ctx.translate(x, y);
            ctx.scale(1 - p.pullShrink, 1 - p.pullShrink);
            ctx.translate(-x, -y);
          }
          if (stagingPlayArt && p.alive && p.magnetT > 0) {
            ctx.shadowColor = "rgba(255, 54, 75, .72)";
            ctx.shadowBlur = 4 * pScale;
          }
          drawRobotBoost(ctx, p, sy, cam);
          spriteTop = drawRobotOverload(ctx, p, sy, w.tick, faceDraw, measureTop, showSkin) ??
            drawJumper(ctx, p.x, sy, p.look, faceDraw, pose, blink, p.alive, 1, "play", false, p.freezeT, measureTop, showSkin);
        }
        ctx.restore();
        if (p.id === 0 && !replaying) drawReadyPip(p, sy);
        drawFxFront(p, sy, w.tick, pose);
        p.x = ox;
        return spriteTop;
      };
      const spriteTop = drawHeroAt(p.wallT > 0 ? sx : wrapDrawX(sx, PW));
      if (w.mode === "squad" && (!ownLivingHero || showLocalMarker)) {
        const labelY = ownLivingHero
          ? Math.floor(Math.min(sy - 6, spriteTop ?? sy) - 9)
          : Math.round(sy) - 13;
        tags.push({ p: p, x: sx + 6, y: labelY });
      }
    }
    tags.sort(function (a: any, b: any) { return b.y - a.y; });
    for (i = 0; i < tags.length; i++) {
      var tg = tags[i];
      var isMe = !replaying && tg.p.id === 0;
      var tgNm = String(tg.p.name || t('lobby.bot'));
      const isBot = tg.p.bot || tg.p.isBot;
      const watchedPeer = !me0.alive && w.watchP === tg.p && !isBot;
      var label = !tg.p.alive ? t('play.eliminated') : isMe ? "▼" :
        w.netRanked || w.netDuel || watchedPeer ? tgNm.slice(0, 12) :
        stagingPlayArt && isBot ? t('lobby.bot_named', { n: gameBotNumber(tg.p) }) :
        /^(?:БОТ|BOT) \d$/.test(tgNm) ? tgNm : tgNm.slice(0, 3);
      const peerName = !isMe && tg.p.alive;
      if (peerName) {
        ctx.save();
        ctx.font = localeFont(6.5, true);
        ctx.direction = gameDirection();
        tg.w = Math.min(Math.ceil(ctx.measureText(label).width) + 4, LW - 16);
      } else {
        tg.w = textWidth(label, TYPE.M) + 4;
        if (stagingPlayArt && !tg.p.alive) tg.w += 8;
      }
      for (var j = 0; j < i; j++) {
        var o = tags[j];
        if (Math.abs(o.x - tg.x) < (o.w + tg.w) / 2 + 1 && Math.abs(o.y - tg.y) < 10) tg.y = o.y - 10;
      }
      var lx = clamp(tg.x, tg.w / 2 + 1, LW - 12 - tg.w / 2);
      if (peerName) {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 1.15;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#19142a";
        ctx.strokeText(label, lx, tg.y + 5, tg.w - 4);
        ctx.fillStyle = TYPECOL.primary;
        ctx.fillText(label, lx, tg.y + 5, tg.w - 4);
        ctx.restore();
        continue;
      }
      ctx.globalAlpha = isMe ? 0.85 : stagingPlayArt ? 1 : 0.5;
      if (!isMe) rect(ctx, Math.round(lx - tg.w / 2), tg.y, tg.w, 9, "#4a1020");
      if (stagingPlayArt && !tg.p.alive) {
        drawText(ctx, "×", Math.round(lx - tg.w / 2) + 4, tg.y + 1, TYPECOL.danger, TYPE.M, "center");
        lx += 4;
      }
      drawText(ctx, label, lx, tg.y + (isMe ? 2 : 1), tg.p.alive ? (isMe ? TYPECOL.accent : TYPECOL.primary) : TYPECOL.danger, TYPE.M, "center");
      ctx.globalAlpha = 1;
    }
    if (showHitboxes) drawWorldHitboxes(ctx, w, cam);
    ctx.restore();
    ctx.restore();
    if (replaying) return;

    var me = w.players[0];
    var wantPause = !tutorial && !w.startBonusesPending && !w.startBonusesRetry;
    var meter = gameMeters(metersOf(me));
    var pb = pauseBox();
    const showAbility = (!tutorial || TUTORIAL_STEPS[tutorial.lesson] === "ability") && heroHasAb(me);
    const coins = runCoinsCollected(w);
    const coinX = edgePad("left");
    const coinRight = coinX + coinUiSize() + 2 + textWidth(String(coins), TYPE.M);
    const pauseX = pb.x + 3;
    const rowRight = wantPause ? pauseX : LW - edgePad("right");
    const emptySpace = rowRight - coinRight - textWidth(meter, TYPE.M);
    const gaps = 1 + Number(showAbility) + Number(wantPause);
    const trackRoom = Math.floor(emptySpace - 4 * gaps) - abilityHudIconSize - abilityHudIconGap;
    const showCoolant = showAbility && me.coolant && trackRoom >= 10 + abilityHudCoolantWidth;
    const coolantWidth = showCoolant ? abilityHudCoolantWidth : 0;
    const trackWidth = clamp(trackRoom - coolantWidth, 10, 42);
    const abilityWidth = showAbility ? abilityHudIconSize + abilityHudIconGap + trackWidth + coolantWidth : 0;
    const spacing = Math.max(0, (emptySpace - abilityWidth) / gaps);
    const meterX = rowRight - (wantPause ? spacing : 0);
    const hudCenter = Math.round(pb.y + pb.h / 2);
    const hudTextY = hudCenter - hudTextCenterOffset();
    coinsLabel(coinX, hudTextY, coins);
    drawTextO(ctx, meter, meterX, hudTextY, TYPECOL.primary, "right");
    if (showAbility) drawAbilityCharge(me, hudCenter, Math.round(coinRight + spacing), trackWidth, coolantWidth);
    drawRankColumn(w);
    if (wantPause) {
      addHit("pause", pb.x, pb.y, pb.w, pb.h);
      const x = pauseX, y = hudCenter - 8;
      rect(ctx, x + 1, y, 14, 16, INK);
      rect(ctx, x, y + 1, 16, 14, INK);
      rect(ctx, x + 1, y + 1, 14, 14, pressId === "pause" ? "#3a4a7a" : "#1a1430");
      rect(ctx, x + 2, y + 2, 12, 1, "#453b56");
      if (w.netRanked) drawTextO(ctx, "×", x + 8, hudTextY, C.cream, "center");
      else {
        rect(ctx, x + 5, hudCenter - 4, 2, 8, C.cream);
        rect(ctx, x + 9, hudCenter - 4, 2, 8, C.cream);
      }
    }
    drawBonusHud(me);
    const bonusNotice = stageBonusStatus ? null : runBonusNotice(w);
    if (bonusNotice) {
      const label = t(bonusNotice.key);
      const labelWidth = textWidth(label, TYPE.M) + 25, labelY = hudY(28);
      const labelX = Math.round((LW - labelWidth) / 2);
      box(ctx, labelX, labelY, labelWidth, 15, C.navy, C.mint);
      drawItemIcon64(bonusNotice.item.stock, labelX + 3, labelY + 2, 11);
      drawText(ctx, label, labelX + 17, labelY + 4, TYPECOL.mint, TYPE.M, "left");
    }
    /* Floating/intro hint plaques (break, ability names, tap tutorial) are disabled for v1.0. */
    if ((w.fallWarn || w.liftWarn) && !paused) {
      if ((ui >> 2) % 2) {
        ctx.globalAlpha = w.fallWarn ? 0.9 : 0.6;
        rect(ctx, 0, viewBottom() - 4, LW, 4, C.red);
        var cxw = Math.round(LW / 2);
        rect(ctx, cxw, viewBottom() - 12, 2, 2, C.cream);
        rect(ctx, cxw - 2, viewBottom() - 10, 6, 2, C.cream);
        rect(ctx, cxw - 4, viewBottom() - 8, 10, 2, C.cream);
        ctx.globalAlpha = 1;
      }
      /* liftWarn keeps the edge flash, without the «ЛЕЗЬ ВВЕРХ» text plaque. */
    }
    if (!stageBonusRetryDialog && w.startBonusesRetry && !paused) {
      dimView(ctx, "rgba(8,6,20,0.55)");
      var retryX = colX(), retryY = Math.round((viewY0() + viewY1() - 66) / 2);
      box(ctx, retryX, retryY, 152, 66, C.navy, C.gold);
      drawText(ctx, t('run_bonuses.retry_title'), LW / 2, retryY + 9, TYPECOL.primary, TYPE.M, "center");
      btn("bonuses:retry", retryX + 8, retryY + 23, 136, 17, C.mint, t('shop.retry'), TYPECOL.ink);
      btn("menu", retryX + 8, retryY + 43, 136, 17, C.navy, t('common.menu'));
    }
    pauseLay.length = 0;
    if (paused && !stagePauseDialog) {
      hits = [];
      if (resumeCd > 0) {
        drawText(ctx, String(resumeCd), LW / 2, Math.round((viewY0() + viewY1()) / 2 - 4),
          TYPECOL.primary, TYPE.M, "center");
        return;
      }
      dimView(ctx, "rgba(8,6,20,0.55)");
      var px = colX();
      var land = landPause;
      var top = Math.round(LH / 2 - (land ? 78 : 64));
      var panelH = land ? 150 : 128;
      box(ctx, px, top, 152, panelH, C.navy, C.gold);
      drawBig(ctx, t('play.pause'), LW / 2, top + 8, C.gold, 2, "center", INK);
      var py = top + 28;
      if (land) {
        drawText(ctx, t('play.rotate'), LW / 2, py, TYPECOL.primary, TYPE.M, "center");
        py += 14;
      }
      volRow("vol", px + 8, py, 136, t('settings.volume'), masterVol, audioOn);
      py += 28;
      if (land) btn("menu", px + 10, py, 132, 22, C.navy, t('common.menu'));
      else {
        btn("resume", px + 10, py, 132, 22, C.mint, t('play.resume'), TYPECOL.ink);
        btn("menu", px + 10, py + 26, 132, 22, C.navy, t('common.menu'));
      }
      pauseLay = hits.filter(function (h: any) {
        return h.id === "vol" || h.id === "vol:mute" || h.id === "resume" || h.id === "menu";
      });
    }
  }
  function drawHookLine(rx: number, ry: number, hx: number, hy: number) {
    const dx = hx - rx, dy = hy - ry;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    const acrossX = Math.abs(dy) >= Math.abs(dx) ? 1 : 0;
    const acrossY = 1 - acrossX;
    ctx.beginPath();
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(rx + dx * step / steps), y = Math.round(ry + dy * step / steps);
      ctx.rect(x - 1, y - 1, 3 + acrossX, 3 + acrossY);
    }
    ctx.fillStyle = "#38231f";
    ctx.fill();
    for (let step = 0; step <= steps; step++) {
      const x = rx + dx * step / steps, y = ry + dy * step / steps;
      const light = step % 6 < 3;
      rect(ctx, x, y, 1, 1, light ? "#f0ce96" : "#9f6944");
      rect(ctx, x + acrossX, y + acrossY, 1, 1, light ? "#a37046" : "#dbae75");
    }
    rect(ctx, hx - 2, hy - 2, 5, 4, INK);
    rect(ctx, hx - 1, hy, 3, 1, "#b8c4d0");
    rect(ctx, hx - 1, hy - 2, 1, 2, "#e5e9ed");
    rect(ctx, hx + 1, hy - 2, 1, 2, "#b8c4d0");
  }
  function drawSecondLifeWave(x: number, y: number, age: number) {
    var r = 8 + age * 18;
    ctx.save();
    ctx.globalAlpha = 0.85 * (1 - age / 20);
    for (var i = 0; i < 60; i++) {
      var a = i * Math.PI / 30, sx = Math.cos(a), sy = Math.sin(a);
      var px = x + sx * r, py = y + sy * r;
      if (px < viewX0() - 8 || px > LW + VIEW_PAD + 8 || py < viewY0() - 8 || py > viewY1() + 8) continue;
      rect(ctx, px, py, sx * sx > 0.5 ? 2 : 5, sx * sx > 0.5 ? 5 : 2, i % 3 ? "#ffc774" : "#fff0bf");
      rect(ctx, px - sx * 6, py - sy * 6, 2, 2, "#cd8259");
    }
    ctx.restore();
  }
  function drawShadowRevive(p: any, x: number, y: number, elapsed: number, showSkin: boolean) {
    const cx = x + PW / 2, feet = y + PH;
    const age = elapsed / SECOND_LIFE_TIME_SCALE;
    const reveal = clamp((age - 5) / (SECOND_LIFE_BASE_WINDUP - 5), 0, 1);
    const fade = 1 - clamp((age - SECOND_LIFE_BASE_WINDUP) / SECOND_LIFE_BASE_RECOVERY, 0, 1);
    const radius = Math.min(1, age / 7) * fade;
    ctx.save();
    if (radius > 0) {
      ctx.globalAlpha = 0.82 * fade;
      ctx.fillStyle = "#24132e";
      ctx.beginPath();
      ctx.ellipse(cx, feet + 2, 23 * radius, 5 * radius, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5 + age * .13;
        const dx = Math.cos(angle) * (9 + 12 * (1 - reveal));
        const dy = Math.sin(angle) * 5 - (i % 4 + 1) * age * .6;
        rect(ctx, cx + dx, feet + dy, i % 3 ? 2 : 3, 2, i % 2 ? "#6d498c" : "#b99ae1");
      }
    }
    ctx.globalAlpha = 1;
    if (reveal > 0) {
      ctx.beginPath();
      ctx.rect(cx - 30, feet - 40 * reveal, 60, 40 * reveal + 3);
      ctx.clip();
      const pose = age < 16 ? "crouch" : elapsed < SECOND_LIFE_WINDUP ? "ability" : "up";
      drawJumper(ctx, x, y + 8 * (1 - reveal), p.look, p.face, pose, false, true, 1, "play", false, undefined, false, showSkin);
    }
    ctx.restore();
  }
  /* Pose changes use the existing PNG frames. Effects are anchored to the feet so the last pose
     hands back to the normal jump without moving the player sprite or hitbox. */
  var REVIVE_POSES: Record<string, [number, string][]> = {
    pilot: [[4, "ko"], [10, "crouch"], [19, "ability"]],
    pirate: [[4, "ko"], [9, "ability"], [14, "ab2"], [19, "ab3"], [24, "ab4"]],
    ninja: [[4, "ko"], [11, "crouch"], [18, "ability"]],
    robot: [[6, "ko"], [11, "crouch"], [18, "ability"]],
    mage: [[5, "ko"], [12, "ab3"], [14, "ab4"], [19, "ability"]],
    knight: [[4, "ko"], [10, "crouch"], [14, "ab3"], [20, "ab4"]],
  };
  function drawSecondLifeHero(p: any, x: number, y: number, elapsed: number) {
    var hero = p.look.id, face = p.face < 0 ? -1 : 1;
    var cx = x + PW / 2, feet = y + PH;
    const poseLaunch = 14;
    const age = elapsed < SECOND_LIFE_WINDUP
      ? Math.floor(elapsed * poseLaunch / SECOND_LIFE_WINDUP)
      : poseLaunch + Math.floor((elapsed - SECOND_LIFE_WINDUP) / SECOND_LIFE_TIME_SCALE);
    var poses = REVIVE_POSES[hero] || REVIVE_POSES.pilot;
    var pose = poses.find(function (frame) { return age < frame[0]; })?.[1] || "up";
    var lift = Math.max(0, age - poseLaunch);
    if (hero === "pirate" && age >= 4 && age < 24) {
      var hand = (PIRATE_HOOK_ART[pose] || PIRATE_HOOK_ART.ability).hand;
      var reach = Math.min(1, (age - 4) / 7, (24 - age) / 8);
      var rx = cx + face * (hand[0] * 0.5 - SPR_AX), ry = feet - ART64.cell.h * 0.5 + hand[1] * 0.5;
      drawHookLine(rx, ry, rx + face * 25 * reach, ry - (7 + age) * reach);
    } else if (hero === "pilot" && age >= 9 && lift < 13) {
      var flame = fx64Sheet("rocketFlame");
      if (flame) {
        var length = Math.round(2 + 9 * Math.sin(Math.PI * (age - 9) / 18));
        ctx.drawImage(flame, ((age >> 1) % 4) * 24, 0, 24, 36, Math.round(cx - 6), Math.round(feet - 2), 12, length);
      }
    } else if (hero === "ninja" && age >= 6 && lift < 13) {
      var drift = age - 6;
      var shadowX = x - face * Math.round(drift * 0.8);
      ctx.save();
      ctx.globalAlpha = Math.min(0.7, (13 - lift) / 14);
      drawJumper(ctx, shadowX, y + Math.min(14, lift * 2), p.look, face, pose, false, true, 1, "play", true);
      ctx.restore();
      for (var n = 0; n < 7; n++) {
        var nx = cx + (n - 3) * (2 + drift * 0.24), ny = feet - ((n * 3 + drift) % 13);
        rect(ctx, nx, ny, 2, 2, n % 2 ? "#a55d70" : "#e2adac");
      }
    } else if (hero === "mage" && age < 27) {
      var portal = Math.min(1, (age + 1) / 6, (27 - age) / 8);
      for (var m = 0; m < 22; m++) {
        var ma = m * Math.PI / 11 + age * 0.13;
        var mx = cx + Math.cos(ma) * 18 * portal, my = feet - 14 + Math.sin(ma) * 21 * portal;
        rect(ctx, mx, my, m % 3 ? 1 : 2, 2, m % 3 ? "#bd89eb" : "#f3cef2");
      }
    }
    if (hero === "robot" && age >= 3 && age < 27) {
      var scan = feet - 30 + Math.min(29, (age - 3) * 2);
      var spread = 13 + Math.floor(lift * 0.7);
      rect(ctx, cx - spread, feet - 32, 1, 30, "#775cc1");
      rect(ctx, cx + spread, feet - 32, 1, 30, "#775cc1");
      for (var side = -1; side <= 1; side += 2) {
        var edge = cx + side * spread;
        rect(ctx, edge - (side < 0 ? 0 : 5), feet - 32, 6, 2, "#a8a0eb");
        rect(ctx, edge - (side < 0 ? 0 : 5), feet - 3, 6, 2, "#a8a0eb");
      }
      drawJumper(ctx, x, y, p.look, face, pose, false, true, 1, "play");
      if (age < 19) rect(ctx, cx - spread, scan, spread * 2 + 1, 1, "#b3f0ed");
    } else drawJumper(ctx, x, y, p.look, face, pose, false, true, 1, "play");
    if (hero === "knight" && age >= 8 && age < 24) {
      var step = age - 8;
      for (var k = 0; k < 8; k++) {
        var dir = k % 2 ? 1 : -1, size = k % 3 ? 2 : 3;
        var kx = cx + dir * (7 + step * (0.6 + (k % 4) * 0.25));
        var ky = feet + lift * 3 - (k % 4) * 2 - step * 0.22;
        rect(ctx, kx, ky, size, 1, k % 3 ? "#d28555" : "#ffe8a0");
      }
    }
  }
  function drawPirateHook(p: any, sy: number, cam: number, pose?: string, faceDraw?: number) {
    var art = PIRATE_HOOK_ART[pose || ""] || PIRATE_HOOK_ART.ability;
    var cx = p.x + PW / 2;
    var rx = cx + (faceDraw || 1) * (art.hand[0] * 0.5 - SPR_AX);
    var ry = sy + PH - ART64.cell.h * 0.5 + art.hand[1] * 0.5;
    var tx = cx + wrapDx(p.htx + PW / 2 - cx);
    var ty = p.hty - cam + PH + (p.hookMob ? p.hookMob.h / 2 : 0);
    var cast = Math.min(1, p.hookT / hookCastTicks(p));
    var hx = lerp(rx, tx, cast), hy = lerp(ry, ty, cast) - 12 * cast * (1 - cast);
    drawHookLine(rx, ry, hx, hy);
    if (Math.min(rx, hx) < 0) drawHookLine(rx + LW, ry, hx + LW, hy);
    if (Math.max(rx, hx) >= LW) drawHookLine(rx - LW, ry, hx - LW, hy);
  }
  function drawFxBack(p: any, sy: number, cam: number, pose: string, faceDraw: number, tick: number, blend: number) {
    var cx = Math.round(p.x + 6), cy = Math.round(sy + 8), k;
    if (p.alive && p.bubbleLiftT > 0) {
      const liftAge = p.remote ? tick - (p.bubbleLiftAt ?? tick) : BUBBLE_LIFT_TICKS - p.bubbleLiftT;
      drawOceanLiftBubble(ctx, p.x + PW / 2, sy + PH + 8, Math.max(0, liftAge + blend - 1));
    }
    var popAge = tick - p.bubblePopTick;
    if (popAge >= 0 && popAge < BUBBLE.popTicks) {
      drawOceanLiftBurst(ctx, wrapDrawX(p.bubblePopX - PW / 2, PW) + PW / 2, p.bubblePopY - cam,
        Math.max(0, popAge + blend - 1), p.bubblePopLiftAge ?? BUBBLE_LIFT_TICKS);
    }
    if (p.hookN > 0) drawPirateHook(p, sy, cam, pose, faceDraw);
    if (p.remote && p.dashT > 0) {
      for (let i = 0; i < 3; i++) {
        ctx.globalAlpha = (3 - i) / 4;
        const offset = 7 + i * 4 + ((tick + i) % 3);
        rect(ctx, cx - faceDraw * offset, cy + 4 + i * 2, 3, 2, i ? "#7ad8ff" : "#d8f8ff");
      }
      ctx.globalAlpha = 1;
    }
    if (p.teleN > 0 || p.abilityRise?.kind === "rune") {
      drawMageRune(ctx, cx, sy + PH, p.teleN > 0 ? 35 + p.teleT : 39, tick, 0.92);
    }
    if (p.alive && p.iceT > 0) {
      var trail = fx64Sheet("iceTrail");
      if (trail) {
        var frame = spriteFrameBox(p.look.id, pose || "idle");
        var feet = sy + PH - (frame ? (frame.fh - frame.maxY - 1) * 0.5 : 0);
        var dir = Math.abs(p.vx) > 0.25 ? Math.sign(p.vx) : faceDraw || 1;
        var drift = ((ICE_BOOST_T - p.iceT) >> 2) % 3;
        ctx.save();
        ctx.translate(cx, Math.round(feet) - 3);
        ctx.scale(dir, 1);
        ctx.globalAlpha = Math.min(1, 0.5 + p.iceT / 16);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(trail, -trail.width / 2 - 4 - drift, drift % 2, trail.width / 2, trail.height / 2);
        ctx.restore();
      }
    }
    if (p.grabT > 0 && p.grabMob) { for (k = 0; k < 4; k++) rect(ctx, cx - 5 + k * 3, cy - 2 + (k % 2) * 3, 3, 2, "#3a9a2a"); }
    if (!stagingPlayArt && p.magnetT > 0) drawMagnetCloud(ctx, p, sy, pose || "idle", faceDraw || 1, tick || 0);
    if (p.teleFx > 0) { ctx.globalAlpha = p.teleFx / 18; for (k = 0; k < 10; k++) { var a2 = k * 0.63 + ui * 0.2, r2 = 18 - p.teleFx * 0.6; rect(ctx, cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2, 2, 2, k % 2 ? "#e8c8ff" : "#a060ff"); } ctx.globalAlpha = 1; }
  }
  /* Robot shield: a solid violet band from the first tick. Render only; domeT is unchanged. */
  function drawDome(p: any, cx: number, cy: number, _tick: number) {
    if (!(p.domeT > 0)) return;
    var left = p.domeT;
    if (left <= 55 && ((left >> 2) % 2) === 0) return;
    var rad = 16, ysc = 1.4;
    solidRing(cx, cy, rad + 1, ysc, "#2a1048");
    solidRing(cx, cy, rad, ysc, "#f4e8ff");
    solidRing(cx, cy, rad - 1, ysc, "#7a4ec8");
  }
  function solidRing(cx: number, cy: number, r: number, ysc: number, col: string) {
    var n = Math.max(8, Math.round(r * 8 * Math.max(1, ysc)));
    for (var k = 0; k < n; k++) {
      var a = (k / n) * Math.PI * 2;
      rect(ctx, Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * ysc), 1, 1, col);
    }
  }
  function drawFxFront(p: any, sy: number, tick: number, pose: string) {
    if (!p.alive) return;
    var cx = Math.round(p.x + 6), cy = Math.round(sy + 6);
    /* Robot and bonus share drawShieldAura (activation, idle, blink, break). Old dome ring is unused. */
    if (p.shieldT > 0) drawShieldAura(ctx, p, sy, tick);
    if (pose === "guard-activate" && knightGuardSprite) {
      const progress = clamp((16 - p.abFx) / 10, 0, 1);
      ctx.save();
      ctx.globalAlpha *= (1 - progress) * 0.9;
      ctx.strokeStyle = "#ffe396";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx + p.face * 8, sy + 5, 8 + progress * 9, 10 + progress * 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if ((!knightGuardSprite || !knightGuardPoses.includes(pose)) &&
        p.knightGuardT > 0 && (p.remote || p.knightGuardT > 25 || (tick >> 2) % 2 === 0)) {
      var raised = pose === "ab2";
      drawAbilityAtlas(ctx, "knightShield", tick, cx + (raised ? 5 : 8) * p.face,
        sy + (raised ? -9 : 5), 28, 1, p.face);
    }
    var boosting = p.startBoostFlight && p.startBoostFlight.tick < START_BOOST_FLIGHT_TICKS;
    if (p.rocketT > 0 || boosting) {
      /* v1.0 w13: flame + baked smoke, anchored at the feet. -1 closes a 1 px boot gap. */
      var flame = typeof fx64Sheet === "function" ? fx64Sheet("rocketFlame") : null;
      if (flame) {
        var fi = Math.floor(tick / 6) % 4;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(Math.round(p.x + PW / 2), Math.round(sy + PH - 1));
        ctx.scale(0.5, 0.5);
        var flameHeight = boosting ? Math.round(16 + 64 * clamp(-p.vy / 30, 0, 1)) : 36;
        ctx.drawImage(flame, fi * 24, 0, 24, 36, -12, 0, 24, flameHeight);
        ctx.restore();
      } else {
        var flick = (ui % 3);
        rect(ctx, cx - 1, sy + PH, 2, 2, "#fff2c0");
        rect(ctx, cx - 2, sy + PH + 1, 4, 2 + flick, "#ffd040");
        rect(ctx, cx - 2, sy + PH + 3 + flick, 4, 2, "#ff9a3a");
        rect(ctx, cx - 1, sy + PH + 5 + flick, 2, 2, "#e0602c");
        rect(ctx, cx + 3 + (ui % 2), sy + PH + 6 + flick, 2, 2, "#6a6a78");
        rect(ctx, cx - 4, sy + PH + 8 + (ui % 3), 2, 2, "#8a8a98");
        rect(ctx, cx + 2, sy + PH + 10 + flick, 1, 1, "#5a5a68");
      }
    }
  }
  function drawStartBoostStreaks(cam: number, speed: number) {
    var thrust = clamp((speed - 3) / 24, 0, 1);
    if (!thrust) return;
    var top = viewTop(), span = viewY1() - top;
    ctx.save();
    ctx.globalAlpha = thrust * 0.48;
    for (var i = 0; i < 16; i++) {
      var x = viewX0() + (0.03 + 0.94 * hash(i + 81)) * viewW();
      var length = Math.round((5 + 18 * hash(i + 104)) * thrust);
      var y = top - length + mod(hash(i + 43) * span - cam * (1 + i % 3 * 0.1), span + length);
      rect(ctx, x, y, 1, length, i % 3 ? "#fff0c0" : "#ffb45d");
    }
    ctx.restore();
  }
  var BON_HUD: any[] = [["shieldT", "shield", 500], ["magnetT", "magnet", 450], ["rocketT", "rocket", 85]];
  function drawBonusHud(me: any) {
    /* v1.0: 16×18 game (32×36 art) plates, hand-drawn 20×20 icons, timer bar 20×4.
       Slot size unchanged. Bar blinks for the last min(90, duration/3) ticks
       (rocket ~28 ticks; shield/magnet stay at 90). */
    var x = 3, y = hudY(36);
    var icons = typeof fx64Sheet === "function" ? fx64Sheet("hudIcons") : null;
    var BAR: any = { shield: "#3e6eb4", magnet: "#c03a3a", rocket: "#e0602a" };
    var IDX: any = { shield: 0, magnet: 1, rocket: 2 };
    for (var i = 0; i < BON_HUD.length; i++) {
      var b = BON_HUD[i], left = me[b[0]];
      if (!(left > 0)) continue;
      var f = clamp(left / b[2], 0, 1);
      var blinkT = Math.min(90, b[2] / 3);
      var blink = left <= blinkT && (((left >> 2) % 2) === 0);
      var iconIndex = IDX[b[1]];
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x, y);
      ctx.scale(0.5, 0.5);
      rect(ctx, 0, 0, 32, 36, "#140c1c");
      rect(ctx, 2, 2, 28, 32, "#1a1430");
      if (icons && iconIndex != null) ctx.drawImage(icons, iconIndex * 20, 0, 20, 20, 6, 3, 20, 20);
      rect(ctx, 6, 28, 20, 4, "#2c2a52");
      if (!blink) rect(ctx, 6, 28, Math.max(1, Math.round(20 * f)), 4, BAR[b[1]] || "#f6ecd0");
      ctx.restore();
      if (!icons || iconIndex == null) drawHudIcon(ctx, b[1], x + 3, y + 2);
      y += 20;
    }
  }
  var AB_FI: any = { dash: 0, hook: 1, wall: 2, dome: 3, tele: 4, pound: 5 };
  function drawAbIcon(hero: any, x: number, y: number, size: number) {
    if (stagingPlayArt) {
      const { image } = requestStageSprite(stageAbilityIcon(hero.id));
      if (image.complete && image.naturalWidth) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image, x, y, size, size);
        ctx.restore();
        return;
      }
    }
    const ab = hero.ab;
    x += (size - 12) / 2;
    y += (size - 12) / 2;
    if (ab === "overload") {
      rect(ctx, x + 5, y + 1, 5, 2, "#ffd289"); rect(ctx, x + 4, y + 3, 5, 2, "#ffd289");
      rect(ctx, x + 3, y + 5, 7, 2, "#fff2bc"); rect(ctx, x + 5, y + 7, 4, 2, "#ffd289");
      rect(ctx, x + 5, y + 9, 2, 2, "#ff9d55");
      return;
    }
    if (ab === "shield" || ab === "pound") { drawHudIcon(ctx, "shield", x + 1, y + 1); return; }
    var sheet = typeof fx64Sheet === "function" ? fx64Sheet("abIcons") : null;
    var fi = AB_FI[ab];
    if (sheet && fi != null) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + 6, y + 6);
      ctx.scale(0.5, 0.5);
      ctx.drawImage(sheet, fi * 24, 0, 24, 24, -12, -12, 24, 24);
      ctx.restore();
      return;
    }
    if (ab === "dash") {
      rect(ctx, x + 5, y + 1, 2, 1, "#7ad8ff"); rect(ctx, x + 4, y + 2, 4, 2, "#7ad8ff"); rect(ctx, x + 5, y + 4, 2, 3, "#c8f4ff");
      rect(ctx, x + 4, y + 7, 4, 2, "#ffd046"); rect(ctx, x + 5, y + 9, 2, 2, "#ff7830"); rect(ctx, x + 3, y + 8, 1, 2, "#ff7830"); rect(ctx, x + 8, y + 8, 1, 2, "#ff7830");
    } else if (ab === "hook") {
      rect(ctx, x + 6, y + 1, 1, 7, "#c8a070"); rect(ctx, x + 5, y + 1, 3, 1, "#c8a070");
      rect(ctx, x + 7, y + 8, 3, 1, "#d8dce8"); rect(ctx, x + 9, y + 6, 1, 2, "#d8dce8"); rect(ctx, x + 4, y + 8, 2, 2, "#d8dce8");
    } else if (ab === "wall") {
      rect(ctx, x + 1, y + 2, 2, 8, "#a8a8b8"); rect(ctx, x + 9, y + 2, 2, 8, "#a8a8b8");
      rect(ctx, x + 4, y + 5, 4, 1, "#d82a2a"); rect(ctx, x + 6, y + 3, 1, 5, "#d82a2a"); rect(ctx, x + 5, y + 4, 3, 1, "#d82a2a");
    } else if (ab === "dome") {
      rect(ctx, x + 4, y + 2, 4, 1, "#7ad8ff"); rect(ctx, x + 3, y + 3, 6, 1, "#7ad8ff");
      rect(ctx, x + 2, y + 4, 1, 5, "#7ad8ff"); rect(ctx, x + 9, y + 4, 1, 5, "#7ad8ff"); rect(ctx, x + 3, y + 9, 6, 1, "#7ad8ff");
      rect(ctx, x + 5, y + 5, 2, 2, "#c8f4ff");
    } else if (ab === "tele") {
      rect(ctx, x + 5, y + 2, 2, 2, "#e8c8ff"); rect(ctx, x + 3, y + 5, 6, 2, "#a060ff"); rect(ctx, x + 5, y + 8, 2, 2, "#e8c8ff");
      rect(ctx, x + 1, y + 5, 1, 1, "#e8c8ff"); rect(ctx, x + 10, y + 6, 1, 1, "#e8c8ff");
      rect(ctx, x + 2, y + 2, 1, 1, "#c890ff"); rect(ctx, x + 9, y + 9, 1, 1, "#c890ff");
    } else if (ab === "pound") {
      rect(ctx, x + 4, y + 1, 4, 1, "#d8dce8"); rect(ctx, x + 3, y + 2, 6, 5, "#c02a2a");
      rect(ctx, x + 4, y + 3, 4, 3, "#ffd046"); rect(ctx, x + 5, y + 7, 2, 1, "#c02a2a");
      rect(ctx, x + 4, y + 8, 4, 1, "#ffd046"); rect(ctx, x + 5, y + 9, 2, 2, "#ffd046");
    }
  }
  function icoClock(x: number, y: number, col: string) {
    rect(ctx, x + 1, y, 5, 1, col); rect(ctx, x, y + 1, 7, 5, col); rect(ctx, x + 1, y + 6, 5, 1, col);
    rect(ctx, x + 1, y + 1, 5, 5, "#0c0818");
    rect(ctx, x + 3, y + 2, 1, 3, col); rect(ctx, x + 3, y + 4, 2, 1, col);
  }
  function ruCount(n: number, one: string, few: string, many: string) {
    var k = Math.abs(Math.floor(n));
    var m100 = k % 100, m10 = k % 10;
    var w = (m100 >= 11 && m100 <= 14) ? many : m10 === 1 ? one : (m10 >= 2 && m10 <= 4) ? few : many;
    return k + " " + w;
  }
  function drawChargeLine(cx: number, y: number, H: any, col: string) {
    var ic = H.charge;
    var chg = ic === "time" ? heroCooldownText(H)
      : ic === "coins" ? t('unit.coins', { n: H.need })
      : ic === "height" ? t('unit.meters', { n: H.need })
      : t('unit.mobs', { n: H.need });
    var pre = ic === "time" ? "" : t('shop.charge');
    var iw = ic === "coins" ? 14 : 8, gap = 2, tw = textWidth(pre, TYPE.M) + iw + gap + textWidth(chg, TYPE.M);
    var x0 = Math.round(cx - tw / 2);
    if (pre) drawText(ctx, pre, x0, y, col, TYPE.M, "left");
    var ix = x0 + textWidth(pre, TYPE.M);
    if (ic === "time") icoClock(ix, y, col);
    else if (ic === "coins") drawCoin64Ui(ctx, ix, Math.round(y + 3.5 - 7));
    else if (ic === "height") drawText(ctx, "↑", ix, y, TYPECOL.mint, TYPE.M, "left");
    else icoSkull(ix, y, col);
    drawText(ctx, chg, ix + iw + gap, y, col, TYPE.M, "left");
  }
  function icoSkull(x: number, y: number, col: string) {
    rect(ctx, x + 1, y, 5, 4, col); rect(ctx, x + 2, y + 4, 3, 2, col); rect(ctx, x + 2, y + 1, 1, 1, "#0c0818"); rect(ctx, x + 4, y + 1, 1, 1, "#0c0818");
  }
  function drawAbilityCharge(me: any, cy: number, startX: number, width: number, coolantWidth: number) {
    const H = CHARS[me.kind], rs = (window as any).__dbg?.ring || {};
    const ready = rs.state ? rs.state === "ready" : me.alive && abReady(me);
    const active = rs.state ? rs.state === "active" : me.alive && !!(me.dashT > 0 || me.hookN > 0 ||
      me.wallT > 0 || me.domeT > 0 || me.knightGuardT > 0 || me.robotOverloadT > 0 ||
      me.teleN > 0 || me.abilityRise || (H.ab === "dome" && me.abFx > 0));
    const refusal = rs.refuse ?? abDenyT;
    const charges = me.abMaxCharges;
    const progress = clamp(rs.f ?? me.abCharge / abChargeCap(me), 0, 1);
    const pressed = pressId === "ab";
    const x = startX + abilityHudIconSize + abilityHudIconGap;
    const iconX = startX + (refusal > 0 ? (refusal % 4 < 2 ? 1 : -1) : 0);
    addHit("ab", startX - 2, hudY(0), x + width + coolantWidth - startX + 4, 22);

    rect(ctx, x + 1, cy - 4, width - 2, 8, "#171325");
    rect(ctx, x, cy - 3, width, 6, "#171325");
    rect(ctx, x + 1, cy - 3, width - 2, 6, "#3b465c");
    rect(ctx, x + 2, cy - 2, width - 4, 4, "#24283d");
    let activeRatio: number | null = null;
    if (active && !rs.state) {
      if (me.robotOverloadT > 0) activeRatio = me.robotOverloadT * world.step / (me.legacyBalance ? 10 : ROBOT_OVERLOAD_SECONDS);
      else if (me.knightGuardT > 0) activeRatio = me.knightGuardT * world.step / (me.legacyBalance ? 4 : KNIGHT_GUARD_SECONDS);
      else if (me.abilityRise?.kind === "ram") activeRatio = 0;
    }
    const fillRatio = activeRatio ?? (charges === 1 && (refusal > 0 || active || ready) ? 1 : progress);
    const fill = Math.round((width - 4) * clamp(fillRatio, 0, 1));
    if (fill > 0) {
      const color = refusal > 0 ? "#f3968d" : active ? "#ffe08b" : ready ? "#6fe5bb" : me.coolant ? "#a4faee" : "#87bef2";
      rect(ctx, x + 2, cy - 2, fill, 4, pressed ? mixHex(color, "#ffffff", .25) : color);
      ctx.globalAlpha = .25;
      rect(ctx, x + 2, cy - 2, fill, 1, "#ffffff");
      ctx.globalAlpha = 1;
    }
    for (let i = 1; i < charges; i++) rect(ctx, x + 2 + (width - 4) * i / charges, cy - 2, 1, 4, "#24283d");

    ctx.globalAlpha = ready || active || refusal > 0 ? 1 : .92;
    drawAbIcon(H, iconX, cy - abilityHudIconSize / 2, abilityHudIconSize);
    ctx.globalAlpha = 1;
    if (coolantWidth) drawItemIcon64("coolant", x + width + 2, cy - 5, 10);
  }
  function whyText(p: any) {
    var m = metersOf(p), w = p.why || "";
    if (w === "ranked_cut") return t('league.eliminated');
    if (w === "fall") return t('death.fall', { n: m });
    if (w === "shot") return t('death.shot', { n: m });
    if (w === "hole") return t('death.hole', { n: m });
    if (w === "whirl") return t('death.whirl', { n: m });
    if (w === "left") return t('death.left', { n: m });
    if (w.indexOf("mob:") === 0) {
      var mk = w.slice(4);
      var mo = MOBS[mk] || {};
      var nm = mo.name || t('death.mob');
      if (mk === "hole") nm = t('death.black_hole');
      if (m >= 10000) {
        if (mk === "snake") nm = t('death.vine');
        if (mk === "frost") nm = t('death.spirit');
      }
      return (mo.g === "f" ? t('death.mob_f', { n: m, name: nm }) : t('death.mob_m', { n: m, name: nm }));
    }
    return w ? t('death.detail', { n: m, name: w }) : "";
  }
  function nextHeroNeed() {
    for (const i of heroShopOrder) if (!heroOwned(i)) return { i: i, H: CHARS[i], left: Math.max(0, CHARS[i].price - save.coins) };
    return null;
  }
  function limitLabel(code: string) {
    if (code === "HEIGHT_CAP") return t('reward.height_cap');
    if (code === "COINS_CAP") return t('reward.coins_cap');
    if (code === "BONUS_CAP") return t('reward.bonus_cap');
    if (code === "DUPLICATE") return t('reward.duplicate');
    if (code === "OFFLINE") return t('err.no_connection');
    if (code === "FAST") return t('reward.fast');
    if (code === "REJECTED") return t('reward.rejected');
    return "";
  }
  function pushRes(id: string, x: number, y: number, w: number, h: number) {
    resultLay.push({ id: id, x: x, y: y, w: w, h: h });
  }
  function eveningCount() {
    try {
      var S = (typeof NET !== "undefined" && NET.session) ? NET.session : null;
      if (!world.net || !S || !S.rounds || !S.rounds.length) return 0;
      var n = 0, k;
      for (k in S.names) n++;
      if (!n) { for (k in S.wins) n++; }
      return n;
    } catch (_e) { return 0; }
  }
  function drawEveningCompact(x: number, y: number) {
    var S = NET.session, pids: any[] = [], k;
    for (k in S.names) pids.push(k);
    if (!pids.length) for (k in S.wins) if (pids.indexOf(k) < 0) pids.push(k);
    pids.sort(function (a: any, b: any) { return (S.wins[b] || 0) - (S.wins[a] || 0); });
    var h = 11 + pids.length * 9;
    box(ctx, x, y, 152, h, C.navy, C.gold);
    pushRes("evening", x, y, 152, h);
    var roundNo = 0;
    for (var ri = 0; ri < S.rounds.length; ri++) roundNo = Math.max(roundNo, Number(S.rounds[ri] && S.rounds[ri].round) || 0);
    if (!roundNo) roundNo = S.rounds.length;
    drawText(ctx, t('results.round', { n: roundNo }), LW / 2, y + 2, TYPECOL.accent, TYPE.M, "center");
    for (var i = 0; i < pids.length; i++) {
      var pid = pids[i];
      var lineY = y + 11 + i * 9;
      drawText(ctx, String(S.names[pid] || t('lobby.player')).slice(0, 8), x + 6, lineY, TYPECOL.primary, TYPE.M, "left");
      drawText(ctx, (S.wins[pid] || 0) + "П  " + (S.best[pid] || 0) + "М", x + 146, lineY, TYPECOL.primary, TYPE.M, "right");
    }
    return y + h + 3;
  }
  function runResultMeters(player: any) {
    return Number.isFinite(player.rankedHeightM) ? player.rankedHeightM : metersOf(player);
  }

  function shareRunResult() {
    const text = t("results.share_text", {
      map: menuLabel(mapInfo(world.map).name),
      height: t("unit.meters", { n: runResultMeters(world.players[0]) })
    });
    const gameUrl = "https://t.me/hoppakbot/play";
    const shareUrl = "https://t.me/share/url?url=" + encodeURIComponent(gameUrl) + "&text=" + encodeURIComponent(text);
    const telegram = (window as any).Telegram?.WebApp;
    if (telegram?.openTelegramLink) telegram.openTelegramLink(shareUrl);
    else window.open(shareUrl, "_blank", "noopener,noreferrer");
  }
  function drawResults() {
    hits = [];
    resultLay = [];
    drawBg(ctx, world.cameraY, ui, world.map);
    dimView(ctx, "rgba(18,14,44,0.36)");
    var x = colX();
    var bot = Math.round(insetBottomUiCss() / Math.max(0.01, cssScale || 1));
    var hdRes = header(t('results.title'), TYPE.L);
    var list = world.players.slice().sort(function (a: any, b: any) { return a.place - b.place; });
    var squad = world.mode === "squad";
    var me = world.players[0], mtr = metersOf(me);
    var why = drawableChars(whyText(me)).trim();
    var whyW = 140, whyStep = 9;
    var whyLines = why ? typeLines(why, "M", whyW) : [];
    var whyCount = Math.min(2, whyLines.length);
    var whyExtra = Math.max(0, whyCount - 1) * whyStep;
    var note = limitLabel(world.limited);
    var mi2 = mapIdx(world.map), M2 = MAPS[mi2];
    /* Only talk about the next map while it is still locked. «МОЖНО ОТКРЫТЬ» only when the goal is met AND coins suffice. */
    var hasGoal = !!(showRunGoal() && M2.goal && mi2 + 1 < MAPS.length && !mapOpen(mi2 + 1));
    var met = hasGoal && mapBest(mi2) >= M2.goal;
    if (met && save.coins < (MAPS[mi2 + 1].price || 0)) hasGoal = false;
    var evN = eveningCount();
    /* Roman: no permanent «ДО ПИРАТА ● N» line on the results screen. */
    var nh: any = null;
    var mapY = hdRes.bottom + 4;
    box(ctx, x, mapY, 152, 13, C.navy, C.cream);
    drawText(ctx, M2.name, LW / 2, mapY + 3, TYPECOL.primary, TYPE.M, "center", 140);
    pushRes("map", x, mapY, 152, 13);
    var y0 = mapY + 17;
    var btnY = LH - 64 - bot;
    var resVis = 0;
    for (var ri = 0; ri < list.length; ri++) { var rv = heroArtH((list[ri].look && list[ri].look.id) || "pilot", 1); if (rv > resVis) resVis = rv; }
    /* Place-card heroes: keep scale 1, pin feet resPad above the card bottom so the sprite sits fully inside with padding. */
    var resPad = 3;
    var resRow = Math.max(33, Math.ceil(resVis + resPad * 2)), resStep = resRow + 3;
    const dailyProgress: any[] = resultDailyTasks(world);
    const progressRows = dailyProgress.map(task => typeLines(dailyTitle(task), "S", 140));
    const dailyHeight = dailyProgress.length ? 15 + progressRows.reduce((total, lines) => total + lines.length * 8 + 11, 0) : 0;
    var full = list.length * (squad ? Math.max(28, resStep) : resStep) + (whyCount ? 18 + whyExtra : 0) + (hasGoal ? (met ? 26 : 32) : 0) + (note ? 72 : 60) + (evN ? (13 + evN * 11 + 6) : 0) + 16 + (nh ? 26 : 0);
    const careerHeight = world.careerProgress && world.careerXp > 0 ? 20 : 0;
    var limitY = btnY - (world.netRanked ? 21 : 4) - (dailyHeight ? dailyHeight + 4 : 0)
      - (careerHeight ? careerHeight + 4 : 0);
    var compact = full > limitY - y0;
    var y = y0;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var rowH = compact ? 13 : (squad ? Math.max(25, resRow) : resRow);
      var resultMeters = runResultMeters(p);
      var step = compact ? 14 : (squad ? Math.max(28, resStep) : resStep);
      if (y + step > limitY) break;
      var fill = p.place === 1 ? "#6a4a10" : p.place === 2 ? "#3a4050" : p.place === 3 ? "#4a3020" : C.navy;
      box(ctx, x, y, 152, rowH, fill, p.id === 0 ? C.gold : C.cream);
      pushRes("place" + p.place, x, y, 152, rowH);
      if (compact) {
        drawText(ctx, String(p.place), x + 8, y + 3, p.place === 1 ? TYPECOL.accent : TYPECOL.primary, TYPE.M, "center");
        drawFaceMark(x + 16, y + 1, p.look, !!p.alive);
        drawText(ctx, String(p.name || "").slice(0, 8) + " " + t('unit.meters', { n: resultMeters }), x + 30, y + 3, TYPECOL.primary, TYPE.M, "left");
      } else {
        drawText(ctx, String(p.place), x + 10, y + rowH / 2 - 6, p.place === 1 ? TYPECOL.accent : TYPECOL.primary, TYPE.L, "center");
        drawJumper(ctx, x + 22, y + rowH - 16 - resPad, p.look, 1, "idle", false, true, 1, true,
          false, undefined, false, p === me || save.showOtherPlayerSkins);
        drawText(ctx, p.name + (p.id === 0 && squad ? t('results.you') : ""), x + 42, y + 4, TYPECOL.primary, TYPE.M, "left");
        drawText(ctx, t('unit.meters', { n: resultMeters }), x + 42, y + 14, TYPECOL.primary, TYPE.M, "left");
      }
      y += step;
    }
    var whyBlock = (compact ? 13 : 18) + whyExtra;
    if (whyCount && y + whyBlock <= limitY) {
      var wh = (compact ? 12 : 14) + whyExtra;
      box(ctx, x, y, 152, wh, "#201838", "#8a7ab8");
      pushRes("why", x, y, 152, wh);
      for (var wi = 0; wi < whyCount; wi++) {
        var line = whyLines[wi];
        if (textWidth(line, TYPE.M) > whyW || (wi === whyCount - 1 && whyLines.length > whyCount)) {
          line = line.slice(0, Math.floor((whyW - textWidth("...", TYPE.M)) / textWidth("A", TYPE.M))).trim() + "...";
        }
        drawText(ctx, line, LW / 2, y + (compact ? 3 : 4) + wi * whyStep, TYPECOL.muted, TYPE.M, "center");
      }
      y += whyBlock;
    }
    if (hasGoal && y + (compact ? 16 : (met ? 26 : 32)) <= limitY) {
      var b = mapBest(mi2);
      if (met) {
        var gh = compact ? 14 : 22;
        addHit("camp", x, y, 152, gh);
        box(ctx, x, y, 152, gh, C.navy, C.mint);
        pushRes("goal", x, y, 152, gh);
        drawText(ctx, t('results.map_available'), LW / 2, y + (compact ? 4 : 7), TYPECOL.mint, TYPE.M, "center");
        y += compact ? 16 : 26;
      } else {
        var label = t('results.to_next_map');
        var progress = t('unit.meter_progress', { n: b, goal: M2.goal });
        var progressH = compact ? 14 : 28;
        box(ctx, x, y, 152, progressH, C.navy, C.gold);
        pushRes("goal", x, y, 152, progressH);
        if (compact) {
          drawTiny(ctx, label, x + 6, y + 4, TYPECOL.primary, "left");
          drawTiny(ctx, progress, x + 146, y + 4, TYPECOL.primary, "right");
        } else {
          drawText(ctx, label, LW / 2, y + 3, TYPECOL.primary, TYPE.M, "center");
          drawText(ctx, progress, LW / 2, y + 12, TYPECOL.primary, TYPE.M, "center");
          bar(x + 6, y + 21, 140, 4, b / M2.goal, C.gold);
        }
        y += compact ? 16 : 32;
      }
    }
    var rec = save.mapBest[world.map] || world.best || 0;
    var ah = compact ? (note ? 50 : 42) : (note ? 82 : 70);
    if (y + ah + 4 <= limitY) {
      box(ctx, x, y, 152, ah, C.navy, C.gold);
      pushRes("award", x, y, 152, ah);
      drawText(ctx, t('results.height', { n: mtr }), x + 6, y + 3, TYPECOL.primary, TYPE.M, "left");
      drawText(ctx, t('results.collected'), x + 6, y + (compact ? 12 : 15), TYPECOL.primary, TYPE.M, "left"); coinsLabel(x + 146, y + (compact ? 12 : 15), world.earnC || 0, "right");
      drawText(ctx, t('results.treasures'), x + 6, y + (compact ? 21 : 27), TYPECOL.primary, TYPE.M, "left"); coinsLabel(x + 146, y + (compact ? 21 : 27), world.earnB || 0, "right");
      var dur = 700, nowA = (typeof performance !== "undefined" ? performance.now() : Date.now());
      if (coinT0 < 0) coinT0 = nowA;
      var kk = coinSkip ? 1 : Math.max(0, Math.min(1, (nowA - coinT0) / dur));
      kk = 1 - (1 - kk) * (1 - kk);
      var shownEarn = Math.round((world.earned || 0) * kk);
      var shownTot = (world.coinFrom != null ? world.coinFrom : (save.coins - (world.earned || 0))) + shownEarn;
      if (kk < 1 && (ui % 4 === 0)) hopSfx("tick");
      if (compact) {
        drawText(ctx, "+" + shownEarn + " → " + shownTot, LW / 2, y + 30, TYPECOL.accent, TYPE.M, "center");
        if (note) drawText(ctx, note, LW / 2, y + 39, TYPECOL.primary, TYPE.M, "center");
      } else {
        rect(ctx, x + 6, y + 37, 140, 1, "#5a4a7a");
        drawText(ctx, "+" + shownEarn + " → " + shownTot, LW / 2, y + 42, TYPECOL.accent, TYPE.L, "center");
        if (note) drawText(ctx, note, LW / 2, y + 62, TYPECOL.primary, TYPE.M, "center");
      }
      y += compact ? ah + 3 : (note ? 72 : 60);
    }
    if (evN && y + 16 <= limitY) {
      var ey = y;
      y = NET.drawEvening(ctx, x, y, limitY);
      pushRes("evening", x, ey, 152, Math.max(12, y - ey - 4));
    }
    var recH = world.newBest ? 13 : 11;
    if (y + recH <= limitY) {
      if (world.newBest) {
        box(ctx, x, y, 152, 13, C.navy, C.gold);
        pushRes("record", x, y, 152, 13);
        drawText(ctx, t('results.new_record', { n: rec }), LW / 2, y + 3, TYPECOL.accent, TYPE.M, "center");
        y += 15;
      } else {
        pushRes("record", x, y, 152, 9);
        drawText(ctx, t('results.map_record', { n: rec }), LW / 2, y + 1, TYPECOL.primary, TYPE.M, "center");
        y += 12;
      }
    }
    if (nh && y + (compact ? 14 : 22) <= limitY) {
      var nhH = compact ? 12 : 22;
      if (nh.left === 0 && !compact) {
        addHit("shop", x, y, 152, 22);
        box(ctx, x, y, 152, 22, C.navy, C.mint);
        pushRes("need", x, y, 152, 22);
        drawText(ctx, t('results.hero_available', { name: hto(nh.i) }), LW / 2, y + 7, TYPECOL.mint, TYPE.M, "center");
      } else if (!compact) {
        box(ctx, x, y, 152, 22, C.navy, C.coral);
        pushRes("need", x, y, 152, 22);
        drawText(ctx, t('results.hero_remaining', { name: hto(nh.i), n: nh.left }), LW / 2, y + 3, TYPECOL.primary, TYPE.M, "center");
        var runsLeft = Math.max(1, Math.ceil(nh.left / Math.max(8, world.earned || 8)));
        drawText(ctx, t('results.runs_left', { n: runsLeft }), LW / 2, y + 12, TYPECOL.accent, TYPE.M, "center");
      } else {
        box(ctx, x, y, 152, nhH, C.navy, C.coral);
        pushRes("need", x, y, 152, nhH);
        drawText(ctx, t('results.hero_progress', { name: hto(nh.i), n: nh.left }), LW / 2, y + 3, TYPECOL.primary, TYPE.M, "center");
      }
    }
    if (careerHeight) {
      y = Math.min(y, limitY) + 4;
      const progress: CareerProgress = world.careerProgress;
      const gained = "+" + world.careerXp + " XP";
      const level = t("progression.level", { n: progress.level });
      addHit("results:progression", x, y, 152, careerHeight, t("progression.title") + " " + gained + " " + level);
      box(ctx, x, y, 152, careerHeight, C.navy, C.gold);
      pushRes("results:progression", x, y, 152, careerHeight);
      drawText(ctx, level, x + 6, y + 3, TYPECOL.primary, TYPE.M, "left", 78);
      drawText(ctx, gained + " >", x + 146, y + 3, TYPECOL.accent, TYPE.M, "right", 63);
      bar(x + 6, y + 14, 140, 2, careerFraction(progress), C.gold);
      y += careerHeight;
    }
    if (dailyHeight) {
      y = careerHeight ? y + 4 : Math.min(y, limitY) + 4;
      box(ctx, x, y, 152, dailyHeight, C.navy, C.mint);
      pushRes("daily:progress", x, y, 152, dailyHeight);
      drawText(ctx, t("daily.title"), LW / 2, y + 4, TYPECOL.mint, TYPE.M, "center", 140);
      y += 15;
      dailyProgress.forEach((task, i) => {
        for (const line of progressRows[i]) {
          drawTiny(ctx, line, x + 6, y, TYPECOL.primary, "left");
          y += 8;
        }
        if (task.gained > 0) drawTiny(ctx, "+" + task.gained, x + 6, y, TYPECOL.mint, "left");
        drawTiny(ctx, task.progress + " / " + task.target, x + 146, y, TYPECOL.primary, "right");
        y += 11;
      });
    }
    if (world.netRanked) {
      box(ctx, x, btnY - 18, 152, 15, C.navy, C.gold);
      var points = world.rankedPoints;
      drawText(ctx, points == null ? t('league.points_pending') : t('league.points', { n: points > 0 ? "+" + points : points }),
        LW / 2, btnY - 14, points < 0 ? TYPECOL.danger : TYPECOL.accent, TYPE.M, "center");
    }
    var lab = world.netRanked ? t('menu.leagues') : t('results.restart');
    btn("rematch", x, btnY, 152, 28, C.mint, lab, TYPECOL.ink);
    btn("results:share", x, btnY + 32, 72, 22, C.navy, t('results.share'));
    btn("menu", x + 80, btnY + 32, 72, 22, C.navy, t('common.menu'));
    pushRes("rematch", x, btnY, 152, 28);
    pushRes("results:share", x, btnY + 32, 72, 22);
    pushRes("menu", x + 80, btnY + 32, 72, 22);
  }
  function drawFontSheet() {
    hits = [];
    dimView(ctx, "#120c28");
    drawText(ctx, t('debug.font'), LW / 2, 6, TYPECOL.accent, TYPE.L, "center");
    var words = [CHARS[2].name, t('common.menu'), CHARS[3].abName, t('shop.charge') + '40%', t('shop.buy', { n: 80 }), t('campaign.reach'), t('menu.play'), t('results.again'), t('lobby.with_bots'), t('score.goal', { n: MAPS[0].goal })];
    for (var i = 0; i < words.length; i++) drawText(ctx, words[i], 6, 28 + i * 12, TYPECOL.primary, TYPE.M, "left");
    var keys = Object.keys(FONT), x = 6, y = 28 + words.length * 12 + 8;
    for (var k = 0; k < keys.length; k++) {
      drawText(ctx, keys[k], x, y, TYPECOL.mint, TYPE.M, "left");
      x += 12; if (x > LW - 12) { x = 6; y += 12; }
    }
    btn("back", colX() + 26, LH - 28, 100, 20, C.navy, t('common.back'));
  }

  const canvasControlTitles: Record<string, string> = {
    menu: "menu.title", camp: "campaign.title", shop: "menu.choose_hero", items: "shop.title",
    ency: "ency.title", friends: "menu.friends", league: "menu.leagues", leaderboard: "leaderboard.title",
    daily: "daily.title", progression: "progression.title", net: "menu.multiplayer", lobby: "menu.multiplayer", results: "results.title",
    settings: "settings.title", languages: "settings.title", profile: "profile.title", tutorial: "settings.tutorial",
    replaced: "kick.locked1"
  };
  function syncCanvasControls() {
    // A native modal dialog handles focus and makes the canvas controls inert until it closes.
    if (activeDialog?.open || stagePauseDialog?.open || stageTutorialDialog?.open || stageBonusRetryDialog?.open) return;
    let view = phase;
    if (sessionNote) view = "replaced";
    else if (bonusPicker) view = "bonuses";
    else if (tutorialModal()) view = "tutorial";
    else if (showProf) view = "profile";
    else if (languageOpen) view = "languages";
    else if (showSet) view = "settings";
    else if (phase === "play" && paused) view = "paused";
    const label = bonusPicker?.label || t(canvasControlTitles[view] || "menu.title");
    const active = view === "play" || (view === "paused" && (stagePauseDialog || resumeCd > 0)) ? [] : hits;
    const section = view === "net" ? view + ":" + NET.sub : view;
    const modal = view !== phase;
    if (cinemaBtn && cinemaBtn.inert !== modal) cinemaBtn.inert = modal;
    canvasControls.sync(section, label, modal, active, pScale, pScaleY, FIELD_OX, FIELD_OY);
  }

  function frame(now: number) {
    if (!running) return;
    if (lastT < 0) lastT = now;
    var frameMs = now - lastT;
    if (androidLocalPlay()) {
      if (androidPlayScale > 1 && pScale > 1 && !paused && !simHold && !document.hidden && !driving && frameMs > 0 && frameMs < 250) {
        // Alternating frames that miss the next refresh still add up to sustained jank.
        androidPlayLateFrames = clamp(androidPlayLateFrames + (frameMs > 25 ? 2 : -1), 0, 20);
        if (androidPlayLateFrames === 20) {
          androidPlayScale = 1;
          storageSet(androidScaleKey, "1");
          resize();
        }
      }
    } else if (androidCanvas && !androidNetPlay() && androidDprLimit > 1.5 && window.devicePixelRatio > 1.5 && !document.hidden && !driving) {
      androidLateFrames = frameMs > 25 && frameMs < 250 ? androidLateFrames + 1 : Math.max(0, androidLateFrames - 2);
      /* Keep the lower resolution for the session to avoid resizing back and forth mid-run. */
      if (androidLateFrames >= 12) {
        androidDprLimit = 1.5;
        resize();
      }
    }
    var dt = Math.min(0.05, Math.max(0, frameMs / 1000));
    lastT = now;
    uiAcc += dt;
    var uSteps = 0;
    while (uiAcc + 1e-9 >= UI_STEP && uSteps < 5) {
      ui++;
      if (flashT > 0) flashT--;
      if (abDenyT > 0) abDenyT--;
      if (refuseT > 0) refuseT--;
      if (world && world.players && world.players[0]) {
        var rdyNow = heroHasAb(world.players[0]) && world.players[0].alive && abReady(world.players[0]);
        if (rdyNow && !wasReady) popT = 0;
        wasReady = rdyNow;
        if (popT >= 0) popT++;
        if (popT > 36) popT = -1;
      }
      uiAcc -= UI_STEP;
      uSteps++;
    }
    if (resumeCd > 0 && paused) {
      if (now - resumeAt >= 1000) {
        resumeCd--;
        resumeAt = now;
        if (resumeCd <= 0) { paused = false; landPause = false; manualPause = false; acc = 0; uiAcc = 0; lastT = now; }
      }
    }
    bindTgInsets();
    HUD_INSET = phase === "play" ? Math.max(0, Math.round(insetTopCss() / Math.max(0.01, cssScale || 1)) - VIEW_TOPPAD) : 0;
    if (phase === "play" && world?.netRanked) {
      // Only use the middle of Telegram's header when there is room between its native buttons.
      const chromeHeight = Number((window as any).Telegram?.WebApp?.contentSafeAreaInset?.top) || 0;
      rankedTimerInHeader = LW * cssScale >= 390 && chromeHeight >= RANKED_TIMER_SPACE * cssScale;
      if (!rankedTimerInHeader) HUD_INSET += RANKED_TIMER_SPACE + 3;
    }
    syncBackdrop(menuMap());
    if (phase === "play" && world && world.phase === "play" && !paused && !simHold && !tutorialModal()) {
      acc += dt;
      var steps = 0;
      if (world.net && NET.waiting && NET.waiting(world)) acc = 0;
      const smoothSolo = smoothLocalSolo(world);
      const simStep = world.step;
      while (acc + 1e-9 >= simStep && steps < 5) {
        if (smoothSolo) {
          const local = world.players[0];
          soloRender.tick = world.tick + 1;
          soloRender.x = local.x;
          soloRender.y = local.y;
          soloRender.cameraY = world.cameraY;
        }
        tickWorld(world, collectInputs());
        acc -= simStep;
        steps++;
        if (tutorial) {
          var previous = tutorial;
          updateTutorial();
          if (tutorial !== previous || tutorial.retry) break;
        }
      }
      if (world.net && NET.frame) NET.frame(world);
    } else acc = 0;
    if (phase === "play" && world?.phase === "results") enterResults();
    if (phase === "play" && world && !tutorial) noteEncyEncounters();
    if (phase === "duel-replay" && duelReplay && !phoneLand && !sessionNote) {
      duelReplay.advance(dt * 1000);
      world = duelReplay.world();
    }
    // A WebView can reset the canvas context without changing the viewport.
    applyCanvasTransform();
    hits = [];
    screenLay = [];
    languagePickerBounds = null;
    if (phase === "menu") drawMenu();
    else if (phase === "shop") drawShop();
    else if (phase === "items") drawItemShop();
    else if (phase === "friends") drawFriends();
    else if (phase === "leaderboard") drawLeaderboard();
    else if (phase === "daily") drawDaily();
    else if (phase === "progression") drawCareer();
    else if (phase === "league") drawLeague();
    else if (phase === "camp") drawCamp();
    else if (phase === "ency") drawEncy();
    else if (phase === "lobby") drawLobby();
    else if (phase === "results") {
      if (!menuResultsHandler || world.training) drawResults();
      else if (phoneLand) drawBg(ctx, world.cameraY, ui, world.map);
    }
    else if (phase === "font") drawFontSheet();
    else if (phase === "net") { hits = []; NET.draw(netApi); drawFlash(); }
    if (phase === "daily") drawFlash();
    netStatusBottom = 0;
    if (phase === "duel-replay" && world) drawPlay(true);
    else if (phase !== "play") drawWallet();
    else {
      drawPlay();
      if (tutorial) drawTutorial();
      if (world && world.net) netStatusBottom = NET.overlay(netApi, world);
    }
    if (showProf && phase !== "play") drawProfileCard();
    if (phase === "play") {
      const invite = visibleInviteNotice();
      if (invite && invite.playUntil > Date.now()) {
        const spectating = world && world.net && (NET.st === "reconnecting" || !world.players[0].alive);
        const top = spectating ? Math.max(hudY(25), 49) : hudY(25);
        drawInviteNotice(invite, top, true);
      }
    }
    if (sessionNote) drawSessionNote();
    else if (bonusPicker) drawBonusPicker(bonusPicker);
    else if (phoneLand && phase !== "play") {
      dimView(ctx, "rgba(8,6,20,0.55)");
      box(ctx, colX(), LH / 2 - 28, 152, 40, C.navy, C.gold);
      drawText(ctx, t('play.rotate'), LW / 2, LH / 2 - 14, TYPECOL.primary, TYPE.M, "center");
      hits = [];
    }
    drawLanguagePicker();
    syncCanvasControls();
    if (PHONE_INT && FIELD_OY > 0 && !(phase === "league" && currentLeagueTheme())) {
      var lb = mixHex(skyAt(menuMap(), 0)[0], INK, LETTERBOX_MIX);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = lb;
      ctx.fillRect(0, 0, DEV_W, FIELD_OY); ctx.fillRect(0, FIELD_OY + LH * pScale, DEV_W, DEV_H - FIELD_OY - LH * pScale);
      ctx.restore();
    }
    if (netFixedLW() !== netLW || (fieldLocked && (phase === "play" || phase === "duel-replay") && !isWide) !== lastFill) resize();
    if (audioUnlocked) hopMusic(musicCue(phase, (phase === "play" && world && world.map) || save.bg || "city"));
    if (fpsCounter && !fpsCounter.hidden && !driving && !document.hidden) {
      if (!fpsSince || frameMs > 1500) { fpsSince = now; fpsFrames = 0; }
      else fpsFrames++;
      if (now - fpsSince >= 600) {
        const label = Math.round(fpsFrames * 1000 / (now - fpsSince)) + " FPS";
        if (fpsCounter.textContent !== label) fpsCounter.textContent = label;
        fpsSince = now;
        fpsFrames = 0;
      }
    }
    if (running && !driving) raf = requestAnimationFrame(frame);
  }

  function clearLocalProgress() {
    if (world) {
      world.paid = true;
      world.dailyProgress = [];
    }
    save.coins = 0;
    save.best = 0;
    save.mapBest = {};
    save.owned = {};
    save.char = shopHero = 0;
    save.bg = MAPS[0].id;
    save.color = "base";
    save.hat = "none";
    for (const item of SHOP_ITEMS) save[item.stock] = 0;
    dailyRequest++;
    dailyRows = [];
    dailyOwner = "";
    dailyExpires = 0;
    dailyRefreshAt = 0;
    dailyBusy = false;
    dailyClaiming = null;
    dailyClaimError = null;
    storageSet("hoppak.menu.lastMap", save.bg);
    window.dispatchEvent(new Event("hoppak-progress-reset"));
    if (phase === "daily") refreshDaily();
  }

  /* net: what the online module may use from the shell */
  let rankedTimerInHeader = false;
  var netApi: any = {
    rankedTimerMaxWidth: () => rankedTimerInHeader ? LW / 2 : LW - 12,
    ctx: ctx, btn: btn, header: header, belowBand: contentTop, markBox: markBox, colX: colX, say: say, openMaps: openMaps, heroOwned: heroOwned, accountName: accountName, relayout: function () { resize(); },
    drawLobbyInvite: function (y: number) {
      const invite = visibleInviteNotice();
      if (!invite) return 0;
      drawInviteNotice(invite, y, false, 20);
      return 24;
    },
    refreshLeague: function () {
      if (phase !== "league") return;
      if (leagueLoading) leagueRefreshPending = true;
      else loadLeague();
    },
    refreshDuels: function () {
      if (duelLoading) duelRefreshPending = true;
      else loadDuels();
    },
    sessionReplaced: onSessionReplaced,
    sessionOk: onSessionOk,
    bg: function () { drawMenuBackdrop(menuMap()); dimView(ctx, "rgba(18,14,44,0.32)"); },
    ui: function () { return ui; }, save: function () { return save; }, saveNow: function () { writeSave(save); },
    world: function () { return world; }, phase: function () { return phase; },
    setPhase: function (p: string) { if (!sessionNote) phase = p; }, goMenu: goMenu,
    bots: function () { activate("mp"); }, friends: openFriends, startNet: startNet, warmRoomArt, chooseBonuses: chooseRunBonuses
  };
  NET.bind(netApi);
  var profileApi: any = {
    world: function () { return world; },
    save: function () { return save; },
    saveNow: function () { writeSave(save); },
    legacyEncy: function () {
      var mobs = save.ency && !save.ency.unassigned && save.ency.mobs;
      return mobs ? ENCY_MOBS.filter(function (kind) { return !!mobs[kind]; }) : [];
    },
    clearLegacyEncy: function () {
      delete save.ency;
      writeSave(save);
    },
    unassignLegacyEncy: function () {
      save.ency.unassigned = true;
      writeSave(save);
    },
    say: function (s: string) { say(s); },
    sessionReplaced: onSessionReplaced,
    sessionOk: onSessionOk,
    accountChanging: function () {
      var wasReady = initialProfileReady;
      initialProfileReady = false;
      if (activeDialog?.open) activeDialog.close();
      NET.leave();
      goMenu();
      initialProfileReady = wasReady;
    },
    apply: function (prof: any, wRef?: any, awarded?: number, effectiveCoins?: number, limited?: string) {
      if (!prof) return;
      if (prof.progressResetAt && prof.progressResetAt !== save.progressResetAt) {
        clearLocalProgress();
        save.progressResetAt = prof.progressResetAt;
      }
      if (typeof effectiveCoins === "number" && effectiveCoins >= 0) save.coins = effectiveCoins;
      else if (typeof prof.coins === "number" && prof.coins >= 0) save.coins = prof.coins;
      var serverEpoch = Math.max(0, Math.floor(Number(prof.campaignEpoch) || 0));
      var localEpoch = Math.max(0, Math.floor(Number(save.campaignEpoch) || 0));
      if (serverEpoch > localEpoch) {
        save.best = typeof prof.best === "number" && Number.isFinite(prof.best) ? Math.max(0, Math.floor(prof.best)) : 0;
        var nextBest: any = {};
        if (prof.campaign && prof.campaign.best && typeof prof.campaign.best === "object") {
          for (var mk in prof.campaign.best) {
            var mv = Math.floor(Number(prof.campaign.best[mk]) || 0);
            if (mv > 0) nextBest[mk] = mv;
          }
        }
        save.mapBest = nextBest;
        save.campaignEpoch = serverEpoch;
      } else {
        if (typeof prof.best === "number" && prof.best > (save.best || 0)) save.best = prof.best;
        if (prof.campaign && prof.campaign.best && typeof prof.campaign.best === "object") {
          if (!save.mapBest || typeof save.mapBest !== "object") save.mapBest = {};
          for (var mk2 in prof.campaign.best) {
            var mv2 = Math.floor(Number(prof.campaign.best[mk2]) || 0);
            if (mv2 > (save.mapBest[mk2] || 0)) save.mapBest[mk2] = mv2;
          }
        }
      }
      if (prof.purchases && typeof prof.purchases === "object") {
        for (var k in prof.purchases) if (k !== SECOND_LIFE_KEY && k !== START_BOOST_KEY && k !== COOLANT_KEY && prof.purchases[k]) save.owned[k] = 1;
        var pend: any = {};
        try { if (typeof PROFILE !== "undefined" && PROFILE && PROFILE.pendingBuyKeys) pend = PROFILE.pendingBuyKeys() || {}; } catch (_e) {}
        for (var ok in save.owned) {
          if (save.owned[ok] && !prof.purchases[ok] && !pend[ok]) delete save.owned[ok];
        }
        if (!heroOwned(save.char)) save.char = 0;
        var bi = mapIdx(save.bg);
        if (bi > 0 && !mapOpen(bi)) save.bg = MAPS[0].id;
        if (phase === "leaderboard" && (boardOwner !== profileOwner() || (boardMap && !mapOpen(boardMap - 1)))) loadLeaderboard();
      }
      if (wRef && world === wRef && typeof awarded === "number") {
        wRef.earned = awarded;
        wRef.coinFrom = Math.max(0, save.coins - awarded);
        wRef.best = save.best;
        if (typeof limited === "string") wRef.limited = limited;
      }
      writeSave(save);
    }
  };
  if (typeof PROFILE !== "undefined" && PROFILE) {
    var profileReady = function () {
      initialProfileReady = true;
      if (running && !sessionNote && !bootLoading) NET.tryResume(netApi);
      if (!offerTutorial() && playAfterProfile && running && phase === "menu" && !showSet && !showProf && !NET.room) activate("start");
      playAfterProfile = false;
      if (running && showProf) updateRunStats();
      if (running && phase === "leaderboard") loadLeaderboard();
      if (running && phase === "league") loadLeague();
      if (running && (phase === "menu" || phase === "friends")) refreshFriends();
    };
    profileStartup = PROFILE.init(profileApi).then(profileReady, profileReady);
  } else { NET.tryResume(netApi); offerTutorial(); }
  function releasePlayInputs() {
    held.left = held.right = held.kl = held.kr = false;
    pointers = {};
    pressId = null;
    abTap = false;
    lastAbilityTap = null;
  }
  function onGameBlur() {
    releasePlayInputs();
    closeLeaveMatchDialog();
  }
  function onVis() {
    acc = 0; uiAcc = 0; lastT = -1; fpsSince = 0;
    androidPlayLateFrames = 0;
    soloRender.tick = -1;
    lastAbilityTap = null;
    audioForeground();
    if (document.hidden) {
      onGameBlur();
      if (phase === "play" && world && !world.netRanked && !world.netDuel) paused = true;
    } else {
      syncTgChrome();
      if (phase === "league" && !NET.rankedSearching) loadLeague();
      if (!socialMissing) refreshFriends(false, phase !== "menu" && phase !== "friends");
    }
  }
  var envSide: any = {};
  var testInsetTop = 0;
  function insetSideCss(side: string) {
    var sum = 0;
    var tov = (window as any).__hopTestInset;
    if (tov && tov[side] != null) return Number(tov[side]) || 0;
    try {
      var tg = (window as any).Telegram && (window as any).Telegram.WebApp;
      if (tg) {
        var c = tg.contentSafeAreaInset, s = tg.safeAreaInset;
        var jsSum = ((s && Number(s[side])) || 0) + ((c && Number(c[side])) || 0);
        var cssSum = 0;
        try {
          var cs = getComputedStyle(document.documentElement);
          cssSum = (parseFloat(cs.getPropertyValue("--tg-safe-area-inset-" + side)) || 0)
            + (parseFloat(cs.getPropertyValue("--tg-content-safe-area-inset-" + side)) || 0);
        } catch (_eCss) {}
        sum = Math.max(jsSum, cssSum);
      }
    } catch (_e) {}
    if (sum > 0) return sum;
    if (envSide[side] == null) {
      envSide[side] = 0;
      try {
        var cap = side.charAt(0).toUpperCase() + side.slice(1);
        var probe = document.createElement("div");
        probe.style.cssText = "position:absolute;padding-" + side + ":env(safe-area-inset-" + side + ")";
        document.body.appendChild(probe);
        envSide[side] = parseFloat((getComputedStyle(probe) as any)["padding" + cap]) || 0;
        probe.remove();
      } catch (_e2) { envSide[side] = 0; }
    }
    return envSide[side];
  }
  function insetTopCss() { return insetSideCss("top"); }
  /* Bottom UI (tab bar, НАЗАД): only the system home-indicator inset.
     contentSafeAreaInset.bottom is the Telegram pull-bar, which we disable;
     counting it too left a huge empty band and crushed the shop hero. */
  function insetBottomUiCss() {
    var tov = (window as any).__hopTestInset;
    if (tov && tov.bottomUi != null) return Number(tov.bottomUi) || 0;
    if (tov && tov.bottom != null && tov.safeBottom == null) {
      /* tests that pass a single bottom value: treat as the system bar if small, else cap */
      var b = Number(tov.bottom) || 0;
      return Math.min(b, 40);
    }
    try {
      var tg = (window as any).Telegram && (window as any).Telegram.WebApp;
      if (tg && tg.safeAreaInset && tg.safeAreaInset.bottom != null) {
        var sys = Number(tg.safeAreaInset.bottom) || 0;
        if (sys > 0) return sys;
      }
    } catch (_e) {}
    return insetSideCss("bottom");
  }
  function edgePad(side: string) {
    return 5 + Math.round(insetSideCss(side) / Math.max(0.01, cssScale || 1));
  }
  function pauseBox() {
    return { x: LW - edgePad("right") - 22, y: hudY(0), w: 22, h: 22 };
  }
  /* Telegram owns the area around the iOS home indicator; match the dark menu
     bar via its WebApp API. The canvas handles in-game swipes. */
  function syncTgChrome() {
    try {
      var tg = (window as any).Telegram && (window as any).Telegram.WebApp;
      if (!tg) return;
      try { if (tg.expand) tg.expand(); } catch (_e1) {}
      try {
        var ok = !(tg.isVersionAtLeast) || tg.isVersionAtLeast("7.7");
        if (ok && tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      } catch (_e2) {}
      if (tg.platform === "ios" && tg.setBottomBarColor && tg.bottomBarColor !== menuTabBase &&
        (!tg.isVersionAtLeast || tg.isVersionAtLeast("7.10"))) tg.setBottomBarColor(menuTabBase);
    } catch (_e3) {}
  }
  function bindTgInsets() {
    if (tgInsetBound) return;
    var w: any = window as any;
    var tg = w.Telegram && w.Telegram.WebApp;
    if (!tg) {
      if (w.__tgReady && w.__tgReady.then && !w.__hopInsetWait) {
        w.__hopInsetWait = true;
        w.__tgReady.then(function () { bindTgInsets(); syncTgChrome(); });
      }
      return;
    }
    tgInsetBound = true;
    syncTgChrome();
    var bump = function () { syncTgChrome(); resize(); };
    try {
      if (tg.onEvent) {
        tg.onEvent("safeAreaChanged", bump);
        tg.onEvent("contentSafeAreaChanged", bump);
        tg.onEvent("fullscreenChanged", bump);
        tg.onEvent("viewportChanged", bump);
        tg.onEvent("activated", bump);
        tg.onEvent("activated", audioForeground);
        tg.onEvent("deactivated", onGameBlur);
        unbindTgLifecycle = () => {
          tg.offEvent?.("activated", audioForeground);
          tg.offEvent?.("deactivated", onGameBlur);
        };
      }
    } catch (_e) {}
    try {
      var bb = tg.BackButton;
      if (bb && bb.onClick) bb.onClick(function () {
        if (menuBackHandler?.()) return;
        if (showProf) showProf = false;
      });
    } catch (_e2) {}
  }
  var ptrRoot: any = wrap || canvas;
  updateDesktopLanguage();
  resize();
  window.addEventListener("resize", resize);
  document.addEventListener("fullscreenchange", function () {
    if (cinemaOn && !document.fullscreenElement) { cinemaOn = false; resize(); }
  });
  var onOrientationChange = function () { resize(); setTimeout(resize, 300); setTimeout(resize, 800); };
  window.addEventListener("orientationchange", onOrientationChange);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", resize);
  var onCtx = function (e: any) { e.preventDefault(); };
  var onKD = function (e: any) { onKey(e, true); };
  var onKU = function (e: any) { onKey(e, false); };
  var noScroll = function (e: Event) {
    if (activeDialog?.contains(e.target as Node)) return;
    if (e.target instanceof Element && e.target.closest(".menu-backdrop, #duel-replay-controls, dialog[open]")) return;
    e.preventDefault();
  };
  function onListWheel(e: any) {
    if (languageOpen) {
      e.preventDefault();
      var step = e.deltaMode === 1 ? languageRowH : e.deltaMode === 2 ? languageListH : 1 / cssScale;
      languageScroll = clamp(languageScroll + e.deltaY * step, 0, languageScrollMax);
    } else if (phase === "progression" && careerList?.max && careerListContains(toLogic(e.clientX, e.clientY))) {
      e.preventDefault();
      const step = e.deltaMode === 1 ? careerRowHeight : e.deltaMode === 2 ? careerList.height : 1 / Math.max(0.01, cssScale);
      setCareerScroll(careerScroll + e.deltaY * step);
    } else if (phase === "ency" && encyTab !== "leagues" && encyCard < 0 && encyScrollMax > 0) {
      e.preventDefault();
      encyScroll = clamp(encyScroll + e.deltaY * 0.25, 0, encyScrollMax);
    } else if (phase === "league" && leagueScrollMax > 0) {
      e.preventDefault();
      leagueScroll = clamp(leagueScroll + e.deltaY * 0.25, 0, leagueScrollMax);
    }
  }
  ptrRoot.addEventListener("pointerdown", onPtrDown);
  ptrRoot.addEventListener("pointermove", onPtrMove);
  ptrRoot.addEventListener("pointerup", onPtrUp);
  ptrRoot.addEventListener("pointercancel", onPtrUp);
  ptrRoot.addEventListener("wheel", onListWheel, { passive: false } as any);
  canvas.addEventListener("contextmenu", onCtx);
  canvas.addEventListener("contextrestored", resize);
  window.addEventListener("keydown", onKD);
  window.addEventListener("keyup", onKU);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("blur", onGameBlur);
  window.addEventListener("pageshow", audioForeground);
  window.addEventListener("focus", audioForeground);
  if (isWebsite) {
    window.addEventListener("pointerup", audioUnlock, true);
    wrap?.setAttribute("data-website", "");
  }
  document.addEventListener("touchmove", noScroll, { passive: false });
  document.addEventListener("gesturestart", noScroll);
  document.addEventListener("selectstart", noScroll);
  document.addEventListener("dragstart", noScroll);
  canvas.addEventListener("touchstart", noScroll, { passive: false });
  canvas.addEventListener("touchend", audioUnlock, { passive: true });
  if (ptrRoot !== canvas) ptrRoot.addEventListener("touchstart", noScroll, { passive: false });
  var configOrigin = typeof PROFILE !== "undefined" && PROFILE && PROFILE.apiOrigin();
  if (configOrigin) visualStartup = loadVisualContrast(configOrigin);
  raf = requestAnimationFrame(frame);

  const initialLanguageChange = languageChange;
  const browserLanguage = !preferredGameLanguage && isWebsite && configOrigin ? loadBrowserGameLanguage(configOrigin) : null;
  const initialLanguage = preferredGameLanguage ? Promise.resolve(preferredGameLanguage) :
    Promise.resolve((window as any).__tgReady).then(() => telegramGameLanguage() ||
      (browserLanguage && PROFILE.isPlainBrowser() ? browserLanguage : undefined));
  const languageStartup = initialLanguage.then(locale => {
    if (!running || languageChange !== initialLanguageChange) return;
    if (locale && locale !== gameLanguage()) return chooseLanguage(locale, false);
    refreshGameTranslations();
  });
  var socialPollTick = 0;
  var socialPoll = setInterval(function () {
    socialPollTick++;
    if (document.hidden || socialMissing || sessionNote) return;
    if (phase === "league" && !NET.rankedSearching && socialPollTick % 3 === 0) loadLeague();
    refreshFriends(false, phase !== "friends" && (phase !== "menu" || socialPollTick % 3 !== 0));
  }, 5000);
  return {
    destroy: function () {
      running = false;
      activeDialog?.remove();
      canvasControls.destroy();
      clearInterval(socialPoll);
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", onOrientationChange);
      if (window.visualViewport) window.visualViewport.removeEventListener("resize", resize);
      ptrRoot.removeEventListener("pointerdown", onPtrDown);
      ptrRoot.removeEventListener("pointermove", onPtrMove);
      ptrRoot.removeEventListener("pointerup", onPtrUp);
      ptrRoot.removeEventListener("pointercancel", onPtrUp);
      ptrRoot.removeEventListener("wheel", onListWheel);
      if (ptrRoot !== canvas) ptrRoot.removeEventListener("touchstart", noScroll);
      canvas.removeEventListener("contextmenu", onCtx);
      canvas.removeEventListener("contextrestored", resize);
      window.removeEventListener("keydown", onKD);
      window.removeEventListener("keyup", onKU);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onGameBlur);
      window.removeEventListener("pageshow", audioForeground);
      window.removeEventListener("focus", audioForeground);
      if (isWebsite) {
        window.removeEventListener("pointerup", audioUnlock, true);
        canvas.style.removeProperty("filter");
      }
      if (stagingPlayArt) {
        page.removeAttribute("data-website-frame");
        page.removeAttribute("data-telegram-desktop-frame");
        page.style.removeProperty("--website-backdrop");
      }
      unbindTgLifecycle?.();
      document.removeEventListener("touchmove", noScroll);
      document.removeEventListener("gesturestart", noScroll);
      document.removeEventListener("selectstart", noScroll);
      document.removeEventListener("dragstart", noScroll);
      canvas.removeEventListener("touchstart", noScroll);
      canvas.removeEventListener("touchend", audioUnlock);
    },
    getPhase: function () { return phase; },
    menuShell: {
      screen: function () {
        if (sessionNote) return "notice";
        if (phoneLand && phase !== "play") return "orientation";
        if (phase === "league" && NET.rankedSearching) return "league-search";
        if (phase === "duels" && duelSearchActive()) return "duel-search";
        if (bonusPicker && phase !== "league") return "bonuses";
        if (phase !== "menu") return phase;
        if (showProf) return avatarPage ? "profile-avatars" : "profile";
        return languageOpen ? "languages" : showSet ? "settings" : "menu";
      },
      language: gameLanguage,
      text: t,
      label: menuLabel,
      sessionBusy: function () { return !!PROFILE.takingOver; },
      insets: function () { return { top: insetTopCss(), right: insetSideCss("right"), bottom: insetBottomUiCss() }; },
      pauseState: function () {
        if (phase !== "play" || !paused || world?.netRanked || world?.netDuel || sessionNote || bonusPicker || tutorialModal()) return null;
        return { countdown: resumeCd, rotate: landPause, sound: audioOn };
      },
      runBonusStatus: function () {
        return phase === "play" && !paused && world ? runBonusNotice(world) : null;
      },
      canRetryRunBonuses: function () {
        return phase === "play" && !paused && Boolean(world?.startBonusesRetry);
      },
      tutorialPrompt: function () {
        if (!tutorial || !tutorialModal() || paused || sessionNote) return null;
        const finished = tutorial.lesson === TUTORIAL_STEPS.length;
        const step = TUTORIAL_STEPS[tutorial.lesson];
        return {
          kind: finished ? "finished" : "retry",
          title: finished ? "tutorial.ready" : "tutorial." + step + ".title",
          body: finished ? tutorialFinishText() : t("tutorial.fallen"),
          primary: finished ? "menu.play_label" : "tutorial.retry",
          dismiss: finished ? "common.menu" : "tutorial.skip",
          action: finished ? "tutorial:play" : "tutorial:next",
        };
      },
      ready: function () { return initialProfileReady; },
      startupTutorial: function () {
        if (tutorialFirstVisit) stageTutorialArt(visualStartup);
        return profileStartup.then(shouldOfferTutorial);
      },
      startupLanguage: function () { return languageStartup; },
      heroPlatformArt: function () {
        return art64Cv("p:normal_city", ART64.plat.normal_city.src)?.toDataURL();
      },
      bootAssets: function (training = false) {
        return training ? stageTutorialArt(visualStartup) : [stageHeroArt(save.char, false), visualStartup];
      },
      bootReady: function () {
        if (!bootLoading) return;
        bootLoading = false;
        if (running && initialProfileReady && !sessionNote) NET.tryResume(netApi);
        offerTutorial();
      },
      canOpenLeagues,
      canOpenDuels,
      canOpenChests,
      duelRequirement,
      duels: function () {
        let data = duelOwner === profileOwner() ? duelData : null;
        const expired = data && Date.now() >= data.resetsAt;
        if (expired && data && data.wins > 0) {
          data = duelData = { ...data, wins: 0, milestones: data.milestones.map(milestone => ({ ...milestone, reached: false })) };
        }
        if (phase === "duels" && !duelError && (!data || expired)) loadDuels();
        return {
          data, loading: duelLoading || duelHistoryRequest?.owner === profileOwner() || !initialProfileReady,
          historyError: duelOwner === profileOwner() && duelHistoryError,
          search: duelSearchActive() ? { elapsed: NET.duelTime(), seats: NET.room?.players.length ?? 1 } : null,
          error: NET.err || duelReplayError || duelError,
        };
      },
      loadOlderDuels,
      openDuelReplay,
      duelReplay: () => phase === "duel-replay" ? duelReplay?.controls() : null,
      seekDuelReplay: (ms: number) => duelReplay?.seek(ms),
      toggleDuelReplay: () => duelReplay?.toggle(),
      followDuelReplay: (pid: number) => duelReplay?.follow(pid),
      leagueRequirement,
      leagueRules: () => leagueRulesData,
      league: function () {
        const now = Date.now();
        const searching = NET.rankedSearching;
        if (phase === "league" && !searching && now >= leagueRefreshAt) loadLeague();
        const data = leagueOwner === profileOwner() ? leagueData : null;
        const updating = !!data && leagueCycleUpdating(data, now);
        const theme = currentLeagueTheme();
        return {
          data, rows: data ? leagueRows : [], loading: leagueLoading || !initialProfileReady, updating,
          owner: data ? leagueOwner : "",
          activeMatch: leagueMatchInProgress(), error: leagueError,
          connectionError: updating && NET.err === t("league.rollover") ? "" : NET.err,
          search: searching ? { elapsed: NET.rankedTime(), seats: NET.rankedSeats } : null,
          ticketsReset: data ? leagueTime(data.ticketsResetAt, now) : "",
          cycleEnd: data ? leagueTime(data.cycleEndsAt, now) : "",
          cover: data ? leagueCover(data.tier) : "",
          accent: theme?.accent || "",
        };
      },
      invite: function () {
        if (!inviteNotice || inviteOwner !== profileOwner() || sessionNote) return null;
        const playing = phase === "play";
        if (playing && inviteNotice.playUntil <= Date.now()) return null;
        return {
          id: inviteNotice.id, name: inviteNotice.name, busy: socialBusy,
          canJoin: !playing && !NET.rankedSearching && !NET.duelSearching,
          hudBottom: playing ? (Math.max(hudY(27), netStatusBottom) - viewTop()) * cssScale : null,
        };
      },
      setBackHandler: function (handler: () => boolean) { menuBackHandler = handler; },
      setResultsHandler: function (handler: () => void) { menuResultsHandler = handler; },
      heroes: function () {
        const number = new Intl.NumberFormat(gameLanguage());
        return heroShopOrder.map(index => {
          const hero = CHARS[index];
          const stars = profileHeroStars(index);
          const starEffects = HERO_PERKS[hero.id].map((perk, tier) => t("hero.star_effect." + hero.id + "." + (tier + 1), {
            seconds: number.format(perk.cooldownReduction || 0),
            duration: number.format(perk.wallSeconds || 0),
            charges: number.format(perk.charges || 1),
            percent: number.format(perk.stompHeightBonus || 0),
            bounces: number.format(perk.robotBoostEvery || 0),
          }));
          return {
            index, id: hero.id, name: hero.name, ability: hero.abName, price: hero.price,
            abilityIcon: stageArtUrl(stageAbilityIcon(hero.id)),
            description: encyBlurbText("hero", hero.id),
            cooldown: heroCooldownText(hero, stars),
            stars, starEffects,
            available: heroOwned(index),
          };
        });
      },
      chooseHero: function (index: number) {
        const hero = CHARS[index];
        if (!initialProfileReady || sessionNote || phase !== "menu" || showProf || showSet ||
            !Number.isInteger(index) || !hero || (!heroOwned(index) && save.coins < hero.price)) return "blocked";
        shopHero = index;
        shopTap("char:" + index, "menu:hero:" + index);
        return heroOwned(index) && save.char === index ? "selected" : "confirm";
      },
      maps: function () {
        return MAPS.map((map, index) => ({
          id: map.id, name: map.name, goal: map.goal, best: mapBest(index), price: map.price,
          available: mapOpen(index), unlockable: !mapOpen(index) && mapGoalMet(index),
        }));
      },
      chooseMap: function (id: string) {
        if (!initialProfileReady || sessionNote || bonusPicker || phase !== "camp") return "blocked";
        const index = MAPS.findIndex(map => map.id === id);
        if (index < 0) return "blocked";
        if (!mapOpen(index)) {
          if (!mapGoalMet(index) || save.coins < MAPS[index].price) return "blocked";
          unlockMap(index, "menu:map:" + index);
          return mapOpen(index) ? "unlocked" : "confirm";
        }
        if (stagingPlayArt) preparePlayBackdrops(id);
        chooseRunBonuses(t("menu.play_label"), bonuses => prepareRunStart(id, () => {
          if (save.bg !== id) { save.bg = id; writeSave(save); }
          mode = "solo";
          startRun(undefined, id, bonuses);
        }), id);
        return "started";
      },
      bonuses: function () {
        const picker = bonusPicker;
        if (!picker) return null;
        return { label: picker.label, map: picker.map, items: SHOP_ITEMS.map(item => ({
          id: item.id, title: t(item.text + ".title"), stock: shopItemStock(item), selected: !!picker.selection[item.id],
        })) };
      },
      warmRun: function (map?: string) {
        const connection = (navigator as any).connection;
        if (!stagingPlayArt || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "")) return;
        const target = map || save.bg;
        warmRunArt(target, [save.char], "low");
      },
      warmCanvasArt: warmUiImages,
      preparingRun: function () { return cancelRunPreparation !== null; },
      cancelRunPreparation: function () { cancelRunPreparation?.(); },
      pendingPurchase: function () {
        return confirmId?.startsWith("menu:") && Date.now() < confirmAt ? confirmId : null;
      },
      cancelPurchase: function () {
        if (confirmId?.startsWith("menu:")) confirmId = null;
      },
      message: function () { return flashT > 0 && flashPh === phase ? flash : ""; },
      settings: function () {
        return { volumes: { music: audioOn ? musicVol : 0, effects: audioOn ? sfxVol : 0 }, display: { ...save.display },
          vibration: vibOn, gesture: save.abilityGesture, tilt: save.tiltSteering === true,
          oneFingerSteering: save.oneFingerSteering === true, smoothMotion: save.smoothMotion !== false,
          showOtherPlayerSkins: save.showOtherPlayerSkins,
          language: gameLanguage(), languages: languageOptions, showFps: save.showFps === true };
      },
      setSmoothMotion: function (enabled: boolean) {
        if (phase !== "menu" || !showSet) return;
        save.smoothMotion = enabled === true;
        writeSave(save);
      },
      setOtherPlayerSkins: function (enabled: boolean) {
        if (phase !== "menu" || !showSet) return;
        save.showOtherPlayerSkins = enabled === true;
        writeSave(save);
      },
      setFps: function (enabled: boolean) {
        if (phase !== "menu" || !showSet) return;
        save.showFps = enabled === true;
        fpsSince = fpsFrames = 0;
        if (fpsCounter) {
          fpsCounter.hidden = !save.showFps;
          fpsCounter.textContent = "— FPS";
        }
        writeSave(save);
      },
      resetProgressTarget: function () { return usesProfileWallet() ? PROFILE.resetProgressTarget() : null; },
      resetProgress: async function (target: { owner: string; epoch: number } | null) {
        if (phase !== "menu" || !showSet || !initialProfileReady) return false;
        if (usesProfileWallet()) return PROFILE.resetProgress(target);
        clearLocalProgress();
        writeSave(save);
        return true;
      },
      setDisplay: function (option: "brightness" | "contrast", level: number) {
        if (phase !== "menu" || !showSet || !Number.isFinite(level)) return;
        const value = clamp(level, 50, 150);
        if (value === save.display[option]) return;
        save.display[option] = value;
        applyDisplaySettings();
        writeSave(save);
      },
      setVolume: function (channel: "music" | "effects", level: number) {
        if (phase !== "menu" || !showSet || !Number.isFinite(level)) return;
        const value = clamp(level, 0, 1);
        if (!audioOn) { musicVol = 0; sfxVol = 0; }
        if (channel === "music") musicVol = value;
        else sfxVol = value;
        masterVol = Math.max(musicVol, sfxVol);
        setAudioOn(masterVol > 0);
        save.music = musicVol; save.sfxVol = sfxVol; save.vol = masterVol;
        save.audioOn = audioOn; save.musicOn = audioOn; save.sfx = audioOn;
        writeSave(save);
      },
      setOneFingerSteering: function (enabled: boolean) {
        if (phase !== "menu" || !showSet) return;
        save.oneFingerSteering = enabled === true;
        writeSave(save);
      },
      setTilt: function (enabled: boolean) {
        save.tiltSteering = enabled === true;
        tiltDirection = 0;
        writeSave(save);
      },
      setTiltDirection: function (direction: number) { tiltDirection = Math.sign(direction) || 0; },
      setLanguage: chooseLanguage,
      shop: function () {
        return {
          coins: save.coins, fromLeague: shopFromLeague,
          skinPrice: PROFILE.confirmedProfile()?.heroSkinPrice,
          heroSkins: PROFILE.confirmedProfile()?.heroSkins || {},
          activeHero: CHARS[save.char]?.id,
          products: SHOP_ITEMS.map(item => ({
            id: item.id, price: shopItemPrice(item), stock: shopItemStock(item),
            title: t(item.text + ".title"), description: t(item.text + ".shop_description"),
            pending: PROFILE.pendingConsumable(item.key) || null,
          })),
        };
      },
      buyItem: async function (id: string, quantity: number) {
        if (phase !== "items" || !initialProfileReady || buyingItem || !Number.isInteger(quantity) || quantity < 1) return false;
        const item = SHOP_ITEMS.find(product => product.id === id);
        if (!item) return false;
        const price = shopItemPrice(item);
        if (!PROFILE.pendingConsumable(item.key) && (!price || quantity * price > save.coins)) return false;
        buyingItem = id;
        try {
          if (usesProfileWallet()) return await PROFILE.buyConsumable(item.key, quantity);
          save.coins -= price * quantity;
          save[item.stock] = shopItemStock(item) + quantity;
          writeSave(save);
          return true;
        } finally { buyingItem = ""; }
      },
      ticket: async function () {
        if (!canOpenLeagues() || !PROFILE.live) return null;
        const result = await PROFILE.ranked();
        return result?.ok ? result.data?.ranked?.ticketOffer || null : null;
      },
      buyTicket: async function (offer: { day: string; coins: number }) {
        if (phase !== "items" || !canOpenLeagues() || save.coins < offer.coins) return false;
        const result = await PROFILE.refillRanked(offer.day, offer.coins, true);
        return Boolean(result?.ok);
      },
      hasDailyReward,
      tasks: function () {
        return { coins: save.coins, busy: dailyBusy, claiming: dailyClaiming,
          time: dailyTimeLeft(Date.now()), expires: dailyExpires,
          error: dailyClaimError && Date.now() < dailyClaimError.until ? t(dailyClaimError.key) : "",
          items: dailyOwner === profileOwner() ? dailyRows.map(task => ({
            ...task, title: dailyTitle(task), action: dailyClaimButtonId(task),
          })) : [],
        };
      },
      friends: function () {
        return { data: socialView(), busy: socialBusy, loading: socialLoading, live: PROFILE.live };
      },
      friendAction: function (action: string, value: string) {
        const data = socialView();
        if (phase !== "friends" || !data || socialBusy) return false;
        if (action === "request" && /^[a-z0-9-]{4,16}$/i.test(value)) runSocial("request", { code: value }, "social.requested");
        else if (action === "remove" && [...data.friends, ...data.requests].some(peer => peer.id === value)) runSocial("remove", { peer: value });
        else if (action === "accept" && data.incoming.some(peer => peer.id === value)) runSocial("accept", { peer: value }, "social.accepted");
        else if (action === "invite" && data.friends.some(peer => peer.id === value && peer.online)) inviteFriend(value);
        else return false;
        return true;
      },
      account: function () {
        const state = PROFILE.getState();
        const profile = state.profile;
        const owner = profileOwner();
        const linked = telegramLinked();
        const leagueUnlocked = state.verified && canOpenLeagues();
        if (leagueUnlocked && (leagueOwner !== owner || Date.now() >= leagueRefreshAt)) loadLeague();
        const league = leagueUnlocked && leagueOwner === owner ? leagueData : null;
        if (avatarPage && state.verified && (duelOwner !== owner || (!duelError && !duelData))) loadDuels();
        const duelAvatars = duelOwner === owner ? duelData?.avatarRewards ?? [] : [];
        const avatarTier = profile?.avatar?.startsWith("league:") ? profile.avatar.slice(7) : "";
        const earned = new Set([...(careerForOwner()?.badges || []), ...(league?.badges || []), avatarTier]);
        const tiers = Object.keys(leagueThemes).filter(tier => earned.has(tier));
        return { name: profile?.displayName || accountName(false), linked,
          temporary: Boolean(profile && !linked),
          reconnect: state.plainBrowser && linked && !state.verified,
          progression: profileCareer(),
          league: league && { tier: league.tier, rating: league.rating },
          avatar: profile?.avatar ?? "profile",
          leagueAvatars: Object.keys(leagueThemes).map(tier => ({ id: "league:" + tier, earned: tiers.includes(tier) })),
          duelAvatars,
          login: telegramLoginAvailable(), logout: webLogoutAvailable() };
      },
      chooseAvatar: function (avatar: string) {
        if (phase !== "menu" || !showProf || !avatarPage || !PROFILE.live) return false;
        return PROFILE.setAvatar(avatar);
      },
      avatarNotices: function (view: string) {
        const owner = profileOwner();
        const seen = new Set(PROFILE.profile?.avatarNotices ?? []);
        let avatars: { id: string; goal?: number }[] = [];
        if (view === "league" && leagueOwner === owner) {
          avatars = (leagueData?.badges ?? []).map((tier: string) => ({ id: "league:" + tier }));
        } else if (duelOwner === owner && (view === "duels" || (view === "results" && world?.netDuel))) {
          avatars = (duelData?.avatarRewards ?? []).filter(item => item.earned);
        }
        return { owner, avatars: avatars.filter(item => !seen.has(item.id)) };
      },
      acknowledgeAvatars: PROFILE.acknowledgeAvatars,
      leaderboard: function () {
        return { map: boardMap ? MAPS[boardMap - 1].id : "", loading: boardLoading,
          data: boardOwner === profileOwner() ? boardData : null };
      },
      takeLevelRewards: PROFILE.takeLevelRewards,
      guide: function (section: string) {
        if (section === "leagues") return Object.entries(leagueThresholds || {}).map(([tier, points]) => ({
          id: "league-" + tier, title: t("league." + tier), open: true,
          notes: [t("league.points", { n: points })],
        }));
        return encyItems(section).map(entry => {
          const id = entry.type === "hero" ? CHARS[entry.i].id : entry.type === "map" ? entry.M.id
            : entry.type === "bonus" ? entry.B.id || "bigcoin" : entry.kind;
          const note = entry.type === "bonus" ? t("ency.bonus." + id + "_effect", { n: BIGCOIN })
            : encyDesc(entry.type, id);
          const cooldown = entry.type === "hero" && entry.open ? heroCooldownText(CHARS[entry.i]) : "";
          const variants = entry.type === "mob" ? encyMobVariants(id) : undefined;
          const habitats = entry.type === "mob" && !variants?.some(variant => variant.caption)
            ? encyAppearances(id).map(encyAppearanceText) : [];
          return { id, title: encyItemName(entry), open: entry.open, notes: [note, ...habitats], cooldown, variants };
        });
      },
      guideIcon: async function (section: string, id: string, variant?: EncyMobVariant) {
        if (section === "bonuses") return encyBonusCanvas(id);
        const source = MOB_SPRITES[OCEAN_MOB_ART[id] || mapMobSprite(id, variant?.map)]?.src;
        if (source?.startsWith("art64/")) await requestStageSprite(source).ready;
        return encyMobCanvas(id, false, variant);
      },
      refreshResultTasks,
      result: function () {
        if (phase !== "results" || !world || world.training) return null;
        const player = world.players[0];
        const ranked = world.netRanked ? {
          place: player.place, participants: world.players.length, points: world.rankedPoints ?? null,
          reason: whyText(player),
          cover: leagueCover(Object.keys(leagueThemes)[world.netRanked.tier] || leagueData?.tier),
        } : null;
        let duel: string | null = null;
        if (world.netDuel) {
          const opponent = world.players[1];
          const sameHeight = runResultMeters(player) === runResultMeters(opponent);
          if (world.netLost) duel = "duel.interrupted";
          else if (player.place === opponent.place) duel = "duel.draw";
          else if (player.place === 1) duel = sameHeight ? "duel.victory_survival" : "duel.victory";
          else duel = sameHeight ? "duel.defeat_survival" : "duel.defeat";
        }
        return { map: mapInfo(world.map).name, meters: runResultMeters(player), record: mapBest(mapIdx(world.map)),
          newBest: !!world.newBest, earned: world.earned || 0, balance: save.coins,
          limit: limitLabel(world.limited), squad: world.mode === "squad", ranked, duel,
          duelRewards: duel ? world.duelDailyRewards || [] : [],
          standings: world.players.slice().sort((a: any, b: any) => a.place - b.place).map((entry: any) => ({
            place: entry.place, name: !ranked && !duel && (entry.bot || entry.isBot)
              ? t("lobby.bot_named", { n: gameBotNumber(entry) }) : entry.name,
            own: entry === player, hero: CHARS[entry.kind].id,
            skin: entry === player || save.showOtherPlayerSkins ? entry.look.skinStyle : undefined,
            meters: runResultMeters(entry),
          })),
          daily: (duel ? [] : resultDailyTasks(world)).map((task: any) => ({
            title: dailyTitle(task), objective: task.objective, progress: task.progress, target: task.target, gained: task.gained || 0,
          })),
        };
      },
      drawHero: drawMenuHero,
      shopSkinArt: stageHeroArt,
      heroSkinFilter,
    },
    dbgToast: function (s: string) { if (world) { world.toast = s; world.toastT = 70; } },
    getWorld: function () { return world; },
    heroPose: function () { var p0 = world && world.players[0]; var a = p0 && animSt && animSt.get(p0); return a ? a.pose : null; },
    net: NET,
    profile: typeof PROFILE !== "undefined" ? PROFILE : null,
    getSave: function () { return save; },
    getEncy: function () {
      var mobs: any = {};
      for (var kind of ENCY_MOBS) if (encyMobUnlocked(kind)) mobs[kind] = 1;
      return { tab: encyTab, card: encyCard, mobs: mobs };
    },
    getFlash: function () { return flash; },
    getSize: function () { return { lw: LW, lh: LH, scale: SCALE, pScale: pScale, pScaleY: pScaleY, cssScale: cssScale, dpr: Math.max(1, window.devicePixelRatio || 1), isWide: isWide, isPhone: isPhone, phoneLand: phoneLand, paused: paused, landPause: landPause, manualPause: manualPause, resumeCd: resumeCd, cw: canvas.width, ch: canvas.height, viewPad: VIEW_PAD, viewCrop: VIEW_CROP, viewBot: VIEW_BOT, viewShift: VIEW_SHIFT, fieldOx: FIELD_OX, fieldOy: FIELD_OY, viewTopPad: VIEW_TOPPAD, hudInset: HUD_INSET, phoneInt: PHONE_INT, devW: DEV_W, devH: DEV_H }; },
    hopInfo: function () { return lastHop; },
    tap: function (id: string) { activate(id); },
    audioUnlock: function () { audioUnlock(); },
    sfxPlay: function (k: string) { hopSfx(k); },
    sfxStats: function () { return sfxStat; },
    sfxReady: function (k: string) { return !!sfxBuf[k]; },
    screen: function (s: string) { phase = s; },
    start: function (m: string, seed?: number, mapId?: string) { mode = m || "solo"; if (mapId) { save.bg = mapId; lobbyMap = mapId; } startRun(seed, mapId); },
    classifyRunMode: classifyRunMode,
    getRunMode: function () { return world && world.runMode; },
    setDir: function (d: number) { held.kl = d < 0; held.kr = d > 0; },
    setAutoPlay: function (on: boolean) { autoPlay = !!on; },
    ability: function () { abTap = true; },
    setHero: function (k: number) { save.char = k; },
    addCoins: function (n: number) { save.coins += n; writeSave(save); },
    forceResults: function () { if (world) { finish(world); enterResults(); } },
    setVolume: function (v: number) { setMasterVol(v); save.vol = masterVol; save.music = masterVol; save.sfxVol = masterVol; writeSave(save); },
    audioProbe: function () { return readAudioProbe(); },
    menuLayout: function () { return menuLay; },
    heroAlign: function (where: string) {
      var poses = where === "shop" ? ["squash", "up", "fall", "ability"] : ["squash", "up", "fall"];
      var rows: any[] = [];
      for (var k = 0; k < CHARS.length; k++) {
        for (var p = 0; p < poses.length; p++) {
          var pose = poses[p];
          var cv = document.createElement("canvas");
          cv.width = LW; cv.height = 80;
          var g = cv.getContext("2d");
          if (!g) continue;
          var x = jumperXForCenter(LW / 2, CHARS[k].id, pose, 2);
          drawJumper(g, x, 40, makeLook(k, "base", "none"), 1, pose, false, true, 2);
          var img = g.getImageData(0, 0, LW, 80).data;
          var minX = LW, maxX = -1;
          for (var yy = 0; yy < 80; yy++) for (var xx = 0; xx < LW; xx++) {
            if (img[(yy * LW + xx) * 4 + 3] > 20) {
              if (xx < minX) minX = xx;
              if (xx > maxX) maxX = xx;
            }
          }
          var mid = maxX < 0 ? LW / 2 : (minX + maxX + 1) / 2;
          rows.push({ where: where || "menu", kind: k, pose: pose, dx: mid - LW / 2 });
        }
      }
      return rows;
    },
    tabIconsReady: function () { return uiReady("bar_", 5, 16); },
    resultsBoxes: function () { return resultLay; },
    sessionNote: function () { return sessionNote; },
    screenLayout: function () {
      var w: any[] = [];
      if (menuLay && menuLay.chip && menuLay.chip.w) w.push({ id: "chip", x: menuLay.chip.x, y: menuLay.chip.y, w: menuLay.chip.w, h: menuLay.chip.h });
      if (menuLay && menuLay.coins && menuLay.coins.w) w.push({ id: "coins", x: menuLay.coins.x, y: menuLay.coins.y, w: menuLay.coins.w, h: menuLay.coins.h });
      return { phase: phase, wallet: w, boxes: screenLay.slice() };
    },
    pauseLayout: function () { return pauseLay; },
    pixelize: function (img: any) {
      var cv = pixelizeImage(img);
      return cv ? cv.toDataURL("image/png") : "";
    },
    hold: function (on: boolean) { simHold = !!on; acc = 0; },
    pause: function (on: boolean) { paused = !!on; manualPause = !!on; acc = 0; uiAcc = 0; lastT = -1; },
    warp: function (m: number) {
      if (!world) return;
      generateUntil(world, -m * PX_PER_M - LH);
      for (var i = 0; i < world.players.length; i++) {
        var p = world.players[i];
        p.y = -m * PX_PER_M - PH - i * 30; p.vy = -6; p.maxH = -(p.y + PH);
        p.camY = p.y - LH * 0.42;
      }
      world.cameraY = world.players[0].camY;
      world.tick = Math.max(world.tick, 200);
      var cut = world.cameraY + LH + 80;
      world.platforms = world.platforms.filter(function (a: any) { return a.y < cut; });
      world.monsters = world.monsters.filter(function (a: any) { return a.y < cut; });
      world.coins = world.coins.filter(function (a: any) { return a.y < cut; });
    },
    simTicks: function (n: number) {
      if (!world) return null;
      var was = paused; paused = false;
      for (var i = 0; i < n && world.phase === "play"; i++) tickWorld(world, collectInputs());
      paused = was;
      if (world.phase === "results") enterResults();
      return { phase: world.phase, tick: world.tick, players: world.players.map(function (p: any) { return { name: p.name, alive: p.alive, m: metersOf(p), why: p.why }; }) };
    },
    advanceTime: function (seconds: number, hz: number) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      driving = true;
      acc = 0; uiAcc = 0; lastT = 0;
      var ui0 = ui;
      var n = Math.max(0, Math.round(seconds * hz));
      var step = 1000 / hz;
      for (var i = 0; i < n; i++) frame((i + 1) * step);
      driving = false;
      if (running) raf = requestAnimationFrame(frame);
      ui0 = ui - ui0;
      var me = world && world.players[0];
      var platVx = 0;
      if (world) for (var j = 0; j < world.platforms.length; j++) if (world.platforms[j].type === "move") { platVx = world.platforms[j].vx; break; }
      return {
        tick: world ? world.tick : 0, ui: ui0, flashT: flashT,
        m: me ? metersOf(me) : 0, x: me ? me.x : 0, y: me ? me.y : 0,
        charge: me ? me.abCharge : 0, platVx: platVx, phase: phase
      };
    },
    checkGroundMobs: function () { return unsupportedMobs(world); },
    auditReach: function (seed: number, toM: number, mapId?: string, lw?: number) {
      var prev = LW;
      if (lw) LW = lw;
      var w = createWorld(seed >>> 0, "solo", 4, makeLook(4, "base", "none"), mapId || "city");
      generateUntil(w, -toM * PX_PER_M);
      var byY: any = {};
      var ys: number[] = [];
      function add(y: number, p: any) {
        var k = String(y);
        if (!byY[k]) { byY[k] = []; ys.push(y); }
        byY[k].push(p);
      }
      add(0, { x: 8, w: (lw || prev) - 16, type: "normal" });
      for (var i = 0; i < w.platforms.length; i++) {
        var pl = w.platforms[i];
        if (pl.y === 0) continue;
        add(pl.y, pl);
      }
      ys.sort(function (a, b) { return b - a; });
      var fails = 0, example: any = null;
      for (var r = 1; r < ys.length; r++) {
        var gap = ys[r - 1] - ys[r];
        /* A moving row counts as a wall-to-wall stable span: it sweeps the whole width. */
        var sweep = function (list: any[]) {
          for (var q = 0; q < list.length; q++) if (list[q].type === "move") return [{ x: 2, w: (lw || prev) - 4, type: "move" }];
          return list.filter(function (p: any) { return isStableType(p.type); });
        };
        var prevS = sweep(byY[String(ys[r - 1])]);
        var curS = sweep(byY[String(ys[r])]);
        if (!prevS.length || !curS.length) { fails++; if (!example) example = { y: ys[r], gap: gap, why: "empty" }; continue; }
        var reach = horizReachPx(gap);
        for (var a = 0; a < prevS.length; a++) {
          var ok = false;
          for (var b = 0; b < curS.length; b++) if (edgeGap(prevS[a].x, prevS[a].w, curS[b].x, curS[b].w) <= reach + 0.5) ok = true;
          if (!ok) { fails++; if (!example) example = { y: ys[r], gap: gap, reach: reach }; }
        }
      }
      LW = prev;
      return { fails: fails, example: example, rows: ys.length };
    },
    /* Rows that hold a moving platform must hold nothing else (no static platform in its sweep). */
    auditMoveRows: function (seed: number, toM: number, mapId?: string) {
      var w = createWorld(seed >>> 0, "solo", 4, makeLook(4, "base", "none"), mapId || "city");
      generateUntil(w, -toM * PX_PER_M);
      var rows: any = {}, bad = 0, moves = 0;
      for (var i = 0; i < w.platforms.length; i++) { var pl = w.platforms[i]; (rows[pl.y] = rows[pl.y] || []).push(pl); }
      for (var k in rows) {
        var list = rows[k], hasMove = false;
        for (var j = 0; j < list.length; j++) if (list[j].type === "move") hasMove = true;
        if (hasMove) { moves++; if (list.length > 1) bad++; }
      }
      return { moves: moves, bad: bad };
    },
    mageProbe: function (scenario?: string) {
      mode = "solo";
      save.char = 4;
      startRun(7, "city");
      var p = world.players[0];
      var near: any[] = [], far: any = null;
      if (scenario) {
        world.platforms = [];
        world.monsters = [];
        world.coins = [];
        world.nextY = -1600;
        if (scenario === "occupied") {
          var targetY = p.y - MAGE_RUNE_M * PX_PER_M;
          near = [
            mkMob("bat", p.x, targetY - 5, 0, { b: "test" }),
            mkMob("bat", p.x + 52, targetY + 45, 0, { b: "test" }),
          ];
          far = mkMob("bat", p.x, targetY - MAGE_RUNE_RADIUS - 30, 0, { b: "test" });
          world.monsters.push(...near, far);
        } else if (scenario === "edge-left" || scenario === "edge-right") {
          var left = scenario === "edge-left";
          p.x = left ? 2 : LW - PW - 2;
          var arrivalY = p.y - MAGE_RUNE_M * PX_PER_M;
          near = [mkMob("bat", left ? 26 : LW - 40, arrivalY, 0, { b: "test" })];
          far = mkMob("bat", left ? LW - 16 : 4, arrivalY, 0, { b: "test" });
          world.monsters.push(...near, far);
        }
      }
      p.abCharge = p.abNeed;
      var y0 = p.y;
      tickWorld(world, { 0: { dir: 0, ab: true } });
      var y1 = p.y, n = p.teleN;
      for (var i = 0; i < 4; i++) tickWorld(world, { 0: { dir: 0 } });
      var y2 = p.y;
      for (var i = 5; i < 80 && (p.teleN || p.abilityRise); i++) tickWorld(world, { 0: { dir: 0 } });
      var pad = world.platforms.find(function (pl: any) { return pl.rune && pl.y === p.baseY; });
      return { y0, y1, y2, n, rise: (y0 - p.y) / PX_PER_M, landed: p.baseY === p.y + PH,
        alive: p.alive, cooldown: CHARS[4].need * STEP, padLife: pad ? pad.lifeT : 0,
        abilityKills: world.dailyEvents?.abilityKills || 0, nearAlive: near.map((mob: any) => mob.alive), farAlive: far?.alive,
        fireballs: world.abilityShots.some((shot: any) => shot.kind === "mageRuneBurst") };
    },
    lobbyProbe: function (inset: number) {
      testInsetTop = inset || 0;
      phase = "net";
      NET.sub = "room";
      NET.st = "online";
      NET.you = 1;
      NET.room = { code: "1234", you: 1, host: 1, map: "city", players: [
        { pid: 1, slot: 0, name: "ROMAN", kind: 1, ready: true, on: true },
        { pid: 2, slot: 1, name: "АННА", kind: 0, ready: true, on: true },
        { pid: 3, slot: 2, name: "БОТ", kind: 2, ready: true, on: true, bot: true },
        { pid: 4, slot: 3, name: "МИРА", kind: 3, ready: false, on: true }
      ] };
      NET.session = { rounds: [{ round: 1 }, { round: 2 }, { round: 3 }, { round: 4 }, { round: 5 }], names: { 1: "ROMAN", 2: "АННА", 3: "БОТ", 4: "МИРА" }, wins: { 1: 2, 2: 1, 3: 1, 4: 1 }, best: { 1: 10, 2: 9, 3: 8, 4: 7 } };
      screenLay = [];
      hits = [];
      NET.draw(netApi);
      var boxes = screenLay.slice();
      testInsetTop = 0;
      return { lw: LW, lh: LH, boxes: boxes, evening: NET.eveningState || null };
    },
    eveningProbe: function (count: number) {
      testInsetTop = 0;
      phase = "net";
      NET.sub = "room";
      NET.st = "online";
      NET.you = 1;
      NET.evOff = 0;
      var players: any[] = [];
      var names: any = {};
      var wins: any = {};
      var best: any = {};
      var n = Math.max(1, Math.min(8, count || 1));
      for (var i = 1; i <= Math.min(4, n); i++) {
        players.push({ pid: i, slot: i - 1, name: "P" + i, kind: 0, ready: true, on: true });
      }
      for (var j = 1; j <= n; j++) { names[j] = "P" + j; wins[j] = n - j; best[j] = 100 - j; }
      NET.room = { code: "1234", you: 1, host: 1, map: "city", players: players };
      NET.session = {
        rounds: [{ round: 1 }, { round: 2 }, { round: 3 }, { round: 4 }, { round: 5 }],
        names: names, wins: wins, best: best,
      };
      var seen: any = {};
      var pages = 0;
      var state: any = null;
      while (pages < 8) {
        screenLay = [];
        hits = [];
        NET.draw(netApi);
        state = NET.eveningState;
        if (!state) break;
        for (var s = 0; s < state.fit; s++) seen[state.off + s] = 1;
        pages++;
        if (state.off + state.fit >= state.total) break;
        NET.evOff = state.off + state.fit;
      }
      var covered = 0;
      for (var k in seen) covered++;
      var boxes = screenLay.slice();
      testInsetTop = 0;
      return { round: state && state.round, title: state && state.title, total: state && state.total, covered: covered, pages: pages, boxes: boxes, lh: LH };
    },
    inspectMap: function (seed: number, toM: number, mapId?: string) {
      var w = createWorld(seed, "solo", 0, makeLook(0, "base", "none"), mapId || save.bg);
      generateUntil(w, -toM * PX_PER_M - 200);
      return {
        jumpH: JUMP_H, gapCap: GAP_CAP, rowSep: ROW_SEP, xSep: X_SEP, lw: LW,
        platforms: w.platforms.map(function (p: any) { return { x: p.x, y: p.y, w: p.w, type: p.type, spring: p.spring, row: p.row, vx: p.vx }; }),
        monsters: w.monsters.map(function (m: any) { return { kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h, b: m.b, topY: m.topY, home: !!m.home }; }),
        unsupported: unsupportedMobs(w),
        coins: w.coins.map(function (c: any) { return { x: c.x, y: c.y }; }),
        items: w.items.map(function (c: any) { return { kind: c.kind, x: c.x, y: c.y }; })
      };
    }
  };
}

/* @@APP */
export default function App() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const game = startHoppak(cv);
    return () => { game.destroy(); };
  }, []);
  return (
    <div style={{ position: "fixed", inset: 0, width: "100%", height: "100%", margin: 0, background: "#070510", overflow: "hidden", touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", WebkitTapHighlightColor: "transparent", display: "flex", alignItems: "center", justifyContent: "center", padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)" } as any}>
      <canvas ref={ref} tabIndex={0} style={{ display: "block", imageRendering: "pixelated", touchAction: "none", outline: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", WebkitTapHighlightColor: "transparent" } as any} />
      <div id="desk-hint" style={{ display: "none", position: "fixed", bottom: 6, left: 0, right: 0, textAlign: "center", font: "600 11px/1 monospace", color: "#9a8ab8", letterSpacing: "0.4px", pointerEvents: "none" }}></div>
    </div>
  );
}
