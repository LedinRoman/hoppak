/* v1.0 wave 1: draw helpers for the 64 px art (ART64 from 01b_art64.tsx).
   One atlas unit = 0.5 game px on the original character and platform sheets.
   Platform bitmaps can use denser pixels within those same atlas dimensions.
   Map backgrounds (city, jungle) are 1 px = 1 game px (= 2 art px): the studio has no 320-grid version yet.
   Pure drawing: no physics, hitbox, spawn or balance data is read or written here. */
const PLATFORM_ART_SCALE = 2;
const PLATFORM_OPAQUE_ALPHA = 128;
const PLATFORM_OLD_EDGE_WIDTH = 2;
const PLATFORM_EDGE_COLOR = [16, 13, 18] as const;
const PLATFORM_INNER_EDGE_OPACITY = 0.4;
const COIN_INNER_EDGE_OPACITY = 0.58;
const BOUNCE_MAX_SQUASH_PX = 0.75;

function platformLegacyInk(pixels: Uint8ClampedArray, i: number) {
  const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
  return Math.max(r, g, b) <= 66 && 3 * r + 6 * g + b <= 360;
}

function addSpriteOutlineInset(image: ImageData, opacity: number) {
  const { width, height, data } = image;
  const outside = (x: number, y: number) =>
    x < 0 || x >= width || y < 0 || y >= height || data[(y * width + x) * 4 + 3] < PLATFORM_OPAQUE_ALPHA;
  const touchesOutside = (x: number, y: number, gap: number) =>
    outside(x - gap, y) || outside(x + gap, y) || outside(x, y - gap) || outside(x, y + gap);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (outside(x, y) || touchesOutside(x, y, 1)) continue;
      const besideCorner = outside(x - 1, y - 1) || outside(x + 1, y - 1) ||
        outside(x - 1, y + 1) || outside(x + 1, y + 1);
      if (!besideCorner && !touchesOutside(x, y, 2)) continue;
      const i = (y * width + x) * 4;
      for (let channel = 0; channel < PLATFORM_EDGE_COLOR.length; channel++) {
        const color = data[i + channel];
        data[i + channel] = color + (PLATFORM_EDGE_COLOR[channel] - color) * opacity;
      }
    }
  }
}

function thinSpriteOutline(atlas: HTMLCanvasElement, outlined: boolean, insetOpacity: number) {
  const width = atlas.width, height = atlas.height;
  const source = atlas.getContext("2d");
  if (!source) return atlas;
  const original = source.getImageData(0, 0, width, height);
  if (outlined) {
    addSpriteOutlineInset(original, insetOpacity);
    source.putImageData(original, 0, 0);
    return atlas;
  }

  const output = document.createElement("canvas");
  output.width = width * PLATFORM_ART_SCALE;
  output.height = height * PLATFORM_ART_SCALE;
  const ctx = output.getContext("2d");
  if (!ctx) return atlas;

  const input = original.data;
  const colors = new Uint8ClampedArray(input);
  const outside = (x: number, y: number) =>
    x < 0 || x >= width || y < 0 || y >= height || input[(y * width + x) * 4 + 3] < PLATFORM_OPAQUE_ALPHA;
  const touchesOutside = (x: number, y: number, gap: number) =>
    outside(x - gap, y) || outside(x + gap, y) || outside(x, y - gap) || outside(x, y + gap);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (outside(x, y) || !platformLegacyInk(input, i)) continue;
      if (!touchesOutside(x, y, 1) && !touchesOutside(x, y, PLATFORM_OLD_EDGE_WIDTH)) continue;
      let nearest = i, best = Infinity;
      const radius = PLATFORM_OLD_EDGE_WIDTH * 2;
      for (let sy = Math.max(0, y - radius); sy <= Math.min(height - 1, y + radius); sy++) {
        for (let sx = Math.max(0, x - radius); sx <= Math.min(width - 1, x + radius); sx++) {
          const dx = sx - x, dy = sy - y, distance = dx * dx + dy * dy;
          const from = (sy * width + sx) * 4;
          if (distance >= best || outside(sx, sy) || platformLegacyInk(input, from)) continue;
          nearest = from;
          best = distance;
        }
      }
      colors[i] = input[nearest];
      colors[i + 1] = input[nearest + 1];
      colors[i + 2] = input[nearest + 2];
    }
  }

  const image = ctx.createImageData(output.width, output.height), data = image.data;
  for (let y = 0; y < output.height; y++) {
    for (let x = 0; x < output.width; x++) {
      const sx = Math.floor(x / PLATFORM_ART_SCALE), sy = Math.floor(y / PLATFORM_ART_SCALE);
      const i = (sy * width + sx) * 4, j = (y * output.width + x) * 4;
      const dx = x % PLATFORM_ART_SCALE === 0 ? -1 : 1;
      const dy = y % PLATFORM_ART_SCALE === 0 ? -1 : 1;
      const edge = input[i + 3] >= PLATFORM_OPAQUE_ALPHA && (outside(sx + dx, sy) || outside(sx, sy + dy));
      data[j] = edge ? PLATFORM_EDGE_COLOR[0] : colors[i];
      data[j + 1] = edge ? PLATFORM_EDGE_COLOR[1] : colors[i + 1];
      data[j + 2] = edge ? PLATFORM_EDGE_COLOR[2] : colors[i + 2];
      data[j + 3] = input[i + 3];
    }
  }
  addSpriteOutlineInset(image, insetOpacity);
  ctx.putImageData(image, 0, 0);
  return output;
}

