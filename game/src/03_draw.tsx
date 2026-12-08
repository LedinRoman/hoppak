
/* ---------------- Drawing: world ---------------- */
var SKY: any = {
  city: [[0, "#2a1868", "#622c9a", "#e66e9a"], [700, "#222c7c", "#4854ba", "#9c7ee6"], [1600, "#1e2678", "#3444aa", "#666ce0"], [3000, "#1a1860", "#3a2898", "#7a3ec8"]],
  jungle: [[0, "#185c74", "#2ca098", "#96e896"], [700, "#1e709e", "#38b4c8", "#a8f0c8"], [1600, "#205898", "#4290d8", "#92d4ff"], [3000, "#263888", "#5064c4", "#86a8f8"]],
  ice: [[0, "#2c68a8", "#58ace8", "#c4f2ff"], [700, "#2658a4", "#4ea2e6", "#b2e8ff"], [1600, "#264c9e", "#4e80d4", "#a8c8ff"], [3000, "#2c3c94", "#5a5ec4", "#b096f4"]],
  lava: [[0, "#692338", "#c8483a", "#ffa050"], [700, "#742944", "#d65046", "#ffb15b"], [1600, "#662960", "#b9475f", "#ff8669"], [3000, "#562870", "#a04185", "#f06d86"]],
  aqua: [[0, "#126096", "#2098c8", "#68e6e8"], [700, "#16589c", "#268cd0", "#58d4f0"], [1600, "#204ea4", "#367ce0", "#68b8ff"], [3000, "#2a44a8", "#4e66e4", "#8a9eff"]],
  space: [[0, "#242078", "#4838b8", "#8264f4"], [700, "#1e2e8c", "#3a56d0", "#64a4f8"], [1600, "#2a2284", "#5a34be", "#a458e8"], [3000, "#24248a", "#4844c4", "#7888f8"]]
};
function skyAt(skin: string, m: number) {
  var ks = SKY[skin] || SKY.city;
  if (m <= ks[0][0]) return ks[0].slice(1);
  for (var i = 1; i < ks.length; i++) {
    if (m < ks[i][0]) {
      var t = (m - ks[i - 1][0]) / (ks[i][0] - ks[i - 1][0]);
      return [mixHex(ks[i - 1][1], ks[i][1], t), mixHex(ks[i - 1][2], ks[i][2], t), mixHex(ks[i - 1][3], ks[i][3], t)];
    }
  }
  return ks[ks.length - 1].slice(1);
}
function hash(n: number) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

function drawCloud(ctx: Ctx, x: number, y: number, s: number, col: string, hl: string, sh: string) {
  rect(ctx, x + 6 * s, y, 9 * s, 2 * s, col);
  rect(ctx, x + 2 * s, y + 2 * s, 19 * s, 2 * s, col);
  rect(ctx, x, y + 4 * s, 26 * s, 3 * s, col);
  rect(ctx, x + 7 * s, y, 5 * s, s, hl);
  rect(ctx, x + 3 * s, y + 2 * s, 4 * s, s, hl);
  rect(ctx, x + 2 * s, y + 7 * s, 22 * s, s, sh);
}
function drawBuildings(ctx: Ctx, baseY: number, seed: number, far: boolean, tick: number) {
  var x = viewX0() - 4, i = 0;
  while (x < LW + VIEW_PAD) {
    var bw = (far ? 10 : 14) + Math.floor(hash(seed + i) * (far ? 8 : 10));
    var bh = (far ? 22 : 30) + Math.floor(hash(seed + i * 3.1) * (far ? 30 : 34));
    var top = Math.round(baseY - bh);
    var col = far ? (i % 2 ? "#281e5c" : "#30246c") : (i % 2 ? "#1c1444" : "#221852");
    rect(ctx, x, top, bw, bh + 200, col);
    rect(ctx, x, top, bw, 1, far ? "#423484" : "#3a2c74");
    if (!far && hash(seed + i * 7) > 0.6) { rect(ctx, x + 3, top - 5, 1, 5, "#3a2c74"); if (Math.floor(tick / 30 + i) % 2) rect(ctx, x + 3, top - 6, 1, 1, C.red); }
    if (!far && hash(seed + i * 9) > 0.7) rect(ctx, x + bw - 7, top - 4, 5, 4, "#3a2c74");
    for (var wy = top + 3; wy < baseY - 2; wy += far ? 5 : 6) {
      for (var wx = x + 2; wx < x + bw - 2; wx += far ? 4 : 5) {
        var hv = hash(wx * 13.7 + wy * 7.3 + seed);
        if (hv > (far ? 0.7 : 0.58)) {
          var lit = far ? "#8a7ac8" : hv > 0.92 ? "#7ee0f8" : "#ffd060";
          if (!far && hv > 0.985 && Math.floor(tick / 40 + wx) % 3 === 0) lit = "#7a6a44";
          rect(ctx, wx, wy, far ? 1 : 2, far ? 1 : 2, lit);
        }
      }
    }
    x += bw + (far ? 1 : 2);
    i++;
  }
}
function drawPeaks(ctx: Ctx, baseY: number, seed: number, col: string, capCol: string, far: boolean) {
  var x = viewX0() - 8, i = 0;
  while (x < LW + VIEW_PAD + 8) {
    var w = (far ? 22 : 28) + Math.floor(hash(seed + i) * 14);
    var h = (far ? 26 : 36) + Math.floor(hash(seed + i * 2.3) * 26);
    for (var r = 0; r < h; r += 2) {
      var rw = Math.max(2, Math.round((w * (r + 2)) / h));
      rect(ctx, x + Math.floor((w - rw) / 2), baseY - h + r, rw, 2, r < h * 0.35 ? capCol : col);
    }
    rect(ctx, x, baseY, w, 120, col);
    x += w - 6;
    i++;
  }
}
const stagingPlayArt = typeof HOP_STAGING !== "undefined" && HOP_STAGING;
const androidStageArt = stagingPlayArt && (/\bAndroid\b/i.test(navigator.userAgent) ||
  (window as any).Telegram?.WebApp?.platform === "android");
const playBackdropCeiling = 2000;
const playBackdropEaseRange = 350;
const playBackdropScreenHeights = 1.64;
const playBackdropParticles: Record<string, { color: string; drift: number }> = {
  city: { color: "#fff2c6", drift: -.035 },
  jungle: { color: "#f0ffd0", drift: -.045 },
  ice: { color: "#edf9ff", drift: .065 },
  lava: { color: "#ffd095", drift: -.085 },
  aqua: { color: "#b2f7fa", drift: -.055 },
  space: { color: "#dce9ff", drift: 0 },
};
type PlayBackdropLayer = { image: HTMLImageElement; drawable: boolean; ready: Promise<void> };
type PlayBackdropSet = {
  map: string;
  panorama: PlayBackdropLayer;
  ready: Promise<void>;
};
const playBackdrops = new Map<string, PlayBackdropSet>();
let stageSprites: Promise<void> | null = null;
let gameArt: Promise<void>[] | null = null;
let gameArtReady = false;

function loadPlayBackdrop(file: string, priority: "low" | "high"): PlayBackdropLayer {
  const image = new Image();
  image.decoding = "async";
  image.fetchPriority = priority;
  const ready = new Promise<void>(resolve => {
    image.onload = async () => {
      try { await image.decode?.(); } catch (_error) {}
      layer.drawable = image.naturalWidth > 0;
      resolve();
    };
    image.onerror = () => resolve();
  });
  const layer = { image, drawable: false, ready };
  image.src = stageArtUrl("backgrounds/" + file + ".webp");
  return layer;
}

function playBackdropFile(map: string) {
  return map + (map === "city" || map === "jungle" ? "-ascent-sunny" : "-ascent") + (androidStageArt ? "-android" : "");
}

function preparePlayBackdrops(skin: string, warm = false) {
  const map = mapInfo(skin).id;
  const cached = playBackdrops.get(map);
  if (cached) {
    if (!warm) cached.panorama.image.fetchPriority = "high";
    return cached;
  }

  const panorama = loadPlayBackdrop(playBackdropFile(map), warm ? "low" : "high");
  const set = { map, panorama, ready: panorama.ready };
  playBackdrops.set(map, set);
  return set;
}
function warmStageSprites() {
  if (stageSprites) return stageSprites;
  const jobs = [
    () => art64Cv("coin", ART64.coin.src),
    ...Object.keys(ART64.plat).map(key => () => art64Cv("p:" + key, ART64.plat[key].src)),
    ...Object.keys(MOB_SPRITES).filter(key => !MOB_SPRITES[key].src?.startsWith("art64/"))
      .map(key => () => mobSpriteCanvas(key)),
    ...Object.keys(FX64).map(key => () => fx64Sheet(key)),
  ];
  for (const map of MAPS) {
    const art = bg64(map.id);
    for (const key of Object.keys(art || {})) {
      if (typeof art[key] === "string" && art[key].startsWith("data:image/")) {
        jobs.push(() => art64Cv("bg:" + art.__id + key, art[key]));
      }
    }
  }

  stageSprites = new Promise<void>(resolve => {
    let next = 0;
    function decodeBatch() {
      const stopAt = performance.now() + 6;
      do { jobs[next++](); } while (next < jobs.length && performance.now() < stopAt);
      if (next === jobs.length) {
        resolve();
      } else if (typeof requestIdleCallback === "function") requestIdleCallback(decodeBatch, { timeout: 100 });
      else window.setTimeout(decodeBatch, 12);
    }
    window.setTimeout(decodeBatch, 0);
  });
  return stageSprites;
}
function playBackdropProgress(cameraMeters: number) {
  const easeStart = playBackdropCeiling - playBackdropEaseRange;
  const ease = clamp((cameraMeters - easeStart) / playBackdropEaseRange, 0, 1);
  // Preserve scroll speed up to the summit approach, then bring it to zero.
  const traveled = Math.min(cameraMeters, easeStart) + playBackdropEaseRange * ease * (1 - ease / 2);
  return traveled / (playBackdropCeiling - playBackdropEaseRange / 2);
}

function drawPlayBackdrop(ctx: Ctx, map: string, cameraMeters: number) {
  const { panorama } = playBackdrops.get(map) || preparePlayBackdrops(map);
  if (!panorama.drawable) return null;

  const left = Math.floor(viewX0()) - 1;
  const top = Math.floor(viewTop());
  const width = Math.ceil(viewW()) + 2;
  const highest = Math.min(top, 0);
  const image = panorama.image;
  const aspect = image.naturalHeight / image.naturalWidth;
  // Anchor the framing to the field so small Telegram viewport changes keep the same scale.
  const sceneHeight = Math.max(LH - highest, LH * playBackdropScreenHeights);
  const displayW = Math.ceil(Math.max(width * 1.04, sceneHeight / aspect));
  const displayH = displayW * aspect;
  const lowest = LH - displayH;
  const x = left - (displayW - width) / 2;
  const y = lerp(lowest, highest, playBackdropProgress(cameraMeters));

  ctx.save();
  // Smooth the fractional scaling of the painted backdrop.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "low";
  ctx.drawImage(image, x, y, displayW, displayH);
  ctx.restore();

  // Match the waterline in the Ocean panorama so bubbles stay below the surface.
  return { waterline: map === "aqua" ? y + displayH * .187 : null };
}

function drawPlayBackdropParticles(ctx: Ctx, map: string, cameraMeters: number, tick: number, waterline: number | null) {
  const { color, drift } = playBackdropParticles[map];
  const top = hudY(25);
  const span = Math.max(1, viewY1() - top - 4);
  const width = viewW();
  for (let i = 0; i < 17; i++) {
    const depth = .7 + .6 * hash(i + 12);
    const offset = mod(hash(i + 57) * span + (cameraMeters * .06 + tick * drift) * depth, span);
    const y = top + offset;
    const x = viewX0() + (.22 + .56 * hash(i + 91)) * width + Math.sin(tick * .02 + i) * 2;
    const edge = Math.min(offset, span - offset, waterline === null ? 16 : y - waterline);
    ctx.globalAlpha = clamp(edge / 16, 0, 1) * (.24 + .13 * Math.sin(tick * .025 + i * 2));
    rect(ctx, x, y, 1, 1, color);
  }
  ctx.globalAlpha = 1;
}

