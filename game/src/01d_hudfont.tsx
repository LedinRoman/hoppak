/* The shared X11 Fixed glyphs with a pixel outline and integer S/M scales. */
var HUDCOL: any = { main: "#F6ECD0", accent: "#FFD046", secondary: "#C5B7D8", outline: "#1A1030", ink: "#0C0818" };
var HUD_S: any = { gw: 5, gh: 7, adv: 7, outline: 1, height: 9, line: 10, space: 4 };
var HUD_M: any = { gw: 10, gh: 14, adv: 14, outline: 2, height: 18, line: 20, space: 8 };
var hudGlyphCache: any = {};
function hudRole(role: string) { return role === "M" ? HUD_M : HUD_S; }
function hudKey(ch: string) {
  return String(ch).toUpperCase();
}
function hudGlyph(ch: string) {
  return FONT[hudKey(ch)] || null;
}
function hudAdv(ch: string, role: string, tight: number) {
  var m = hudRole(role);
  if (ch === " ") return m.space;
  return hudGlyph(ch) ? m.adv - tight : 0;
}
/* Width of the ink+outline bbox. y in hudText is the top of this box. */
function hudWidth(s: string, role?: string, tight = 0) {
  if (localizedTextEnabled()) return localizedWidth(String(s || ""), role === "M" ? 18 : 9);
  var m = hudRole(role || "S");
  s = String(s || "");
  var pen = m.outline, maxX = 0, i, mat, gx, gy, k = m.outline, has = false;
  for (i = 0; i < s.length; i++) {
    if (s[i] === " ") { pen += m.space; continue; }
    mat = hudGlyph(s[i]);
    if (!mat) continue;
    has = true;
    maxX = Math.max(maxX, pen + m.gw + k);
    pen += m.adv - tight;
  }
  if (!has) return 0;
  return maxX;
}
function hudChars(s: string) {
  if (localizedTextEnabled()) return String(s || "");
  s = String(s || "");
  var out = "", i, ch;
  for (i = 0; i < s.length; i++) {
    ch = s[i];
    if (ch === " " || hudGlyph(ch)) out += ch;
  }
  return out;
}
function hudLines(s: string, role: string, maxW: number, tight = 0) {
  if (localizedTextEnabled()) return localizedLines(String(s || ""), maxW, word => hudWidth(word, role, tight));
  s = hudChars(s);
  if (!s) return [""];
  if (hudWidth(s, role, tight) <= maxW) return [s];
  var parts = s.split(" "), lines: string[] = [], cur = "", i, try_;
  function flush() { if (cur) { lines.push(cur); cur = ""; } }
  function pushWord(w: string) {
    if (!w) return;
    if (hudWidth(w, role, tight) <= maxW) {
      try_ = cur ? (cur + " " + w) : w;
      if (hudWidth(try_, role, tight) <= maxW) cur = try_;
      else { flush(); cur = w; }
      return;
    }
    /* A single word is longer than the line: break by character, never shrink. */
    if (cur) flush();
    var acc = "", j, ch;
    for (j = 0; j < w.length; j++) {
      ch = w[j];
      if (hudWidth(acc + ch, role, tight) <= maxW) acc += ch;
      else { if (acc) lines.push(acc); acc = ch; }
    }
    cur = acc;
  }
  for (i = 0; i < parts.length; i++) pushWord(parts[i]);
  flush();
  return lines.length ? lines : [s];
}
function hudGlyphCanvas(ch: string, role: string, color: string, outline: string) {
  var mat = hudGlyph(ch);
  if (!mat) return null;
  var key = hudKey(ch) + ":" + (role === "M" ? "M" : "S") + ":" + color + ":" + outline;
  if (hudGlyphCache[key]) return hudGlyphCache[key];
  var m = hudRole(role), k = role === "M" ? 2 : 1, ow = m.outline;
  var cv = document.createElement("canvas");
  cv.width = m.gw + ow * 2;
  cv.height = m.gh + ow * 2;
  var g = cv.getContext("2d");
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  var ink: number[][] = [], gx, gy, ox, oy, b;
  for (gy = 0; gy < 7; gy++) for (gx = 0; gx < 5; gx++) if (mat[gy] & (1 << (4 - gx))) {
    for (oy = 0; oy < k; oy++) for (ox = 0; ox < k; ox++) ink.push([ow + gx * k + ox, ow + gy * k + oy]);
  }
  g.fillStyle = outline;
  for (b = 0; b < ink.length; b++) {
    for (oy = -ow; oy <= ow; oy++) for (ox = -ow; ox <= ow; ox++) {
      g.fillRect(ink[b][0] + ox, ink[b][1] + oy, 1, 1);
    }
  }
  g.fillStyle = color;
  for (b = 0; b < ink.length; b++) g.fillRect(ink[b][0], ink[b][1], 1, 1);
  hudGlyphCache[key] = cv;
  return cv;
}
/* x,y = top-left of the ink+outline bbox (or its centre / right edge if align is set). */
function hudText(ctx: Ctx, s: string, x: number, y: number, color: string, role?: string, align?: string, tight = 0) {
  if (localizedTextEnabled()) return drawLocalized(ctx, String(s || ""), x, y, color, role === "M" ? 18 : 9, align, undefined, HUDCOL.outline);
  role = role === "M" ? "M" : "S";
  var m = hudRole(role);
  s = hudChars(s);
  var w = hudWidth(s, role, tight);
  var xx = Math.round(align === "center" ? x - w / 2 : align === "right" ? x - w : x);
  var yy = Math.round(y);
  var outline = HUDCOL.outline, pen = xx + m.outline, i, ch, cv;
  ctx.imageSmoothingEnabled = false;
  if ((ctx as any).webkitImageSmoothingEnabled !== undefined) (ctx as any).webkitImageSmoothingEnabled = false;
  for (i = 0; i < s.length; i++) {
    ch = s[i];
    if (ch === " ") { pen += m.space; continue; }
    cv = hudGlyphCanvas(ch, role, color, outline);
    if (cv) ctx.drawImage(cv, Math.round(pen - m.outline), yy);
    pen += hudAdv(ch, role, tight);
  }
  return w;
}