var art64Cache: any = {};
function art64Cv(key: string, src: string) {
  if (art64Cache[key] === undefined) {
    const sprite = src ? pngToCanvas(src) : null;
    const platform = key.startsWith("p:") && ART64.plat[key.slice(2)];
    const runCoin = key === "runCoin";
    const outline = runCoin || (platform && !key.startsWith("p:spring") && key !== "p:bubble_pop");
    const insetOpacity = runCoin ? COIN_INNER_EDGE_OPACITY : PLATFORM_INNER_EDGE_OPACITY;
    art64Cache[key] = sprite && outline ? thinSpriteOutline(sprite, platform?.outlined === true, insetOpacity) : sprite;
  }
  return art64Cache[key];
}
function art64Plat(p: any, map: string) {
  var t = p.type;
  if (t === "grav" && p.springT > 0 && ART64.plat.grav_active) return "grav_active";
  if (t === "break" || t === "move" || t === "bounce" || t === "ice" || t === "lava" || t === "bubble" || t === "grav" || t === "cloud") return t;
  return "normal_" + (ART64.plat["normal_" + map] ? map : "city");
}
function bouncePlatformSquash(springT: number) {
  const remaining = clamp((springT || 0) / BOUNCE_SQUASH_TICKS, 0, 1);
  return BOUNCE_MAX_SQUASH_PX * remaining * remaining;
}
/** Preserve the end caps and align the landing row to the platform's top y. */
function drawPlat64(ctx: Ctx, p: any, x: number, y: number, w: number, map: string, dy: number,
                    key = art64Plat(p, map)): boolean {
  var m = ART64.plat[key];
  if (!m) return false;
  var cv = art64Cv("p:" + key, m.src);
  if (!cv) return false;
  var aw = w * 2, cap = 8, mid = m.w - cap * 2;
  const sourceScale = cv.width / m.w, sourceCap = cap * sourceScale;
  var fitted = ART64.stagedPlatforms && key !== "cloud";
  const squash = key === "bounce" ? bouncePlatformSquash(p.springT) : 0;
  const height = m.h - squash * 2;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(x, y + dy + squash - m.land * 0.5);
  ctx.scale(0.5, 0.5);
  if (key === "move" && p.vx > 0) { ctx.translate(aw, 0); ctx.scale(-1, 1); }
  ctx.drawImage(cv, 0, 0, sourceCap, cv.height, 0, 0, cap, height);
  if (fitted && aw > cap * 2) {
    // Scale the complete artwork so the arrows and cracks stay visible on narrow platforms.
    ctx.drawImage(cv, sourceCap, 0, mid * sourceScale, cv.height, cap, 0, aw - cap * 2, height);
  } else {
    for (var ax = cap; ax < aw - cap; ax += mid) {
      var cw = Math.min(mid, aw - cap - ax);
      ctx.drawImage(cv, sourceCap, 0, cw * sourceScale, cv.height, ax, 0, cw, height);
    }
  }
  ctx.drawImage(cv, cv.width - sourceCap, 0, sourceCap, cv.height, aw - cap, 0, cap, height);
  ctx.restore();
  return true;
}
function drawPlat64Pieces(ctx: Ctx, p: any, x: number, y: number, w: number, map: string,
                          gap: number, leftDrop: number, rightDrop: number): boolean {
  if (!ART64.stagedPlatforms || (p.type !== "break" && p.type !== "lava")) return false;
  var sprite = ART64.plat[p.type];
  if (!sprite || !art64Cv("p:" + p.type, sprite.src)) return false;
  var split = Math.round(w * (p.type === "lava" ? 0.53 : 0.455));
  for (var side = 0; side < 2; side++) {
    var dx = x + (side ? gap : -gap), dy = y + (side ? rightDrop : leftDrop);
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx + (side ? split : 0), dy - sprite.land * 0.5,
             side ? w - split : split, sprite.h * 0.5);
    ctx.clip();
    drawPlat64(ctx, p, dx, dy, w, map, 0);
    ctx.restore();
  }
  return true;
}
/** Spring on top of a platform: centred, its bottom row on the platform's top outline row. */
function drawSpring64(ctx: Ctx, p: any, x: number, y: number, w: number): boolean {
  var key = "spring";
  if (p.springT > 0) key = ART64.stagedPlatforms && p.springT <= 3 ? "spring_extended" : "spring_compressed";
  var m = ART64.plat[key];
  if (!m) return false;
  var cv = art64Cv("p:" + key, m.src);
  if (!cv) return false;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(x, y);
  ctx.scale(0.5, 0.5);
  ctx.drawImage(cv, Math.round(w - m.w / 2), 1 - m.h);
  ctx.restore();
  return true;
}
const COIN_ART_SIZE = 14;
function drawCurrencyCoin(ctx: Ctx, x: number, y: number, width: number, height: number): boolean {
  const cv = art64Cv("coin", ART64.coin.src);
  if (!cv) return false;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(cv, x, y, width, height);
  ctx.imageSmoothingEnabled = smooth;
  return true;
}
function drawCoin64(ctx: Ctx, x: number, y: number, tick: number) {
  const atlas = ART64.runCoin;
  const cv = art64Cv("runCoin", atlas.src);
  if (!cv) return;
  const frame = Math.floor(tick / 7) % atlas.n;
  const frameWidth = cv.width / atlas.n;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cv, frame * frameWidth, 0, frameWidth, cv.height,
    x + COIN_CENTER_OFFSET - atlas.cw / 4, y + COIN_CENTER_OFFSET - atlas.ch / 4,
    atlas.cw / 2, atlas.ch / 2);
  ctx.imageSmoothingEnabled = smooth;
}
function drawCoin64Ui(ctx: Ctx, x: number, y: number, size = COIN_ART_SIZE): boolean {
  return drawCurrencyCoin(ctx, Math.round(x), Math.round(y), size, size);
}
function coinUiSize() { return COIN_ART_SIZE; }
function bg64(map: string) { return (ART64 && ART64.bg && ART64.bg[map]) ? ART64.bg[map] : null; }
var bgStripTailCache: any = {};
function bgStripTail(cv: HTMLCanvasElement, key: string, color: string) {
  if (bgStripTailCache[key]) return bgStripTailCache[key];
  var out = document.createElement("canvas");
  out.width = cv.width; out.height = cv.height;
  var g = out.getContext("2d");
  if (!g) return cv;
  g.drawImage(cv, 0, 0);
  var pixels = new Uint32Array(g.getImageData(0, 0, out.width, out.height).data.buffer);
  var last = out.height - 1, edge = last;
  /* Some of the packed horizon art already contains an extruded last row. */
  while (edge > 0) {
    var row = (edge - 1) * out.width, x = 0;
    while (x < out.width && pixels[row + x] === pixels[last * out.width + x]) x++;
    if (x !== out.width) break;
    edge--;
  }
  var fadeDepth = 10;
  var end = last - edge >= fadeDepth ? edge + 1 : out.height;
  var start = Math.max(0, end - fadeDepth);
  var fade = g.createLinearGradient(0, start, 0, end - 0.5);
  fade.addColorStop(0, color + "00");
  fade.addColorStop(1, color);
  g.fillStyle = fade;
  g.fillRect(0, start, out.width, end - start);
  g.fillStyle = color;
  if (end < out.height) g.fillRect(0, end, out.width, out.height - end);
  bgStripTailCache[key] = out;
  return out;
}
/** A full-width background strip (160 px tile), tiled over the side padding; below it, the bottom colour. */
function drawBgStrip64(ctx: Ctx, b: any, k: string, top: number) {
  var key = "bg:" + b.__id + k;
  var cv = art64Cv(key, b[k]);
  if (!cv) return;
  top = Math.round(top);
  if (top >= viewY1()) return;
  var w = b[k + "W"], h = b[k + "H"];
  ctx.imageSmoothingEnabled = false;
  /* v1.0: the strips are 160-wide panels drawn on a 180+ wide view. Centre one on the field and mirror its
     neighbours, so the joins are continuous instead of a hard vertical seam. Art is unchanged. */
  var xc = Math.round((LW - w) / 2);
  var n0 = Math.floor((viewX0() - xc) / w);
  var bottom = top + h, y1v = viewY1(), fill = b[k + "Fill"];
  if (fill) {
    cv = bgStripTail(cv, key, fill);
    if (bottom < y1v) {
      ctx.fillStyle = fill;
      ctx.fillRect(Math.floor(viewX0()) - 1, bottom - 1, Math.ceil(viewW()) + 2, Math.ceil(y1v) - bottom + 1);
    }
  }
  for (var n = n0; xc + n * w < LW + VIEW_PAD; n++) {
    var tx = xc + n * w;
    if ((n & 1) === 0) ctx.drawImage(cv, tx, top);
    else { ctx.save(); ctx.translate(tx + w, top); ctx.scale(-1, 1); ctx.drawImage(cv, 0, 0); ctx.restore(); }
  }
}
/* First strip row (from the top) that is opaque across the whole width: anything stacked behind may end
   there and stay hidden. Measured once from the packed art. */