function drawBg(ctx: Ctx, camY: number, tick: number, skin: string, menu?: boolean, contrastBonus = 0, playHeight?: number) {
  const map = mapInfo(skin).id;
  const cameraMeters = Math.max(0, -camY - (LH - 70)) / PX_PER_M;
  const backdrop = stagingPlayArt && playHeight != null ? drawPlayBackdrop(ctx, map, cameraMeters) : null;
  applyBgContrast(ctx, function () {
    if (backdrop) drawPlayBackdropParticles(ctx, map, cameraMeters, tick, backdrop.waterline);
    else drawBgLayers(ctx, camY, tick, map, menu, playHeight);
  }, map, contrastBonus);
}
function spaceObjectFade(centerY: number, top: number, bottom: number) {
  var opacity = band(centerY, top - 30, top + 40, bottom - 50, bottom + 30);
  return opacity * opacity * (3 - 2 * opacity);
}
function drawBgLayers(ctx: Ctx, camY: number, tick: number, map: string, menu?: boolean, playHeight?: number) {
  var alt = Math.max(0, -camY - (LH - 70));
  var m = alt / PX_PER_M;
  var sky = skyAt(map, m);
  var i, k;
  /* v1.0: smooth sky (no 24 dashed bands)
     so layers meet a continuous gradient. */
  var skyTop = Math.floor(viewTop()), skyBot = Math.ceil(viewY1()), skyH = skyBot - skyTop;
  /* One gradient fill: separate 1-px rows leave faint seams once the phone scale is fractional (anti-aliased edges). */
  const height = playHeight ?? m;
  var skyG = ctx.createLinearGradient(0, skyTop, 0, skyBot);
  skyG.addColorStop(0, sky[0]); skyG.addColorStop(0.5, sky[1]); skyG.addColorStop(1, sky[2]);
  ctx.fillStyle = skyG;
  ctx.fillRect(Math.floor(viewX0()) - 1, skyTop, Math.ceil(viewW()) + 2, skyH);
  /* v1.0 final layers: s(name, speed) = scroll at this height relative to the layer's shown height */
  var LS = function (name: string, speed: number) { var l = bgL(map, name); return l ? speed * (alt - l.m * PX_PER_M) : 0; };
  /* stars / plankton / embers */
  if (bgL(map, "stars")) {
    ctx.globalAlpha = clamp(0.55 + m / 2200, 0.55, 1);
    drawBgTile64(ctx, map, "stars", LS("stars", 0.065), LH, 0);
    ctx.globalAlpha = 1;
  } else if (map === "city" || map === "space" || map === "ice" || (map === "jungle" && m > 500)) {
    var starA = map === "space" ? 0.9 : clamp(0.55 + m / 2200, 0.55, 1);
    var nStars = map === "space" ? 68 : Math.round(lerp(28, 72, clamp(m / 2500, 0, 1)));
    for (i = 0; i < nStars; i++) {
      var sx = Math.floor(hash(i) * viewW()) + viewX0();
      var sy = mod(Math.floor(hash(i + 50) * (LH + 40)) + alt * (0.04 + hash(i + 90) * 0.05), LH + 40) - 20;
      if (map !== "space" && m < 300 && sy > LH * 0.65) continue;
      var tw = (Math.floor(tick / 14) + i) % 9 === 0;
      ctx.globalAlpha = starA * (tw ? 0.5 : 1);
      var scol = map === "space" && i % 5 === 0 ? "#88f4ff" : map === "space" && i % 7 === 0 ? "#ffa8f8" : "#fff6d8";
      rect(ctx, sx, sy, 1, 1, scol);
      if (i % 7 === 0 && !tw) { rect(ctx, sx - 1, sy, 3, 1, scol); rect(ctx, sx, sy - 1, 1, 3, scol); }
    }
    ctx.globalAlpha = 1;
  }
  /* sun / moon */
  if (bgL(map, "sun_moon")) {
    /* same height rule as before (README): moon 6 + alt*0.015, sun 14 + alt*0.01, never above 28 (70 in menus) */
    var smY = function (a: number) {
      var y = map === "city" || map === "space" ? Math.max(28, Math.round(6 + a * 0.015)) : Math.max(28, Math.round(14 + a * 0.01));
      return menu ? Math.max(70, y) : y;
    };
    var smA = map === "city" ? 1 - clamp((m - 1200) / 600, 0, 1) : 1;
    if (smA > 0) {
      ctx.globalAlpha = smA;
      drawBgObj64(ctx, map, "sun_moon", smY(alt) - smY(bgL(map, "sun_moon").m * PX_PER_M));
      ctx.globalAlpha = 1;
    }
  } else if (map === "city" || map === "space") {
    var moonA = map === "space" ? 0.95 : 1 - clamp((m - 1200) / 600, 0, 1);
    if (moonA > 0) {
      var mx = LW - 21, my = Math.max(28, Math.round(6 + alt * 0.015)); if (menu) my = Math.max(70, my);
      ctx.globalAlpha = moonA;
      var b64m = bg64(map);
      if (b64m) { drawBgSprite64(ctx, b64m, "moon", b64m.moon, mx, my); ctx.globalAlpha = 1; } else {
      var mc = map === "space" ? "#a8d8ff" : "#f8e4a8", md = map === "space" ? "#78a8e0" : "#e0c078";
      rect(ctx, mx + 3, my, 10, 16, mc); rect(ctx, mx, my + 3, 16, 10, mc); rect(ctx, mx + 1, my + 1, 14, 14, mc);
      rect(ctx, mx + 4, my + 4, 3, 3, md); rect(ctx, mx + 10, my + 8, 3, 2, md); rect(ctx, mx + 6, my + 11, 2, 2, md);
      rect(ctx, mx + 3, my + 2, 4, 1, "#ffffff");
      ctx.globalAlpha = 1;
      }
    }
  } else if (map === "jungle" || map === "lava") {
    var sunC = map === "lava" ? "#ffdc60" : "#fff4a8", sunR = map === "lava" ? "#ff9440" : "#ffd868";
    var sx0 = LW - 24, sy0 = Math.max(28, Math.round(14 + alt * 0.01)); if (menu) sy0 = Math.max(70, sy0);
    var b64s = bg64(map);
    if (b64s) drawBgSprite64(ctx, b64s, "sun", b64s.sun, 130, sy0 - 6) /* studio G2w 26x26, layer (130,64) at m=700 when sy0=70 */; else {
    ctx.globalAlpha = 0.25; rect(ctx, sx0 - 3, sy0 - 3, 22, 22, sunR); ctx.globalAlpha = 1;
    rect(ctx, sx0 + 3, sy0, 10, 16, sunC); rect(ctx, sx0, sy0 + 3, 16, 10, sunC); rect(ctx, sx0 + 1, sy0 + 1, 14, 14, sunC);
    }
  }
  /* aurora (city high & ice) */
  var aur = map === "ice" ? 0.85 : map === "city" ? band(m, 900, 1400, 3200, 4200) : 0;
  if (aur > 0 && bgL(map, "aurora")) {
    ctx.globalAlpha = map === "ice" ? 0.6 : 0.55 * aur;
    drawBgBand64(ctx, map, "aurora", 0);
    ctx.globalAlpha = 1;
  } else if (aur > 0) {
    var acs = map === "ice" ? ["#72ffdc", "#7cd8ff", "#f288ff"] : ["#6af8c0", "#6ed4ff", "#f080e8"];
    for (k = 0; k < 3; k++) {
      ctx.globalAlpha = 0.42 * aur;
      for (var ax = viewX0(); ax < LW + VIEW_PAD; ax += 2) {
        var ay = 46 + k * 16 + Math.sin(ax * 0.045 + tick * 0.012 + k * 1.7) * 9 + Math.sin(ax * 0.11 + k) * 3;
        rect(ctx, ax, ay, 2, 7 - k, acs[k]);
      }
    }
    ctx.globalAlpha = 1;
  }
  /* vibrant nebulae & planet (space always, city high) */
  var sp = map === "space" ? 1 : map === "city" ? clamp((m - 2000) / 800, 0, 1) : 0;
  if (sp > 0 && map === "space" && bgL(map, "nebulae")) {
    ctx.globalAlpha = 0.77;
    drawBgTile64(ctx, map, "nebulae", LS("nebulae", 0.03), LH + 120, 0);
    var plY = function (a: number) { return mod(70 + a * 0.02, LH + 80) - 40; };
    var plL = bgL(map, "planet");
    if (plL) {
      var pdy = plY(alt) - plY(plL.m * PX_PER_M);
      /* the cycle wraps at LH+80: keep the drawn box inside the old -40..LH+40 window */
      if (plL.y + pdy > LH + 40) pdy -= LH + 80;
      ctx.globalAlpha = spaceObjectFade(plL.y + pdy + plL.h / 2, skyTop, skyBot);
      drawBgObj64(ctx, map, "planet", pdy);
    }
    ctx.globalAlpha = 0.7;
    drawBgTile64(ctx, map, "asteroids", LS("asteroids", 0.35), LH, tick * 0.06);
    ctx.globalAlpha = 1;
  } else if (sp > 0) {
    var nebs = [[32, 0.2, "#b44ee0"], [120, 0.7, "#3e8ce8"], [72, 1.3, "#e84ea0"]];
    for (k = 0; k < nebs.length; k++) {
      var nx = nebs[k][0] as number, ny = mod(Math.floor((nebs[k][1] as number) * 200) + alt * 0.03, LH + 120) - 60;
      ctx.globalAlpha = 0.42 * sp;
      for (var yy = -24; yy <= 24; yy += 2) for (var xx = -30; xx <= 30; xx += 2) {
        if ((xx * xx) / 900 + (yy * yy) / 576 < 1 - hash(xx * 3 + yy * 7 + k) * 0.45 && ((xx + yy) / 2) % 2 === 0) rect(ctx, nx + xx, ny + yy, 2, 2, nebs[k][2] as string);
      }
    }
    var py = map === "space" ? mod(70 + alt * 0.02, LH + 80) - 40 : Math.round(70 + (alt - 2300 * PX_PER_M) * 0.015);
    ctx.globalAlpha = map === "space" ? spaceObjectFade(py, skyTop, skyBot) : sp;
    if (py > -40 && py < LH + 40) {
      var px0 = 34;
      for (var ry = -11; ry <= 11; ry++) {
        var hw = Math.floor(Math.sqrt(121 - ry * ry));
        rect(ctx, px0 - hw, py + ry, hw * 2 + 1, 1, ry < -4 ? "#ffb884" : ry < 3 ? "#e88a62" : "#b85a48");
      }
      rect(ctx, px0 - 20, py + 1, 41, 1, "#fff0b4"); rect(ctx, px0 - 17, py + 2, 35, 1, "#e0c88c"); rect(ctx, px0 - 14, py - 3, 6, 2, "#ffd09c");
    }
    for (k = 0; k < 6; k++) {
      ctx.globalAlpha = map === "space" ? 0.7 : sp;
      var asx = mod(Math.floor(hash(k + 300) * LW) + tick * (0.05 + k * 0.01), LW + 10) - 5;
      var asy = mod(Math.floor(hash(k + 400) * LH) + alt * 0.35, LH + 20) - 10;
      rect(ctx, asx, asy, 4, 3, "#968cb4"); rect(ctx, asx + 1, asy - 1, 2, 1, "#bab0d8"); rect(ctx, asx + 1, asy + 1, 1, 1, "#6a6088");
    }
    ctx.globalAlpha = 1;
  }
  /* aqua sunbeams + bubbles + floating corals */
  if (map === "aqua" && bgL(map, "sunbeams")) {
    drawBgBand64(ctx, map, "sunbeams", 0); /* static; the PNG carries its own alpha */
    drawBgTile64(ctx, map, "bubbles", LS("bubbles", 0.25) - tick * 0.45, LH, 0);
  } else if (map === "aqua") {
    ctx.globalAlpha = 0.18;
    for (k = 0; k < 4; k++) {
      var bx = 18 + k * 38;
      for (var by = viewY0(); by < viewY1(); by += 8) rect(ctx, bx + Math.floor(by * 0.14), by, 10, 8, "#c8ffff");
    }
    ctx.globalAlpha = 0.65;
    for (k = 0; k < 16; k++) {
      var ux = mod(Math.floor(hash(k + 500) * LW) + Math.sin(tick * 0.05 + k) * 4, LW);
      var uy = mod(Math.floor(hash(k + 600) * LH) - tick * (0.35 + (k % 3) * 0.15) + alt * 0.25, LH);
      var sz = k % 4 === 0 ? 3 : 2;
      rect(ctx, ux, uy, sz, sz, "#a8f8ff");
      if (sz === 3) rect(ctx, ux, uy, 1, 1, "#ffffff");
    }
    ctx.globalAlpha = 1;
  }
  /* ice falling snowflakes */
  if (map === "ice" && bgL(map, "snow")) {
    ctx.globalAlpha = 0.8;
    drawBgTile64(ctx, map, "snow", LS("snow", 0.28) + tick * 0.4, LH, Math.sin(tick * 0.03) * 2);
    ctx.globalAlpha = 1;
  } else if (map === "ice") {
    ctx.globalAlpha = 0.8;
    for (k = 0; k < 24; k++) {
      var fx = mod(Math.floor(hash(k + 700) * LW) + Math.sin(tick * 0.03 + k) * 5, LW);
      var fy = mod(Math.floor(hash(k + 800) * LH) + tick * (0.3 + (k % 3) * 0.12) + alt * 0.28, LH);
      rect(ctx, fx, fy, k % 5 === 0 ? 2 : 1, k % 5 === 0 ? 2 : 1, "#ffffff");
    }
    ctx.globalAlpha = 1;
  }
  /* lava rising embers */
  if (map === "lava" && bgL(map, "embers")) {
    ctx.globalAlpha = 0.9;
    drawBgTile64(ctx, map, "embers", LS("embers", 0.3) - tick * 0.6, LH, Math.sin(tick * 0.04) * 2);
    ctx.globalAlpha = 1;
  } else if (map === "lava") {
    for (k = 0; k < 20; k++) {
      var ex = mod(Math.floor(hash(k + 900) * LW) + Math.sin(tick * 0.06 + k) * 6, LW);
      var ey = mod(Math.floor(hash(k + 950) * LH) - tick * (0.45 + (k % 3) * 0.15) + alt * 0.3, LH);
      rect(ctx, ex, ey, k % 3 === 0 ? 2 : 1, k % 3 === 0 ? 2 : 1, k % 2 ? "#ffd850" : "#ff6830");
    }
  }
  /* clouds (city, jungle, ice, lava) */
  if (map === "city" || map === "jungle" || map === "ice" || map === "lava") {
    var cl = map === "city" ? band(m, 120, 450, 1700, 2400) : 0.85;
    if (cl > 0 && bgL(map, "clouds_small")) {
      /* README: small 0.18 / cycle LH+60, big 0.42 / cycle LH+80; city keeps its 0.72 / 0.9 band alpha */
      ctx.globalAlpha = map === "city" ? 0.72 * cl : 1;
      drawBgTile64(ctx, map, "clouds_small", LS("clouds_small", 0.18), LH + 60, tick * 0.035);
      ctx.globalAlpha = map === "city" ? 0.9 * cl : 1;
      drawBgTile64(ctx, map, "clouds_big", LS("clouds_big", 0.42), LH + 80, -tick * 0.07);
      ctx.globalAlpha = 1;
    } else if (cl > 0) {
      ctx.globalAlpha = 0.72 * cl;
      var cf = mixHex(sky[2], "#ffffff", 0.35), ch = mixHex(sky[2], "#ffffff", 0.65), cs = mixHex(sky[1], "#201840", 0.18);
      for (k = 0; k < 7; k++) {
        var cx = mod(Math.floor(hash(k + 10) * 200) + tick * (k % 2 ? 0.04 : -0.03), LW + 60) - 30;
        var cy = mod(k * 61 + alt * 0.18, LH + 60) - 30;
        var b64c = bg64(map);
        if (b64c) { if (b64c.cloudAlpha) ctx.globalAlpha = b64c.cloudAlpha; drawBgSprite64(ctx, b64c, "cs" + (k % b64c.cs.length), b64c.cs[k % b64c.cs.length], cx, cy); }
        else drawCloud(ctx, cx, cy, 1, cf, ch, cs);
      }
      ctx.globalAlpha = 0.9 * cl;
      var nf = mixHex(sky[2], "#ffffff", 0.58), nh = "#ffffff", ns = mixHex(sky[2], "#201840", 0.12);
      for (k = 0; k < 4; k++) {
        var ncx = mod(Math.floor(hash(k + 20) * 220) + tick * (k % 2 ? 0.09 : -0.07), LW + 80) - 60;
        var ncy = mod(k * 109 + 40 + alt * 0.42, LH + 80) - 40;
        var b64n = bg64(map);
        if (b64n) { if (b64n.cloudAlpha) ctx.globalAlpha = b64n.cloudAlpha; drawBgSprite64(ctx, b64n, "cb" + (k % b64n.cb.length), b64n.cb[k % b64n.cb.length], ncx, ncy); }
        else drawCloud(ctx, ncx, ncy, 2, nf, nh, ns);
      }
      ctx.globalAlpha = 1;
    }
  }
  /* map horizon silhouettes */
  var farBase = LH - 64 + alt * 0.1;
  var nearBase = LH - 40 + alt * 0.3;
  var b64h = bg64(map);
  if (b64h) {
    /* v1.0 seam fix (code only): the three layers scroll at 0.1 / 0.3 / 1.0 of the climb, so a slower layer's
       bottom used to come apart from the faster one in front and its flat fill colour showed as a hard band.
       Keep them stacked: a layer is pushed down just enough that its bottom stays behind the solid part of
       the layer in front (floor -> near -> far). Parallax is unchanged while they overlap anyway. */
    /* final strips run from their top row to the layer bottom (346): top = layer top + parallax */
    var nearTop = b64h.nearY0 + alt * 0.3;
    var roofY0 = Math.round(-camY);
    /* pushes are capped at "bottom edge = screen bottom", so a layer is carried by the one in front only
       until it rests on the screen edge, then waits there for its own parallax; continuous at every step */
    var yBot = viewY1();
    if (b64h.floor) {
      var floorTop = roofY0 + 3 - b64h.floorRow;
      nearTop = Math.max(nearTop, Math.min(floorTop + stripSolidRow64(b64h, "floor") - b64h.nearH, yBot - b64h.nearH));
    }
    var farTop = Math.max(b64h.farY0 + alt * 0.1, Math.min(nearTop + stripSolidRow64(b64h, "near") - b64h.farH, yBot - b64h.farH));
    drawBgStrip64(ctx, b64h, "far", farTop);
    drawBgStrip64(ctx, b64h, "near", nearTop);
  } else if (map === "city") {
    if (farBase - 60 < LH) drawBuildings(ctx, farBase, 3, true, tick);
    if (nearBase - 70 < LH) drawBuildings(ctx, nearBase, 17, false, tick);
  } else if (map === "ice") {
    if (farBase - 60 < LH) drawPeaks(ctx, farBase, 31, "#5298d8", "#d8f8ff", true);
    if (nearBase - 70 < LH) drawPeaks(ctx, nearBase, 47, "#3a78b8", "#b8ecff", false);
  } else if (map === "lava") {
    if (farBase - 60 < LH) drawPeaks(ctx, farBase, 53, "#782644", "#ff7c3a", true);
    if (nearBase - 70 < LH) drawPeaks(ctx, nearBase, 61, "#4a1830", "#ff5628", false);
  } else if (map === "jungle") {
    if (farBase - 60 < LH) drawPeaks(ctx, farBase, 71, "#1e6868", "#48c088", true);
    if (nearBase - 70 < LH) drawPeaks(ctx, nearBase, 79, "#164e54", "#34a474", false);
  } else if (map === "aqua") {
    if (farBase - 60 < LH) drawPeaks(ctx, farBase, 83, "#14548a", "#2684b4", true);
    if (nearBase - 70 < LH) drawPeaks(ctx, nearBase, 89, "#0f4270", "#1e6c9e", false);
  } else if (map === "space") {
    if (farBase - 60 < LH) drawPeaks(ctx, farBase, 97, "#32288a", "#6858d4", true);
    if (nearBase - 70 < LH) drawPeaks(ctx, nearBase, 101, "#241c68", "#5040b4", false);
  }
  /* start floor */
  var roofY = Math.round(-camY);
  if (roofY < viewY1() && roofY > viewY0() - 40) {
    var b64f = bg64(map);
    if (b64f) {
      var floorTop = roofY + 3 - b64f.floorRow;
      /* Menu/lobby: lift the whole floor (one grass line) into the hero–start gap.
         Do not tile the grass cap upward — that stacked a second strip on the real floor. */
      if (menu && b64f.floor) floorTop -= 20;
      drawBgStrip64(ctx, b64f, "floor", floorTop);
    } else if (map === "jungle") {
      rect(ctx, viewX0(), roofY + 3, viewW(), LH, "#2a4e36"); rect(ctx, viewX0(), roofY + 3, viewW(), 2, "#62d458");
      for (var tx = 6; tx < LW; tx += 22) { rect(ctx, tx, roofY + 8, 12, 8, "#3a6848"); rect(ctx, tx + 2, roofY + 10, 4, 2, "#80e870"); }
    } else if (map === "ice") {
      rect(ctx, viewX0(), roofY + 3, viewW(), LH, "#6eb8e8"); rect(ctx, viewX0(), roofY + 3, viewW(), 3, "#e8fbff");
      for (tx = 8; tx < LW; tx += 18) rect(ctx, tx, roofY + 10, 8, 4, "#9cd8fa");
    } else if (map === "lava") {
      rect(ctx, viewX0(), roofY + 3, viewW(), LH, "#3a202c"); rect(ctx, viewX0(), roofY + 3, viewW(), 2, "#ff7c30");
      for (tx = 10; tx < LW; tx += 26) rect(ctx, tx, roofY + 11, 10, 2, "#ff5820");
    } else if (map === "aqua") {
      rect(ctx, viewX0(), roofY + 3, viewW(), LH, "#d8b46c"); rect(ctx, viewX0(), roofY + 3, viewW(), 2, "#ffe49c");
      for (tx = 10; tx < LW; tx += 28) { rect(ctx, tx, roofY - 4, 2, 7, "#ff70a0"); rect(ctx, tx - 2, roofY - 2, 2, 3, "#ff70a0"); rect(ctx, tx + 8, roofY - 5, 2, 8, "#48e090"); }
    } else if (map === "space") {
      rect(ctx, viewX0(), roofY + 3, viewW(), LH, "#343264"); rect(ctx, viewX0(), roofY + 3, viewW(), 2, "#78f0ff");
      for (tx = 12; tx < LW; tx += 24) rect(ctx, tx, roofY + 10, 8, 3, "#6058a4");
    } else {
      rect(ctx, viewX0(), roofY + 3, viewW(), LH, C.brick);
      for (var ty = roofY + 7; ty < LH; ty += 6) for (tx = viewX0(); tx < LW + VIEW_PAD; tx += 8) rect(ctx, tx + (((ty - roofY) / 6) % 2 ? 4 : 0), ty, 3, 1, C.brickL);
      rect(ctx, viewX0(), roofY + 3, viewW(), 2, C.roof);
      rect(ctx, 6, roofY + 12, 18, 10, "#342a52"); rect(ctx, 8, roofY + 14, 14, 1, "#706498"); rect(ctx, 8, roofY + 17, 14, 1, "#706498");
      rect(ctx, 132, roofY + 10, 2, 16, "#706498"); rect(ctx, 127, roofY + 10, 12, 1, "#706498");
    }
  }
  if (map === "space") {
    /* Only the scenery is shaded. The playfield and HUD are drawn afterwards. */
    var spaceDepth = ctx.createLinearGradient(0, skyTop, 0, skyBot);
    spaceDepth.addColorStop(0, "rgba(17,12,44,0.27)");
    spaceDepth.addColorStop(0.4, "rgba(25,19,58,0.04)");
    spaceDepth.addColorStop(0.67, "rgba(25,19,58,0.07)");
    spaceDepth.addColorStop(1, "rgba(31,20,61,0.3)");
    ctx.fillStyle = spaceDepth;
    ctx.fillRect(Math.floor(viewX0()) - 1, skyTop, Math.ceil(viewW()) + 2, skyH);
  }
}

var MAP_PLAT: any = {
  city: { n: "#c48448", nD: "#8a5a28", nL: "#e0a868", edge: "#5ee0d0" },
  jungle: { n: "#4ca848", nD: "#286830", nL: "#82dc6a", edge: "#b8ff70" },
  ice: { n: "#6ec4f0", nD: "#3884b8", nL: "#a8e6ff", edge: "#ffffff" },
  lava: { n: "#584858", nD: "#322834", nL: "#826c7e", edge: "#ff8c38" },
  aqua: { n: "#f07898", nD: "#a84468", nL: "#ffa8c0", edge: "#78fff0" },
  space: { n: "#6468b4", nD: "#3c4080", nL: "#98a0e8", edge: "#6ef4ff" }
};
const hitboxColors = { contact: "#ff698c", pickup: "#ffdb68", landing: "#7cf2b6", field: "#65e0ff" };

function drawWorldHitboxes(ctx: Ctx, w: any, cam: number) {
  ctx.save();
  const lineWidth = Math.max(0.65, 1 / ctx.getTransform().a);
  const left = viewX0(), right = LW + VIEW_PAD;
  const offsets = [0, -LW, LW];
  function box(x: number, y: number, width: number, height: number, color: string) {
    for (const offset of offsets) {
      const xx = x + offset;
      if (xx + width <= left || xx >= right) continue;
      ctx.lineWidth = lineWidth * 2.4;
      ctx.strokeStyle = "#141a26";
      ctx.strokeRect(xx, y - cam, width, height);
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = color;
      ctx.strokeRect(xx, y - cam, width, height);
    }
  }
  function ring(x: number, y: number, radius: number, color: string) {
    ctx.beginPath();
    for (const offset of offsets) {
      const xx = x + offset;
      if (xx + radius <= left || xx - radius >= right) continue;
      ctx.moveTo(xx + radius, y - cam);
      ctx.arc(xx, y - cam, radius, 0, Math.PI * 2);
    }
    ctx.lineWidth = lineWidth * 2.4;
    ctx.strokeStyle = "#141a26";
    ctx.stroke();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function mobContact(bounds: number[]) {
    box(bounds[0] + MOB_CONTACT_PAD_X, bounds[1], bounds[2] - 2 * MOB_CONTACT_PAD_X, bounds[3], hitboxColors.contact);
  }
  for (const p of w.players) {
    if (!p.alive) continue;
    const pad = p.abilityRise || p.hookN > 0 ? RISE_PICKUP_PAD : 0;
    const { contactWidth, contactHeight, pickupWidth, pickupHeight } = heroHitboxes(p);
    const center = p.x + PW / 2, feet = p.y + PH;
    box(center - contactWidth / 2, feet - contactHeight, contactWidth, contactHeight, hitboxColors.contact);
    box(center - pickupWidth / 2 - pad, feet - pickupHeight - pad, pickupWidth + 2 * pad, pickupHeight + 2 * pad, hitboxColors.pickup);
    box(p.x + LAND_PAD_X, p.y + PH, PW - 2 * LAND_PAD_X, 0, hitboxColors.landing);
  }
  for (const coin of w.coins) {
    if (!coin.taken) ring(coin.x + COIN_CENTER_OFFSET, coin.y + COIN_CENTER_OFFSET, COIN_PICKUP_RADIUS, hitboxColors.pickup);
  }
  for (const item of w.items) {
    if (!item.taken) box(item.x - BONUS_PICKUP_OFFSET, item.y - BONUS_PICKUP_OFFSET,
      BONUS_PICKUP_SIZE, BONUS_PICKUP_SIZE, hitboxColors.pickup);
  }
  for (const mob of w.monsters) {
    if (!mob.alive) continue;
    const x = mob.x + mob.w / 2, y = mob.y + mob.h / 2;
    if (mob.b === "wind") {
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = hitboxColors.field;
      ctx.strokeRect(left, mob.baseY + mob.h / 2 - WIND_HALF_H - cam, right - left, WIND_HALF_H * 2);
    } else if (isTargetableMob(mob)) {
      mobContact(mobBox(mob));
      if (mob.kind === "blob") mobContact(blobTopBox(mob));
      if (mob.b === "heat" && mob.st === "attack") {
        const radius = heatRingRadius(mob);
        ring(x, y, radius, hitboxColors.contact);
        ring(x, y, radius - HEAT_RING_WIDTH, hitboxColors.contact);
      }
    }
  }
  ctx.restore();
}

function drawPlatform(ctx: Ctx, p: any, cam: number, mapId?: string, tick?: number) {
  var map = mapInfo(mapId || "city").id;
  var tk = tick || 0;
  var x = Math.round(p.x), y = Math.round(p.y - cam), w = p.w;
  if (y < viewTop() - 16 || y > LH + 12) return;
  if (p.rune) {
    if (!p.broken) drawMageRune(ctx, x + w / 2, y, w + 10, tk, Math.min(1, p.lifeT / 22));
    return;
  }
  if (p.type === "cloud") {
    if (p.broken) return;
    ctx.globalAlpha = p.lifeT < 60 && (p.lifeT >> 3) % 2 ? 0.5 : 1;
    if (drawPlat64(ctx, p, x, y, w, map, 0)) { ctx.globalAlpha = 1; return; }
    rect(ctx, x + 2, y - 2, w - 4, 6, INK); rect(ctx, x, y, w, 4, INK);
    rect(ctx, x + 3, y - 1, w - 6, 4, "#ffffff"); rect(ctx, x + 1, y + 1, w - 2, 2, "#ffffff");
    rect(ctx, x + 6, y - 3, 6, 2, "#ffffff"); rect(ctx, x + w - 13, y - 3, 7, 2, "#ffffff");
    rect(ctx, x + 1, y + 3, w - 2, 1, "#a8c8f0");
    ctx.globalAlpha = 1;
    return;
  }
  if (p.restoreT > 0) {
    var u = 1 - p.restoreT / 16;
    var gap = Math.round((1 - u) * 8);
    var mid = Math.floor(w / 2);
    ctx.globalAlpha = 0.45 + 0.55 * u;
    if (drawPlat64Pieces(ctx, p, x, y, w, map, gap, 0, 0)) { ctx.globalAlpha = 1; return; }
    rect(ctx, x - gap, y, Math.max(2, mid - 1), 5, C.brk);
    rect(ctx, x + mid + 1 + gap, y, Math.max(2, w - mid - 1), 5, C.brkD);
    rect(ctx, x - gap, y, Math.max(2, mid - 1), 1, C.brkRim);
    rect(ctx, x + mid + 1 + gap, y, Math.max(2, w - mid - 1), 1, C.brkRim);
    ctx.globalAlpha = 1;
    return;
  }
  if (p.broken) {
    if (p.type === "bubble") {
      if (ART64.plat.bubble_pop) {
        if (p.breakT <= 0) return;
        ctx.globalAlpha = p.breakT / 14;
        var drawn = drawPlat64(ctx, p, x, y, w, map, -Math.round((14 - p.breakT) / 4), "bubble_pop");
        ctx.globalAlpha = 1;
        if (drawn) return;
      }
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = "#88f8ff";
      for (var bx = 2; bx < w - 2; bx += 5) ctx.fillRect(x + bx, y + 2, 2, 1);
      ctx.globalAlpha = 1;
      return;
    }
    if (p.breakT > 0) {
      var f = 14 - p.breakT;
      ctx.globalAlpha = p.breakT / 14;
      if (drawPlat64Pieces(ctx, p, x, y, w, map, f + 1, Math.round(f * 1.5), Math.round(f * 1.8))) {
        ctx.globalAlpha = 1;
        return;
      }
      var bc = p.type === "lava" ? "#ff7828" : C.brk;
      var bcd = p.type === "lava" ? "#8a2810" : C.brkD;
      rect(ctx, x - f, y + f * 1.5, Math.floor(w / 2) - 1, 4, bc);
      rect(ctx, x + Math.ceil(w / 2) + 1 + f, y + f * 1.8, Math.floor(w / 2) - 1, 4, bcd);
      ctx.globalAlpha = 1;
    }
    return;
  }
  if (drawPlat64(ctx, p, x, y, w, map, p.type === "bounce" && p.springT > 0 ? 1 : 0)) {
    if (p.spring && drawSpring64(ctx, p, x, y, w)) return;
  } else {
  if (p.type !== "break") rect(ctx, x + 1, y + 6, w - 1, 1, "rgba(0,0,0,0.28)");
  var i;
  if (p.type === "break") {
    rect(ctx, x, y, w, 5, C.brk); rect(ctx, x, y + 4, w, 2, C.brkD);
    ctx.fillStyle = C.brkRim;
    for (i = 0; i < w; i += 4) ctx.fillRect(x + i, y, 2, 1);
    rect(ctx, x, y + 1, 1, 4, C.brkRim); rect(ctx, x + w - 1, y + 1, 1, 4, C.brkRim);
    ctx.fillStyle = C.brkD;
    var c1 = x + Math.floor(w * 0.3);
    ctx.fillRect(c1, y + 1, 1, 4); ctx.fillRect(c1 + 1, y + 3, 2, 1);
    ctx.fillRect(x + Math.floor(w * 0.68), y + 1, 1, 5); ctx.fillRect(x + Math.floor(w * 0.5), y + 2, 3, 1);
    rect(ctx, x + Math.floor(w / 2) - 1, y + 2, 2, 3, "#120a2c");
  } else if (p.type === "move") {
    rect(ctx, x, y, w, 5, C.mov); rect(ctx, x, y + 4, w, 2, C.movD);
    rect(ctx, x, y, w, 1, C.gold); rect(ctx, x, y + 1, 1, 4, C.gold); rect(ctx, x + w - 1, y + 1, 1, 4, C.gold);
    rect(ctx, x + 2, y + 2, 1, 1, "#9ad0f0"); rect(ctx, x + w - 3, y + 2, 1, 1, "#9ad0f0");
    var dr = p.vx >= 0 ? 1 : -1, cx = dr > 0 ? x + w - 10 : x + 4;
    ctx.fillStyle = C.gold;
    for (i = 0; i < 2; i++) {
      var bx2 = cx + i * 3;
      ctx.fillRect(bx2, y + 2, 2, 1); ctx.fillRect(bx2 + dr, y + 1, 1, 1); ctx.fillRect(bx2 + dr, y + 3, 1, 1);
    }
  } else if (p.type === "bounce") {
    /* Jungle bouncy mushroom-vine pad */
    var dy = p.springT > 0 ? 1 : 0;
    rect(ctx, x, y + dy, w, 5, "#6ad850"); rect(ctx, x, y + 4 + dy, w, 2, "#2a7838");
    rect(ctx, x + 1, y - 1 + dy, w - 2, 2, "#ff6848");
    rect(ctx, x + 2, y - 2 + dy, w - 4, 1, "#ffa858");
    for (i = 3; i < w - 3; i += 6) rect(ctx, x + i, y - 1 + dy, 2, 1, "#fff6d0");
  } else if (p.type === "ice") {
    /* Glacier ice platform */
    rect(ctx, x, y, w, 5, "#8ef4ff"); rect(ctx, x, y + 4, w, 2, "#46a8dc");
    rect(ctx, x, y, w, 1, "#ffffff");
    for (i = 3; i < w - 4; i += 8) { rect(ctx, x + i, y + 1, 3, 1, "#ffffff"); rect(ctx, x + i + 1, y + 2, 2, 1, "#d8ffff"); }
  } else if (p.type === "lava") {
    /* Volcano hot crumbling magma ledge */
    var pulse = Math.floor(tk / 8) % 2;
    rect(ctx, x, y, w, 5, "#422430"); rect(ctx, x, y + 4, w, 2, "#28141c");
    rect(ctx, x, y, w, 1, pulse ? "#ffdc58" : "#ff9030");
    for (i = 4; i < w - 4; i += 6) rect(ctx, x + i, y + 2, 3, 2, pulse ? "#ff7828" : "#ffc040");
  } else if (p.type === "bubble") {
    /* Ocean giant bubble cluster */
    rect(ctx, x + 1, y, w - 2, 5, "#56e4ff"); rect(ctx, x, y + 1, w, 3, "#7ef4ff");
    rect(ctx, x + 2, y + 4, w - 4, 2, "#2aa8d8");
    for (i = 3; i < w - 3; i += 6) rect(ctx, x + i, y + 1, 2, 1, "#ffffff");
  } else if (p.type === "grav") {
    /* Space anti-gravity neon pad */
    rect(ctx, x, y, w, 5, "#7848dc"); rect(ctx, x, y + 4, w, 2, "#482898");
    rect(ctx, x, y, w, 1, "#80ffe0");
    var up = Math.floor(tk / 6) % 2;
    for (i = 4; i < w - 4; i += 7) rect(ctx, x + i, y + 2 - up, 2, 1, "#ffd0ff");
  } else {
    var th = MAP_PLAT[map] || MAP_PLAT.city;
    rect(ctx, x, y, w, 5, th.n); rect(ctx, x, y + 4, w, 2, th.nD);
    rect(ctx, x + 1, y + 1, w - 2, 1, th.nL);
    rect(ctx, x, y, w, 1, th.edge);
    rect(ctx, x, y + 1, 1, 4, th.nD); rect(ctx, x + w - 1, y + 1, 1, 4, th.nD);
    ctx.fillStyle = th.nD;
    for (i = 5; i < w - 4; i += 7) ctx.fillRect(x + i, y + 3, 3, 1);
    rect(ctx, x + 2, y + 2, 1, 1, "#ffffff"); rect(ctx, x + w - 3, y + 2, 1, 1, "#ffffff");
  }
  }
  if (p.spring) {
    var sx = x + Math.floor(w / 2) - 3, h = p.springT > 0 ? 3 : 6;
    rect(ctx, sx, y - 1, 6, 1, C.springD);
    for (i = 2; i <= h; i++) rect(ctx, sx + (i % 2), y - i, 5, 1, i % 2 ? C.spring : C.springD);
    rect(ctx, sx - 1, y - h - 1, 8, 1, C.coral);
    rect(ctx, sx, y - h - 2, 6, 1, "#ff8a80");
  }
}
function drawTrack(ctx: Ctx, p: any, cam: number) {
  /* v0.58: no track line under moving platforms (Roman, prod feedback). */
}

var MOBPAL: any = {
  blob: ["#547dcb", "#263568", "#85a2da"], magma: ["#ff7828", "#b02818", "#ffe060"], penguin: ["#2a3048", "#f6f6ff", "#ffa030"],
  crab: ["#ff5a48", "#a82420", "#ffa898"], alien: ["#9af068", "#3a9a48", "#e0ffd0"], frog: ["#58d848", "#2a8a30", "#ffe060"],
  monkey: ["#a86a38", "#6a3a18", "#f0c890"], spitter: ["#ff6030", "#8a2010", "#ffe060"], bat: ["#8a5ad0", "#5a3aa0", "#ff5a62"],
  parrot: ["#ff4848", "#2aa8ff", "#ffd840"], owl: ["#e8f4ff", "#8ab0d8", "#ffd040"], firebat: ["#ff4848", "#881828", "#ffd040"],
  ray: ["#ffa040", "#c05a20", "#ffe0a0"], bob: ["#7ae0f0", "#3a9ab8", "#e0fcff"], ember: ["#ffb838", "#e04818", "#fff098"],
  snake: ["#5ac838", "#2a7a28", "#ffe048"], puffer: ["#ffd848", "#c89018", "#ffffff"], hole: ["#b050ff", "#ff70d0", "#4a1a7a"],
  whirl: ["#58f0ff", "#ffffff", "#1868a8"], wind: ["#ffffff", "#c8ecff", "#88c8f0"], ufo: ["#7ac8f0", "#c8d0d8", "#7a8090"],
  frost: ["#c8f8ff", "#58b8f0", "#ffffff"], comet: ["#ffd060", "#ff7830", "#fff8d0"],
  trash: ["#55687b", "#272c39", "#d63b39"]
};
/* Sprite offsets are relative to the top-left of the mob collision box. */
var MOB_SPRITES: any = {
  /* Glacier: four approved 64×64 PNG frames per mob. */
  penguin: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 4, ox: -11, oy: -17, scale: 0.5 },
  owl: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 4, ox: -9, oy: -8, scale: 0.5 },
  frost: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 4, ox: -10, oy: -9, scale: 0.5 },
  wind: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 4, ox: -4, oy: -11, scale: 0.5 },
  /* v1.0 city slime (Advisor, approved): 8 cells 64×64, 1 art px = 0.5 game px, no stretch.
     Anchor: bottom-centre of the cell on the 12×8 hitbox bottom-centre (ox=-10, oy=-24).
     Frames 0-3 walk, 4 alert1, 5 alert2, 6 squish1, 7 squish2. Hitbox unchanged. */
  blob: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 8, ox: -10, oy: -24, scale: 0.5 },
  /* v1.0 city bat (also jungle from 1400 m): 4 cells 64×64, scale 0.5.
     Order fly1, base, fly2, hit. Anchor: eye centre (31.5, 31.5) on the 14×10 hitbox centre.
     Hitbox and behaviour unchanged; eyes are in the sprite. */
  bat: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 4, ox: -8.75, oy: -10.75, scale: 0.5 },
  /* v1.0 city UFO: 4 cells 64×64, scale 0.5. Order base, idle2, shoot, hit.
     Anchor: hull centre (31.5, 31) on the 14×8 hitbox centre. Hitbox/behaviour unchanged. */
  ufo: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 4, ox: -8.75, oy: -11.5, scale: 0.5 }