function stripSolidRow64(b: any, k: string) {
  var key = "__solid" + k;
  if (b[key] != null) return b[key];
  var cv: any = art64Cv("bg:" + b.__id + k, b[k]);
  var h = b[k + "H"] || 0, w = b[k + "W"] || 0, row = h;
  try {
    var d = cv.getContext("2d").getImageData(0, 0, w, h).data;
    for (var y = 0; y < h && row === h; y++) {
      var ok = true;
      for (var x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] < 250) { ok = false; break; }
      if (ok) row = y;
    }
  } catch (_e) { row = h; }
  b[key] = row;
  return row;
}
function drawBgSprite64(ctx: Ctx, b: any, k: string, src: string, x: number, y: number) {
  var cv = art64Cv("bg:" + b.__id + k, src);
  if (!cv) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cv, Math.round(x), Math.round(y));
}
if (typeof ART64 !== "undefined" && ART64.bg) { for (var _bgk in ART64.bg) if (ART64.bg[_bgk]) ART64.bg[_bgk].__id = _bgk; }
/* v1.0 final backgrounds: Design's layers (160x346, 1 px = 1 game px), placed as they look at their "shown"
   height (L[name].m). Pure drawing; positions follow the old procedural formulas (README anchors). */
function bgL(map: string, name: string) { var b = bg64(map); return b && b.L ? b.L[name] || null : null; }
function bgLCv(map: string, name: string) { var l = bgL(map, name); return l ? art64Cv("bgL:" + map + name, l.src) : null; }
/** Object layer (sun, moon, planet) at its box position moved by dy. */
function drawBgObj64(ctx: Ctx, map: string, name: string, dy: number) {
  var l = bgL(map, name), cv = bgLCv(map, name);
  if (!l || !cv) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cv, l.x, Math.round(l.y + dy));
}
/** Full-width band (aurora, sunbeams): centred on the field, neighbours mirrored over the side margins. */
function drawBgBand64(ctx: Ctx, map: string, name: string, dy: number) {
  var l = bgL(map, name), cv = bgLCv(map, name);
  if (!l || !cv) return;
  ctx.imageSmoothingEnabled = false;
  var W = 160, xc = Math.round((LW - W) / 2), y = Math.round(l.y + dy);
  for (var n = Math.floor((viewX0() - xc) / W); xc + n * W < LW + VIEW_PAD; n++) {
    var tx = xc + n * W;
    if ((n & 1) === 0) ctx.drawImage(cv, tx + l.x, y);
    else { ctx.save(); ctx.translate(tx + W, y); ctx.scale(-1, 1); ctx.drawImage(cv, l.x, 0); ctx.restore(); }
  }
}
/** Moving field (stars, clouds, snow, embers, bubbles, nebulae, asteroids): a 160x346 tile repeated every
   `cycle` rows and every 160 columns; `off` is the vertical scroll and `xo` the horizontal drift. */
function drawBgTile64(ctx: Ctx, map: string, name: string, off: number, cycle: number, xo: number) {
  var l = bgL(map, name), cv = bgLCv(map, name);
  if (!l || !cv) return;
  ctx.imageSmoothingEnabled = false;
  var W = l.w, H = l.h, y0 = Math.round(mod(off, cycle)), x0 = Math.round(mod(xo, W));
  var top = viewY0() - VIEW_TOPPAD, bot = viewY1();
  for (var y = y0 - cycle * Math.ceil((y0 + H - top) / cycle); y < bot; y += cycle) {
    if (y + H <= top) continue;
    for (var x = x0 - W * Math.ceil((x0 - viewX0()) / W); x < LW + VIEW_PAD; x += W) ctx.drawImage(cv, x, y);
  }
}