,
  /* Space black hole: 8 cells 64×64, uniform scale.
     Order 0°…315° clockwise (hole_base, spin2–spin8). Anchor: core centre (31.5, 31.5)
     on the 17×17 hitbox centre. 80 ms/frame = 4 ticks at 50 Hz. Loop.
     Particle aura is baked in; procedural orbit dots are not drawn. Sprite is darkened HOLE_DARKEN (0.87) at cache time. */
  hole: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 8, ox: HOLE_W / 2 - HOLE_ART_CX * HOLE_SPRITE_SCALE, oy: HOLE_H / 2 - HOLE_ART_CX * HOLE_SPRITE_SCALE, scale: HOLE_SPRITE_SCALE }
,
  /* v1.0 city trash can (Advisor, approved): 2 cells 64×64, scale 0.5, bottom-anchored like the blob.
     Frames: base 2500 ms, blink 120 ms. Hitbox 24×20 is a fair inset of the 30×22.5 body; ox=-4, oy=-12
     puts the canvas bottom on the platform. Static obstacle, never moves. */
  trash: { src: "data:image/png;base64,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", fw: 64, fh: 64, n: 2, ox: -4, oy: -12, scale: 0.5 }
  ,
  /* v1.0 jungle frog (Design): 4×64×64, scale 0.5, bottom-centre on 12×8 hitbox (ox=-10, oy=-23). oy is +1 vs Design so visible soles meet the platform; hitbox 12×8 unchanged. Flip by dir. Eyes in the sprite. */
  frog: { src: 'data:image/png;base64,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', fw: 64, fh: 64, n: 4, ox: -10, oy: -23, scale: 0.5 }
  ,
  /* v1.0 jungle parrot (Design): 5×64×64, scale 0.5, centre on 14×10 hitbox (ox=-9, oy=-11). Flip by vx. Eyes in the sprite. */
  parrot: { src: 'data:image/png;base64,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', fw: 64, fh: 64, n: 5, ox: -9, oy: -11, scale: 0.5 },
  /* v0.9 jungle monkey. Hitbox 12×11 unchanged. ox/oy pin the 64 canvas bottom-centre to the hitbox bottom-centre. */
  monkey: { src: 'data:image/png;base64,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', fw: 64, fh: 64, n: 5, ox: -10, oy: -21, scale: 0.5 },
  /* v0.9 jungle snake head. Hitbox 10×8 unchanged. In-game vine/leaf are drawn in drawSnakeSprite; this sheet is the 64 px head (ency + fallback). */
  snake: { src: 'data:image/png;base64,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', fw: 64, fh: 64, n: 5, ox: -11, oy: 0, scale: 0.5 }

};
var mobSprCache: any = {};
var NUT_SPRITE_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAPCAYAAADtc08vAAABPElEQVR4nIWTsUrDUBSGvxtio7VD0UKhBOngZHHoVN9BaMdCfRTfwAcRHBPscxSMDoLQDqFQiJAhbUkrrYOeeG+T4D/dcznf/58cbhQlatTcvV5HSaiK+nKXOvh06wAwHKelRkYhsIAA7U47O/ce3nMmqgwWcPY2M+pDE6ss2X9+LTSSHmGUFPdXWwCCxYaaYzHo1o3xxUA0HKdESajsw20DDLr1DPImMZ1mBYDLVhWAl2kCHNGouXsLYNRaU3UsgsWGu5uzzMibxAy69Qz8g6F/viTbAcAq3RlTeJMYgI/5ykiXzxTZAI/zE/rpkuvfUQXqNCus0l2Wqsv/PP0xiJJQyR6m8RdME4LFht7FsTGVniqKklDZcvBx96PW2mgogiRd3kHuIclyykA93TDQTXSJYRGcM/jPrOiP/AY5y5fLWsz9iQAAAABJRU5ErkJggg==';
var nutSprCache: any = undefined;
function nutCanvas() {
  if (nutSprCache === undefined) nutSprCache = pngToCanvas(NUT_SPRITE_SRC) || null;
  return nutSprCache;
}
var SNAKE_VINE_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAUCAYAAAC07qxWAAAAsElEQVR4nGMU4ZH5z8DAwODny8aADWza/IuBgYGBgQmrLAMDg/g/NoboRHk4nwWbouQ0OYYfvxlRxFjQFeACTLgUcbD+x64QHfz4zciwdP5Dwgq/vufA7UYYmDvrEYYYXOHbV5wMGzbcxGUBwmpuwR84FaEoRHY4XoXYAJ1iRvwf9tSDodAnQwJD8sTD75gKsYG7+15hdyMMEIyZ4+vuM7xk+oXfjZc/vcepiIGBgQEAVjk0At/oDOkAAAAASUVORK5CYII=';
var SNAKE_NECK_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAsAAAAjCAYAAABCU/B9AAAA9UlEQVR4nLWUsQqCUBSGf0VBqCVwFB2behd3JxF8j5YgegZzcpdafZGGAichCCdBcrCl7Kj3qIN+k1w/Dv+9v1dJXxs1AJyDHVabEj80tUZZSYjCFJfrGwCggGF/eMDQ269lkZgEWU/sTY7CdGAEWY7jG5doOAbFtrfiGBTHtQAARf5f68meb6KsJOGAluy4FsqKj6RQsUtzOl/YDXZFVhaJrRhDUm/ymMjGoNCNj5ZCmbeUIteaZ5mKY7CZgSUaTIJsPMbkazVLg5OvlabWeD3By/S8u03KnCiikT3fHBRbMUQfz+QGj6c7H6M7cfqPkWG5O/gBSB5U68+OeWAAAAAASUVORK5CYII=';
var SNAKE_LEAF_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABoAAAAVCAYAAABYHP4bAAABbklEQVR4nL2VPU/CUBSGnxoSUdBKQhwIcXORuDC6+TucjTM/wzjwA3AxhkEHdyfiIkyExNS4EIOpXSSUyudA0IG0cvH25hYN79Zzes5zPnp7DSIqncx+RY0BWFsmaBkZKqeq+kIxqwUoFmxghR3FZEZZJzd3+wDkds8AWE9v0nwtAXD/8rEcSAYZuHESqTF2rzwz9iC7dYLdK3O4nQLg6dMV4hrWMBoIIJOJAcng2XEmOFwFz/MQfy/zCkCqcZkbyUUXidSYgRsH4Lr6Hlpgu28bAkglb9QH4PyiSd2bCL7jo7ROCgnoYErhdE8w1VojAAGiCwgHSVQsvWklq1x2wkGLu8mbP+xaa8TDrUOYP4qCKNlJl3Vi5na0EvsfwS/QX6QaWSioYQ2pPLYFm2zxOsmlIP8Ue1ZXeCHKThbHJQV5VleYf96MUa9OqTOFarTqlSAf5mt2ZvR+7qpOpKAA8Pz/t4ehutx0KtXVyi6+b9t9f74jgUAZAAAAAElFTkSuQmCC';
var snakePartCache: any = {};
function snakePartCanvas(name: string, src: string) {
  if (snakePartCache[name] === undefined) snakePartCache[name] = pngToCanvas(src) || null;
  return snakePartCache[name];
}
function snakeExtend(m: any) {
  /* Same 170-tick lerp as the sim (snakePhase). 0 = retracted, 1 = fully down. */
  return snakePhase(m.t);
}
function snakeFrame(m: any) {
  /* fi 0 base, 1 idle_sway, 2 tongue, 3 strike, 4 hit. Eyes are in the sprite. */
  if (!m.alive) return 4;
  if (snakeExtend(m) > 0.85) return 3;
  if (((m.t || 0) % 30) < 12) return 2;
  return 1;
}
function drawSnakeSprite(ctx: Ctx, m: any, cam: number) {
  var head = (mobSprCache.snake !== undefined ? mobSprCache.snake : (mobSprCache.snake = (MOB_SPRITES.snake && pngToCanvas(MOB_SPRITES.snake.src)) || null));
  if (!head) return false;
  var vine = snakePartCanvas("vine", SNAKE_VINE_SRC);
  var sc = SNAKE_DRAW_SCALE;
  var neck = snakeNeckY(m);
  var ax = snakeHangX(m);
  var top = Math.round((m.topY != null ? m.topY : neck) - cam);
  var neckY = Math.round(neck - cam);
  var vineH = Math.max(0, neckY - top);
  var fi = snakeFrame(m);
  applyContrast(ctx, SNAKE_CONTRAST, function () {
    ctx.imageSmoothingEnabled = false;
    if (vine && vineH > 0) {
      ctx.save();
      ctx.translate(ax, top);
      ctx.scale(sc, sc);
      var artH = vineH / sc, tw = 10, th = 20, drawn = 0;
      while (drawn < artH) {
        var sl = Math.min(th, artH - drawn);
        ctx.drawImage(vine, 0, 0, tw, sl, -5, drawn, tw, sl);
        drawn += sl;
      }
      ctx.restore();
      var leaf = snakePartCanvas("leaf", SNAKE_LEAF_SRC);
      if (leaf && vineH >= 10) {
        var step = 16, nLeaf = Math.max(1, Math.floor(vineH / step));
        for (var li = 0; li < nLeaf; li++) {
          var ly = top + Math.round(vineH * (li + 1) / (nLeaf + 1));
          var flipL = (li % 2) === 1;
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(ax, ly);
          ctx.scale(flipL ? -sc : sc, sc);
          ctx.drawImage(leaf, 0, 0, 26, 21, 4, -16, 26, 21);
          ctx.restore();
        }
      }
      var join = snakePartCanvas("neck", SNAKE_NECK_SRC);
      if (join && vineH >= 8) {
        ctx.save();
        ctx.translate(ax, neckY);
        ctx.scale(sc, sc);
        ctx.drawImage(join, 0, 0, 11, 35, -5, -30, 11, 35);
        ctx.restore();
      }
    }
    ctx.save();
    ctx.translate(ax, neckY);
    ctx.scale(sc, sc);
    ctx.drawImage(head, fi * 64, 0, 64, 64, -32, 0, 64, 64);
    ctx.restore();
  });
  return true;
}

function holeDarkenCanvas(cv: any, mul: number) {
  var c = cv.getContext("2d");
  if (!c) return;
  var img = c.getImageData(0, 0, cv.width, cv.height), p = img.data, i: number;
  for (i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    p[i] = (p[i] * mul + 0.5) | 0;
    p[i + 1] = (p[i + 1] * mul + 0.5) | 0;
    p[i + 2] = (p[i + 2] * mul + 0.5) | 0;
  }
  c.putImageData(img, 0, 0);
}
var mobLightCache: any = {};
function lightVolcanoMob(cv: HTMLCanvasElement) {
  var out = document.createElement("canvas");
  out.width = cv.width; out.height = cv.height;
  var g = out.getContext("2d");
  if (!g) return cv;
  g.drawImage(cv, 0, 0);
  var pixels = g.getImageData(0, 0, out.width, out.height), d = pixels.data;
  var stride = out.width * 4;
  /* Lift the shaded faces towards ash grey. Keep the ink outline and bright attack cues. */
  for (var i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    var luma = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
    var material = clamp((luma - 32) / 30, 0, 1) * clamp((176 - luma) / 64, 0, 1);
    var upper = 1 - Math.floor(i / stride) / out.height;
    var light = (7 + 21 * upper) * material;
    d[i] += light * 0.8;
    d[i + 1] += light;
    d[i + 2] += light * 1.2;
  }
  g.putImageData(pixels, 0, 0);
  return out;
}
function mobSpriteCanvas(kind: string) {
  const m = MOB_SPRITES[kind];
  if (!m?.src) return null;
  let cv = mobSprCache[kind];
  if (cv === undefined) {
    cv = spriteToCanvas(m.src);
    if (!cv && m.src.startsWith("art64/")) return null;
    if (cv && kind === "hole") holeDarkenCanvas(cv, HOLE_DARKEN);
    mobSprCache[kind] = cv;
  }
  if (cv && m.lavaLight) {
    if (!mobLightCache[kind]) mobLightCache[kind] = lightVolcanoMob(cv);
    cv = mobLightCache[kind];
  }
  return cv;
}
function drawMobSprite(ctx: Ctx, kind: string, x: number, y: number, frame: number, flip: boolean) {
  var m = MOB_SPRITES[kind], cv = mobSpriteCanvas(kind);
  if (!cv) return false;
  var f = Math.max(0, Math.min(m.n - 1, frame | 0));
  var sc = m.scale != null ? m.scale : 1;
  var fw = m.fw, fh = m.fh, cols = m.cols || m.n;
  var sx = f % cols * fw, sy = Math.floor(f / cols) * fh;
  var dw = fw * sc, dh = fh * sc, dx = x + (m.ox || 0), dy = y + (m.oy || 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (stagingPlayArt && kind !== "hole" && kind !== "whirl") {
    ctx.shadowColor = "rgba(214, 147, 255, .30)";
    ctx.shadowBlur = 2.2 * Math.abs(ctx.getTransform().a);
  }
  if (flip) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(cv, sx, sy, fw, fh, 0, 0, dw, dh);
  } else ctx.drawImage(cv, sx, sy, fw, fh, dx, dy, dw, dh);
  ctx.restore();
  return true;
}
function blobFrame(m: any) {
  /* 50 Hz ticks. Walk 150 ms/frame; slimeAlert → alert1; warnT flash → alert2;
     death: squish1 then squish2 held until despawn (sim squish 10 ticks, unchanged). */
  if (!m.alive) return m.squish > 3 ? 6 : 7;
  if (m.warnT > 0) return 5;
  if (slimeAlert(m)) return 4;
  return Math.floor((m.t || 0) * 2 / 15) % 4;
}
function batFrame(m: any) {
  /* fl=floor(t/6)%3: 0 fly1, 1 base, 2 fly2; hit on death. Hitbox 14×10 unchanged. */
  if (!m.alive) return 3;
  return Math.floor((m.t || 0) / 6) % 3;
}
function ufoFrame(m: any) {
  /* idle2 swaps hull lights instead of the old t/8 blink; shoot while shootT<18; hit on death.
     Hitbox 14×8 unchanged. */
  if (!m.alive) return 3;
  if ((m.shootT || 99) < 18) return 2;
  return Math.floor((m.t || 0) / 8) % 2;
}
function pullSpriteFrame(kind: string, tick: number, fallbackFrames: number) {
  var sprite = MOB_SPRITES[kind];
  return Math.floor((tick || 0) / (sprite?.frameTicks ?? 4)) % (sprite?.n ?? fallbackFrames);
}
function trashFrame(m: any) {
  /* 50 Hz: base 2500 ms = 125 ticks, blink 120 ms = 6 ticks. */
  var u = (m.t || 0) % 131;
  return u >= 125 ? 1 : 0;
}
/* Stomp death, code-only, no new art. 16 ticks, integer steps, nearest-neighbour only.
   0-3: squash onto the feet; then the lid pops up and the body falls, fading in 4 alpha steps. */
function drawTrashDeath(ctx: Ctx, m: any, cam: number) {
  var spr = MOB_SPRITES.trash;
  if (!spr || !spr.src || m.squish <= 0) return false;
  var cv = mobSprCache.trash;
  if (cv === undefined) cv = mobSprCache.trash = (pngToCanvas(spr.src) || null);
  if (!cv) return false;
  var age = 16 - m.squish;
  if (age < 0) age = 0;
  var x = Math.round(m.x), y = Math.round(m.y - cam);
  var dx = x + (spr.ox || 0), dy = y + (spr.oy || 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (age <= 3) {
    var sh = [32, 26, 22, 18][age];
    ctx.drawImage(cv, 0, 0, 64, 64, dx, dy + (32 - sh), 32, sh);
  } else {
    var a = 1;
    if (age >= 8) {
      var left = 16 - age;
      a = left <= 0 ? 0 : left <= 2 ? 0.25 : left <= 4 ? 0.5 : left <= 6 ? 0.75 : 1;
    }
    if (a > 0) {
      ctx.globalAlpha = a;
      var pop = Math.min(18, (age - 3) * 2);
      var wob = (age >> 1) & 1;
      ctx.drawImage(cv, 0, 18, 64, 12, dx + wob, dy + 9 - pop, 32, 6);
      ctx.drawImage(cv, 0, 30, 64, 34, dx, dy + 15 + (age - 3) * 2, 32, 17);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
  return true;
}

function frogFrame(m: any) {
  /* sit / jump / squish1 / squish2. Hitbox 12×8 and hop behaviour unchanged. */
  if (!m.alive) return m.squish > 5 ? 2 : 3;
  return (m.hy < 0) ? 1 : 0;
}
function parrotFrame(m: any) {
  /* Flight 0,1,2,1 every 8 ticks; dive frame when the sine is in the lower half. Hitbox 14×10 unchanged. */
  if (!m.alive) return 4;
  if (Math.sin((m.t || 0) * 0.06) < -0.5) return 3;
  var step = Math.floor((m.t || 0) / 8) % 4;
  return step === 3 ? 1 : step;
}
function monkeyFrame(m: any) {
  /* fi 0 reserve, 1 idle, 2 windup, 3 release, 4 hit. Hitbox 12×11 unchanged. Eyes are in the sprite. */
  if (!m.alive) return 4;
  if (m.fx > 0) return 2;
  if (m.fx < 0) return 3;
  return 1;
}

function eyes(ctx: Ctx, x: number, y: number, gap: number, look: number) {
  rect(ctx, x, y, 2, 2, "#fff6e8"); rect(ctx, x + gap, y, 2, 2, "#fff6e8");
  rect(ctx, x + look, y + 1, 1, 1, INK); rect(ctx, x + gap + look, y + 1, 1, 1, INK);
}
function trackedMobFrame(m: any, tick: number) {
  switch (m.kind) {
    case "penguin": return Math.floor(tick / 7) % 4;
    case "owl": return Math.floor(tick / 5) % 4;
    case "wind": return Math.floor(tick / 8) % 4;
    case "frost":
      if (m.fx <= -7) return 2;
      if (m.fx < 0) return 3;
      return m.shootT <= 15 ? 1 : 0;
    case "armadillo":
      if (m.st === "attack") return 3 + (Math.floor((VOLCANO_BEATS.roll.attack - m.shootT) / 3) % 4);
      if (m.st === "warn") return 2;
      return Math.floor(tick / 7) % 2;
    case "salamander":
      return m.st === "warn" ? 1 : m.st === "attack" ? 2 : m.st === "recover" ? 3 : 0;
    case "ashray":
      if (m.st === "warn") return 2;
      if (m.st === "attack") return 3;
      return Math.floor(tick / 6) % 2;
    case "cinderspirit":
      if (m.st === "warn") return Math.floor((VOLCANO_BEATS.heat.warn - m.shootT) / 9) % 2;
      return m.st === "attack" ? 2 : m.st === "recover" ? 3 : 0;
    case "crab": return Math.floor(tick / 5) % 4;
    case "ray": return Math.floor(tick / 7) % 4;
    case "bob": return Math.floor(tick / 8) % 4;
    case "puffer":
      if (m.big) return 3;
      var phase = tick % PUFFER_CYCLE;
      if ((phase >= PUFFER_INFLATE - 9 && phase < PUFFER_INFLATE) ||
          (phase >= PUFFER_RELEASE && phase < PUFFER_RELEASE + 6)) return 2;
      return phase >= PUFFER_INFLATE - 20 ? 1 : 0;
    case "whirl": return pullSpriteFrame("whirl", tick, 4);
    case "alien": return Math.floor(tick / 7) % 4;
    case "comet":
      if (m.st === "warn") return Math.floor((COMET_WARN_TICKS - m.cT) / 5) % 2;
      return m.st === "go" ? 1 + (Math.floor(tick / 4) % 3) : 0;
  }
  return -1;
}
var heatRingCache: any = {};
function heatRingArt(r: number) {
  if (heatRingCache[r]) return heatRingCache[r];
  var cv = document.createElement("canvas");
  cv.width = cv.height = r * 2 + 1;
  var g = cv.getContext("2d");
  if (!g) return null;
  var outer = r * r, inner = r - HEAT_RING_WIDTH, hot = inner + 0.9;
  for (var y = -r; y <= r; y++) for (var x = -r; x <= r; x++) {
    var d = x * x + y * y;
    if (d > outer || d < inner * inner) continue;
    g.fillStyle = d <= hot * hot ? "#ffc17a" : (x + y < -r / 3 ? "#f6a051" : "#d85c37");
    g.fillRect(x + r, y + r, 1, 1);
  }
  heatRingCache[r] = cv;
  return cv;
}
function drawHeatRing(ctx: Ctx, m: any, x: number, y: number) {
  var r = heatRingRadius(m), art = heatRingArt(r);
  if (!art) return;
  var cx = x + m.w / 2, cy = y + m.h / 2;
  var progress = 1 - m.shootT / VOLCANO_BEATS.heat.attack;
  ctx.save();
  ctx.globalAlpha *= 1 - progress * 0.35;
  for (var shift = cx - r < 0 ? -1 : 0; shift <= (cx + r >= LW ? 1 : 0); shift++) {
    var sx = cx - shift * LW;
    ctx.drawImage(art, sx - r, cy - r);
    for (var i = 0; i < 6; i++) {
      var a = i * Math.PI / 3 + progress * 0.55;
      rect(ctx, sx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1), 1, 1, "#ffe0a1");
    }
  }
  ctx.restore();
}
function visibleWind(monsters: any[], cam: number, player: any) {
  var top = cam + viewTop(), bottom = cam + viewY1();
  var focus = player && player.alive ? clamp(player.y + PH / 2, top, bottom) : (top + bottom) / 2;
  var best = null, distance = Infinity;
  for (var i = 0; i < monsters.length; i++) {
    var m = monsters[i];
    if (m.b !== "wind" || !m.alive) continue;
    var center = m.baseY + m.h / 2;
    if (center + WIND_HALF_H <= top || center - WIND_HALF_H >= bottom) continue;
    var d = Math.abs(center - focus);
    if (d < distance) { best = m; distance = d; }
  }
  return best;
}
function mobInView(mob: any, top: number, bottom: number) {
  var art = MOB_SPRITES[mob.kind], scale = art && art.scale != null ? art.scale : 1;
  var y = mob.y + (art && art.oy || 0), h = art ? art.fh * scale : mob.h;
  if (mob.b === "snake") {
    var neck = snakeNeckY(mob);
    return (mob.topY ?? neck) < bottom && neck + 64 * SNAKE_DRAW_SCALE > top;
  }
  return y < bottom && y + h > top;
}
// Only needed when an unusually tall viewport spans two already separated hazards.
function visiblePullHazard(monsters: any[], top: number, bottom: number, player: any) {
  const focus = player?.alive ? player.y + PH / 2 : (top + bottom) / 2;
  let closest = null, distance = Infinity;
  for (const mob of monsters) {
    if (mob.b !== "pull" || !(mob.alive || mob.deathFxAt) || !mobInView(mob, top - 8, bottom + 8)) continue;
    const dy = Math.abs(mob.y + mob.h / 2 - focus);
    if (dy < distance) { closest = mob; distance = dy; }
  }
  return closest;
}
function drawMob(ctx: Ctx, m: any, cam: number, mapId?: string, frozen?: boolean) {
  var map = mapInfo(mapId || "city").id;
  var pal = MOBPAL[m.kind] || MOBPAL.blob;
  if (m.kind === "bob" && map === "aqua") pal = ["#ff6ec8", "#b83088", "#ffc8ec"];
  var x = Math.round(m.x), y = Math.round(m.y - cam), t = Math.floor(m.t);
  var windY = 0;
  if (m.b === "wind" && m.alive) {
    windY = m.baseY + m.h / 2 - cam;
    if (windY + WIND_HALF_H <= viewTop() || windY - WIND_HALF_H >= viewY1()) return;
  } else if (m.b === "pull") {
    if (!mobInView(m, cam + viewTop() - 8, cam + viewY1() + 8)) return;
  } else if (y < -60 || y > LH + 40) return;
  var frame = trackedMobFrame(m, t);
  var flip = m.b === "wind" || m.b === "lob" || m.b === "comet" ? m.dir < 0 : m.vx < 0;
  if (!m.alive) {
    if (m.squish <= 0) return;
    if (frame >= 0) {
      ctx.save();
      ctx.globalAlpha *= m.squish / 10;
      var drawn = drawMobSprite(ctx, m.kind, x, y, frame, flip);
      ctx.restore();
      if (drawn) return;
    }
    if (m.kind === "blob" && drawMobSprite(ctx, "blob", x, y, blobFrame(m), (m.vx || 0) < 0)) return;
    if (m.kind === "bat" && drawMobSprite(ctx, "bat", x, y, batFrame(m), (m.vx || 0) < 0)) return;
    if (m.kind === "ufo" && drawMobSprite(ctx, "ufo", x, y, ufoFrame(m), (m.vx || 0) < 0)) return;
    if (m.kind === "hole" && drawMobSprite(ctx, "hole", x, y, pullSpriteFrame("hole", t, 8), false)) return;
    if (m.kind === "trash" && drawTrashDeath(ctx, m, cam)) return;
    if (m.kind === "frog" && drawMobSprite(ctx, "frog", x, y, frogFrame(m), (m.dir || 1) < 0)) return;
    if (m.kind === "parrot" && drawMobSprite(ctx, "parrot", x, y, parrotFrame(m), (m.vx || 0) < 0)) return;
    if (m.kind === "monkey" && drawMobSprite(ctx, "monkey", x, y, monkeyFrame(m), (m.dir || 1) < 0)) return;
    if (m.kind === "snake" && drawSnakeSprite(ctx, m, cam)) return;
    ctx.globalAlpha = m.squish / 10;
    rect(ctx, x, y + m.h - 3, m.w, 3, pal[1]);
    ctx.globalAlpha = 1;
    return;
  }
  var k: number, b = m.b, lk = m.vx > 0 ? 1 : 0, wb = Math.floor(t / 12) % 2;
  if (b === "heat" && m.st === "attack" && !frozen) drawHeatRing(ctx, m, x, y);
  if (b === "comet" && m.st === "warn" && !frozen) {
    ctx.save();
    ctx.globalAlpha *= 0.22 + (1 - m.cT / COMET_WARN_TICKS) * 0.32;
    for (var dash = (Math.floor(t / 2) * m.dir) % 8; dash < LW; dash += 8) rect(ctx, dash, y + 4, 3, 1, "#ffc77d");
    ctx.restore();
  }
  if (frame >= 0 && b !== "wind" && drawMobSprite(ctx, m.kind, x, y, frame, flip)) {
    if (frozen) {
      ctx.globalAlpha = 0.45;
      rect(ctx, x - 1, y - 1, m.w + 2, m.h + 2, "#c8f8ff");
      ctx.globalAlpha = 1;
    }
    return;
  }
  if (m.kind === "blob" && drawMobSprite(ctx, "blob", x, y, blobFrame(m), (m.vx || 0) < 0)) {
    /* v1.0 64-px city slime: eyes are in the sprite, no procedural overlay. Hitbox 12×8 unchanged. */
    return;
  }
  if (m.kind === "bat" && drawMobSprite(ctx, "bat", x, y, batFrame(m), (m.vx || 0) < 0)) return;
  if (m.kind === "ufo" && drawMobSprite(ctx, "ufo", x, y, ufoFrame(m), (m.vx || 0) < 0)) return;
  if (m.kind === "hole" && drawMobSprite(ctx, "hole", x, y, pullSpriteFrame("hole", t, 8), false)) return;
  if (m.kind === "trash" && drawMobSprite(ctx, "trash", x, y, trashFrame(m), false)) return;
  if (m.kind === "frog" && drawMobSprite(ctx, "frog", x, y, frogFrame(m), (m.dir || 1) < 0)) return;
  if (m.kind === "parrot" && drawMobSprite(ctx, "parrot", x, y, parrotFrame(m), (m.vx || 0) < 0)) return;
  if (m.kind === "monkey" && drawMobSprite(ctx, "monkey", x, y, monkeyFrame(m), (m.dir || 1) < 0)) return;
  if (m.kind === "snake" && drawSnakeSprite(ctx, m, cam)) return;
  if ((m.kind === "blob" || m.kind === "magma" || m.kind === "alien" || m.kind === "crab") && slimeAlert(m)) {
    drawWalkerAlert(ctx, m, x, y, pal, t);
  } else if (m.kind === "blob" || m.kind === "magma" || m.kind === "alien" || m.kind === "crab") {
    rect(ctx, x + 2, y - 1 + wb, 8, 1, INK); rect(ctx, x - 1, y + 3, 14, 5, INK); rect(ctx, x, y + 1 + wb, 12, 3, INK);
    rect(ctx, x + 3, y + wb, 6, 1, pal[0]); rect(ctx, x + 1, y + 1 + wb, 10, 2, pal[0]); rect(ctx, x, y + 3, 12, 4, pal[0]);
    rect(ctx, x, y + 7, 12, 1, pal[1]); rect(ctx, x + 3, y + 1 + wb, 2, 1, pal[2]);
    eyes(ctx, x + 3, y + 3, 4, lk);
    if (m.kind === "crab") { rect(ctx, x - 3, y + 1 + wb, 3, 3, INK); rect(ctx, x - 2, y + 2 + wb, 2, 1, pal[0]); rect(ctx, x + 12, y + 1 + wb, 3, 3, INK); rect(ctx, x + 12, y + 2 + wb, 2, 1, pal[0]); for (k = 0; k < 3; k++) rect(ctx, x + 2 + k * 4, y + 8, 1, 1, pal[1]); }
    if (m.kind === "alien") { rect(ctx, x + 5, y - 4 + wb, 1, 4, INK); rect(ctx, x + 4, y - 5 + wb, 3, 2, "#ff5ab0"); rect(ctx, x + 5, y + 1 + wb, 2, 2, "#fff6e8"); rect(ctx, x + 5 + lk, y + 2 + wb, 1, 1, INK); }
    if (m.kind === "magma" && t % 20 < 10) rect(ctx, x + 4 + (t % 3), y + 8, 1, 2, pal[2]);
    rect(ctx, x + 5, y + 6, 2, 1, pal[1]);
    if ((m.kind === "blob" || m.kind === "magma") && m.warnT > 0 && ((t >> 2) % 2)) {
      ctx.globalAlpha = 0.75;
      rect(ctx, x, y + wb, 12, 8, pal[2]);
      ctx.globalAlpha = 1;
    }
  } else if (m.kind === "penguin") {
    var wd = Math.floor(t / 8) % 2;
    rect(ctx, x - 1, y - 1, 12, 13, INK);
    rect(ctx, x, y, 10, 11, pal[0]); rect(ctx, x + 2, y + 3, 6, 7, pal[1]);
    eyes(ctx, x + 2, y + 1, 4, lk); rect(ctx, x + 4, y + 3, 2, 1, pal[2]);
    rect(ctx, x + (wd ? 1 : 2), y + 11, 3, 1, pal[2]); rect(ctx, x + (wd ? 6 : 5), y + 11, 3, 1, pal[2]);
    rect(ctx, x - 1 - wd, y + 4, 1, 4, pal[0]); rect(ctx, x + 10 + wd, y + 4, 1, 4, pal[0]);
  } else if (m.kind === "frog") {
    var air = m.hy < 0;
    rect(ctx, x - 1, y + 1, 14, 7, INK); rect(ctx, x + 1, y - 2, 4, 4, INK); rect(ctx, x + 7, y - 2, 4, 4, INK);
    rect(ctx, x, y + 2, 12, 5, pal[0]); rect(ctx, x + 1, y + 6, 10, 1, pal[1]); rect(ctx, x + 3, y + 4, 6, 2, pal[2]);
    rect(ctx, x + 2, y - 1, 2, 2, "#fff6e8"); rect(ctx, x + 8, y - 1, 2, 2, "#fff6e8"); rect(ctx, x + 2 + lk, y, 1, 1, INK); rect(ctx, x + 8 + lk, y, 1, 1, INK);
    rect(ctx, x + 4, y + 3, 4, 1, "#c03040");
    if (air) { rect(ctx, x - 1, y + 7, 2, 3, pal[1]); rect(ctx, x + 11, y + 7, 2, 3, pal[1]); }
    else { rect(ctx, x - 2, y + 6, 3, 2, pal[1]); rect(ctx, x + 11, y + 6, 3, 2, pal[1]); }
  } else if (m.kind === "monkey") {
    var arm = m.fx > 0;
    rect(ctx, x - 1, y - 1, 14, 12, INK);
    rect(ctx, x + 1, y, 10, 10, pal[0]); rect(ctx, x - 1, y + 2, 2, 3, pal[0]); rect(ctx, x + 11, y + 2, 2, 3, pal[0]);
    rect(ctx, x + 3, y + 3, 6, 5, pal[2]); eyes(ctx, x + 3, y + 2, 4, lk); rect(ctx, x + 5, y + 6, 2, 1, pal[1]);
    if (arm) { rect(ctx, x + 10, y - 5, 2, 5, pal[0]); rect(ctx, x + 9, y - 8, 4, 3, "#6a4020"); }
    else { rect(ctx, x + 11, y + 6, 3, 3, "#6a4020"); }
    rect(ctx, x + 1, y + 10, 3, 1, pal[1]); rect(ctx, x + 8, y + 10, 3, 1, pal[1]);
  } else if (m.kind === "spitter") {
    var open = m.fx > 0 || m.shootT < 20;
    rect(ctx, x - 1, y + 2, 14, 9, INK);
    rect(ctx, x, y + 3, 12, 7, pal[1]); rect(ctx, x + 2, y + 1, 8, 3, INK); rect(ctx, x + 3, y + 2, 6, 2, open ? pal[2] : pal[0]);
    rect(ctx, x + 1, y + 5, 10, 2, pal[0]); eyes(ctx, x + 2, y + 6, 6, lk);
    if (open) { ctx.globalAlpha = 0.6; rect(ctx, x + 4, y - 3, 4, 4, "#ffd040"); ctx.globalAlpha = 1; }
  } else if (b === "fly") {
    var fl = Math.floor(t / 6) % 3;
    if (m.kind === "ray") {
      /* Fallback if the ray sprite fails to decode. */
      var up = fl === 0 ? -1 : fl === 2 ? 1 : 0;
      rect(ctx, x + 2, y + 2 + up, 12, 4, INK); rect(ctx, x - 1, y + 3 + up * 2, 18, 2, INK);
      rect(ctx, x + 3, y + 3 + up, 10, 2, pal[0]); rect(ctx, x, y + 3 + up * 2, 4, 1, pal[0]); rect(ctx, x + 12, y + 3 + up * 2, 4, 1, pal[0]);
      rect(ctx, x + 5, y + 2 + up, 1, 1, "#fff6e8"); rect(ctx, x + 10, y + 2 + up, 1, 1, "#fff6e8");
      rect(ctx, m.vx > 0 ? x - 4 : x + 16, y + 4, 4, 1, pal[1]);
    } else {
      rect(ctx, x + 4, y + 2, 6, 7, INK);
      rect(ctx, x + 5, y + 3, 4, 5, pal[0]); rect(ctx, x + 5, y + 2, 1, 1, pal[0]); rect(ctx, x + 8, y + 2, 1, 1, pal[0]);
      var wc = m.kind === "parrot" ? pal[1] : m.kind === "owl" ? pal[1] : pal[1];
      if (fl === 0) { rect(ctx, x, y + 1, 5, 2, wc); rect(ctx, x + 9, y + 1, 5, 2, wc); rect(ctx, x, y, 2, 1, wc); rect(ctx, x + 12, y, 2, 1, wc); }
      else if (fl === 1) { rect(ctx, x, y + 4, 5, 2, wc); rect(ctx, x + 9, y + 4, 5, 2, wc); }
      else { rect(ctx, x + 1, y + 6, 4, 2, wc); rect(ctx, x + 9, y + 6, 4, 2, wc); rect(ctx, x, y + 8, 2, 1, wc); rect(ctx, x + 12, y + 8, 2, 1, wc); }
      if (m.kind === "owl") { rect(ctx, x + 5, y + 3, 2, 2, pal[2]); rect(ctx, x + 7, y + 3, 2, 2, pal[2]); rect(ctx, x + 6, y + 4, 1, 1, INK); rect(ctx, x + 7, y + 4, 1, 1, INK); rect(ctx, x + 6, y + 6, 2, 1, "#e0a020"); }
      else { rect(ctx, x + 5, y + 4, 1, 1, pal[2]); rect(ctx, x + 8, y + 4, 1, 1, pal[2]); }
      if (m.kind === "parrot") { rect(ctx, x + (m.vx > 0 ? 9 : 3), y + 5, 2, 2, pal[2]); rect(ctx, x + (m.vx > 0 ? 3 : 9), y + 8, 2, 3, pal[1]); }
      if (m.kind === "bat") { rect(ctx, x + 6, y + 7, 1, 1, "#fff6e8"); rect(ctx, x + 7, y + 7, 1, 1, "#fff6e8"); }
      if (m.kind === "firebat" && t % 10 < 5) { rect(ctx, x + 1, y - 1, 1, 2, pal[2]); rect(ctx, x + 12, y - 1, 1, 2, pal[2]); }
    }
  } else if (b === "sway") {
    rect(ctx, x + 2, y - 1, 8, 1, INK); rect(ctx, x - 1, y + 2, 14, 5, INK); rect(ctx, x, y, 12, 3, INK);
    rect(ctx, x + 3, y, 6, 1, pal[0]); rect(ctx, x + 1, y + 1, 10, 2, pal[0]); rect(ctx, x, y + 3, 12, 3, pal[0]); rect(ctx, x, y + 6, 12, 1, pal[1]);
    rect(ctx, x + 2, y + 1, 3, 1, pal[2]);
    rect(ctx, x + 4, y + 3, 1, 2, INK); rect(ctx, x + 7, y + 3, 1, 2, INK);
    for (k = 0; k < 5; k++) {
      var len = 3 + ((Math.floor(t / 7) + k) % 2) * 2, off = (Math.floor(t / 10) + k) % 2;
      rect(ctx, x + 1 + k * 2 + off, y + 7, 1, len, k % 2 ? pal[1] : pal[0]);
    }
    if (m.kind === "ember") { var fy = (t % 8) < 4 ? 1 : 0; rect(ctx, x + 3, y - 3 - fy, 2, 2, pal[2]); rect(ctx, x + 7, y - 4 + fy, 2, 3, "#ff8030"); }
  } else if (b === "snake") {
    var top = Math.round(m.topY - cam);
    for (var vy = top; vy < y; vy += 2) { rect(ctx, x + 4, vy, 2, 2, (vy >> 1) % 2 ? pal[1] : "#3a8a2a"); if (((vy - top) % 8) === 4) rect(ctx, x + (((vy >> 3) % 2) ? 6 : 1), vy, 3, 2, "#7ae050"); }
    rect(ctx, x - 1, y - 1, 12, 10, INK);
    rect(ctx, x, y, 10, 8, pal[0]); rect(ctx, x + 1, y + 6, 8, 1, pal[1]);
    rect(ctx, x + 1, y + 2, 3, 2, pal[2]); rect(ctx, x + 6, y + 2, 3, 2, pal[2]); rect(ctx, x + 2, y + 2, 1, 2, INK); rect(ctx, x + 7, y + 2, 1, 2, INK);
    if (t % 30 < 12) { rect(ctx, x + 4, y + 8, 2, 3, "#ff3048"); rect(ctx, x + 3, y + 11, 1, 1, "#ff3048"); rect(ctx, x + 6, y + 11, 1, 1, "#ff3048"); }
  } else if (b === "puff") {
    var bg = m.big, r = bg ? 8 : 6, cx = x + 6, cy = y + 6;
    for (var dy = -r - 1; dy <= r + 1; dy++) { var hw = Math.floor(Math.sqrt(Math.max(0, (r + 1) * (r + 1) - dy * dy))); rect(ctx, cx - hw, cy + dy, hw * 2 + 1, 1, INK); }
    for (dy = -r; dy <= r; dy++) { var hw2 = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy))); rect(ctx, cx - hw2, cy + dy, hw2 * 2 + 1, 1, dy > r / 3 ? pal[2] : pal[0]); }
    if (bg) for (k = 0; k < 8; k++) { var aa = (k * Math.PI) / 4; rect(ctx, cx + Math.cos(aa) * (r + 2) - 1, cy + Math.sin(aa) * (r + 2) - 1, 2, 2, pal[1]); }
    eyes(ctx, cx - 3 + lk, cy - 2, 4, lk); rect(ctx, cx - 1, cy + 2, 3, 1, pal[1]);
    rect(ctx, m.vx > 0 || Math.sin(m.t * 0.015) < 0 ? cx - r - 3 : cx + r + 1, cy - 1, 2, 3, pal[1]);
  } else if (b === "pull") {
    const cx = x + m.w / 2, cy = y + m.h / 2;
    for (k = 0; k < 12; k++) {
      const angle = k * 0.52 + t * (m.kind === "whirl" ? -0.12 : 0.09);
      const radius = 9 + k % 4;
      rect(ctx, cx + Math.cos(angle) * radius - 1, cy + Math.sin(angle) * radius - 1, 2, 2, k % 2 ? pal[0] : pal[1]);
    }
    for (let dy = -7; dy <= 7; dy++) {
      const halfWidth = Math.floor(Math.sqrt(49 - dy * dy));
      rect(ctx, cx - halfWidth, cy + dy, halfWidth * 2 + 1, 1, Math.abs(dy) > 5 ? pal[2] : m.kind === "whirl" ? "#0a3a6a" : "#0c0618");
    }
  } else if (b === "wind") {
    ctx.globalAlpha = 0.55;
    for (k = 0; k < 9; k++) {
      var sx = mod(Math.floor(hash(k * 3.3 + m.baseY) * LW) + t * m.dir * 1.6, LW);
      var sy = windY + WIND_HALF_H * ((2 * k + 1) / 9 - 1);
      rect(ctx, sx, sy, 8 + (k % 3) * 3, 1, k % 2 ? pal[0] : pal[1]);
    }
    ctx.globalAlpha = 1;
    if (drawMobSprite(ctx, m.kind, x, y, frame, flip)) return;
    rect(ctx, x + 2, y, 18, 9, INK); rect(ctx, x, y + 2, 22, 5, INK);
    rect(ctx, x + 3, y + 1, 16, 7, pal[0]); rect(ctx, x + 1, y + 3, 20, 3, pal[0]); rect(ctx, x + 4, y + 6, 14, 1, pal[2]);
    rect(ctx, x + 7, y + 3, 1, 1, INK); rect(ctx, x + 13, y + 3, 1, 1, INK);
    rect(ctx, m.dir > 0 ? x + 17 : x + 3, y + 4, 2, 2, "#88a8d8");
  } else if (m.kind === "ufo") {
    rect(ctx, x + 3, y - 1, 8, 4, INK); rect(ctx, x - 1, y + 2, 16, 5, INK);
    rect(ctx, x + 4, y, 6, 1, "#e8fcff"); rect(ctx, x + 3, y + 1, 8, 2, pal[0]);
    rect(ctx, x + 6, y + 1, 2, 1, "#5ed6b4");
    rect(ctx, x, y + 3, 14, 2, pal[1]); rect(ctx, x + 1, y + 5, 12, 1, pal[2]);
    for (k = 0; k < 4; k++) rect(ctx, x + 1 + k * 4, y + 4, 1, 1, (Math.floor(t / 8) + k) % 2 ? C.gold : C.red);
    if (m.shootT < 18) { ctx.globalAlpha = 0.4; rect(ctx, x + 5, y + 6, 4, 5, "#ff8a3a"); ctx.globalAlpha = 1; }
  } else if (m.kind === "frost") {
    rect(ctx, x + 3, y - 1, 6, 14, INK); rect(ctx, x - 1, y + 3, 14, 6, INK);
    rect(ctx, x + 4, y, 4, 12, pal[0]); rect(ctx, x, y + 4, 12, 4, pal[0]); rect(ctx, x + 2, y + 2, 8, 8, pal[0]);
    rect(ctx, x + 5, y + 1, 2, 2, pal[2]); eyes(ctx, x + 3, y + 5, 4, lk);
    for (k = 0; k < 3; k++) rect(ctx, x + 3 + k * 3, y + 12, 1, 2 + (k % 2), pal[1]);
    if (m.shootT < 20) { ctx.globalAlpha = 0.5; rect(ctx, x + 4, y + 12, 4, 4, "#e8ffff"); ctx.globalAlpha = 1; }
  } else if (b === "comet") {
    var go = m.st === "go";
    if (go) {
      for (k = 1; k < 6; k++) { ctx.globalAlpha = 0.6 - k * 0.1; rect(ctx, x + (m.vx > 0 ? -k * 4 : 10 + k * 4 - 4), y + 2 + (k % 2), 4, 4 - (k > 3 ? 1 : 0), k % 2 ? pal[1] : pal[0]); }
      ctx.globalAlpha = 1;
    }
    rect(ctx, x, y - 1, 12, 10, INK); rect(ctx, x + 1, y, 10, 8, "#8a7a6a"); rect(ctx, x + 2, y + 1, 4, 2, "#b0a090"); rect(ctx, x + 7, y + 4, 2, 2, "#5a4a3a");
    rect(ctx, x + 1, y, 10, 1, pal[0]);
  }
  if (frozen) { ctx.globalAlpha = 0.45; rect(ctx, x - 1, y - 1, m.w + 2, m.h + 2, "#c8f8ff"); ctx.globalAlpha = 1; }
}
var SHURIKEN_FRAMES = [
  ["....dd...", "....dld..", "....dsd..", "dd..dsd..", "dldslsddd", ".ddssdild", "..dsdild.", "..dldddd.", "...dd...."],
  ["dd.....dd", "dld...dld", ".dsd.ddd.", "..dsdsd..", "...dld...", "..dsdsd..", ".ddd.dsd.", "dld...dld", "dd.....dd"],
  ["....dd...", ".ddddld..", ".dlidsd..", "dlidssdd.", "dddslsdld", "..dsd..dd", "..dsd....", "..dld....", "...dd...."],
  ["dd.....dd", "dld...dld", ".ddd.dsd.", "..dsdsd..", "...dld...", "..dsdsd..", ".dsd.ddd.", "dld...dld", "dd.....dd"],
];
var SHURIKEN_COLORS: Record<string, string> = { d: "#191426", s: "#7893aa", i: "#abc6d7", l: "#fff1df" };
function drawShuriken(ctx: Ctx, shot: any, cam: number, age: number, progress: number, x: number, y: number) {
  if (age >= shot.duration) {
    const spread = age - shot.duration + 2;
    const color = spread <= 3 ? "#fff0c5" : "#e77960";
    rect(ctx, x - spread, y - 1, 2, 1, color);
    rect(ctx, x + spread - 1, y + 1, 2, 1, color);
    rect(ctx, x + 1, y - spread, 1, 2, color);
    rect(ctx, x - 1, y + spread - 1, 1, 2, color);
    if (spread <= 3) rect(ctx, x - 1, y - 1, 3, 3, "#fff1df");
    return;
  }
  for (let i = 3; i > 0; i--) {
    const trail = progress - i / shot.duration;
    if (trail < 0) continue;
    rect(ctx, Math.round(shot.x + shot.dx * trail), Math.round(shot.y + shot.dy * trail - cam),
      i === 1 ? 2 : 1, 1, i === 1 ? "#ecc5b5" : "#a85063");
  }
  const sprite = SHURIKEN_FRAMES[age % SHURIKEN_FRAMES.length];
  for (let row = 0; row < sprite.length; row++) {
    for (let col = 0; col < sprite[row].length; col++) {
      const color = SHURIKEN_COLORS[sprite[row][col]];
      if (color) rect(ctx, x + col - 4, y + row - 4, 1, 1, color);
    }
  }
}
const stageAbilityAtlases = {
  mageRune: { src: "art64/abilities-staging/mage-rune.png", frames: 30, anchorY: 42 / 64 },
  mageRuneBurst: { src: "art64/abilities-staging/mage-fireball-burst.png", frames: 24, anchorY: 0.5 },
  knightShield: { src: "art64/abilities-staging/knight-shield.png", frames: 24, anchorY: 0.5 },
  knightImpact: { src: "art64/abilities-staging/knight-impact.png", frames: 18, anchorY: 0.5 },
  robotMorph: { src: "art64/abilities-staging/robot-overload-transform.png",
    androidSrc: "art64/abilities-staging/robot-overload-transform-android.png", frames: 55, anchorY: 320 / 404 },
  robotJump: { src: "art64/abilities-staging/robot-overload-jump.png",
    androidSrc: "art64/abilities-staging/robot-overload-jump-android.png", frames: 48, anchorY: 320 / 404 },
};
type StageAbilityAtlas = keyof typeof stageAbilityAtlases;
const tintedRobotAtlases = new WeakMap<HTMLImageElement, {
  contrast: number; canvas: HTMLCanvasElement | null; ready: Promise<void>;
}>();

function prepareRobotAtlas(sprite: StageSprite) {
  const contrast = VISUAL_CONTRAST.hero + 2;
  const cached = tintedRobotAtlases.get(sprite.image);
  if (cached?.contrast === contrast) return cached;
  const result = { contrast, canvas: null as HTMLCanvasElement | null, ready: Promise.resolve() };
  result.ready = sprite.ready.then(() => new Promise<void>(resolve => {
    const image = sprite.image;
    if (!image.naturalWidth) { resolve(); return; }
    const canvas = document.createElement("canvas");
    const width = canvas.width = image.naturalWidth, height = canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) { resolve(); return; }
    const colors: Record<number, number[]> = {};
    const rowsPerSlice = Math.max(1, Math.floor(32768 / width));
    let row = 0;
    function schedule() {
      if (typeof requestIdleCallback === "function") requestIdleCallback(paint, { timeout: 80 });
      else window.setTimeout(paint, 12);
    }
    function paint(deadline?: IdleDeadline) {
      if (tintedRobotAtlases.get(image) !== result) { resolve(); return; }
      try {
        if (row === 0) context!.drawImage(image, 0, 0);
        const stopAt = performance.now() + Math.min(deadline?.timeRemaining() ?? 4, 4);
        do {
          const count = Math.min(rowsPerSlice, height - row);
          const pixels = context!.getImageData(0, row, width, count);
          cmTintPixels(pixels.data, contrast, 0.93, colors);
          context!.putImageData(pixels, 0, row);
          row += count;
        } while (row < height && performance.now() < stopAt);
        if (row < height) { schedule(); return; }
        result.canvas = canvas;
      } catch (_error) {
        // The decoded original remains drawable if canvas readback is unavailable.
      }
      resolve();
    }
    schedule();
  }));
  tintedRobotAtlases.set(sprite.image, result);
  return result;
}

function stageAbilityAsset(key: StageAbilityAtlas, priority: "low" | "auto" | "high" = "auto"): StageSprite {
  const atlas = stageAbilityAtlases[key];
  return requestStageSprite(androidStageArt && "androidSrc" in atlas ? atlas.androidSrc : atlas.src, priority);
}
function stageAbilityIcon(hero: string) {
  return "art64/abilities-staging/" + hero + "-icon.png";
}
function stageAbilityArt(hero: string, palette: Promise<void>) {
  const keys: StageAbilityAtlas[] = hero === "mage" ? ["mageRune", "mageRuneBurst"]
    : hero === "knight" ? ["knightShield", "knightImpact"] : hero === "robot" ? ["robotMorph", "robotJump"] : [];
  const ready = (sprite: StageSprite) => sprite.ready.then(() => {
    if (!sprite.decoded) throw Error("Ability art failed to decode");
  });
  const assets = [ready(requestStageSprite(stageAbilityIcon(hero), "high"))];
  for (const key of keys) {
    const sprite = stageAbilityAsset(key, "high");
    const decoded = ready(sprite);
    assets.push(hero === "robot" ? Promise.all([decoded, palette]).then(() => prepareRobotAtlas(sprite).ready) : decoded);
  }
  if (hero === "knight") assets.push(ready(requestStageSprite(knightGuardAtlas, "high")));
  return assets;
}
function stageHeroArt(kind: number, playing: boolean) {
  const hero = (CHARS[kind] || CHARS[0]).id;
  const src = heroSpriteSource(hero, playing);
  const image = src?.startsWith("art64/") ? requestStageSprite(src, "high").ready : Promise.resolve();
  return image.then(() => { if (!heroSprite(hero, playing)) throw Error("Hero art failed to decode"); });
}
function stageGameArt(palette: Promise<void>) {
  if (gameArt) return gameArt;
  const assets = [warmStageSprites(), palette];
  for (const map of MAPS) {
    const backdrop = preparePlayBackdrops(map.id).panorama;
    assets.push(backdrop.ready.then(() => { if (!backdrop.drawable) throw Error("Map art failed to decode"); }));
  }
  for (const hazard of ["hole", "whirl"] as const) {
    const image = requestStageSprite(MOB_SPRITES[hazard].src, "high");
    assets.push(Promise.all([image.ready, palette]).then(() => {
      const canvas = mobSpriteCanvas(hazard);
      if (!canvas) throw Error("Hazard art failed to decode");
      const contrast = VISUAL_CONTRAST.mobs + 2 + (hazard === "whirl" ? OCEAN_MOB_CONTRAST_BONUS : 0);
      cmBake({ brightness: 1 }, contrast, canvas);
    }));
  }
  for (const [kind, { id }] of CHARS.entries()) {
    assets.push(stageHeroArt(kind, false), ...stageAbilityArt(id, palette));
    if (heroSpriteSource(id, false) !== heroSpriteSource(id, true)) assets.push(stageHeroArt(kind, true));
  }
  gameArt = assets;
  void Promise.all(assets).then(() => { gameArtReady = true; }, () => {});
  return gameArt;
}
// Render the baked Lottie frames at 30 fps through the same asset cache as the staged sprites.
function drawAbilityAtlas(ctx: Ctx, key: StageAbilityAtlas, ticks: number, x: number, y: number,
                          width: number, alpha = 1, facing = 1, wrap = false) {
  const frame = Math.floor(ticks * STEP * 30) % stageAbilityAtlases[key].frames;
  return drawAbilityAtlasFrame(ctx, key, frame, x, y, width, alpha, facing, wrap);
}
function drawAbilityAtlasFrame(ctx: Ctx, key: StageAbilityAtlas, frame: number, x: number, y: number,
                               width: number, alpha: number, facing: number, wrap: boolean) {
  if (!stagingPlayArt) return false;
  const atlas = stageAbilityAtlases[key];
  const sprite = stageAbilityAsset(key);
  if (!sprite.decoded) return false;
  const image = sprite.image;
  const source = ("androidSrc" in atlas && prepareRobotAtlas(sprite).canvas) || image;
  const cols = 6;
  const sw = image.naturalWidth / cols;
  const sh = image.naturalHeight / Math.ceil(atlas.frames / cols);
  const height = width * sh / sw;
  const top = y - atlas.anchorY * height;
  if (top + height < viewTop() || top > viewY1()) return false;
  const tile = Math.floor(clamp(frame, 0, atlas.frames - 1));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  for (const offset of wrap ? [-LW, 0, LW] : [0]) {
    const center = Math.round(x + offset);
    if (center + width / 2 <= 0 || center - width / 2 >= LW) continue;
    ctx.save();
    ctx.translate(center, Math.round(top));
    ctx.scale(facing, 1);
    ctx.drawImage(source, (tile % cols) * sw, Math.floor(tile / cols) * sh, sw, sh, -width / 2, 0, width, height);
    ctx.restore();
  }
  ctx.restore();
  return true;
}
function drawRobotOverload(ctx: Ctx, p: any, sy: number, tick: number, facing: number) {
  if (p.kind !== 3 || !p.alive) return false;
  const elapsed = tick - p.robotMorphAt;
  const x = p.x + PW / 2, foot = sy + PH, alpha = ctx.globalAlpha;
  if (p.robotOverloadT > 0) {
    if (elapsed < 50) return drawAbilityAtlasFrame(ctx, "robotMorph", Math.floor(elapsed * 30 / 50),
      x, foot, 76, alpha, facing, true);
    // Both strips follow the actual velocity. The directional strip has a forward knee and arm drive.
    const directional = Math.abs(p.vx) > 0.55;
    const bounceTick = clamp(Math.floor(7 - p.squash), 0, 6);
    const frame = p.squash > 0 ? [18, 19, 20, 3, 5, 6, 8][bounceTick]
      : p.vy < 0 ? 8 + Math.round(5 * (1 - clamp(-p.vy / Math.abs(JUMP_V * ROBOT_OVERLOAD_LAUNCH), 0, 1)))
      : 14 + Math.round(3 * clamp(p.vy / 5.55, 0, 1));
    const direction = directional ? Math.sign(p.vx) : facing;
    return drawAbilityAtlasFrame(ctx, "robotJump", frame + (directional ? 24 : 0), x, foot, 76, alpha, direction, true);
  }
  return elapsed < 35 && drawAbilityAtlasFrame(ctx, "robotMorph", 30 + Math.floor(elapsed * 25 / 35),
    x, foot, 76, alpha, facing, true);
}
function drawMageRune(ctx: Ctx, x: number, y: number, width: number, tick: number, alpha = 1) {
  drawAbilityAtlas(ctx, "mageRune", tick, x, y, width, alpha);
}
function drawAbilityShot(ctx: Ctx, shot: any, cam: number, tick: number) {
  var age = tick - shot.tick, t = clamp(age / shot.duration, 0, 1);
  if (age < 0) return;
  if (shot.kind === "mageRuneBurst" || shot.kind === "knightImpact") {
    if (age < shot.duration) drawAbilityAtlas(ctx, shot.kind, age, shot.x, shot.y - cam,
      shot.kind === "mageRuneBurst" ? MAGE_RUNE_RADIUS * 2 : 70, 1, 1, shot.kind === "knightImpact");
    return;
  }
  var x = Math.round(shot.x + shot.dx * t), y = Math.round(shot.y + shot.dy * t - cam);
  if (y < viewTop() - 7 || y > viewY1() + 7) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(NINJA_WALL_WIDTH, viewTop(), LW - NINJA_WALL_WIDTH * 2, viewY1() - viewTop());
  ctx.clip();
  drawShuriken(ctx, shot, cam, age, t, x, y);
  ctx.restore();
}
function drawBullet(ctx: Ctx, b: any, cam: number) {
  var y = Math.round(b.y - cam), x = Math.round(b.x);
  if (y < -8 || y > LH + 8 || b.life <= 0) return;
  if (b.kind === "ice") { rect(ctx, x - 1, y, 3, 6, "#58b8f0"); rect(ctx, x, y + 1, 1, 4, "#ffffff"); rect(ctx, x, y + 6, 1, 1, "#58b8f0"); }
  else if (b.kind === "nut") {
    var nv = nutCanvas();
    if (nv) {
      /* Art 16×15 at scale 0.5 = 8×7.5 game px, drawn from the spawn/centre point. Do not stretch into the 4×4 (actually ~3×4) hitbox. */
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x, y);
      /* 90° steps every 6 ticks; life counts down from 260. No smooth rotation. */
      var nrot = Math.floor(((b.life != null ? (260 - b.life) : 0) / 6)) % 4;
      if (nrot) ctx.rotate(nrot * Math.PI / 2);
      ctx.scale(0.5, 0.5);
      ctx.drawImage(nv, 0, 0, 16, 15, -8, -8, 16, 15);
      ctx.restore();
    } else { rect(ctx, x - 2, y - 1, 4, 4, INK); rect(ctx, x - 1, y, 3, 3, "#7a4a20"); rect(ctx, x - 1, y, 1, 1, "#c08850"); }
  }
  else if (b.kind === "fire") { rect(ctx, x - 2, y - 1, 4, 5, "#ff4818"); rect(ctx, x - 1, y, 2, 3, "#ffd040"); if ((b.life >> 2) % 2) rect(ctx, x - 1, y + 4, 2, 2, "#ff8030"); }
  else { rect(ctx, x - 1, y, 3, 5, "#ff6a2a"); rect(ctx, x, y + 1, 1, 3, "#fff0a0"); }
}
var ITEM_COL: any = { bigcoin: "#f0b428", shield: "#3d8ad8", magnet: "#e03848", rocket: "#ff6a3a" };
function drawItemIcon(ctx: Ctx, kind: string, x: number, y: number) {
  if (HUD_ICONS[kind]) { drawHudIcon(ctx, kind, x, y); return; }
  if (kind === "bigcoin") { rect(ctx, x + 2, y + 1, 6, 8, C.gold); rect(ctx, x + 1, y + 2, 8, 6, C.gold); rect(ctx, x + 3, y + 2, 2, 2, "#fff4c0"); rect(ctx, x + 4, y + 4, 2, 3, C.goldD); }
  else if (kind === "shield") { rect(ctx, x + 2, y + 1, 6, 5, "#5ec8ff"); rect(ctx, x + 3, y + 6, 4, 2, "#5ec8ff"); rect(ctx, x + 4, y + 8, 2, 1, "#5ec8ff"); rect(ctx, x + 3, y + 2, 2, 3, "#e8fcff"); }
  else if (kind === "magnet") { rect(ctx, x + 1, y + 1, 3, 7, "#ff5a62"); rect(ctx, x + 6, y + 1, 3, 7, "#ff5a62"); rect(ctx, x + 1, y + 6, 8, 3, "#ff5a62"); rect(ctx, x + 1, y + 1, 3, 2, "#e8ecf4"); rect(ctx, x + 6, y + 1, 3, 2, "#e8ecf4"); rect(ctx, x + 4, y + 6, 2, 1, "#a82a38"); }
  else if (kind === "rocket") { rect(ctx, x + 4, y, 2, 1, "#ff5a62"); rect(ctx, x + 3, y + 1, 4, 6, "#e8ecf4"); rect(ctx, x + 4, y + 2, 2, 2, "#5ec8ff"); rect(ctx, x + 2, y + 5, 1, 3, "#ff5a62"); rect(ctx, x + 7, y + 5, 1, 3, "#ff5a62"); rect(ctx, x + 4, y + 7, 2, 2, "#ffd046"); }
}
function fillDisk(ctx: Ctx, cx: number, cy: number, r: number, col: string) {
  for (var dy = -r; dy <= r; dy++) {
    var hw = Math.floor(Math.sqrt(r * r - dy * dy));
    rect(ctx, cx - hw, cy + dy, hw * 2 + 1, 1, col);
  }
}
function strokeDisk(ctx: Ctx, cx: number, cy: number, r: number, col: string) {
  var r2 = (r - 1) * (r - 1);
  for (var dy = -r; dy <= r; dy++) {
    var hw = Math.floor(Math.sqrt(r * r - dy * dy));
    var inner = (dy * dy >= r2) ? -1 : Math.floor(Math.sqrt(r2 - dy * dy));
    if (inner < 0) rect(ctx, cx - hw, cy + dy, hw * 2 + 1, 1, col);
    else {
      rect(ctx, cx - hw, cy + dy, hw - inner, 1, col);
      rect(ctx, cx + inner + 1, cy + dy, hw - inner, 1, col);
    }
  }
}
function drawBubble(ctx: Ctx, cx: number, cy: number) {
  /* 64-px bubble: drawn in art space at scale(0.5), opaque 2-art-px rim, no fill. */
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(cx, cy);
  ctx.scale(0.5, 0.5);
  var R = 28, dx, dy, d, col;
  for (dy = -R; dy <= R; dy++) {
    for (dx = -R; dx <= R; dx++) {
      d = Math.sqrt(dx * dx + dy * dy);
      col = null;
      if (d >= 27 && d < 28.5) col = "#140c1c";
      else if (d >= 25 && d < 27) col = (dx + dy < 0) ? "#e4f0f8" : "#8aa8c8";
      if (d >= 24 && d < 26 && dx >= -18 && dx <= -6 && dy >= -18 && dy <= -8) col = "#ffffff";
      if (col) rect(ctx, dx, dy, 1, 1, col);
    }
  }
  ctx.restore();
}
var liftBubbleCanvas: HTMLCanvasElement;
function drawLiftBubble(ctx: Ctx, cx: number, cy: number) {
  if (!liftBubbleCanvas) {
    var cv = document.createElement("canvas");
    cv.width = cv.height = 32;
    var g = cv.getContext("2d");
    if (!g) return;
    g.fillStyle = "rgba(110, 228, 246, 0.22)";
    g.beginPath(); g.arc(16, 16, 12.5, 0, Math.PI * 2); g.fill();
    drawBubble(g, 16, 16);
    liftBubbleCanvas = cv;
  }
  ctx.drawImage(liftBubbleCanvas, cx - 16, cy - 16);
}
function drawBubblePop(ctx: Ctx, cx: number, cy: number, t: number) {
  /* v1.0 w13: hand-drawn 80×80 pop at the same scale(0.5) as the rest bubble. popTicks=10. */
  var max = BUBBLE.popTicks;
  var sheet = typeof fx64Sheet === "function" ? fx64Sheet("bubblePop") : null;
  var frame = Math.max(0, Math.min(3, Math.floor((max - t) * 4 / max)));
  if (sheet) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, cy);
    ctx.scale(0.5, 0.5);
    ctx.drawImage(sheet, frame * 80, 0, 80, 80, -40, -40, 80, 80);
    ctx.restore();
    return;
  }
  var col = BUBBLE.rim, r = BUBBLE.r, i, ox, oy;
  if (frame === 0) {
    strokeDisk(ctx, cx, cy, r, col);
    rect(ctx, cx - r - 1, cy, 2, 1, col);
    rect(ctx, cx + r, cy, 2, 1, col);
    rect(ctx, cx, cy - r - 1, 1, 2, col);
    rect(ctx, cx, cy + r, 1, 2, col);
  } else if (frame === 1) {
    strokeDisk(ctx, cx, cy, r + 1, col);
  } else {
    var d = frame === 2 ? 4 : 7;
    var pts = [
      [-r - d, 0], [r + d, 0], [0, -r - d], [0, r + d],
      [-r, -r], [r, -r], [-r, r], [r, r]
    ];
    for (i = 0; i < (frame === 2 ? 8 : 6); i++) {
      ox = cx + pts[i][0]; oy = cy + pts[i][1];
      if (frame === 2) { rect(ctx, ox, oy, 2, 2, col); rect(ctx, ox + 1, oy - 1, 1, 1, BUBBLE.hi); }
      else rect(ctx, ox, oy, 1, 1, col);
    }
  }
}
function drawItem(ctx: Ctx, it: any, cam: number, tick: number) {
  if (it.taken && !(it.popT > 0)) return;
  var by = (it.popT > 0) ? 0 : ((((tick + it.x) >> BUBBLE.bobShift) & 1) ? -BUBBLE.bobAmp : 0);
  var y = Math.round(it.y - cam) + by, x = Math.round(it.x);
  if (y < -28 || y > LH + 12) return;
  var cx = x + 5, cy = y + 5;
  if (it.popT > 0) { drawBubblePop(ctx, cx, cy, it.popT); return; }
  drawBubble(ctx, cx, cy);
  if (drawBonusSprite(ctx, it.kind, cx, cy, tick)) return;
  drawItemIcon(ctx, it.kind, x, y);
}

var SHIELD_BLINK_T = 90; /* last 1.8 s at 50 ticks/s */
var WALL_BLINK_T = 60; /* v0.59: ninja walls blink for the last 1.2 s before they vanish */
/* v0.59 ninja walls: Design's 8×16 brick tile (left wall, x=0 = outer edge, x=7 = #140c1c).
   Right wall is a horizontal mirror. Tiles are locked to world y so they scroll with the camera.
   Own hero: full-height columns. Other players: a short segment with 8×4 caps (1 px overlap).
   Blink and net flags are unchanged. */
var NINJA_WALL_TILE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAQCAYAAAArij59AAAAxElEQVR4nJWRrQrCABSFv8GaCwaLYDT6AD6EYWXFZzD6GEafwWIxGCwaBGGI4ISBoks6VESHuA1EBxrGfhWcN13uOZdz7rlCQSq9+r0W36omNxEBJG2AszESYGeyB/AJ2nAOgH5wqRRzCaIIMN3Z4SDeAwiZPNBt+xOlEfVxidnyjHnzkBU4Xu4AjFZWRFhbj3AjAP7z8DMHQ9VRjSvVch7HfX6aDHTT+tk9JG5PZSECjBcnAEzHo66AsbXDyMUAiFf8H28u114h4LlTRwAAAABJRU5ErkJggg==";
var NINJA_WALL_CAP = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAS0lEQVR4nGMU4ZH5z4AHsDAwMDDsKLNg4ODiYfhy+w5CQlqCwaPrBETBnSvPGBgYGBj+fP7KcOX5VwYDNTGGY0fPMTAwMDAwErICANZaE3BP+jYWAAAAAElFTkSuQmCC";
var ninjaWallCache: any = {};
function ninjaWallSprite(kind: string) {
  if (ninjaWallCache[kind] !== undefined) return ninjaWallCache[kind];
  var src = kind === "cap" ? NINJA_WALL_CAP : NINJA_WALL_TILE;
  var cv = pngToCanvas(src);
  ninjaWallCache[kind] = cv || null;
  return ninjaWallCache[kind];
}
function drawNinjaWallCapAt(ctx: Ctx, left: boolean, y: number, flipV: boolean) {
  var cap = ninjaWallSprite("cap");
  if (!cap) return;
  ctx.save();
  if (!left) { ctx.translate(LW, 0); ctx.scale(-1, 1); }
  if (flipV) { ctx.translate(0, y + 4); ctx.scale(1, -1); ctx.drawImage(cap, 0, 0); }
  else ctx.drawImage(cap, 0, y);
  ctx.restore();
}
function drawNinjaWallCol(ctx: Ctx, left: boolean, y0: number, y1: number, camI: number, withCaps: boolean) {
  var tile = ninjaWallSprite("tile");
  y0 = Math.floor(y0); y1 = Math.ceil(y1);
  if (y1 <= y0) return;
  ctx.save();
  if (!left) { ctx.translate(LW, 0); ctx.scale(-1, 1); }
  ctx.beginPath(); ctx.rect(0, y0, NINJA_WALL_WIDTH, y1 - y0); ctx.clip();
  if (tile) {
    var sy = Math.floor((y0 + camI) / 16) * 16 - camI;
    while (sy < y1) { ctx.drawImage(tile, 0, sy); sy += 16; }
  } else {
    /* decode fallback: cream/red stripes, same world-anchored period */
    var yy = y0;
    while (yy < y1) {
      var wy = yy + camI, seg = Math.floor(wy / 4), next = Math.min(y1, (seg + 1) * 4 - camI);
      rect(ctx, 0, yy, NINJA_WALL_WIDTH, next - yy, (seg & 1) ? "#d82a2a" : C.cream);
      yy = next;
    }
    rect(ctx, 0, y0, 1, y1 - y0, INK); rect(ctx, NINJA_WALL_WIDTH - 1, y0, 1, y1 - y0, INK);
  }
  ctx.restore();
  if (withCaps) {
    drawNinjaWallCapAt(ctx, left, y0 - 3, false);
    drawNinjaWallCapAt(ctx, left, y1 - 1, true);
  }
}
function drawNinjaWalls(ctx: Ctx, p: any, sy: number, cam: number, tick: number, full: boolean, bottom: number) {
  if (!(p.wallT > 0) || !p.alive) return;
  if (p.wallT <= WALL_BLINK_T && (((p.remote ? tick : p.wallT) >> 2) % 2)) return;
  var camI = Math.round(cam);
  var y0 = full ? 0 : Math.max(0, Math.round(sy) - 36), y1 = full ? bottom : Math.min(bottom, Math.round(sy) + PH + 36);
  drawNinjaWallCol(ctx, true, y0, y1, camI, !full);
  drawNinjaWallCol(ctx, false, y0, y1, camI, !full);
}
var SHIELD_FRAMES: any = null;
function buildShieldFrames() {
  var frames: any[] = [];
  /* Four pulsing frames: alternating radius, ring thickness, palette tones, and crest glints.
     Colours come strictly from the game's shield/hero palette; alpha is always 0 or 1. */
  var specs = [
    { r0: 12.1, r1: 13.7, cHi: "#ffffff", cMid: "#a4e8ff", cLow: "#3ca4ec", sparks: [[0, -15, "#a4e8ff"], [0, 15, "#3ca4ec"], [-15, 0, "#a4e8ff"], [15, 0, "#3ca4ec"]] },
    { r0: 12.7, r1: 14.5, cHi: "#ffffff", cMid: "#a4e8ff", cLow: "#5ec8ff", sparks: [[-11, -11, "#ffffff"], [11, -11, "#a4e8ff"], [-11, 11, "#a4e8ff"], [11, 11, "#3ca4ec"]] },
    { r0: 13.4, r1: 15.2, cHi: "#ffffff", cMid: "#c8f4ff", cLow: "#5ec8ff", sparks: [[0, -16, "#ffffff"], [0, 16, "#a4e8ff"], [-16, 0, "#ffffff"], [16, 0, "#a4e8ff"]] },
    { r0: 12.7, r1: 14.3, cHi: "#a4e8ff", cMid: "#5ec8ff", cLow: "#3ca4ec", sparks: [[-10, -12, "#a4e8ff"], [12, -10, "#a4e8ff"], [-12, 10, "#3ca4ec"], [10, 12, "#3ca4ec"]] }
  ];
  /* v1.0: procedural ring kept only as a fallback. Sprite A2 is used for drawing.
     If the math is reused: YSC=1.7, N=61, H=30, cy = round(sy). */
  var YSC = 1.7, N = 61, H = 30;
  for (var fi = 0; fi < specs.length; fi++) {
    var sp = specs[fi];
    var grid: any[] = [];
    for (var i = 0; i < N * N; i++) grid.push(null);
    function idx(dx: number, dy: number) { return (dy + H) * N + (dx + H); }
    var yLo = -Math.ceil(16 * YSC), yHi = Math.ceil(16 * YSC);
    for (var dy = yLo; dy <= yHi; dy++) {
      for (var dx = -16; dx <= 16; dx++) {
        var d = Math.sqrt(dx * dx + (dy / YSC) * (dy / YSC));
        if (d >= sp.r0 && d <= sp.r1) {
          var diag = dx + dy / YSC;
          grid[idx(dx, dy)] = diag < -7 ? sp.cHi : diag < 7 ? sp.cMid : sp.cLow;
        }
      }
    }
    for (var si = 0; si < sp.sparks.length; si++) {
      var sx = sp.sparks[si][0] as number, sy2 = Math.round((sp.sparks[si][1] as number) * YSC);
      if (sy2 < -H) sy2 = -H; if (sy2 > H) sy2 = H;
      grid[idx(sx, sy2)] = sp.sparks[si][2];
    }
    /* 1-px dark outline (#140c1c, hero sprite outline) around the outside of the bright aura */
    var out: any[] = [];
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (dy = yLo - 1; dy <= yHi + 1; dy++) {
      for (dx = -17; dx <= 17; dx++) {
        var c = grid[idx(dx, dy)];
        if (c) { out.push([dx, dy, c]); continue; }
        var d2 = Math.sqrt(dx * dx + (dy / YSC) * (dy / YSC));
        if (d2 <= sp.r0) continue;
        for (var di = 0; di < 4; di++) {
          var nx = dx + dirs[di][0], ny = dy + dirs[di][1];
          if (nx >= -H && nx <= H && ny >= -H && ny <= H && grid[idx(nx, ny)]) {
            out.push([dx, dy, "#140c1c"]);
            break;
          }
        }
      }
    }
    frames.push(out);
  }
  return frames;
}
var shieldA2Cv: any = undefined;
function shieldA2Sheet() {
  if (shieldA2Cv !== undefined) return shieldA2Cv;
  shieldA2Cv = (typeof SHIELD_A2_SRC !== "undefined" && SHIELD_A2_SRC) ? (pngToCanvas(SHIELD_A2_SRC) || null) : null;
  return shieldA2Cv;
}
function drawShieldAura(ctx: Ctx, p: any, sy: number, tick: number) {
  if (!(p.shieldT > 0)) return;
  if (p.shieldT <= SHIELD_BLINK_T) {
    var bt = p.remote ? tick : p.shieldT;
    if (((bt >> 2) % 2) === 0) return;
  }
  applyShieldContrast(ctx, function () {
    var cx = Math.round(p.x + 6), cy = Math.round(sy);
    var sheet = shieldA2Sheet();
    if (sheet) {
      var fi = Math.floor(tick / 6) % 4;
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(0.5, 0.5);
      ctx.drawImage(sheet, fi * 64, 0, 64, 106, -32, -53, 64, 106);
      ctx.restore();
      return;
    }
    if (!SHIELD_FRAMES) SHIELD_FRAMES = buildShieldFrames();
    var ph = Math.floor(tick / 6) % SHIELD_FRAMES.length;
    var pts = SHIELD_FRAMES[ph];
    ctx.globalAlpha = 1;
    for (var i = 0; i < pts.length; i++) {
      var pt = pts[i];
      rect(ctx, cx + pt[0], cy + pt[1], 1, 1, pt[2]);
    }
  });
}

/* Magnet aura: JS port of tools/magnet_aura_cloud.py cloud_aura. Built from the current
   pose alpha mask (4 frames × 6 ticks), drawn behind the hero. No ring, no coin threads. */
var MAGNET_CLOUD: any = {};
function mcMulberry(seed: number) {
  var s = (seed >>> 0) || 1;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    var t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function mcEdt(mask: Uint8Array, H: number, W: number) {
  var INF = 1e6, d = new Float64Array(H * W), i, y, x, v;
  for (i = 0; i < H * W; i++) d[i] = mask[i] ? 0 : INF;
  for (y = 0; y < H; y++) {
    for (x = 0; x < W; x++) {
      i = y * W + x; v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) v = Math.min(v, d[i - W] + 3);
      if (x > 0 && y > 0) v = Math.min(v, d[i - W - 1] + 4);
      if (x + 1 < W && y > 0) v = Math.min(v, d[i - W + 1] + 4);
      d[i] = v;
    }
  }
  for (y = H - 1; y >= 0; y--) {
    for (x = W - 1; x >= 0; x--) {
      i = y * W + x; v = d[i];
      if (x + 1 < W) v = Math.min(v, d[i + 1] + 3);
      if (y + 1 < H) v = Math.min(v, d[i + W] + 3);
      if (x + 1 < W && y + 1 < H) v = Math.min(v, d[i + W + 1] + 4);
      if (x > 0 && y + 1 < H) v = Math.min(v, d[i + W - 1] + 4);
      d[i] = v;
    }
  }
  for (i = 0; i < H * W; i++) d[i] /= 3;
  return d;
}
function mcNoise(H: number, W: number, f: number, scale: number, ox: number, oy: number) {
  var gh = (H / scale | 0) + 4, gw = (W / scale | 0) + 4;
  var rng = mcMulberry(2000 + f * 17 + ox), g = new Float64Array(gh * gw), i, y, x;
  for (i = 0; i < g.length; i++) g[i] = rng();
  var n = new Float64Array(H * W);
  for (y = 0; y < H; y++) {
    for (x = 0; x < W; x++) {
      var fx = (x + ox + f * 1.4) / scale, fy = (y + oy - f * 0.8) / scale;
      var x0 = Math.floor(fx), y0 = Math.floor(fy);
      var tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0;
      if (x0 >= gw - 1) x0 = gw - 2; if (y0 >= gh - 1) y0 = gh - 2;
      var a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1], c = g[(y0 + 1) * gw + x0], ev = g[(y0 + 1) * gw + x0 + 1];
      n[y * W + x] = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + ev * tx * ty;
    }
  }
  return n;
}
function mcHash(x: number, y: number, f: number) {
  return (((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(f, 83492791)) >>> 0) % 1000) / 1000;
}
function mcMorph(src: Uint8Array, H: number, W: number, mode: string, four: boolean) {
  var o = new Uint8Array(H * W), y, x, dy, dx, yy, xx, i;
  for (y = 0; y < H; y++) {
    for (x = 0; x < W; x++) {
      i = y * W + x;
      if (mode === "dilate") {
        if (!src[i]) continue;
        for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) {
          if (four && dy && dx) continue;
          yy = y + dy; xx = x + dx;
          if (yy >= 0 && yy < H && xx >= 0 && xx < W) o[yy * W + xx] = 1;
        }
      } else {
        var ok = 1;
        for (dy = -1; dy <= 1 && ok; dy++) for (dx = -1; dx <= 1; dx++) {
          if (four && dy && dx) continue;
          yy = y + dy; xx = x + dx;
          if (yy < 0 || yy >= H || xx < 0 || xx >= W || !src[yy * W + xx]) { ok = 0; break; }
        }
        o[i] = ok;
      }
    }
  }
  return o;
}
function mcDropFlecks(pix: Uint8ClampedArray, H: number, W: number) {
  var seen = new Uint8Array(H * W), y, x, i, q;
  for (y = 0; y < H; y++) {
    for (x = 0; x < W; x++) {
      i = y * W + x;
      if (seen[i] || pix[i * 4 + 3] === 0) continue;
      var cells = [i];
      seen[i] = 1;
      for (var p = 0; p < cells.length; p++) {
        var ci = cells[p], cx = ci % W, cy = (ci / W) | 0;
        var nbs = [cy * W + cx - 1, cy * W + cx + 1, (cy - 1) * W + cx, (cy + 1) * W + cx];
        for (var ni = 0; ni < 4; ni++) {
          var n = nbs[ni], nx = n % W, ny = (n / W) | 0;
          if (n < 0 || n >= H * W) continue;
          if (ni < 2 && ny !== cy) continue;
          if (!seen[n] && pix[n * 4 + 3] > 0) { seen[n] = 1; cells.push(n); }
        }
      }
      if (cells.length <= 2) {
        for (q = 0; q < cells.length; q++) {
          var o = cells[q] * 4;
          pix[o] = pix[o + 1] = pix[o + 2] = pix[o + 3] = 0;
        }
      }
    }
  }
}
function magnetCloudCv(id: string, pose: string, fi: number) {
  var key = id + ":" + pose + ":" + fi;
  if (MAGNET_CLOUD[key] !== undefined) return MAGNET_CLOUD[key];
  var spr = heroSprite(id);
  if (!spr) return MAGNET_CLOUD[key] = null;
  var PL = posesFor(id);
  var pn = pose || "idle";
  var idx = PL.indexOf(pn);
  if (idx < 0) idx = 0;
  var fw = (spr.naturalWidth || spr.width) / PL.length, fh = spr.naturalHeight || spr.height;
  var PAD = 16, H = fh + 2 * PAD, W = fw + 2 * PAD;
  var g = spr.getContext("2d");
  if (!g) return MAGNET_CLOUD[key] = null;
  var src = g.getImageData(idx * fw, 0, fw, fh).data;
  var mask = new Uint8Array(H * W), xs = 0, ys = 0, nmask = 0, y, x, i;
  for (y = 0; y < fh; y++) for (x = 0; x < fw; x++) {
    if (src[(y * fw + x) * 4 + 3] > 0) {
      i = (y + PAD) * W + (x + PAD);
      mask[i] = 1; xs += x + PAD; ys += y + PAD; nmask++;
    }
  }
  var core = mcMorph(mask, H, W, "dilate", false);
  core = mcMorph(core, H, W, "erode", false);
  core = mcMorph(core, H, W, "dilate", true);
  core = mcMorph(core, H, W, "dilate", true);
  var d = mcEdt(core, H, W), dh = mcEdt(mask, H, W);
  var pulse = [0.0, 1.4, 0.2, -1.1][fi & 3];
  var noise = mcNoise(H, W, fi, 6, 0, 0);
  var noise2 = mcNoise(H, W, fi + 3, 11, 4, 0);
  var cxm = nmask ? xs / nmask : W / 2, cym = nmask ? ys / nmask : H / 2;
  var lobes = [
    [-0.4, 3.2, 14], [1.2, 2.6, 11], [2.5, 3.0, 13], [3.8, 2.2, 10]
  ];
  var cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  var cg = cv.getContext("2d");
  if (!cg) return MAGNET_CLOUD[key] = null;
  var img = cg.createImageData(W, H), pix = img.data;
  var C0 = [0x8c, 0x24, 0x30], C1 = [0xc8, 0x3c, 0x3c], C2 = [0xe8, 0x60, 0x60], OK = [0x14, 0x0c, 0x1c];
  function put(ii: number, c: number[]) { pix[ii] = c[0]; pix[ii + 1] = c[1]; pix[ii + 2] = c[2]; pix[ii + 3] = 255; }
  for (y = 0; y < H; y++) {
    for (x = 0; x < W; x++) {
      i = y * W + x;
      if (mask[i]) continue;
      if (dh[i] < 1.2) continue;
      var lobe = 0, k;
      for (k = 0; k < 4; k++) {
        var ang = lobes[k][0] + fi * 0.35;
        var lx = cxm + Math.cos(ang) * 10, ly = cym + Math.sin(ang) * 14;
        var sig = lobes[k][2];
        lobe += lobes[k][1] * Math.exp(-((x - lx) * (x - lx) + (y - ly) * (y - ly)) / (2 * sig * sig));
      }
      var deff = d[i] - pulse - 3.2 * (noise[i] - 0.5) - 1.6 * (noise2[i] - 0.5) - lobe;
      var chk = ((x + y + fi) % 2) === 0;
      var r = mcHash(x, y, fi);
      var o = i * 4;
      if (deff <= 3.0) {
        put(o, C0);
        if (deff > 1.8 && !chk) put(o, C1);
      } else if (deff <= 6.0) {
        if (chk) put(o, C1);
        else if (r < 0.20) put(o, C0);
      } else if (deff <= 9.0) {
        if ((((x >> 1) + (y >> 1) + fi) % 2) === 0 && r < 0.35) put(o, C2);
      }
    }
  }
  mcDropFlecks(pix, H, W);
  for (y = 0; y < H; y++) {
    for (x = 0; x < W; x++) {
      i = y * W + x;
      if (pix[i * 4 + 3] === 0) continue;
      var edge = false;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
      else if (pix[(i - 1) * 4 + 3] === 0 || pix[(i + 1) * 4 + 3] === 0 || pix[(i - W) * 4 + 3] === 0 || pix[(i + W) * 4 + 3] === 0) edge = true;
      if (edge && dh[i] <= 3.5 && dh[i] >= 1.2 && mcHash(x, y, fi) < 0.08) put(i * 4, OK);
    }
  }
  if (nmask) {
    var xmin = W, xmax = 0, ymin = H;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) if (mask[y * W + x]) {
      if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y;
    }
    var sparks = [
      [xmin - 3, Math.round(cym - 8 - fi * 3)],
      [xmax + 2, Math.round(cym - 16 - fi * 3)],
      [Math.round(cxm + 6), Math.round(ymin - 2 - fi * 2)]
    ];
    for (var si = 0; si < 3; si++) {
      if (si === 2 && (fi % 2)) continue;
      var sx = sparks[si][0], sy0 = sparks[si][1];
      var cols = [C2, C1];
      for (var sd = 0; sd < 2; sd++) {
        var Y = sy0 + sd;
        if (sx >= 0 && sx < W && Y >= 0 && Y < H && !mask[Y * W + sx]) put((Y * W + sx) * 4, cols[sd]);
      }
    }
  }
  for (i = 0; i < H * W; i++) if (mask[i]) {
    var o2 = i * 4;
    pix[o2] = pix[o2 + 1] = pix[o2 + 2] = pix[o2 + 3] = 0;
  }
  cg.putImageData(img, 0, 0);
  MAGNET_CLOUD[key] = cv;
  return cv;
}
function drawMagnetCloud(ctx: Ctx, p: any, sy: number, pose: string, face: number, tick: number) {
  if (!(p.magnetT > 0) || !p.alive) return;
  var id = (p.look && p.look.id) || "pilot";
  var fi = Math.floor(tick / 6) % 4;
  var cv = magnetCloudCv(id, pose || "idle", fi);
  if (!cv) return;
  var spr = heroSprite(id);
  if (!spr) return;
  var PL = posesFor(id);
  var fw = (spr.naturalWidth || spr.width) / PL.length, fh = spr.naturalHeight || spr.height;
  var s = 1, PAD = 16;
  var hcx = p.x + 6, by = sy + 16 * s;
  var dh = fh * 0.5 * s;
  var dx = hcx - SPR_AX * s - PAD * 0.5 * s;
  var dy = by - dh - PAD * 0.5 * s;
  var dw = cv.width * 0.5 * s, dhh = cv.height * 0.5 * s;
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  if (face < 0) {
    ctx.translate(hcx, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(cv, dx - hcx, dy, dw, dhh);
  } else {
    ctx.drawImage(cv, dx, dy, dw, dhh);
  }
  ctx.restore();
}

