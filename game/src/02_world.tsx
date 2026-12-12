
/* ---------------- World ---------------- */
/* Magnet coin-attract radius, game px. Was 70; 70 × 1.7 = 119.
   The visual aura (drawMagnetCloud) is a pose cloud, not derived from this value. */
var MAGNET_RADIUS = 119;
var DIFFICULTY_CAP_M = 2000;
const SLIME_VARIANT_COUNT = SLIME_SHAPES.length;
// The widest slime pose extends six pixels beyond its hitbox.
const SLIME_PLATFORM_INSET = 7;
var MOB_HOME_MIN_WIDTH = 56;
/* Leave a landing strip at each end when a mob spawns, including clearance for the slime. */
var MOB_HOME_PAD = PW + 4 + 3;
var MOB_BYPASS_CHANCE = 0.35;
var MOB_BYPASS_WIDTH = 32;
var MOB_PROJECTILE_RANGE_M = 35;
function isPerm(t: string) { return t === "normal" || t === "move" || t === "ice" || t === "bounce" || t === "grav"; }
/* Stable = does not vanish and does not slide away. Move is permanent but leaves the jump line. */
function isStableType(t: string) { return t === "normal" || t === "ice" || t === "grav" || t === "bounce"; }
/* Horizontal pixels available while rising `gap` px, from JUMP_V / GRAVITY / MAX_VX. */
function horizReachPx(gap: number) {
  var h = Math.max(0, Math.min(gap, JUMP_H - 1));
  var disc = JUMP_V * JUMP_V - 2 * GRAVITY * h;
  if (disc < 0) disc = 0;
  var t = (-JUMP_V - Math.sqrt(disc)) / GRAVITY;
  if (!(t > 0) || !isFinite(t)) t = 1;
  return MAX_VX * t;
}
function edgeGap(ax: number, aw: number, bx: number, bw: number) {
  function lin(a0: number, a1: number, b0: number, b1: number) {
    if (a1 >= b0 && b1 >= a0) return 0;
    if (a1 < b0) return b0 - a1;
    return a0 - b1;
  }
  return Math.min(
    lin(ax, ax + aw, bx, bx + bw),
    lin(ax, ax + aw, bx + LW, bx + bw + LW),
    lin(ax + LW, ax + aw + LW, bx, bx + bw)
  );
}
/* After the row is placed: every previous stable platform must reach a stable one here. No extra RNG. */
function ensureReach(w: any, row: any[], y: number) {
  /* A moving platform sweeps the whole row (wall to wall), so it is reachable from anywhere and it is
     where the next row starts from. Never add a static safety platform into its path (prod b683155 behaviour). */
  for (var mv = 0; mv < row.length; mv++) {
    if (row[mv].type === "move") { w.reachFrom = [{ x: 2, w: LW - 4 }]; return; }
  }
  var prev = w.reachFrom && w.reachFrom.length ? w.reachFrom : [{ x: 8, w: LW - 16 }];
  var gap = w.reachGap > 0 ? w.reachGap : ROW_SEP;
  var reach = horizReachPx(gap);
  var stable: any[] = [];
  for (var i = 0; i < row.length; i++) if (isStableType(row[i].type)) stable.push(row[i]);
  for (var a = 0; a < prev.length; a++) {
    var ok = false;
    for (var b = 0; b < stable.length; b++) {
      if (edgeGap(prev[a].x, prev[a].w, stable[b].x, stable[b].w) <= reach + 0.01) { ok = true; break; }
    }
    if (ok) continue;
    var pw = 36;
    var x0 = Math.round(prev[a].x + prev[a].w / 2 - pw / 2);
    /* v1.0: never overlap a platform of this row (X_SEP clear, wrap-aware). Search outward from the
       ideal spot, keep it within reach of the previous platform. No RNG, so seeds stay deterministic. */
    var x = -1;
    for (var dxs = 0; dxs <= LW && x < 0; dxs++) {
      for (var sg = 0; sg < (dxs ? 2 : 1); sg++) {
        var cx = x0 + (sg ? -dxs : dxs);
        while (cx < 2) cx += LW;
        while (cx + pw > LW - 2) cx -= LW;
        if (cx < 2) continue;
        if (edgeGap(prev[a].x, prev[a].w, cx, pw) > reach + 0.01) continue;
        var free = true;
        for (var oi = 0; oi < row.length; oi++) if (edgeGap(cx, pw, row[oi].x, row[oi].w) < X_SEP) { free = false; break; }
        if (free) { x = cx; break; }
      }
    }
    if (x < 0) {
      /* No free spot in reach: make the nearest reachable platform of this row stable instead. */
      var bestP: any = null, bestG = 1e9;
      for (var ri = 0; ri < row.length; ri++) {
        var gg = edgeGap(prev[a].x, prev[a].w, row[ri].x, row[ri].w);
        if (gg < bestG) { bestG = gg; bestP = row[ri]; }
      }
      if (bestP && bestG <= reach + 0.01) {
        bestP.type = "normal"; bestP.broken = false;
        stable.push(bestP);
        continue;
      }
      x = Math.max(2, Math.min(LW - pw - 2, x0));
    }
    var np = mkPlat(x, y, pw, "normal", row.length ? row[0].row : w.rowN);
    row.push(np);
    w.platforms.push(stampPlat(w, np));
    stable.push(np);
  }
  var next: any[] = [];
  for (var s = 0; s < stable.length; s++) next.push({ x: stable[s].x, w: stable[s].w });
  if (next.length) w.reachFrom = next;
}

function mkPlat(x: number, y: number, w: number, type: string, row: number) {
  return { x: x, y: y, w: w, type: type, vx: 0, broken: false, breakT: 0, respawnT: 0, restoreT: 0, spring: false, springT: 0, row: row, seq: 0 };
}
function stampPlat(w: any, pl: any) {
  pl.seq = w.platSeq++;
  var pending = w.netBreaks && w.netBreaks[pl.seq];
  if (pending) {
    delete w.netBreaks[pl.seq];
    if (pending === "overload" || pl.type === "break" || pl.type === "lava" || pl.type === "bubble") {
      pl.broken = true;
      pl.breakT = 0;
      pl.overloadBreak = pending === "overload";
    }
  }
  return pl;
}
function applyPlatformEvent(w: any, id: number, kind: string, source?: string) {
  var idn = id | 0;
  if (idn < 0) return;
  var pl: any = null;
  for (var i = 0; i < w.platforms.length; i++) if (w.platforms[i].seq === idn) { pl = w.platforms[i]; break; }
  if (!pl) {
    if (kind === "brk") w.netBreaks[idn] = source === "overload" ? "overload" : "brk";
    else delete w.netBreaks[idn];
    return;
  }
  if (source !== "overload" && !pl.overloadBreak && pl.type !== "break" && pl.type !== "lava" && pl.type !== "bubble") return;
  var bubble = pl.type === "bubble";
  if (kind === "brk") {
    if (pl.broken) return;
    pl.broken = true;
    pl.breakT = 14;
    pl.overloadBreak = source === "overload";
    if (!bubble) spawnParts(w, pl.x + pl.w / 2, pl.y + 2, 8, C.brk, 2, 0.2, 2);
  } else {
    pl.broken = false;
    pl.breakT = 0;
    pl.overloadBreak = false;
    pl.respawnT = 0;
    pl.restoreT = bubble ? 0 : 16;
    spawnParts(w, pl.x + pl.w / 2, pl.y, 6, bubble ? "#88f8ff" : C.brkRim, 1.4, -0.04, 1);
  }
}
function findX(r: any, pw: number, row: any[], reachable?: (x: number, width: number) => boolean) {
  for (var t = 0; t < 24; t++) {
    var x = randInt(r, 4, LW - pw - 4);
    var ok = true;
    for (var i = 0; i < row.length; i++) {
      var o = row[i];
      if (!(x + pw + X_SEP <= o.x || x >= o.x + o.w + X_SEP)) { ok = false; break; }
    }
    if (ok && (!reachable || reachable(x, pw))) return x;
  }
  return -1;
}
function mkMob(kind: string, x: number, y: number, d: number, extra: any) {
  var M = MOBS[kind];
  var m: any = { kind: kind, b: M.b, x: x, y: y, baseX: x, baseY: y, w: M.w, h: M.h, vx: 0, alive: true, squish: 0, t: 0, d: d,
    shootT: 60, minX: 2, maxX: LW - M.w - 2, hy: 0, hvy: 0, jT: 60, cool: 0, big: false, st: "wait", cT: 60, dir: 1, amp: 0, fx: 0 };
  for (var k in extra) m[k] = extra[k];
  return m;
}

function platAlive(w: any, pl: any) {
  return !!(pl && !pl.broken && w.platforms.indexOf(pl) >= 0);
}
function hangTop(pl: any) { return pl.y + 5; }
function spaceBelow(w: any, pl: any, x: number, ww: number) {
  var best = 1e9;
  var terrain = w.snakeTerrain || w.platforms;
  for (var i = 0; i < terrain.length; i++) {
    var q = terrain[i];
    if (q === pl || q.broken || q.y <= pl.y) continue;
    if (x + ww <= q.x || x >= q.x + q.w) continue;
    if (q.y - pl.y < best) best = q.y - pl.y;
  }
  return best;
}
function startFall(mo: any) { mo.falling = true; mo.hvy = 0.25; mo.home = null; }
function followHome(w: any, mo: any, sf: number, hang: boolean) {
  if (mo.falling) {
    mo.hvy += 0.16 * sf;
    if (hang) {
      mo.topY += mo.hvy * sf;
      mo.botY += mo.hvy * sf;
      placeSnakeHead(mo);
    } else mo.y += mo.hvy * sf;
    if (mo.y > w.cameraY + LH + 50) { mo.alive = false; mo.squish = 0; }
    return false;
  }
  var home = mo.home;
  if (!platAlive(w, home)) { startFall(mo); return followHome(w, mo, sf, hang); }
  if (hang) {
    var sc = SNAKE_DRAW_SCALE;
    var leftOff = (SNAKE_HEAD_ART_X - 32) * sc;
    var hw = SNAKE_HEAD_ART_W * sc;
    if (mo.hangX == null) mo.hangX = mo.x - leftOff;
    mo.hangX += w.modernWorld ? home.dx || 0 : (home.vx || 0) * sf;
    mo.hangX = clamp(mo.hangX, home.x - leftOff, home.x + home.w - leftOff - hw);
    mo.minX = home.x;
    mo.maxX = home.x + home.w - hw;
    mo.topY = hangTop(home);
    mo.botY = mo.topY + (mo.hangLen || 24);
    placeSnakeHead(mo);
  } else {
    mo.x += w.modernWorld ? home.dx || 0 : (home.vx || 0) * sf;
    var pad = mo.homePad || 0;
    mo.minX = home.x + pad;
    mo.maxX = home.x + home.w - mo.w - pad;
    if (mo.maxX < mo.minX) mo.maxX = mo.minX;
    mo.x = clamp(mo.x, mo.minX, mo.maxX);
    mo.baseY = home.y - mo.h;
    if (mo.b !== "hop") mo.y = mo.baseY;
  }
  return true;
}
function unsupportedMobs(w: any) {
  var bad: any[] = [];
  if (!w) return bad;
  for (var i = 0; i < w.monsters.length; i++) {
    var mo = w.monsters[i], M = MOBS[mo.kind];
    if (!mo.alive || mo.falling || !M) continue;
    var ok = false, j, pl;
    if (mo.b === "snake") {
      for (j = 0; j < w.platforms.length; j++) {
        pl = w.platforms[j];
        if (pl.broken) continue;
        if (mo.x + mo.w <= pl.x + 1 || mo.x >= pl.x + pl.w - 1) continue;
        if (Math.abs(hangTop(pl) - (mo.topY || mo.y)) <= 4) { ok = true; break; }
      }
      if (!ok) bad.push({ kind: mo.kind, x: mo.x, y: mo.y, why: "hang" });
    } else if (M.plat) {
      var feet = (mo.b === "hop" ? mo.baseY : mo.y) + mo.h;
      for (j = 0; j < w.platforms.length; j++) {
        pl = w.platforms[j];
        if (pl.broken) continue;
        if (mo.x + mo.w <= pl.x + 1 || mo.x >= pl.x + pl.w - 1) continue;
        if (Math.abs(pl.y - feet) <= 3) { ok = true; break; }
      }
      if (!ok) bad.push({ kind: mo.kind, x: mo.x, y: mo.y, why: "stand" });
    }
  }
  return bad;
}
/* Trash (24 wide) must leave a landable strip (PW+4) beside it, or the row must
   have another reachable solid so the can is not the only way up. Spawn height stays 400 m. */
var TRASH_SIDE = PW + 4;
function canWalkPastTrash(pl: any, M: any) { return pl.w >= (M.w + TRASH_SIDE); }
function platReachableFromPrev(w: any, pl: any) {
  if (pl.type === "move") return true;
  var prev = w.reachFrom && w.reachFrom.length ? w.reachFrom : [{ x: 8, w: LW - 16 }];
  var g = w.reachGap > 0 ? w.reachGap : ROW_SEP;
  var reach = horizReachPx(g);
  for (var i = 0; i < prev.length; i++) {
    if (edgeGap(prev[i].x, prev[i].w, pl.x, pl.w) <= reach + 0.01) return true;
  }
  return false;
}
function trashStandCands(row: any[]) {
  return row.filter(function (p: any) {
    return isPerm(p.type) && p.type !== "bounce" && !p.spring && !p.broken;
  });
}
function trashHomes(w: any, row: any[], M: any) {
  var cands = trashStandCands(row);
  var reachable: any[] = [];
  for (var i = 0; i < cands.length; i++) if (platReachableFromPrev(w, cands[i])) reachable.push(cands[i]);
  var hasAlt = reachable.length >= 2;
  var homes: any[] = [];
  for (var j = 0; j < reachable.length; j++) {
    if (hasAlt || canWalkPastTrash(reachable[j], M)) homes.push(reachable[j]);
  }
  return homes;
}
function mobHomeWidth(M: any) {
  return Math.max(MOB_HOME_MIN_WIDTH, Math.ceil(M.w) + MOB_HOME_PAD * 2);
}
/* Widen in place without moving neighbours or losing the platform's original span. */
function mobHomeX(pl: any, row: any[], width: number) {
  if (pl.w >= width) return pl.x;
  var left = 4, right = LW - 4;
  for (var other of row) {
    if (other === pl) continue;
    if (other.x < pl.x) left = Math.max(left, other.x + other.w + X_SEP);
    else right = Math.min(right, other.x - X_SEP);
  }
  return right - left >= width ? clamp(Math.round(pl.x - (width - pl.w) / 2), left, right - width) : -1;
}
function widenMobHome(pl: any, row: any[], M: any) {
  var width = mobHomeWidth(M);
  if (pl.w < width) {
    pl.x = mobHomeX(pl, row, width);
    pl.w = width;
  }
}
/* Vine-snake: only static green `normal` platforms, never move/bounce/break. Clearance below
   must cover hangLen + the drawn head so the extended pose never rests on a lower platform. */
function isSnakeHost(pl: any, M: any) {
  return pl.type === "normal" && !pl.spring && pl.w >= M.w + 4;
}
function snakeNeedBelow(M: any) { return (M.gap || 32) + SNAKE_HEAD_DRAW_H; }
function snakeSlots(w: any, pl: any, M: any) {
  var need = snakeNeedBelow(M), slots: number[] = [];
  var pad = w.balancedCourse ? MOB_HOME_PAD : 1;
  var minX = pl.x + pad, maxX = pl.x + pl.w - M.w - pad;
  if (maxX < minX) maxX = minX;
  for (var sx = minX; sx <= maxX; sx += 4) {
    if (spaceBelow(w, pl, sx, M.w) >= need) slots.push(sx);
  }
  if (spaceBelow(w, pl, maxX, M.w) >= need && slots.indexOf(maxX) < 0) slots.push(maxX);
  return slots;
}
function snakeHangs(w: any, row: any[], M: any) {
  var hangs: any[] = [];
  for (var i = 0; i < row.length; i++) {
    var pl = row[i];
    if (!isSnakeHost(pl, M) || (!w.balancedCourse && pl.broken)) continue;
    var footprint = pl;
    if (w.balancedCourse) {
      var width = Math.max(pl.w, mobHomeWidth(M)), x = mobHomeX(pl, row, width);
      if (x < 0) continue;
      footprint = { x: x, w: width, y: pl.y };
    }
    if (snakeSlots(w, footprint, M).length) hangs.push(pl);
  }
  return hangs;
}
/* Snake clearance comes from generated terrain so ticks, broken platforms, and player
   abilities cannot change what a peer generates from the same seed. */
function rememberSnakeTerrain(w: any, row: any[], y: number) {
  if (!w.snakeTerrain) return;
  var depth = snakeNeedBelow(MOBS.snake);
  w.snakeTerrain = w.snakeTerrain.filter((pl: any) => pl.y - y < depth);
  for (var pl of row) {
    w.snakeTerrain.push(pl.type === "move"
      ? { x: 2, w: LW - 4, y: y }
      : { x: pl.x, w: pl.w, y: y });
  }
}

function addMobBypass(w: any, row: any[], home: any, from: any[]) {
  if (home.type === "move" || w.rng() >= MOB_BYPASS_CHANCE) return;
  var reach = horizReachPx(w.reachGap);
  /* Both branches must be reachable from the same lower row. */
  var approaches = from.filter(pl => edgeGap(pl.x, pl.w, home.x, home.w) <= reach);
  if (!approaches.length) return;
  var canReach = (x: number, width: number) => approaches.some(pl => edgeGap(pl.x, pl.w, x, width) <= reach);
  var bypass = row.find(pl => pl.type === "break" && canReach(pl.x, pl.w));
  if (!bypass && row.length < 3) {
    var width = MOB_BYPASS_WIDTH;
    var x = findX(w.rng, width, row, canReach);
    if (x >= 0) {
      bypass = mkPlat(x, home.y, width, "break", home.row);
      row.push(bypass);
      w.platforms.push(stampPlat(w, bypass));
    }
  }
  /* The next row needs a reachable landing from the shortcut, too. */
  if (bypass) w.reachFrom.push({ x: bypass.x, w: bypass.w });
}

type WhirlpoolPlatform = { x: number; w: number; type: string };
type WhirlpoolRow = { y: number; platforms: { x: number; w: number }[] };
type WhirlpoolSpan = { left: number; right: number };
type WhirlpoolSpawn = { mob: ReturnType<typeof mkMob>; positions: number[] };
type WhirlpoolCourse = {
  whirlpoolRows: WhirlpoolRow[];
  pendingWhirlpools: WhirlpoolSpawn[];
  jumpScale: number;
  step: number;
  lastPullY: number | null;
};

function whirlpoolJumpReach(gap: number, scale: number, step: number) {
  const gravity = GRAVITY * scale;
  const launch = -JUMP_V * scale - gravity / 2;
  const discriminant = launch ** 2 - 2 * gravity * (gap + 2);
  if (discriminant < 0) return -1;
  const ticks = Math.floor((launch + Math.sqrt(discriminant)) / gravity);
  const accel = Math.min(ACCEL, TURN_ACCEL) * step / STEP;
  let reach = 0;
  for (let tick = 1; tick < ticks; tick++) {
    reach += Math.min(MAX_VX, accel * Math.min(tick, ticks - tick));
  }
  return reach;
}

function whirlpoolBypass(w: WhirlpoolCourse, centerX: number, centerY: number) {
  const radius = TUNED_WHIRL_RADIUS;
  const left = centerX + radius + PW / 2;
  const right = centerX + LW - radius - PW / 2;
  const entranceY = centerY + radius + PH;
  const exitY = centerY - radius;
  const reached: { y: number; spans: WhirlpoolSpan[] }[] = [];
  for (const row of w.whirlpoolRows) {
    if (row.y > entranceY + JUMP_H * w.jumpScale) continue;
    const landings: WhirlpoolSpan[] = [];
    for (const platform of row.platforms) {
      const start = left + mod(platform.x + PW / 2 - left, LW);
      const width = platform.w - PW;
      for (const x of [start - LW, start]) {
        const a = Math.max(left, x), b = Math.min(right, x + width);
        if (b - a >= 2) landings.push({left: a, right: b});
      }
    }
    const arrivals: WhirlpoolSpan[] = [];
    if (row.y >= entranceY) arrivals.push(...landings);
    else for (const from of reached) {
      const reach = whirlpoolJumpReach(from.y - row.y, w.jumpScale, w.step);
      if (reach < 0) continue;
      for (const prev of from.spans) for (const landing of landings) {
        const a = Math.max(landing.left, prev.left - reach);
        const b = Math.min(landing.right, prev.right + reach);
        if (b - a >= 2) arrivals.push({left: a, right: b});
      }
    }
    if (row.y <= exitY) return arrivals.length > 0;
    if (arrivals.length) reached.push({y: row.y, spans: arrivals});
  }
  return false;
}

function placeWhirlpools(w: WhirlpoolCourse, row: WhirlpoolPlatform[], y: number) {
  const maxJump = JUMP_H * w.jumpScale;
  const history = 2 * TUNED_WHIRL_RADIUS + PH + maxJump + GAP_CAP;
  w.whirlpoolRows = w.whirlpoolRows.filter(previous => previous.y - y <= history);
  // A moving platform can be caught on the safe side as it sweeps the row.
  const platforms = row.some(p => p.type === "move") ? [{x: 2, w: LW - 4}]
    : row.filter(p => isStableType(p.type)).map(({x, w}) => ({x, w}));
  w.whirlpoolRows.push({y, platforms});
  while (w.pendingWhirlpools.length) {
    const {mob, positions} = w.pendingWhirlpools[0];
    const centerY = mob.y + mob.h / 2;
    // Use the immutable generated rows on both sides of the current, including the future landing.
    if (y > centerY - TUNED_WHIRL_RADIUS) break;
    w.pendingWhirlpools.shift();
    if (w.lastPullY != null && w.lastPullY - centerY < PULL_MIN_GAP) continue;
    const x = positions.find(candidate => whirlpoolBypass(w, candidate + mob.w / 2, centerY));
    if (x == null) continue;
    mob.x = mob.baseX = x;
    mob.oceanCurrent = true;
    w.lastPullY = centerY;
    addWorldMob(w, mob);
  }
}

function spawnMob(w: any, row: any[], y: number, gap: number, m: number, d: number, isMove: boolean) {
  var r = w.rng;
  var solidCount = row.filter(function (p: any) { return isPerm(p.type); }).length;
  var roster = w.map === "city" ? CITY_MOB_SCHEDULE : w.map === "jungle" ? JUNGLE_MOB_SCHEDULE : mapInfo(w.map).mobs;
  var elig: any[] = [], totalW = 0;
  for (var ri = 0; ri < roster.length; ri++) {
    var k = roster[ri][0], from = roster[ri][1], M = MOBS[k];
    if (m < from) continue;
    if (M.b === "wind" && w.lastWindY != null &&
      w.lastWindY - Math.round(y - gap / 2 - M.h / 2) < WIND_MIN_GAP) continue;
    var homes: any[] | undefined = undefined;
    if (M.b === "snake") {
      homes = snakeHangs(w, row, M);
    } else {
      if (gap < M.gap) continue;
      if (M.plat) {
        if (!w.balancedCourse && k === "trash") {
          homes = trashHomes(w, row, M);
        } else {
          if (!w.balancedCourse && !isMove && solidCount < 2) continue;
          var width = mobHomeWidth(M);
          homes = row.filter(function (p: any) {
            return isPerm(p.type) && p.type !== "bounce" && !p.spring &&
              (w.balancedCourse ? mobHomeX(p, row, width) >= 0 : p.w >= 26 && !p.broken);
          });
        }
      }
    }
    if (homes && !homes.length) continue;
    var lastR = w.lastMobRow[k] != null ? w.lastMobRow[k] : w.rowN - 35;
    var age = Math.max(1, w.rowN - lastR);
    var wt = 1 + Math.min(5, age / 14);
    if (m < from + 450) wt *= 1.65;
    if (M.plat) wt *= 2.2; /* platform mobs get fewer chances (need a wide solid platform), so weight them up */
    elig.push({ kind: k, wt: wt, homes: homes });
    totalW += wt;
  }
  if (!elig.length) return null;
  var pick = r() * totalW, chosen = elig[0];
  for (var ei = 0; ei < elig.length; ei++) {
    pick -= elig[ei].wt;
    if (pick <= 0) { chosen = elig[ei]; break; }
  }
  var kind = chosen.kind;
  var M2 = MOBS[kind];
  w.lastMobRow[kind] = w.rowN;
  var home = chosen.homes && chosen.homes[Math.floor(r() * chosen.homes.length)];
  if (home && w.balancedCourse) widenMobHome(home, row, M2);
  if (M2.b === "snake") {
    var slots = snakeSlots(w, home, M2);
    if (!slots.length) return null;
    var sx = slots[Math.floor(r() * slots.length)];
    var room = spaceBelow(w, home, sx, M2.w);
    var hangLen = Math.min(M2.gap || 32, Math.max(16, room - M2.h - 6));
    if (room < hangLen + SNAKE_HEAD_DRAW_H) return null;
    var ty = hangTop(home);
    var hangX = sx - (SNAKE_HEAD_ART_X - 32) * SNAKE_DRAW_SCALE;
    var mo = mkMob(kind, sx, ty + SNAKE_HEAD_ART_Y * SNAKE_DRAW_SCALE, d, {
      home: home, hangLen: hangLen, topY: ty, botY: ty + hangLen, hangX: hangX,
      minX: home.x, maxX: home.x + home.w - M2.w
    });
    placeSnakeHead(mo);
    addWorldMob(w, mo);
    return mo;
  }
  if (M2.plat) {
    var pad = w.balancedCourse ? MOB_HOME_PAD : 0;
    var minX = home.x + pad, maxX = home.x + home.w - M2.w - pad;
    var homePad = pad;
    if (w.modernWorld && (M2.b === "walk" || M2.b === "hop" || M2.b === "roll")) {
      homePad = kind === "blob" ? w.slimePlatformInset : 0;
    }
    var px: number, vx = 0;
    if (kind === "trash") {
      px = canWalkPastTrash(home, M2)
        ? clamp(r() < 0.5 ? minX + 1 : maxX - 1, minX, maxX)
        : minX + randInt(r, 1, Math.max(1, maxX - minX - 1));
    } else {
      px = minX + randInt(r, 1, Math.max(1, maxX - minX - 1));
      var wsp = (M2.sp || 0) * (0.85 + d * 0.6);
      if (w.modernWorld && kind === "penguin") wsp *= 0.65;
      vx = r() < 0.5 ? -wsp : wsp;
    }
    var standing = mkMob(kind, px, home.y - M2.h, d, {
      home: home, homePad: homePad, minX: home.x + homePad, maxX: home.x + home.w - M2.w - homePad, vx: vx,
      jT: randInt(r, 30, 100), shootT: randInt(r, 50, 150), dir: kind === "trash" || r() >= 0.5 ? 1 : -1, t: randInt(r, 0, 100)
    });
    if (kind === "blob" || kind === "trash") {
      const appearanceRng = mulberry32(w.seed ^ Math.imul(home.row, 0x9e3779b9));
      if (kind === "blob") {
        standing.slimeVariant = randInt(appearanceRng, 0, SLIME_VARIANT_COUNT - 1);
        standing.slimeContour = w.modernCityMobs;
      } else standing.trashVariant = randInt(appearanceRng, 0, 1);
    }
    addWorldMob(w, standing);
    return standing;
  }
  var my = Math.round(y - gap / 2 - M2.h / 2);
  var mx = randInt(r, 6, LW - M2.w - 6);
  var ex: any = { shootT: randInt(r, 40, 140), t: randInt(r, 0, 200), dir: r() < 0.5 ? -1 : 1 };
  var bestD = -1;
  const whirlPositions: number[] | null = w.modernOcean && kind === "whirl" ? [] : null;
  if (M2.b === "pull") {
    var best = mx;
    for (var t = 0; t < 8; t++) {
      var cx = randInt(r, 10, LW - M2.w - 10);
      if (whirlPositions) whirlPositions.push(cx);
      var dmin = 1e9;
      for (var i = 0; i < row.length; i++) {
        if (!isPerm(row[i].type)) continue;
        var dd = Math.abs(cx + (w.pullFields ? M2.w / 2 : 7) - (row[i].x + row[i].w / 2));
        dd = Math.min(dd, LW - dd);
        if (dd < dmin) dmin = dd;
      }
      if (dmin > bestD) { bestD = dmin; best = cx; }
    }
    if (w.pullFields && bestD < pullRadius(kind, false) + PW / 2) return false;
    mx = best;
  }
  var sp = lerp(0.4, 0.95, d) * (0.8 + r() * 0.4);
  if (M2.b === "fly" || M2.b === "shoot") ex.vx = r() < 0.5 ? -sp : sp;
  if (M2.b === "swoop") {
    ex.vx = ex.dir * sp;
    if (w.modernVolcano) {
      ex.minX = ASHRAY_PATROL_MARGIN - M2.w / 2;
      ex.maxX = LW - ASHRAY_PATROL_MARGIN - M2.w / 2;
      mx = clamp(mx, ex.minX, ex.maxX);
    }
  }
  if (M2.b === "heat") ex.legacyHeatWave = !w.modernVolcano;
  if (M2.b === "fly" && M2.dive) ex.amp = clamp(Math.floor((gap - M2.h) / 2) - 6, 0, 7);
  if (M2.b === "wind") {
    mx = randInt(r, 0, LW - M2.w);
    w.lastWindY = my;
  }
  if (M2.b === "comet") { ex.cT = randInt(r, 20, 90); }
  var flying = mkMob(kind, mx, my, d, ex);
  if (kind === "bat" && w.modernCityMobs) flying.batContour = true;
  if (kind === "bat" && w.modernJungleMobs) return flying;
  if (kind === "hole" && w.map === "city") return flying;
  if (kind === "ufo" && w.modernCityMobs) return flying;
  if (whirlPositions) {
    w.pendingWhirlpools.push({mob: flying, positions: [mx, ...whirlPositions.filter(x => x !== mx)]});
    return flying;
  }
  if (M2.b === "pull" && w.tunedPullFields) {
    const centerY = flying.baseY + flying.h / 2;
    // Keep the seeded row reservation even when the hazard itself is skipped.
    if (bestD < pullRadius(kind, true) + PW / 2 ||
      (w.lastPullY != null && w.lastPullY - centerY < PULL_MIN_GAP)) return flying;
    w.lastPullY = centerY;
  }
  addWorldMob(w, flying);
  return flying;
}
function addPickup(w: any, kind: "coin" | "item", pickup: any) {
  if (kind === "coin") pickup.seq = w.coinSeq++;
  else pickup.seq = w.itemSeq++;
  if (w.netObjects) {
    pickup.spawnX = pickup.x;
    pickup.spawnY = pickup.y;
    pickup.taken = w.netObjects.has(kind + ":" + pickup.seq);
  }
  if (w.netPicks?.[kind].delete(pickup.seq)) return;
  (kind === "coin" ? w.coins : w.items).push(pickup);
}
function applyPickupEvent(w: any, kind: "coin" | "item", index: number, seq?: number) {
  var list = kind === "coin" ? w.coins : w.items;
  if (seq != null && seq >= (kind === "coin" ? w.coinSeq : w.itemSeq)) {
    var pending = w.netPicks || (w.netPicks = { coin: new Set(), item: new Set() });
    if (pending[kind].size < 128) pending[kind].add(seq);
    return;
  }
  var pickup = seq == null ? list[index] : list.find(function (p: any) { return p.seq === seq; });
  if (!pickup || pickup.taken) return;
  pickup.taken = true;
  if (kind === "item") pickup.popT = 8;
  else pickup.magnetTarget = null;
  spawnParts(w, pickup.x + 3, pickup.y + 3, 6, kind === "coin" ? "#ffe07a" : "#ffd046", 1.8, 0, 1);
}
function placeSingleCoin(w: any, row: any[], y: number, rng: () => number) {
  var platforms = row.filter(function (p: any) { return isPerm(p.type); });
  if (!platforms.length) return;
  var pl = platforms[Math.floor(rng() * platforms.length)];
  addPickup(w, "coin", { x: Math.round(pl.x + pl.w / 2 - 3), y: y - 13, taken: false });
}
function placeCoinCluster(w: any, y: number, gap: number, rng: () => number) {
  const x = randInt(rng, 6, LW - 30);
  const centerY = Math.round(y - gap / 2 - 3);
  for (let i = 0; i < 3; i++) addPickup(w, "coin", { x: x + i * 9, y: centerY, taken: false });
}
function genRow(w: any) {
  var r = w.rng, y = w.nextY, m = -y / PX_PER_M;
  const rampM = w.difficultyRampM;
  var d = difficulty(w.balancedCourse ? Math.min(m, DIFFICULTY_CAP_M) : m, rampM);
  var from = w.reachFrom;
  var spec = mapInfo(w.map).special;
  var row: any[] = [];
  var rowId = w.rowN++;
  /* v0.59: +7% difficulty ramp past 100 m; first 100 m stay identical to v0.58. */
  var h059 = clamp((m - 100) / 200, 0, 1);
  /* Moving plats: v0.54 started at 40 m. Soften the first stretch; past 100 m ramp up move share and speed. */
  var moveP = m > 70 ? lerp(0.14, 0.45, d) + 0.06 * h059 : 0;
  var isMove = w.lastKind !== "move" && r() < moveP;
  if (isMove) {
    var mw = Math.round(lerp(40, 26, clamp(d + 0.08 * h059, 0, 1)));
    var sp = lerp(0.35, 1.15, d) * (0.85 + r() * 0.3) * (1 + 0.10 * h059);
    var mp = mkPlat(randInt(r, 4, LW - mw - 4), y, mw, "move", rowId);
    mp.vx = r() < 0.5 ? -sp : sp;
    row.push(mp);
  } else {
    var n: number;
    if (m < 160) n = r() < 0.22 ? 3 : 2;
    else if (m < 300) {
      var u1 = (m - 160) / 140;
      n = r() < lerp(0.20, 0.07, u1) ? 3 : (r() < lerp(0.12, 0.46, u1) ? 1 : 2);
    }
    else if (m < rampM) n = r() < 0.07 ? 3 : (r() < 0.50 ? 1 : 2);
    else {
      n = r() < lerp(0.56, 0.11, (d - 0.28) / 0.72) ? 2 : 1;
      if (n === 2 && m < rampM + 300 && r() < 0.05) n = 3;
    }
    if (spec === "ice" && m < 260 && n === 1) n = 2;
    var dW = clamp(d + 0.08 * h059, 0, 1);
    var wmin = Math.round(lerp(42, 24, dW)), wmax = Math.round(lerp(54, 32, dW));
    var breakP054 = m > 80 ? lerp(0.10, 0.58, d) : 0;
    var breakP = m < 160 ? 0 : m < 290 ? breakP054 * ((m - 160) / 130) : Math.min(0.64, breakP054 + 0.05);
    for (var i = 0; i < n; i++) {
      var pw = randInt(r, wmin, wmax);
      var x = findX(r, pw, row);
      if (x < 0) break;
      row.push(mkPlat(x, y, pw, r() < breakP ? "break" : "normal", rowId));
    }
    var solid = 0;
    for (var k = 0; k < row.length; k++) if (isPerm(row[k].type)) solid++;
    if (!solid) row[0].type = "normal";
    if (row.length === 1 && m > 1200 && r() < breakP * 0.8) {
      var dw = randInt(r, wmin, wmax), dx0 = findX(r, dw, row);
      if (dx0 >= 0) row.push(mkPlat(dx0, y, dw, "break", rowId));
    }
    /* map-specific platforms */
    if (spec === "ice" || spec === "bounce" || spec === "grav") {
      if (m > 25) {
        for (k = 0; k < row.length; k++) {
          if (row[k].type === "normal" && r() < 0.3) row[k].type = spec;
        }
      }
    } else if (spec === "lava" || spec === "bubble") {
      if (m > 30) {
        var added = false;
        for (k = 0; k < row.length; k++) {
          if (row[k].type === "break" && r() < 0.55) { row[k].type = spec; added = true; }
        }
        if (!added && row.length >= 2 && r() < 0.36) {
          var perms = row.filter(function (p: any) { return isPerm(p.type); });
          if (perms.length >= 2) perms[Math.floor(r() * perms.length)].type = spec;
        } else if (!added && row.length === 1 && r() < 0.28) {
          var sw = randInt(r, wmin, wmax), sx0 = findX(r, sw, row);
          if (sx0 >= 0) row.push(mkPlat(sx0, y, sw, spec, rowId));
        }
      }
    }
  }
  if ((!isMove || w.standardPlatformSprings) && r() < lerp(0.09, 0.045, d)) {
    const allowed = w.standardPlatformSprings ? ["normal", "break", "move"] : ["normal", "ice", "grav"];
    const candidates = row.filter(p => allowed.includes(p.type));
    if (candidates.length) candidates[Math.floor(r() * candidates.length)].spring = true;
  }
  w.lastKind = isMove ? "move" : "static";
  for (var j = 0; j < row.length; j++) w.platforms.push(stampPlat(w, row[j]));

  /* Soften the opening and leave late jumps some margin below the jump apex. */
  var gT = clamp((m + 90 * h059) / 700, 0, w.balancedCourse ? 0.68 : 1);
  var minG054 = Math.max(ROW_SEP, Math.floor(JUMP_H * lerp(0.42, 0.78, gT)));
  var maxG054 = Math.min(GAP_CAP, Math.floor(JUMP_H * lerp(0.58, 0.94, gT)));
  var minG: number, maxG: number;
  if (m < 300) {
    var u = clamp(m / 300, 0, 1);
    minG = Math.round(lerp(Math.max(ROW_SEP, Math.floor(JUMP_H * 0.34)), minG054, u));
    maxG = Math.round(lerp(Math.min(GAP_CAP, Math.floor(JUMP_H * 0.50)), maxG054, u));
  } else {
    minG = minG054; maxG = maxG054;
  }
  minG = Math.min(GAP_CAP, minG + Math.round(2 * h059));
  maxG = Math.min(GAP_CAP, maxG + Math.round(2 * h059));
  if (minG > maxG) minG = maxG;
  var gap = randInt(r, minG, maxG);

  var pMon = m < 120 ? 0 : m < 400 ? 0.085 : lerp(0.13, 0.26, d);
  /* City lost the mid-air jellyfish; trash (platform-only from 400 m) and bat from 800 m
     would otherwise spawn fewer mobs than before. Boost attempts after 400 m so city
     density stays at or above the previous table. */
  if (mapInfo(w.map).id === "city" && m >= 400) pMon *= 1.18;
  var mob = r() < pMon ? spawnMob(w, row, y, gap, m, d, isMove) : false;
  var bonus = false;
  if (!mob && m >= w.nextBonusM && gap >= 26) {
    const bonusY = Math.round(y - gap / 2 - 5);
    const options = -bonusY >= 700 * PX_PER_M ? BONUSES : BONUSES.filter(item => item.id !== "bigcoin");
    var tw = 0, bi: number;
    for (bi = 0; bi < options.length; bi++) tw += options[bi].wt;
    var bp = r() * tw, bk = options[0].id;
    for (bi = 0; bi < options.length; bi++) { bp -= options[bi].wt; if (bp <= 0) { bk = options[bi].id; break; } }
    addPickup(w, "item", { kind: bk, x: randInt(r, 10, LW - 20), y: bonusY, taken: false });
    w.nextBonusM = m + randInt(r, 200, 300);
    bonus = true;
  }
  if (!bonus && !mob) {
    const lateCoins = m >= 1000;
    const single = isMove ? 0 : lateCoins ? 0.48 : 0.20;
    const cluster = lateCoins && gap >= 30 ? 0.22 : 0;
    const fallback = isMove ? 0 : lateCoins ? 0.17 : 0.075;
    if (single && r() < single) {
      placeSingleCoin(w, row, y, r);
    } else if (cluster && r() < cluster) {
      placeCoinCluster(w, y, gap, r);
    } else if (fallback && w.coinRng() < fallback) {
      placeSingleCoin(w, row, y, w.coinRng);
    } else if (w.coinBoostRng) {
      // Roll only on empty rows to add 15% to the combined odds without advancing the course RNG.
      const empty = (1 - single) * (1 - cluster) * (1 - fallback);
      const bonusRoll = w.coinBoostRng() * empty;
      if (bonusRoll < 0.15 * (1 - single) * cluster) placeCoinCluster(w, y, gap, w.coinBoostRng);
      else if (bonusRoll < 0.15 * (1 - empty)) placeSingleCoin(w, row, y, w.coinBoostRng);
    }
  }
  /* Safety platforms are added after coins so they do not change the coin rows. */
  ensureReach(w, row, y);
  if (w.balancedCourse && mob && mob.home) addMobBypass(w, row, mob.home, from);
  rememberSnakeTerrain(w, row, y);
  if (w.modernOcean) placeWhirlpools(w, row, y);
  w.reachGap = gap;
  w.nextY -= gap;
}
function generateUntil(w: any, upToY: number) {
  var g = 0;
  while (w.nextY > upToY && g++ < 4000) genRow(w);
}
function botKinds(human: number) {
  var out: number[] = [];
  for (var k = 0; k < CHARS.length && out.length < 3; k++) if (k !== human) out.push(k);
  return out;
}
function newPlayer(i: number, kind: number, look: any, x: number, isBot: boolean, legacyBalance = false, step = STEP, stars = 0) {
  const hero = CHARS[kind];
  const perks = heroPerks(hero.id, stars);
  const baseCharge = legacyBalance && (kind === 1 || kind === 5) ? 10 / STEP
    : legacyBalance && kind === 4 ? 8 / STEP : hero.need;
  const abNeed = hero.charge === "time" ? Math.round((baseCharge * STEP - (perks.cooldownReduction || 0)) / step) : baseCharge;
  const abMaxCharges = perks.charges || hero.charges || 1;
  return {
    id: i, kind: kind, name: CHARS[kind].name, look: look,
    x: x, y: -PH, vx: 0, vy: 0, prevY: -PH, alive: true, maxH: 0, isBot: isBot,
    face: 1, squash: 0, landTick: -Infinity, landY: 0, iceT: 0, gravT: 0, camY: -LH + 70, place: 0, why: "",
    bubbleLiftT: 0, bubbleJumpV: JUMP_V, bubblePopTick: -BUBBLE.popTicks, bubblePopX: 0, bubblePopY: 0,
    bias: [0, -14, 14, 6][i], react: [1, 3, 4, 5][i], tgt: null, botDir: 0,
    legacyBalance, perks, abNeed, abMaxCharges, abCharge: abNeed * abMaxCharges, abFx: 0, hookT: 0, hookN: 0, hookFx: 0, hx0: 0, hy0: 0, htx: 0, hty: 0, hookPl: null, hookMob: null,
    teleT: 0, teleN: 0, knightGuardT: 0, abilityRise: null,
    robotOverloadT: 0, robotMorphAt: -Infinity, robotPoweredJump: false, robotJumps: 0,
    robotPassiveJump: false, robotChargeT: 0, robotBoostT: 0, robotBoostX: 0, robotBoostY: 0,
    shadowReviveAt: -Infinity,
    domeT: 0, domeSave: false, kills: 0, shieldT: 0, magnetT: 0, rocketT: 0, invT: 0, freezeT: 0, grabT: 0, grabMob: null, dashT: 0, poundT: 0, wallT: 0, wall: 0, teleFx: 0, ramFx: 0, stallT: 0, stallH: 0
  };
}

/* Optional render state after the position snapshot. Timers use the room's simulation ticks. */
const PEER_RISE_T = 13, PEER_LAND_AGE = 14, PEER_LAND_Y = 15, PEER_GUARD_T = 16, PEER_SHADOW_T = 17;
const PEER_ROBOT_BOOST_T = 18;
const PEER_ROBOT_BOOST_X = 19, PEER_ROBOT_BOOST_Y = 20;
const PEER_ROBOT_CHARGE_T = 21;
const PEER_LAND_WINDOW = 10;

function peerPosePacket(p: any, tick: number) {
  const landAge = tick - p.landTick;
  const landing = landAge >= 0 && landAge < PEER_LAND_WINDOW;
  const hook = p.hookN > 0;
  const pose = [
    p.abFx, p.squash, p.iceT, p.dashT,
    hook ? p.hookT : 0, hook ? p.hookN : 0, p.hookFx,
    p.teleN ? p.teleT : 0, p.teleN, p.teleFx, p.ramFx,
    hook ? Math.round(wrapDx(p.htx - p.x)) : 0,
    hook ? Math.round(p.hty - p.y + (p.hookMob ? p.hookMob.h / 2 : 0)) : 0,
    p.abilityRise ? p.abilityRise.duration - p.abilityRise.tick : 0,
    landing ? landAge + 1 : 0, landing ? Math.round(p.landY) : 0, p.knightGuardT,
    Math.max(0, SECOND_LIFE_ANIM - (tick - (p.shadowReviveAt ?? -Infinity))),
    p.robotBoostT,
  ];
  const boost = p.robotBoostT > 0;
  if (boost || p.robotChargeT > 0) {
    pose.push(boost ? Math.round(p.robotBoostX) : 0, boost ? Math.round(p.robotBoostY) : 0);
    if (p.robotChargeT > 0) pose.push(p.robotChargeT);
    return pose;
  }
  while (pose.length && !pose[pose.length - 1]) pose.pop();
  return pose.length ? pose : undefined;
}

/* DB run mode from who is actually in the world at start, not from the lobby type.
   One human and no bots (even if they pressed start in a coop room) is solo. */
function classifyRunMode(players: any[]): string {
  var humans = 0, bots = 0, i, p;
  if (!players) return "solo";
  for (i = 0; i < players.length; i++) {
    p = players[i];
    if (p && (p.isBot || p.bot)) bots++;
    else humans++;
  }
  if (humans >= 2 && bots > 0) return "coop_mixed";
  if (humans === 1 && bots > 0) return "coop_bots";
  if (humans >= 2) return "coop";
  return "solo";
}
function stampRunMode(w: any) {
  if (!w) return;
  w.runMode = classifyRunMode(w.players);
}
function createWorld(seed: number, mode: string, humanKind: number, humanLook: any, mapId?: string, generation = WORLD_GEN, online = false, stars = 0) {
  const stageMotion = [STAGE_MOTION_GEN, OCEAN_ONLY_STAGE_GEN, PRE_OCEAN_STAGE_GEN,
    PRE_ROBOT_BOOST_STAGE_GEN, PRE_VOLCANO_STAGE_GEN, PRE_STARS_STAGE_GEN,
    STAGE_STANDARD_SPRINGS_GEN, STAGE_MAP_DIFFICULTY_GEN, STAGE_SHARED_DIFFICULTY_GEN].includes(generation);
  const latestGeneration = generation === WORLD_GEN || generation === STAGE_MOTION_GEN;
  const currentOcean = latestGeneration || generation === OCEAN_ONLY_WORLD_GEN || generation === OCEAN_ONLY_STAGE_GEN;
  const sixthRobotBounce = latestGeneration || generation === PRE_OCEAN_WORLD_GEN || generation === PRE_OCEAN_STAGE_GEN;
  const modernVolcano = currentOcean || sixthRobotBounce ||
    generation === PRE_ROBOT_BOOST_WORLD_GEN || generation === PRE_ROBOT_BOOST_STAGE_GEN;
  const legacyHeroAbilities = !modernVolcano && generation !== PRE_VOLCANO_WORLD_GEN && generation !== PRE_VOLCANO_STAGE_GEN;
  const currentGeneration = !legacyHeroAbilities || generation === PRE_STARS_WORLD_GEN || generation === PRE_STARS_STAGE_GEN;
  const standardPlatformSprings = currentGeneration || generation === STANDARD_SPRINGS_GEN || generation === STAGE_STANDARD_SPRINGS_GEN;
  const mapDifficulty = standardPlatformSprings || generation === MAP_DIFFICULTY_GEN || generation === STAGE_MAP_DIFFICULTY_GEN;
  const step = stageMotion ? STEP / STAGE_RUN_TEMPO : STEP;
  const legacyBalance = !mapDifficulty && !stageMotion && generation !== SHARED_DIFFICULTY_GEN;
  const tunedPullFields = !legacyBalance || generation === TUNED_PULL_WORLD_GEN;
  const boostedCoins = tunedPullFields || generation === COIN_BOOST_WORLD_GEN;
  const pullFields = boostedCoins || generation === PULL_FIELD_WORLD_GEN;
  const modernWorld = pullFields || generation === RESPAWN_WORLD_GEN;
  const map = mapInfo(mapId || "city");
  var w: any = {
    seed: seed >>> 0, rng: mulberry32(seed >>> 0), coinRng: mulberry32(seed ^ 0x8428ac37), mode: mode, map: map.id,
    difficultyRampM: mapDifficulty ? map.difficultyRampM : 600, standardPlatformSprings,
    slimePlatformInset: currentGeneration ? SLIME_PLATFORM_INSET : 0,
    modernCityMobs: currentGeneration && map.id === "city",
    modernJungleMobs: currentGeneration && map.id === "jungle",
    modernVolcano, sixthRobotBounce, modernOcean: currentOcean && map.id === "aqua",
    coinBoostRng: boostedCoins ? mulberry32(seed ^ 0x2bacb8d5) : null,
    platforms: [], monsters: [], bullets: [], coins: [], items: [], particles: [], abilityShots: [],
    nextY: -24, rowN: 1, platSeq: 0, coinSeq: 0, itemSeq: 0, netBreaks: {}, lastKind: "", lastMobRow: {}, lastWindY: null, lastPullY: null, cameraY: -LH + 70, tick: 0, shake: 0,
    reachFrom: [{ x: 8, w: LW - 16 }], reachGap: 24,
    legacyBalance, legacyHeroAbilities, modernWorld, balancedCourse: modernWorld || generation === BALANCED_WORLD_GEN, pullFields, tunedPullFields,
    step, jumpScale: stageMotion ? STAGE_JUMP_HEIGHT : 1,
    netObjects: online && modernWorld ? new Map<string, NetWorldObject>() : null,
    phase: "play", players: [], finishWait: 0, activeTicks: 0, runCoins: 0, bonusCoins: 0, paid: false, freezeMobT: 0, toast: "", toastT: 0, nextBonusM: 0, fallWarn: 0, liftWarn: 0, warnSfxT: 0
  };
  w.nextBonusM = randInt(w.rng, 160, 240);
  /* Opening row: a few normal-width platforms (early-game size), not one nearly full-width floor.
     Fixed positions (no extra RNG), ~10 px gaps so they do not read as one bar.
     Cover every solo / squad / net spawn X (22, 48, 74, 124) and mid-field solo at LW=180 (x=84). */
  var startSpecs = [
    { x: 16, w: 48 }, /* 16-64 covers 22-34 and 48-60 */
    { x: 74, w: 40 }, /* 74-114 covers 74-86 and solo 84 */
    { x: 124, w: 44 } /* 124-168 covers 124-136 */
  ];
  var startRow: any[] = [];
  for (var si = 0; si < startSpecs.length; si++) {
    var sx = startSpecs[si].x;
    var startW = startSpecs[si].w;
    if (sx < 2) sx = 2;
    if (sx + startW > LW - 2) startW = (LW - 2) - sx;
    if (startW < 24) {
      startW = Math.min(44, LW - 4);
      sx = Math.max(2, LW - 2 - startW);
    }
    var sp = stampPlat(w, mkPlat(sx, 0, startW, "normal", 0));
    w.platforms.push(sp);
    startRow.push(sp);
  }
  w.reachFrom = startRow.map(function (pl: any) { return { x: pl.x, w: pl.w }; });
  if (w.modernOcean) {
    w.whirlpoolRows = [];
    w.pendingWhirlpools = [];
    placeWhirlpools(w, startRow, 0);
  }
  if (w.balancedCourse && w.map === "jungle") {
    w.snakeTerrain = [];
    rememberSnakeTerrain(w, startRow, 0);
  }
  var xs = mode === "squad" ? [74, 22, 124, 48] : [Math.round(LW / 2) - 6];
  w.players.push(newPlayer(0, humanKind, humanLook, xs[0], false, legacyBalance, step, legacyHeroAbilities ? 0 : stars));
  if (mode === "squad") {
    var bk = botKinds(humanKind);
    for (var i = 1; i < 4; i++) {
      var bp = newPlayer(i, bk[i - 1], makeLook(bk[i - 1], "base", "none"), xs[i], true, legacyBalance, step);
      bp.name = t('lobby.bot_number', { n: i }); /* label only: «БОТ 1..3» in game, results and spectator */
      w.players.push(bp);
    }
  }
  generateUntil(w, w.cameraY - 80);
  return w;
}

function applyStartBoost(w: any) {
  var p = w.players[0], feet = -START_BOOST_HEIGHT * PX_PER_M;
  var targetY = feet - PH, targetCam = targetY - LH * 0.42;
  w.startHeightM = START_BOOST_HEIGHT;
  p.startBoostFlight = {
    tick: 0, x: p.x, y: p.y, cam: p.camY, prevX: p.x, prevCam: p.camY,
    targetX: p.x, targetY: targetY, targetCam: targetCam, approachAt: 0,
  };
  spawnParts(w, p.x + PW / 2, p.y + PH, 10, "#ffb45d", 2.8, 0.1, 2);
}

function prepareBoostLanding(w: any, flight: any) {
  /* Line up with a reachable platform in the real layout above the landing pad. */
  var feet = flight.targetY + PH;
  var near = w.platforms.reduce(function (best: any, pl: any) {
    return isStableType(pl.type) && pl.y < feet - 7 && pl.y >= feet - JUMP_H + 8 && (!best || pl.y > best.y) ? pl : best;
  }, null);
  var width = 40;
  var center = near ? near.x + near.w / 2 : LW / 2;
  var x = clamp(Math.round(center - width / 2), 2, LW - width - 2);
  var launchPad = mkPlat(x, feet, width, "normal", -1);
  launchPad.seq = -1;
  launchPad.lifeT = START_BOOST_FLIGHT_TICKS - flight.tick + 180;
  w.platforms.push(launchPad);
  flight.targetX = x + (width - PW) / 2;
  flight.approachAt = flight.tick;
}

function stepStartBoost(w: any, p: any) {
  var flight = p.startBoostFlight;
  var u = Math.min(1, ++flight.tick / START_BOOST_FLIGHT_TICKS);
  var pos = u * u * (3 - 2 * u);
  flight.prevX = p.x;
  flight.prevCam = p.camY;
  p.prevY = p.y;
  /* Let the camera generate the map as usual. Pick the landing lane once the upper rows exist. */
  if (!flight.approachAt && (w.nextY <= flight.targetY - JUMP_H || flight.tick === START_BOOST_FLIGHT_TICKS - 12)) {
    prepareBoostLanding(w, flight);
  }
  if (flight.approachAt) {
    var lane = Math.min(1, (flight.tick - flight.approachAt) / (START_BOOST_FLIGHT_TICKS - flight.approachAt));
    p.x = lerp(flight.x, flight.targetX, lane * lane * (3 - 2 * lane));
  }
  p.y = lerp(flight.y, flight.targetY, pos);
  p.camY = lerp(flight.cam, flight.targetCam, pos);
  p.vx = p.x - flight.prevX;
  p.vy = p.y - p.prevY;
  p.maxH = p.stallH = Math.max(0, -(p.y + PH));
  if (flight.tick === START_BOOST_FLIGHT_TICKS) {
    p.baseY = p.y + PH;
    p.squash = 6;
    p.invT = 50;
    w.startBoostNotice = w.tick + 40;
    spawnParts(w, p.x + PW / 2, p.baseY, 10, "#77e9cd", 2.8, 0.1, 2);
  }
  if (flight.tick >= START_BOOST_FLIGHT_TICKS + START_BOOST_LAND_TICKS) {
    p.startBoostFlight = null;
    p.vy = JUMP_V * w.jumpScale;
  }
}

function spawnParts(w: any, x: number, y: number, n: number, col: string, spr: number, g: number, sz?: number) {
  for (var i = 0; i < n; i++) {
    var life = 14 + Math.floor(Math.random() * 14);
    w.particles.push({
      x: x, y: y, vx: (Math.random() - 0.5) * spr, vy: (Math.random() - 0.8) * spr,
      life: life, max: life, col: col, s: sz || (Math.random() < 0.4 ? 2 : 1), g: g
    });
  }
}
function overlapsX(ax: number, aw: number, bx: number, bw: number) {
  function hit(a: number, b: number) { return a + aw > b && a < b + bw; }
  return hit(ax, bx) || hit(ax + LW, bx) || hit(ax - LW, bx);
}
function wrapDx(dx: number) { if (dx > LW / 2) dx -= LW; if (dx < -LW / 2) dx += LW; return dx; }

function overlapsCoin(coin: any, x: number, y: number, width: number, height: number) {
  const cy = coin.y + COIN_CENTER_OFFSET;
  const dy = Math.max(0, y - cy, cy - y - height);
  if (dy > COIN_PICKUP_RADIUS) return false;
  const dx = Math.max(0, Math.abs(wrapDx(coin.x + COIN_CENTER_OFFSET - x - width / 2)) - width / 2);
  return dx * dx + dy * dy <= COIN_PICKUP_RADIUS * COIN_PICKUP_RADIUS;
}

function botDir(p: any, w: any) {
  if (!p.alive) return 0;
  const skill = p.botSkill ?? 1;
  var pcx = p.x + PW / 2;
  for (var di = 0; di < w.monsters.length; di++) {
    var dm = w.monsters[di];
    if (!dm.alive || dm.b === "pull" || dm.b === "wind") continue;
    var above = p.y - (dm.y + dm.h);
    if (above < -PH || above > (p.vy < 0 ? 84 : 30)) continue;
    if (p.vy > 0 && dm.y > p.y + PH - 6) continue;
    var tt = p.vy < 0 ? Math.min(lerp(5, 14, skill), Math.max(0, above) / Math.max(1, -p.vy)) : 4;
    var ddx = wrapDx(dm.x + (dm.vx || 0) * tt + dm.w / 2 - pcx);
    if (Math.abs(ddx) < dm.w / 2 + PW / 2 + lerp(0, 6, skill)) { p.botDir = ddx > 0 ? -1 : 1; return p.botDir; }
  }
  for (var bi = 0; bi < w.bullets.length; bi++) {
    var bu = w.bullets[bi];
    var ab = p.y - bu.y;
    if (ab > 0 && ab < lerp(22, 60, skill) && Math.abs(wrapDx(bu.x - pcx)) < 10) { p.botDir = bu.x > pcx ? -1 : 1; return p.botDir; }
  }
  if (w.tick % p.react !== 0 && p.tgt && !p.tgt.broken) return p.botDir;
  var best: any = null, bestS = -1e9;
  var cx = p.x + PW / 2;
  for (var i = 0; i < w.platforms.length; i++) {
    var pl = w.platforms[i];
    if (pl.broken) continue;
    var base = p.baseY != null ? p.baseY : p.y + PH;
    if (pl.y >= base - 2 || pl.y < base - JUMP_H * w.jumpScale + 5) continue;
    if (p.vy > 0 && pl.y < p.y + PH - 2) continue;
    var mid = pl.x + pl.w / 2 + (pl.type === "move" ? pl.vx * 12 : 0);
    var dx = wrapDx(mid - cx);
    var s = -pl.y * 2.2 - Math.abs(dx + p.bias * 0.3) * 0.55;
    if (w.tick < 100) s -= Math.abs(dx) * 0.8;
    if (!isPerm(pl.type)) s -= 14;
    if (pl.type === "bounce" || pl.type === "grav") s += 14;
    if (pl.spring) s += 24;
    for (var o = 0; o < w.players.length; o++) {
      var op = w.players[o];
      if (op !== p && op.alive && op.isBot && op.tgt === pl) s -= 16;
    }
    for (var mi = 0; mi < w.monsters.length; mi++) {
      var mo = w.monsters[mi];
      if (!mo.alive || mo.b === "wind") continue;
      var near = mo.b === "pull" ? 44 : 22;
      if (Math.abs(mo.y - pl.y) < near + 6 && Math.abs(wrapDx(mo.x + mo.w / 2 - mid)) < near) s -= mo.b === "pull" ? 140 : 70;
      else if (mo.b !== "pull" && mo.y + mo.h > pl.y - 4 && mo.y < base && Math.abs(wrapDx(mo.x + mo.w / 2 - (mid + cx) / 2)) < 26) s -= 55;
    }
    if (s > bestS) { bestS = s; best = pl; }
  }
  p.tgt = best;
  if (!best) {
    var fb: any = null, fs = 1e9;
    for (var fi = 0; fi < w.platforms.length; fi++) {
      var fq = w.platforms[fi];
      if (fq.broken || fq.y < p.y + PH - 2 || fq.y > p.y + PH + 120) continue;
      var fd = Math.abs(wrapDx(fq.x + fq.w / 2 - cx)) + (fq.y - p.y) * 0.3;
      if (fd < fs) { fs = fd; fb = fq; }
    }
    best = fb;
    if (!best) return 0;
  }
  var target = best.x + best.w / 2 + (best.type === "move" ? best.vx * 12 : 0);
  var d = wrapDx(target - cx);
  p.botDir = Math.abs(d) < lerp(6, 2.5, skill) ? 0 : d < 0 ? -1 : 1;
  return p.botDir;
}

function deathEffect(w: any, p: any) {
  spawnParts(w, p.x + 6, p.y + 8, 14, p.look.hood, 2.8, 0.1);
  if (p.id === 0) { w.shake = 8; hopSfx("death"); }
}
function clearSecondLifeThreats(w: any, p: any, cam: number) {
  var top = cam + viewY0(), bottom = cam + viewY1();
  var wind = w.map === "ice" ? visibleWind(w.monsters, cam, p) : null;
  for (var i = 0; i < w.monsters.length; i++) {
    var mo = w.monsters[i];
    if (!mo.alive || !(mo.b === "wind" ? mo === wind : mobInView(mo, top, bottom))) continue;
    defeatMob(w, mo);
    spawnParts(w, mo.x + mo.w / 2, clamp(mo.y + mo.h / 2, top + 2, bottom - 2), 5, "#ffe0a0", 3, -0.03, 1);
  }
  w.bullets = w.bullets.filter(function (bullet: any) {
    if (bullet.y + 5 <= top || bullet.y - 5 >= bottom) return true;
    spawnParts(w, bullet.x, bullet.y, 4, "#ffe0a0", 1.6, -0.03, 1);
    return false;
  });
}
function revivePlayer(w: any, p: any, fromShadow = false) {
  var cam = w.cameraY + VIEW_SHIFT;
  if (!fromShadow) clearSecondLifeThreats(w, p, cam);
  var center = LW / 2, x = center - PW / 2;
  /* The hero sprite is anchored at its feet, PH pixels below its visual centre. */
  var feet = Math.round(cam + reviveScreenCenterY() + PH);
  var supported = w.platforms.some(function (pl: any) {
    return pl.y === feet && !pl.broken && !pl.lifeT && isStableType(pl.type) && pl.x <= x && pl.x + pl.w >= x + PW;
  });
  if (!supported) {
    var width = 44;
    var platform = mkPlat(center - width / 2, feet, width, "normal", -1);
    platform.seq = -1;
    platform.lifeT = 180;
    if (fromShadow && w.net) platform.owner = p.id;
    w.platforms.push(platform);
  }
  p.alive = true;
  p.why = "";
  p.shotMob = undefined;
  p.x = x;
  p.y = p.prevY = feet - PH;
  p.baseY = feet;
  p.vx = 0;
  p.vy = JUMP_V * w.jumpScale;
  p.iceT = p.gravT = p.freezeT = p.teleN = p.hookN = p.dashT = p.poundT = p.ramFx = p.hookFx = p.teleFx = p.abFx = 0;
  p.knightGuardT = 0;
  p.robotOverloadT = 0;
  p.robotMorphAt = -Infinity;
  p.robotPoweredJump = false;
  p.robotPassiveJump = false;
  p.robotChargeT = 0;
  p.robotBoostT = 0;
  p.abilityRise = null;
  p.hookPl = p.hookMob = p.grabMob = null;
  p.whirlReleaseUntil = 0;
  p.pullShrink = 0;
  p.invT = 75;
  p.squash = 6;
  p.stallT = 0;
  p.stallH = p.maxH;
  w.finishWait = w.fallWarn = w.liftWarn = 0;
  w.secondLifeAt = fromShadow ? -Infinity : w.tick;
  if (fromShadow) p.shadowReviveAt = w.tick;
  w.secondLifeLaunch = w.tick + SECOND_LIFE_WINDUP;
  w.secondLifeX = center;
  w.secondLifeY = feet;
  w.secondLifeViewShift = VIEW_SHIFT;
  w.secondLifeFlash = w.tick + Math.round(55 * SECOND_LIFE_TIME_SCALE);
  w.shake = 0;
  hopSfx("shield");
}
function killPlayer(w: any, p: any, why: string, shotMob?: string) {
  if (!p.alive) return;
  p.alive = false;
  p.vy = -2.5;
  p.why = why;
  p.shotMob = shotMob;
  p.grabT = 0; p.wallT = 0; p.wall = 0; p.bubbleLiftT = 0;
  if (p.id === 0 && p.perks?.shadowRevive && p.shadowReviveAt === -Infinity) {
    revivePlayer(w, p, true);
    return;
  }
  if (p.id === 0 && w.useSecondLife) {
    var claim = w.useSecondLife();
    w.useSecondLife = null;
    if (claim) {
      w.secondLifePending = true;
      var finishClaim = function (used: boolean) {
        w.secondLifePending = false;
        if (w.phase !== "play" || w.paid) return;
        if (used) revivePlayer(w, p);
        else deathEffect(w, p);
      };
      Promise.resolve(claim).then(finishClaim, function () { finishClaim(false); });
      return;
    }
  }
  deathEffect(w, p);
}
function invuln(p: any) { return p.invT > 0 || p.rocketT > 0 || p.dashT > 0 || p.poundT > 0 || p.domeT > 0; }
function enemyInvuln(p: any) { return p.robotOverloadT > 0 || invuln(p); }
function useShield(w: any, p: any) {
  if (p.shieldT <= 0) return false;
  p.shieldT = 0;
  p.invT = 60;
  spawnParts(w, p.x + 6, p.y + 8, 14, "#8ae8ff", 2.6, 0.02, 2);
  if (p.id === 0) { w.shake = 4; toast(w, t('play.shield_saved')); hopSfx("shield"); }
  return true;
}
/* any harmful touch: shield absorbs one hit, otherwise KO */
function hurt(w: any, p: any, why: string, mo: any, shotMob?: string) {
  const mobHit = why === "mob" || why.startsWith("mob:");
  if (p.perks?.oceanWard && w.map === "aqua" && (mobHit || why === "shot") &&
      mo?.kind !== "whirl" && why !== "mob:whirl" && shotMob !== "whirl") return;
  if (!p.alive || ((mobHit || why === "shot") ? enemyInvuln(p) : invuln(p)) ||
      (p.knightGuardT > 0 && mobHit)) return;
  if (useShield(w, p)) {
    if (mo && mo.b !== "pull") killMob(w, mo, p, true, p.shieldFromAbility);
    if (why === "hole" || why === "whirl") {
      if (p.bubbleLiftT > 0) popBubbleLift(w, p);
      p.vy = JUMP_V * 1.1 * w.jumpScale;
    }
    return;
  }
  killPlayer(w, p, why === "mob" && mo && mo.kind ? "mob:" + mo.kind : why, shotMob);
}
function freezePlayer(w: any, p: any, x: number, y: number) {
  if (!p.alive || enemyInvuln(p)) return;
  if (useShield(w, p)) return;
  p.freezeT = PLAYER_FREEZE_TICKS;
  spawnParts(w, x, y, 6, "#d1f6ff", 3.2, 0.1, 1);
  spawnParts(w, x, y, 4, "#82caef", 2.4, 0.1, 2);
  if (p.id === 0) toast(w, t('play.frozen'));
}
function shedPlayerFrost(w: any, p: any) {
  spawnParts(w, p.x + 3, p.y + 5, 4, "#b2eaff", 2.5, 0.13, 1);
  spawnParts(w, p.x + PW - 3, p.y + 8, 4, "#78bde2", 2.8, 0.14, 2);
}
function grabPlayer(w: any, p: any, mo: any) {
  if (!p.alive || enemyInvuln(p) || mo.cool > 0) return;
  if (useShield(w, p)) { killMob(w, mo, p, true, p.shieldFromAbility); return; }
  p.grabT = 45; p.grabMob = mo; mo.cool = 160;
  if (p.id === 0) toast(w, t('play.snake_caught'));
}
/* v1.0: in-game floating/intro hint texts are off (break, ability names, pickups…). */
function toast(w: any, _s: string) { /* no-op */ }
function hasLandablePlat(w: any, p: any) {
  var feet = p.y + PH, reach = 28;
  for (var i = 0; i < w.platforms.length; i++) {
    var q = w.platforms[i];
    if (q.broken || (q.owner != null && q.owner !== p.id)) continue;
    if (p.poundT > 0 && (q.type === "break" || q.type === "cloud")) continue;
    if (q.y + 3 >= (p.prevY + PH) - 2 && q.y <= feet + reach && overlapsX(p.x + LAND_PAD_X, PW - LAND_PAD_X * 2, q.x, q.w)) return true;
  }
  return false;
}
function popBubbleLift(w: any, p: any) {
  p.bubblePopLiftAge = p.remote ? clamp(w.tick - (p.bubbleLiftAt ?? w.tick), 0, BUBBLE_LIFT_TICKS)
    : BUBBLE_LIFT_TICKS - p.bubbleLiftT;
  p.bubbleLiftT = 0;
  p.bubblePopTick = w.tick;
  p.bubblePopX = p.x + PW / 2;
  p.bubblePopY = p.y + PH + 8;
}
type RobotBoostState = {
  x: number;
  y: number;
  perks?: Pick<HeroPerks, "robotBoostEvery">;
  robotOverloadT: number;
  robotJumps: number;
  robotPassiveJump: boolean;
  robotChargeT: number;
  robotBoostT: number;
  robotBoostX: number;
  robotBoostY: number;
};
function robotPoweredTakeoff(w: { sixthRobotBounce: boolean }, p: RobotBoostState) {
  p.robotPassiveJump = false;
  if (p.robotOverloadT > 0) return true;
  const interval = p.perks?.robotBoostEvery;
  if (!interval) return false;
  p.robotJumps = (p.robotJumps + 1) % (w.sixthRobotBounce ? interval : 4);
  if (w.sixthRobotBounce && p.robotJumps === interval - 1) p.robotChargeT = ROBOT_CHARGE_ANIM;
  if (p.robotJumps) return false;
  p.robotPassiveJump = w.sixthRobotBounce;
  p.robotChargeT = 0;
  p.robotBoostT = ROBOT_BOOST_ANIM;
  p.robotBoostX = p.x + PW / 2;
  p.robotBoostY = p.y + PH;
  return true;
}
function landOn(w: any, p: any, pl: any) {
  p.y = pl.y - PH;
  p.baseY = pl.y;
  p.landY = p.y;
  p.landTick = w.tick;
  p.squash = 7;
  const overload = p.robotOverloadT > 0;
  const overloadBreak = overload && (w.legacyHeroAbilities || p.perks?.overloadBreak);
  var spr = pl.spring && overlapsX(p.x + LAND_PAD_X, PW - LAND_PAD_X * 2, pl.x + pl.w / 2 - 5, 10);
  if (spr) {
    p.vy = SPRING_V;
    pl.springT = 10;
    if (p.id === 0) w.shake = 6;
    spawnParts(w, p.x + 6, pl.y - 4, 8, "#fff0a0", 2.6, 0.05);
  } else if (pl.type === "bounce") {
    p.vy = -7.3;
    pl.springT = BOUNCE_SQUASH_TICKS;
    spawnParts(w, p.x + 6, pl.y - 2, 8, "#8af860", 2.4, 0.04);
  } else if (pl.type === "lava") {
    p.vy = -6.7;
    if (!overloadBreak) {
      pl.broken = true;
      pl.breakT = 14;
      if (w.net) { pl.netTell = 1; pl.netKind = "lava"; }
    }
    if (p.id === 0) w.shake = 4;
    spawnParts(w, pl.x + pl.w / 2, pl.y, 10, "#ff9030", 2.6, 0.12, 2);
  } else if (pl.type === "bubble" && !overload) {
    p.bubbleLiftT = BUBBLE_LIFT_TICKS;
    p.bubbleJumpV = p.poundT > 0 ? KNIGHT_RAM_V : JUMP_V;
    p.vy = -BUBBLE_LIFT_SPEED;
    pl.broken = true;
    pl.breakT = 14;
    if (w.net) { pl.netTell = 1; pl.netKind = "bubble"; }
    else pl.respawnT = 75;
    spawnParts(w, p.x + PW / 2, pl.y, 4, "#a8edff", 1.2, -0.04, 1);
  } else if (pl.type === "grav") {
    p.vy = -6.3;
    p.gravT = 36;
    pl.springT = 8;
    spawnParts(w, p.x + 6, pl.y - 2, 9, "#c088ff", 2.4, -0.02);
  } else {
    p.vy = JUMP_V;
    if (pl.type !== "ice") {
      spawnParts(w, p.x + 2, pl.y, 2, "rgba(255,245,220,0.85)", 1.2, -0.01, 1);
      spawnParts(w, p.x + 10, pl.y, 2, "rgba(255,245,220,0.85)", 1.2, -0.01, 1);
    }
  }
  if (pl.type === "ice") {
    p.iceT = ICE_BOOST_T;
    spawnParts(w, p.x + 6, pl.y, 6, "#c0f8ff", 1.8, 0.02, 1);
  }
  if (p.poundT > 0) {
    p.poundT = 0;
    if (!p.bubbleLiftT) {
      p.ramFx = 20; /* render-only: knight impact / launch frames */
      p.vy = Math.min(p.vy, KNIGHT_RAM_V); /* ~2x normal jump height */
    }
    if (p.id === 0) w.shake = 7;
    spawnParts(w, p.x + 6, pl.y, 14, "#ffd046", 3, 0.1, 2);
  }
  if (!p.bubbleLiftT) p.vy *= w.jumpScale;
  p.robotPassiveJump = false;
  p.robotPoweredJump = !p.bubbleLiftT && robotPoweredTakeoff(w, p);
  if (p.robotPoweredJump) p.vy *= ROBOT_OVERLOAD_LAUNCH;
  if (overloadBreak) {
    pl.overloadBreak = pl.broken = true;
    pl.breakT = 14;
    pl.restoreT = 0;
    if (w.net && pl.seq >= 0) {
      pl.netTell = 1;
      pl.netKind = "overload";
      pl.netBreakerBot = p.isBot ? p.pid : undefined;
    } else if (!w.net && w.mode !== "solo") pl.respawnT = ROBOT_OVERLOAD_PLATFORM_RESTORE;
    spawnParts(w, pl.x + pl.w / 2, pl.y + 2, 12, "#ffd289", 2.4, 0.22, 2);
    if (p.id === 0) w.shake = 4;
  } else if (pl.type === "break" && !pl.broken) {
    pl.broken = true;
    pl.breakT = 14;
    if (w.net) { pl.netTell = 1; pl.netKind = "break"; }
    spawnParts(w, pl.x + pl.w / 2, pl.y + 2, 10, C.brk, 2.2, 0.22, 2);
    spawnParts(w, pl.x + pl.w / 2, pl.y + 2, 4, C.brkRim, 1.6, 0.22, 1);
  }
  /* Takeoff: every landing here is the bounce that leaves the platform. */
  if (p.id === 0 && !p.bubbleLiftT) hopSfx("jump");
}
function landAfterFall(w: any, p: any, beforeY = Infinity) {
  if (p.vy <= 0) return false;
  var feet = p.y + PH, prevFeet = p.prevY + PH;
  for (var i = 0; i < w.platforms.length; i++) {
    var q = w.platforms[i];
    if (q.broken || q.y >= beforeY || q.y > p.camY + LH || (q.owner != null && q.owner !== p.id)) continue;
    if (prevFeet > q.y + 3 || feet < q.y || !overlapsX(p.x + LAND_PAD_X, PW - LAND_PAD_X * 2, q.x, q.w)) continue;
    if (p.poundT > 0 && (q.type === "break" || q.type === "cloud")) {
      q.broken = true; q.breakT = 14;
      if (w.net && q.type === "break") q.netTell = 1;
      spawnParts(w, q.x + q.w / 2, q.y + 2, 12, C.brk, 2.6, 0.22, 2);
      if (p.id === 0) w.shake = 3;
      continue;
    }
    landOn(w, p, q);
    return true;
  }
  return false;
}
function isTargetableMob(mo: any) {
  return mo.alive && mo.b !== "wind" && mo.b !== "pull";
}
function mobNetId(mo: any) {
  return mo.netId || mo.kind + ":" + Math.round(mo.baseX) + ":" + Math.round(mo.baseY);
}
function addWorldMob(w: any, mo: any) {
  if (w.netObjects) {
    mo.netId = mobNetId(mo);
    mo.spawn = { ...mo, homeX: mo.home?.x };
    if (w.netObjects.has(netWorldObjectKey({ e: "mob", id: mo.netId }))) {
      mo.alive = false;
      mo.netSent = true;
    }
  }
  if (w.netMobDeaths?.delete(mobNetId(mo))) {
    mo.alive = false;
    mo.netSent = true;
  }
  w.monsters.push(mo);
}
function applyMobEvent(w: any, id: string) {
  var mob = w.monsters.find(function (m: any) { return mobNetId(m) === id; });
  if (mob && mob.alive) {
    defeatMob(w, mob);
    mob.netSent = true;
  } else if (!mob && (w.netRanked || w.netDuel)) {
    var pending = w.netMobDeaths || (w.netMobDeaths = new Set());
    if (pending.size < 128) pending.add(id);
  }
}
type NetWorldObject = { e: "mob"; id: string } | { e: "coin" | "item"; seq: number };
function netWorldObjectKey(event: NetWorldObject) {
  return event.e + ":" + (event.e === "mob" ? event.id : event.seq);
}
function applyNetWorldObject(w: any, event: NetWorldObject, restore = false, visualDelay = 0) {
  const key = netWorldObjectKey(event);
  if (restore) w.netObjects.delete(key);
  else w.netObjects.set(key, event);
  if (event.e === "mob") {
    const index = w.monsters.findIndex((mob: any) => mobNetId(mob) === event.id);
    if (index < 0) return;
    const mob = w.monsters[index];
    if (restore) {
      if (mob.alive || !mob.spawn || (mob.spawn.home && !platAlive(w, mob.spawn.home))) return;
      const spawn = mob.spawn;
      const fresh = { ...spawn, spawn };
      if (fresh.home) {
        const dx = fresh.home.x - spawn.homeX;
        fresh.x += dx;
        if (fresh.hangX != null) fresh.hangX += dx;
      }
      w.monsters[index] = fresh;
    } else {
      if (mob.alive) defeatMob(w, mob, visualDelay);
      mob.netGone = false;
      mob.netSent = true;
    }
  } else if (restore) {
    const list = event.e === "coin" ? w.coins : w.items;
    const pickup = list.find((value: any) => value.seq === event.seq);
    if (!pickup || !pickup.taken) return;
    pickup.x = pickup.spawnX;
    pickup.y = pickup.spawnY;
    pickup.taken = false;
    pickup.netTell = 0;
    pickup.popT = 0;
    if (event.e === "coin") pickup.magnetTarget = null;
  } else if (event.seq < (event.e === "coin" ? w.coinSeq : w.itemSeq)) {
    applyPickupEvent(w, event.e, -1, event.seq);
  }
}
function syncNetWorldObjects(w: any, events: NetWorldObject[]) {
  const current = new Set(events.map(netWorldObjectKey));
  for (const [key, event] of w.netObjects) {
    if (!current.has(key)) applyNetWorldObject(w, event, true);
  }
  for (const event of events) applyNetWorldObject(w, event);
}
function defeatMob(w: any, mo: any, visualDelay = 0) {
  if (mo.alive && w.netObjects) mo.netGone = true;
  mo.alive = false;
  if (visualDelay > 0) { mo.deathFxAt = w.tick + visualDelay; return; }
  mo.deathFxAt = 0;
  /* Trash gets a longer death so the lid-pop / fall can play (16 ticks). Others stay at 10. */
  mo.squish = mo.kind === "trash" ? 16 : 10;
  var pal = MOBPAL[mo.kind] || ["#ffd070"];
  var cx = mo.x + mo.w / 2, cy = mo.y + 4;
  if (mo.kind === "trash") {
    spawnParts(w, cx, cy, 8, pal[0], 2.4, 0.18, 2);
    spawnParts(w, cx, cy, 5, pal[1], 2.0, 0.18, 1);
    spawnParts(w, cx, cy, 4, pal[2], 2.8, 0.12, 1);
  } else spawnParts(w, cx, cy, 12, pal[0], 2.6, 0.15);
}
function killMob(w: any, mo: any, p: any, noBounce?: boolean, abilityKill = false, visualDelay = 0, bounceY = mo.y) {
  if (!isTargetableMob(mo)) return;
  defeatMob(w, mo, visualDelay);
  if (!noBounce) {
    p.y = bounceY - PH;
    p.robotPoweredJump = robotPoweredTakeoff(w, p);
    let launch = STOMP_V;
    if (p.robotPoweredJump) launch = JUMP_V * ROBOT_OVERLOAD_LAUNCH;
    else if (p.perks?.stompHeightBonus) {
      // The integrator applies gravity before displacement. Scale the height at that midpoint.
      launch = (STOMP_V + GRAVITY / 2) * Math.sqrt(1 + p.perks.stompHeightBonus / 100) - GRAVITY / 2;
    }
    p.vy = launch * w.jumpScale;
    if (p.robotPoweredJump) p.squash = 7;
  }
  p.kills++;
  if (p.id === 0) {
    if (!w.dailyEvents) w.dailyEvents = { mobs: {}, abilityKills: 0 };
    w.dailyEvents.mobs[mo.kind] = (w.dailyEvents.mobs[mo.kind] || 0) + 1;
    if (abilityKill) w.dailyEvents.abilityKills++;
  }
  if (!(p.dashT > 0)) addCharge(p, "kills", 1);
  if (p.id === 0) { w.shake = 5; hopSfx("hit"); }
}
function bumpOffMob(w: any, p: any, mo: any) {
  /* Brief cooldown so the same overlap doesn't retrigger. */
  if (mo.cool > 0) return;
  var s = wrapDx((p.x + PW / 2) - (mo.x + mo.w / 2)) >= 0 ? 1 : -1;
  p.vx = s * 2.4;
  if (p.vy > -2) p.vy = -2.2;
  p.x += s * 3;
  mo.cool = 10;
  if (p.id === 0) w.shake = 2;
}

function slimeActiveFrame(mo: any, alert: boolean) {
  const frame = Math.floor((mo.t || 0) / 2);
  return alert ? 16 + frame % 8 : frame % 16;
}
function slimeShape(mo: any) {
  return SLIME_SHAPES[mo.slimeVariant ?? 0][slimeActiveFrame(mo, mo.slimeAlertPose)];
}
function slimeShapeLeft(mo: any, shape: SlimeShape) {
  const left = mo.vx < 0 ? SLIME_SPRITE.fw - shape.left - shape.tops.length : shape.left;
  return mo.x + SLIME_SPRITE.ox + left * SLIME_SPRITE.scale;
}
function slimeShapeColumn(mo: any, shape: SlimeShape, column: number) {
  return mo.vx < 0 ? shape.tops.length - 1 - column : column;
}
function slimeContactTop(mo: any, x: number, y: number, width: number, height: number) {
  const shape = slimeShape(mo);
  const { scale, oy } = SLIME_SPRITE;
  const originY = mo.y + oy;
  const feet = y + height;
  if (feet <= originY + shape.minTop * scale || y >= originY + shape.maxBottom * scale) return Infinity;
  const left = slimeShapeLeft(mo, shape);
  const localX = wrapDx(x - left);
  const start = Math.max(0, Math.floor(localX / scale));
  const end = Math.min(shape.tops.length, Math.ceil((localX + width) / scale));
  let top = Infinity;
  for (let i = start; i < end; i++) {
    const column = slimeShapeColumn(mo, shape, i);
    const surface = originY + shape.tops[column] * scale;
    if (feet > surface && y < originY + shape.bottoms[column] * scale) top = Math.min(top, surface);
  }
  return top;
}
function slimeStompTop(mo: any, fromX: number, toX: number, width: number, fromFeet: number, toFeet: number) {
  const shape = slimeShape(mo);
  const { scale, oy } = SLIME_SPRITE;
  const originY = mo.y + oy;
  // One game pixel of grace accommodates the silhouette changing between steps.
  const above = fromFeet - 1;
  if (toFeet < originY + shape.minTop * scale || above >= originY + shape.maxBottom * scale) return Infinity;
  const left = slimeShapeLeft(mo, shape);
  const startX = wrapDx(fromX - left);
  const dx = wrapDx(toX - fromX);
  const start = Math.max(0, Math.floor(Math.min(startX, startX + dx) / scale));
  const end = Math.min(shape.tops.length, Math.ceil((Math.max(startX, startX + dx) + width) / scale));
  let top = Infinity;
  for (let i = start; i < end; i++) {
    const column = slimeShapeColumn(mo, shape, i);
    const surface = originY + shape.tops[column] * scale;
    if (surface < above || surface > toFeet || surface >= top) continue;
    const crossX = startX + dx * Math.max(0, (surface - fromFeet) / (toFeet - fromFeet));
    if (crossX < (i + 1) * scale && crossX + width > i * scale) top = surface;
  }
  return top;
}
function batFrame(mo: any) {
  return mo.alive ? Math.floor((mo.t || 0) / 6) % 3 : 3;
}
function cityBatFrame(mo: any, step: number) {
  if (!mo.alive) return 3;
  const phase = Math.floor((mo.t || 0) * step / 0.125) % 4;
  return phase === 3 ? 1 : phase;
}
function batHitboxPose(mo: any, step: number): BatHitboxPose {
  return BAT_HITBOXES[cityBatFrame(mo, step)];
}
function batStripLeft(mo: any, strip: BatHitboxStrip) {
  return mo.x + (mo.vx < 0 ? CITY_BAT_MIRROR_AXIS_X2 - strip[0] - strip[2] : strip[0]);
}
function batContactTop(mo: any, step: number, x: number, y: number, width: number, height: number, attacking: boolean) {
  if (!attacking && y + height <= mo.y + BAT_SPLIT_Y) return Infinity;
  const pose = batHitboxPose(mo, step);
  const [, top, span, rise] = pose.bounds;
  if (y + height <= mo.y + top || y >= mo.y + top + rise ||
      !overlapsX(x, width, batStripLeft(mo, pose.bounds), span)) return Infinity;
  function touchedTop(strips: readonly BatHitboxStrip[]) {
    let top = Infinity;
    for (const strip of strips) {
      const surface = mo.y + strip[1];
      if (y < surface + strip[3] && y + height > surface && overlapsX(x, width, batStripLeft(mo, strip), strip[2])) {
        top = Math.min(top, surface);
      }
    }
    return top;
  }
  const lower = touchedTop(pose.lower);
  return attacking ? Math.min(lower, touchedTop(pose.upper)) : lower;
}
function batStompTop(mo: any, step: number, fromX: number, toX: number, width: number, fromFeet: number, toFeet: number) {
  if (fromFeet >= mo.y + BAT_SPLIT_Y) return Infinity;
  const pose = batHitboxPose(mo, step);
  if (toFeet < mo.y + pose.bounds[1]) return Infinity;
  const dx = wrapDx(toX - fromX);
  let top = Infinity;
  for (const strip of pose.upper) {
    const surface = mo.y + strip[1];
    if (surface < fromFeet - 1 || surface > toFeet || surface >= top) continue;
    const crossX = fromX + dx * Math.max(0, (surface - fromFeet) / (toFeet - fromFeet));
    if (overlapsX(crossX, width, batStripLeft(mo, strip), strip[2])) top = surface;
  }
  return top;
}
function batTouchesCircle(mo: any, step: number, x: number, y: number, radius: number) {
  const pose = batHitboxPose(mo, step);
  function withinRadius(strip: BatHitboxStrip) {
    const left = batStripLeft(mo, strip), top = mo.y + strip[1];
    const dx = Math.max(0, left - x, x - left - strip[2]);
    const dy = Math.max(0, top - y, y - top - strip[3]);
    return dx * dx + dy * dy <= radius * radius;
  }
  return withinRadius(pose.bounds) && (pose.upper.some(withinRadius) || pose.lower.some(withinRadius));
}
function firstContourStomp(w: any, p: any, fromX: number, width: number) {
  const fromFeet = p.prevY + PH, toFeet = p.y + PH;
  if (toFeet <= fromFeet) return null;
  const offset = (PW - width) / 2;
  let hit: { mob: any; y: number } | null = null;
  for (const mob of w.monsters) {
    if (!mob.alive || (!mob.slimeContour && !mob.batContour)) continue;
    const y = mob.batContour
      ? batStompTop(mob, w.step, fromX + offset, p.x + offset, width, fromFeet, toFeet)
      : slimeStompTop(mob, fromX + offset, p.x + offset, width, fromFeet, toFeet);
    if (y < (hit?.y ?? Infinity)) hit = { mob, y };
  }
  return hit;
}
function slimeTouchesCircle(mo: any, x: number, y: number, radius: number) {
  const shape = slimeShape(mo);
  const { scale, oy } = SLIME_SPRITE;
  const left = slimeShapeLeft(mo, shape);
  const originY = mo.y + oy;
  const start = Math.max(0, Math.floor((x - radius - left) / scale));
  const end = Math.min(shape.tops.length, Math.ceil((x + radius - left) / scale));
  for (let i = start; i < end; i++) {
    const column = slimeShapeColumn(mo, shape, i);
    const dx = Math.max(0, left + i * scale - x, x - left - (i + 1) * scale);
    const dy = Math.max(0, originY + shape.tops[column] * scale - y, y - originY - shape.bottoms[column] * scale);
    if (dx * dx + dy * dy <= radius * radius) return true;
  }
  return false;
}

function mobBox(mo: any) {
  if (mo.b === "snake") return snakeHeadBox(mo);
  if (mo.b === "puff" && mo.big) return [mo.x - 3, mo.y - 3, mo.w + 6, mo.h + 6];
  if (mo.kind === "bob") return [mo.x, mo.y, mo.w, 8];
  if (mo.slimeContour) {
    const shape = slimeShape(mo);
    const { scale, oy } = SLIME_SPRITE;
    return [slimeShapeLeft(mo, shape), mo.y + oy + shape.minTop * scale,
      shape.tops.length * scale, (shape.maxBottom - shape.minTop) * scale];
  }
  if (mo.kind === "blob") return [mo.x - 3, mo.y + 1, mo.w + 6, mo.h - 2];
  if (mo.kind === "magma") return [mo.x + 2, mo.y + 1, mo.w - 4, mo.h - 2];
  if (mo.kind === "bat" || mo.kind === "ufo" || mo.kind === "frog" || mo.kind === "parrot") {
    return [mo.x - 2, mo.y, mo.w + 4, mo.h];
  }
  if (mo.kind === "monkey") return [mo.x, mo.y - 6, mo.w, mo.h + 6];
  return [mo.x, mo.y, mo.w, mo.h];
}
function blobTopBox(mo: any) {
  /* A narrower cap above the body follows the head as the slime turns. */
  return [mo.x + (mo.vx < 0 ? 0 : 2), mo.y - 3, mo.w - 2, 4];
}
function overlapsMobBox(x: number, y: number, w: number, h: number, box: number[]) {
  return y < box[1] + box[3] && y + h > box[1] &&
    overlapsX(x, w, box[0] + MOB_CONTACT_PAD_X, box[2] - MOB_CONTACT_PAD_X * 2);
}

// Return true when this contact ends the player's mob checks for the tick.
function resolveMobContact(w: any, p: any, mob: any, top: number, stomp: boolean, mobFrozen: boolean) {
  if (p.knightGuardT > 0) {
    killMob(w, mob, p, true, true);
    if (!p.legacyBalance) return false;
    p.knightGuardT = 0;
    beginAbilityRise(w, p, "ram");
    return true;
  }
  if (p.poundT > 0) {
    p.poundT = 0;
    killMob(w, mob, p, true, true);
    p.y = top - PH;
    p.vy = KNIGHT_RAM_V * w.jumpScale;
    p.ramFx = 20;
    return true;
  }
  const contour = mob.slimeContour || mob.batContour;
  const bounceY = contour ? top : mob.y;
  if (p.robotOverloadT > 0) {
    killMob(w, mob, p, !stomp, true, 0, bounceY);
    return false;
  }
  if (mob.kind === "trash" && !stomp) {
    bumpOffMob(w, p, mob);
    return false;
  }
  if (p.rocketT > 0 || p.dashT > 0 || p.domeT > 0) {
    killMob(w, mob, p, true, p.dashT > 0 || p.domeT > 0);
    return false;
  }
  if (mobFrozen) {
    const frozenStomp = contour ? stomp : p.vy > 0 && p.prevY + PH <= top + 5;
    if (frozenStomp) killMob(w, mob, p, false, false, 0, bounceY);
    return false;
  }
  const stompable = !(mob.b === "puff" && mob.big) && !(mob.b === "heat" && mob.st === "attack");
  if (stompable && stomp) killMob(w, mob, p, false, false, 0, bounceY);
  else if (mob.kind === "monkey") bumpOffMob(w, p, mob);
  else if (mob.b === "snake") {
    grabPlayer(w, p, mob);
    return p.grabT > 0;
  } else hurt(w, p, "mob", mob);
  return !p.alive;
}
/* motion envelope of a mob (for tests: must not cross platforms) */
function mobEnv(mo: any) {
  var b = mo.b, M = MOBS[mo.kind];
  if (M.plat) return [mo.minX, mo.baseY - (b === "hop" ? 15 : 0), mo.maxX + mo.w, mo.baseY + mo.h];
  if (b === "fly") return [0, mo.baseY - mo.amp - (mo.amp ? 0 : 0), LW, mo.baseY + mo.h + mo.amp + 1];
  if (b === "sway") return [0, mo.baseY - 4, LW, mo.baseY + mo.h + 4];
  if (b === "swoop" || b === "heat") return [0, mo.baseY - 3, LW, mo.baseY + mo.h + 5];
  if (b === "snake") {
    var hb = snakeHeadBox(mo);
    var hy0 = (mo.topY != null ? mo.topY : mo.y) + SNAKE_HEAD_ART_Y * SNAKE_DRAW_SCALE;
    var hy1 = (mo.botY != null ? mo.botY : mo.y) + SNAKE_HEAD_ART_Y * SNAKE_DRAW_SCALE + hb[3];
    return [hb[0], hy0, hb[0] + hb[2], hy1];
  }
  if (b === "puff") return [0, mo.baseY - 5, LW, mo.baseY + mo.h + 5];
  if (b === "shoot") return [0, mo.baseY - (M.freeze ? 3 : 0), LW, mo.baseY + mo.h + (M.freeze ? 3 : 0)];
  if (b === "comet" || b === "wind") return [0, mo.baseY, LW, mo.baseY + mo.h];
  return [mo.x, mo.y, mo.x + mo.w, mo.y + mo.h];
}
function abChargeCap(p: any) { return p.abNeed * p.abMaxCharges; }
function abReady(p: any) { return !p.knightGuardT && !p.abilityRise && !p.robotOverloadT && p.abCharge >= p.abNeed; }
function addCharge(p: any, kind: string, n: number) {
  var H = CHARS[p.kind];
  if (H.ab === "wall" && p.wallT > 0) return;
  if (H.ab === "pound" && (p.knightGuardT || p.abilityRise)) return;
  if (p.robotOverloadT > 0) return;
  if (H.charge === kind) p.abCharge = Math.min(abChargeCap(p), p.abCharge + n * (p.coolant ? 2 : 1));
}
function abilityTargets(w: any, p: any, cam: number) {
  var top = cam + (p.isBot ? 0 : viewY0());
  var bottom = cam + (p.isBot ? LH : viewY1());
  return w.monsters.filter((mo: any) => isTargetableMob(mo) && mobInView(mo, top, bottom));
}
function throwShuriken(w: any, p: any, mo: any, delay: number) {
  var left = NINJA_WALL_WIDTH, right = LW - left - 1;
  var x = clamp(p.x + PW / 2, left, right), y = p.y + PH / 2;
  // Aim at the visible copy of an edge mob and travel directly between the walls.
  var dx = clamp(mod(mo.x + mo.w / 2, LW), left, right) - x;
  var dy = mo.y + mo.h / 2 - y;
  var duration = 2 * clamp(Math.ceil(Math.hypot(dx, dy) / 14), 6, 15);
  const shot = { x, y, dx, dy, duration, linger: 5, tick: w.tick + delay };
  w.abilityShots.push(shot);
  killMob(w, mo, p, true, true, delay + duration);
  return shot;
}
const PIRATE_HOOK_MOB_BAND = 10 * PX_PER_M;

function hookTarget(w: any, p: any) {
  const cx = p.x + PW / 2;
  const visibleTop = p.camY + (p.isBot ? 0 : VIEW_SHIFT + viewY0());
  const top = visibleTop - (p.perks?.hookRange || 0);
  const bottom = p.camY + (p.isBot ? LH : VIEW_SHIFT + viewY1());
  if (top < visibleTop) generateUntil(w, top - 24);

  const mobBottom = Math.min(bottom, p.y + PH / 2);
  let mob = null, bestY = Infinity, bestDx = Infinity;
  for (const candidate of w.monsters) {
    const y = candidate.y + candidate.h / 2;
    if (!isTargetableMob(candidate) || y < top || y > top + PIRATE_HOOK_MOB_BAND || y >= mobBottom) continue;
    const dx = Math.abs(wrapDx(candidate.x + candidate.w / 2 - cx));
    if (y < bestY || (y === bestY && dx < bestDx)) {
      mob = candidate;
      bestY = y;
      bestDx = dx;
    }
  }
  if (mob) return { mob, pl: null };

  const platformBottom = Math.min(bottom, p.y + PH);
  let platform = null;
  bestDx = Infinity;
  for (const candidate of w.platforms) {
    if (candidate.broken || candidate.y < top || candidate.y >= platformBottom ||
        (candidate.owner != null && candidate.owner !== p.id)) continue;
    const dx = Math.abs(wrapDx(candidate.x + candidate.w / 2 - cx));
    if (!platform || candidate.y < platform.y || (candidate.y === platform.y && dx < bestDx)) {
      platform = candidate;
      bestDx = dx;
    }
  }
  return platform ? { mob: null, pl: platform } : null;
}
function updateHookDestination(p: any) {
  var target = p.hookMob || p.hookPl;
  p.htx += wrapDx(target.x + (target.w - PW) / 2 - p.htx);
  p.hty = target.y - PH;
}
function beginAbilityRise(w: any, p: any, kind: "rune" | "ram") {
  var rune = kind === "rune";
  if (p.bubbleLiftT > 0) popBubbleLift(w, p);
  p.grabT = 0; p.grabMob = null;
  p.abilityRise = { kind, startY: p.y, distance: (rune ? MAGE_RUNE_M : KNIGHT_RAM_M) * PX_PER_M,
    tick: 0, duration: 50 };
  if (!rune) {
    p.ramFx = 20;
    w.abilityShots.push({ kind: "knightImpact", x: p.x + PW / 2 + p.face * 5, y: p.y + PH * 0.65,
      duration: 30, linger: 0, tick: w.tick });
  }
}
function mageFireballBurst(w: any, p: any, x: number, y: number) {
  var radius = MAGE_RUNE_RADIUS;
  generateUntil(w, y - radius - 24);
  for (var mob of w.monsters) {
    if (!isTargetableMob(mob)) continue;
    if (mob.batContour) {
      if (batTouchesCircle(mob, w.step, x, y, radius)) killMob(w, mob, p, true, true);
      continue;
    }
    var box = mobBox(mob);
    var dx = Math.max(0, Math.abs(box[0] + box[2] / 2 - x) - box[2] / 2);
    var dy = Math.max(0, Math.abs(box[1] + box[3] / 2 - y) - box[3] / 2);
    if (dx * dx + dy * dy <= radius * radius && (!mob.slimeContour || slimeTouchesCircle(mob, x, y, radius))) {
      killMob(w, mob, p, true, true);
    }
  }
  for (var bullet of w.bullets) {
    if (Math.hypot(bullet.x - x, bullet.y - y) <= radius) bullet.life = 0;
  }
  w.abilityShots.push({ kind: "mageRuneBurst", x, y, duration: 40, linger: 0, tick: w.tick });
}
function mageRuneArrival(w: any, p: any) {
  var x = p.x + PW / 2, y = p.y + PH / 2;
  if (w.legacyHeroAbilities || p.perks?.fireballs) mageFireballBurst(w, p, x, y);
  var width = 32;
  var pad = mkPlat(clamp(x - width / 2, 0, LW - width), p.y + PH, width, "normal", -1);
  pad.lifeT = 100;
  pad.rune = true;
  if (w.netRanked || w.netDuel) pad.owner = p.id;
  w.platforms.push(pad);
  p.invT = Math.max(p.invT, 20);
  p.teleFx = 18;
  landOn(w, p, pad);
}
function stepAbilityRise(w: any, p: any) {
  var rise = p.abilityRise;
  var u = ++rise.tick / rise.duration;
  // Continuous motion keeps the climb within the ranked server's position limits.
  var nextY = rise.startY - rise.distance * u * u * (3 - 2 * u);
  p.vy = nextY - p.y;
  p.y = nextY;
  p.x = mod(p.x + p.vx + PW / 2, LW) - PW / 2;
  p.maxH = Math.max(p.maxH, -(p.y + PH));
  collectPickups(w, p, RISE_PICKUP_PAD);
  if (rise.tick < rise.duration) return;
  p.abilityRise = null;
  p.vy = 0;
  if (rise.kind === "rune") mageRuneArrival(w, p);
}
function useAbility(w: any, p: any) {
  if (!p.alive || !abReady(p)) return false;
  var H = CHARS[p.kind] || CHARS[0];
  if (H.ab === "hook") {
    var tg = hookTarget(w, p);
    if (!tg) { if (p.id === 0) toast(w, t('play.no_target')); return false; }
    p.hookT = 0; p.hookFx = 0; p.hx0 = p.x; p.hy0 = p.y; p.htx = p.x; p.hookPl = tg.pl; p.hookMob = tg.mob;
    updateHookDestination(p);
    var hd = Math.hypot(p.htx - p.x, p.hty - p.y);
    p.hookN = Math.round(clamp(hd / 5, 10, 22));
    if (p.perks?.hookRange) p.hookN = Math.max(p.hookN, Math.ceil(hd / 12));
    p.grabT = 0; p.poundT = 0;
  }
  else if (H.ab === "tele") {
    if (p.teleN > 0 || p.rocketT > 0) return false;
    spawnParts(w, p.x + 6, p.y + 8, 14, "#c890ff", 2.4, 0, 2);
    p.teleT = 0; p.teleN = 10;
  }
  else if (H.ab === "wall") {
    const baseStep = w.legacyHeroAbilities ? STEP : w.step;
    p.wallT = Math.round((NINJA_WALL_SECONDS + (p.perks?.wallSeconds || 0)) / baseStep); p.wall = 0;
    spawnParts(w, p.x + 6, p.y + 8, 10, "#d82a2a", 2, 0, 1);
    if (w.legacyHeroAbilities || p.perks?.shurikens) {
      var targets = abilityTargets(w, p, p.camY + (p.isBot ? 0 : VIEW_SHIFT));
      const shots = targets.map((mo, i) => throwShuriken(w, p, mo, i % 3));
      if (w.netObjects && !p.isBot && shots.length) (w.netShurikens ||= []).push(...shots);
    }
  }
  else if (H.ab === "dash") {
    p.vy = Math.min(p.vy, -(p.perks?.dashSpeed || CAPTAIN_DASH_SPEED) * w.jumpScale);
    p.vx = clamp(p.vx + p.face * 1.6, -MAX_VX * 1.3, MAX_VX * 1.3);
    p.dashT = 14; p.grabT = 0;
    spawnParts(w, p.x + 6, p.y + PH, 12, "#7ad8ff", 2.4, 0.08, 2);
  }
  else if (H.ab === "dome" || H.ab === "shield") { giveBonus(w, p, "shield", true); }
  else if (H.ab === "overload") {
    p.robotOverloadT = Math.round((p.legacyBalance ? 10 : ROBOT_OVERLOAD_SECONDS) / w.step);
    p.robotMorphAt = w.tick;
    p.grabT = 0; p.grabMob = null;
    if (p.freezeT > 0) { p.freezeT = 0; shedPlayerFrost(w, p); }
    if (p.bubbleLiftT > 0) popBubbleLift(w, p);
    spawnParts(w, p.x + PW / 2, p.y + PH / 2, 10, "#ffd289", 1.8, 0.01, 2);
    if (p.id === 0) hopSfx("bonus");
  }
  else if (H.ab === "pound") {
    p.knightGuardT = Math.round((p.legacyBalance ? 4 : KNIGHT_GUARD_SECONDS) / w.step);
    p.grabT = 0; p.grabMob = null;
    spawnParts(w, p.x + PW / 2, p.y, 8, "#ffd788", 1.7, -0.04, 1);
    if (p.id === 0) hopSfx("shield");
  }
  p.abCharge = Math.max(0, p.abCharge - p.abNeed);
  /* The robot makes a short cast pose while the shared shield effect appears. */
  p.abFx = H.ab === "dome" || H.ab === "shield" ? 8 : 16;
  if (p.id === 0) toast(w, H.abName + "!");
  return true;
}
function botWantsAb(w: any, p: any) {
  if (!p.alive || !abReady(p)) return false;
  var ab = CHARS[p.kind].ab;
  if (p.grabT > 0) return ab === "dash" || ab === "hook";
  if (ab === "wall") return false;
  if (ab === "pound") {
    return w.monsters.some((mob: any) => isTargetableMob(mob) &&
      Math.abs(mob.y + mob.h / 2 - p.y - PH / 2) < 44 &&
      Math.abs(wrapDx(mob.x + mob.w / 2 - p.x - PW / 2)) < 30);
  }
  if (ab === "dome" || ab === "shield") return w.tick % 200 === p.id * 41;
  if (ab === "overload") return p.vy > 0 && hasLandablePlat(w, p);
  return p.vy > 1.2 && p.y > p.camY + LH * 0.7;
}
function giveBonus(w: any, p: any, kind: string, fromAbility = false) {
  var B: any = null;
  for (var i = 0; i < BONUSES.length; i++) if (BONUSES[i].id === kind) B = BONUSES[i];
  if (!B) return false;
  if (B.id === "bigcoin") w.bonusCoins += BIGCOIN;
  else if (B.id === "shield") { p.shieldT = B.t; p.shieldFromAbility = fromAbility; }
  else if (B.id === "magnet") p.magnetT = Math.max(p.magnetT, B.t);
  else if (B.id === "rocket") {
    p.rocketT = B.t;
    p.grabT = 0;
    p.poundT = 0;
  }
  toast(w, B.id === "bigcoin" ? t('pickup.treasure', { n: BIGCOIN }) : t('pickup.collected', { name: B.name }));
  if (p.id === 0) { w.shake = 3; hopSfx(B.id === "shield" ? "shield" : "bonus"); }
  return true;
}
function pickItem(w: any, p: any, it: any) {
  it.taken = true;
  it.popT = BUBBLE.popTicks;
  giveBonus(w, p, it.kind);
}
function collectPickups(w: any, p: any, pad = 0) {
  if (p.isBot && !w.netRanked) return;
  var cx = p.x + PW / 2, cy = p.y + PH / 2;
  const { pickupWidth, pickupHeight } = heroHitboxes(p);
  const width = pickupWidth + pad * 2;
  const x = cx - width / 2, top = p.y + PH - pickupHeight - pad, bottom = p.y + PH + pad;
  var rewardLimit = w.startHeightM ? -w.startHeightM * PX_PER_M : Infinity;
  const pullSpeed = Math.max(3.4, Math.min(12, Math.hypot(p.vx, p.vy) + 1.5));
  for (var i = 0; i < w.coins.length; i++) {
    var coin = w.coins[i];
    if (coin.taken) continue;
    if (coin.magnetTarget && !coin.magnetTarget.alive) coin.magnetTarget = null;
    const following = coin.magnetTarget === p;
    if (!following && coin.y >= rewardLimit) continue;
    if (following || (!coin.magnetTarget && p.magnetT > 0)) {
      const dx = wrapDx(cx - (coin.x + COIN_CENTER_OFFSET)), dy = cy - (coin.y + COIN_CENTER_OFFSET);
      const distanceSquared = dx * dx + dy * dy;
      if (following || distanceSquared < MAGNET_RADIUS * MAGNET_RADIUS) {
        coin.magnetTarget = p;
        if (distanceSquared > 0.25) {
          const distance = Math.sqrt(distanceSquared);
          const fraction = Math.min(1, pullSpeed / distance);
          coin.x = mod(coin.x + COIN_CENTER_OFFSET + dx * fraction, LW) - COIN_CENTER_OFFSET;
          coin.y += dy * fraction;
        }
      }
    }
    if (overlapsCoin(coin, x, top, width, bottom - top)) {
      coin.taken = true;
      coin.magnetTarget = null;
      coin.netTell = w.net ? 1 : 0;
      coin.idx = i;
      w.runCoins += 1;
      if (w.pickupEvents) w.pickupEvents.push({ e: "coin", seq: coin.seq, pid: p.id });
      addCharge(p, "coins", 1);
      spawnParts(w, coin.x + 3, coin.y + 3, 6, "#ffe07a", 1.8, 0, 1);
      hopSfx("coin");
    }
  }
  for (var j = 0; j < w.items.length; j++) {
    var item = w.items[j];
    const itemTop = item.y - BONUS_PICKUP_OFFSET;
    if (!item.taken && item.y < rewardLimit &&
        overlapsX(x, width, item.x - BONUS_PICKUP_OFFSET, BONUS_PICKUP_SIZE) &&
        itemTop + BONUS_PICKUP_SIZE > top && itemTop < bottom) {
      item.idx = j;
      pickItem(w, p, item);
      if (w.net) item.netTell = 1;
      if (w.pickupEvents) w.pickupEvents.push({ e: "item", seq: item.seq, pid: p.id });
    }
  }
}

function tickVolcanoMob(w: any, mo: any) {
  var b = mo.b, beat = VOLCANO_BEATS[b];
  const isAshray = mo.kind === "ashray";
  if (isAshray) {
    mo.prevAshrayX = mo.x;
    mo.prevAshrayDirection = Math.sign(mo.vx);
  }
  var cx = mo.x + mo.w / 2, cy = mo.y + mo.h / 2;
  if (--mo.shootT <= 0) {
    if (mo.st === "wait") {
      var best = Infinity, dx = 0;
      for (var i = 0; i < w.players.length; i++) {
        var p = w.players[i];
        if (!p.alive) continue;
        var px = wrapDx(p.x + PW / 2 - cx), py = p.y + PH / 2 - cy;
        if (Math.abs(px) > 90 || Math.abs(py) > 76) continue;
        var dist = px * px + py * py;
        if (dist < best) { best = dist; dx = px; }
      }
      if (best < Infinity) {
        if (b === "lob") mo.dir = dx < 0 ? -1 : 1;
        if (isAshray) mo.ashrayFoldTick = mo.t - 1;
        mo.st = "warn";
        mo.shootT = beat.warn;
      } else mo.shootT = 18;
    } else if (mo.st === "warn") {
      mo.st = "attack";
      mo.shootT = beat.attack;
      if (b === "lob") {
        const fire = w.modernVolcano ? SALAMANDER_FIRE : LEGACY_SALAMANDER_FIRE;
        w.bullets.push({ kind: "fire", sourceKind: mo.kind, x: cx + mo.dir * fire.reach, y: mo.y + fire.height,
          vx: mo.dir * fire.vx, vy: fire.vy, g: fire.gravity, life: fire.life, hitRadius: fire.radius });
      }
    } else if (mo.st === "attack") {
      mo.st = "recover";
      mo.shootT = beat.recover;
    } else {
      mo.st = "wait";
      mo.shootT = beat.wait;
      if (isAshray) mo.ashrayGlideTick = mo.t;
    }
  }
  if (b === "roll" || b === "swoop") {
    var active = mo.st === "attack";
    var mul = active ? (b === "roll" ? 3.8 : 2.6) : mo.st === "warn" ? (b === "roll" ? 0 : 0.35) : 1;
    var x = mo.x + mo.vx * mul;
    mo.x = clamp(x, mo.minX, mo.maxX);
    if (mo.x !== x) {
      mo.vx = -mo.vx;
      if (active && b === "roll") { mo.st = "recover"; mo.shootT = beat.recover; }
    }
    if (b === "swoop") {
      mo.y = mo.baseY + (active ? Math.round(4 * Math.sin(Math.PI * (1 - mo.shootT / beat.attack))) : 0);
    }
  } else if (b === "heat") {
    mo.y = mo.baseY + Math.round(Math.sin(mo.t * 0.045) * 2);
  }
}
function heatRingRadius(mo: any) {
  const start = mo.legacyHeatWave ? HEAT_RING_MIN_RADIUS - 1 : HEAT_RING_MIN_RADIUS;
  const end = mo.legacyHeatWave ? HEAT_RING_MAX_RADIUS - 1 : HEAT_RING_MAX_RADIUS;
  return Math.round(lerp(start, end, 1 - mo.shootT / VOLCANO_BEATS.heat.attack));
}
function heatRingHits(mo: any, x: number, y: number, w: number, h: number) {
  var r = heatRingRadius(mo);
  var dx = Math.abs(wrapDx(x + w / 2 - mo.x - mo.w / 2));
  var dy = Math.abs(y + h / 2 - mo.y - mo.h / 2);
  var nx = Math.max(0, dx - w / 2), ny = Math.max(0, dy - h / 2);
  var fx = dx + w / 2, fy = dy + h / 2;
  return nx * nx + ny * ny <= r * r && fx * fx + fy * fy >= (r - HEAT_RING_WIDTH) ** 2;
}
function salamanderFireHits(fire: { x: number; y: number; hitRadius: number }, x: number, top: number, width: number, bottom: number) {
  const dx = Math.max(0, Math.abs(wrapDx(fire.x - (x + width / 2))) - width / 2);
  const dy = Math.max(0, top - fire.y, fire.y - bottom);
  return dx * dx + dy * dy <= fire.hitRadius ** 2;
}
function pullRadius(kind: string, tuned: boolean) {
  if (tuned) return kind === "hole" ? TUNED_HOLE_RADIUS : TUNED_WHIRL_RADIUS;
  return kind === "hole" ? HOLE_FIELD_RADIUS : WHIRL_FIELD_RADIUS;
}

function applyPullField(w: any, p: any, mob: any, dir: number) {
  if (invuln(p)) return;
  const isHole = mob.kind === "hole";
  if (!isHole && w.tick < p.whirlReleaseUntil) return;
  const dx = wrapDx(mob.x + mob.w / 2 - (p.x + PW / 2));
  const dy = mob.y + mob.h / 2 - (p.y + PH / 2);
  const distance = Math.hypot(dx, dy), radius = pullRadius(mob.kind, w.tunedPullFields);
  if (distance >= radius) return;

  if (mob.oceanCurrent) {
    if (distance <= WHIRL_CORE) {
      if (p.id === 0) spawnParts(w, mob.x + mob.w / 2, mob.y + mob.h / 2, 9, "#9ef6ff", 1.15, .035, 1);
      hurt(w, p, "whirl", mob);
      return;
    }
    const approach = (radius - distance) / (radius - WHIRL_CORE);
    const coupling = approach * (.78 - .18 * approach);
    const inward = .47 + .65 * approach;
    const clockwise = (1.64 + .28 * approach) * (1 - .47 * approach * approach);
    const nx = dx / distance, ny = dy / distance;
    const gravity = GRAVITY * w.jumpScale * (p.gravT > 0 ? .72 : 1);
    p.vx = lerp(p.vx, nx * inward + ny * clockwise, coupling);
    p.vy = lerp(p.vy, ny * inward - nx * clockwise - gravity, coupling);
    const sinkRadius = 3 * WHIRL_CORE;
    const shrink = clamp((sinkRadius - distance) / (sinkRadius - WHIRL_CORE), 0, 1);
    p.pullShrink = Math.max(p.pullShrink, .50 * shrink * shrink * (3 - 2 * shrink));
    return;
  }
  if (distance < (isHole ? HOLE_KILL_RADIUS : WHIRL_CORE)) {
    if (isHole) {
      if (p.shieldT <= 0) { p.x += dx; p.y += dy; }
      hurt(w, p, "hole", mob);
    } else {
      if (p.bubbleLiftT > 0) popBubbleLift(w, p);
      const exit = dir || Math.sign(p.vx) || p.face || 1;
      p.vx = exit * MAX_VX * 1.18;
      p.vy = Math.max(p.vy, 3.8);
      p.whirlReleaseUntil = w.tick + WHIRL_RELEASE_TICKS;
      if (p.id === 0) spawnParts(w, p.x + PW / 2, p.y + PH / 2, 8, "#9ef6ff", 1.9, .06, 1);
    }
    return;
  }
  const inward = 1 - distance / radius;
  const strength = inward * (0.28 + 0.72 * inward) * (w.tunedPullFields ? PULL_ACCEL_SCALE : 1);
  const nx = dx / distance, ny = dy / distance;
  if (isHole) {
    p.vx += nx * .72 * strength;
    p.vy += ny * .64 * strength;
    p.pullShrink = Math.max(p.pullShrink, .55 * clamp((15 - distance) / (15 - HOLE_KILL_RADIUS), 0, 1));
  } else {
    /* A clockwise tangent curls the jump, while the downward current pushes it out underneath. */
    p.vx += (nx * .26 + ny * .49) * strength;
    p.vy += (ny * .28 - nx * .44 + .26) * strength;
  }
  p.vx = clamp(p.vx, -MAX_VX * 1.3, MAX_VX * 1.3);
}

function tickWorld(w: any, inputs: any) {
  if (w.secondLifePending || w.startBonusesPending || w.startBonusesRetry) return;
  w.tick++;
  for (var shotIndex = w.abilityShots.length - 1; shotIndex >= 0; shotIndex--) {
    var abilityShot = w.abilityShots[shotIndex];
    if (w.tick - abilityShot.tick > abilityShot.duration + abilityShot.linger) w.abilityShots.splice(shotIndex, 1);
  }
  if (w.players[0].alive && !(w.tick < w.secondLifeLaunch)) w.activeTicks++;
  if (w.shake > 0) w.shake--;
  if (w.toastT > 0) w.toastT--;
  var sf = 1;
  var mobFrozen = w.freezeMobT > 0;
  if (w.freezeMobT > 0) w.freezeMobT--;
  var i, k;
  for (i = 0; i < w.platforms.length; i++) {
    var pl = w.platforms[i];
    if (pl.type === "move") {
      var previousX = pl.x;
      pl.x += pl.vx * sf;
      if (pl.x < 2) { pl.x = 2; pl.vx = Math.abs(pl.vx); }
      if (pl.x + pl.w > LW - 2) { pl.x = LW - 2 - pl.w; pl.vx = -Math.abs(pl.vx); }
      pl.dx = pl.x - previousX;
    }
    if (pl.broken && pl.breakT > 0) pl.breakT--;
    if (pl.restoreT > 0) pl.restoreT--;
    if (pl.respawnT > 0 && --pl.respawnT === 0) {
      pl.broken = pl.overloadBreak = false;
      pl.breakT = 0;
      spawnParts(w, pl.x + pl.w / 2, pl.y, 4, "#88f8ff", 1.2, -0.02, 1);
    }
    if (pl.springT > 0) pl.springT--;
    if (pl.lifeT > 0 && --pl.lifeT === 0) { pl.broken = true; pl.breakT = 0; }
  }
  /* Spectating (own hero is down): other runners — bots and remote players — visibly pick up coins they touch.
     Visual only: no runCoins, no charge, no netTell, so the player's award and the economy are unchanged. */
  if (!w.netRanked && !w.netDuel && !w.netObjects && w.players[0] && !w.players[0].alive) {
    for (var sp = 1; sp < w.players.length; sp++) {
      var sq = w.players[sp];
      if (!sq.alive) continue;
      const { pickupWidth, pickupHeight } = heroHitboxes(sq);
      const x = sq.x + (PW - pickupWidth) / 2 - 2, y = sq.y + PH - pickupHeight - 2;
      for (var sc = 0; sc < w.coins.length; sc++) {
        var scn = w.coins[sc];
        if (!scn.taken && overlapsCoin(scn, x, y, pickupWidth + 4, pickupHeight + 4)) {
          scn.taken = true;
          spawnParts(w, scn.x + 3, scn.y + 3, 6, "#ffe07a", 1.8, 0, 1);
        }
      }
    }
  }
  function nearPlayer(mo: any) {
    for (var q = 0; q < w.players.length; q++) if (w.players[q].alive && Math.abs(w.players[q].y - mo.y) < LH * 0.8) return true;
    return false;
  }
  for (i = 0; i < w.monsters.length; i++) {
    var mo = w.monsters[i];
    if (w.map === "aqua" && (mo.kind === "crab" || mo.kind === "ray" || mo.kind === "bob" || mo.kind === "puffer")) {
      mo.prevOceanX = mo.x;
      mo.prevOceanY = mo.y;
      mo.prevOceanVx = mo.vx;
    }
    mo.t += sf;
    if (mo.fx > 0) mo.fx--;
    else if (mo.fx < 0) mo.fx++;
    if (mo.warnT > 0) mo.warnT--; else mo.warn = 0;
    if (mo.cool > 0) mo.cool -= sf;
    if (!mo.alive) {
      if (mo.deathFxAt && w.tick >= mo.deathFxAt) defeatMob(w, mo);
      else if (mo.squish > 0) mo.squish--;
      continue;
    }
    if (mo.slimeContour) mo.slimeAlertPose = mo.warnT > 0 || slimeAlert(mo, w.players[0]);
    if (mobFrozen) { mo.t -= sf; continue; }
    var b = mo.b, MM = MOBS[mo.kind];
    if (b === "snake" || (MM && MM.plat) || mo.home || mo.falling) {
      if (!followHome(w, mo, sf, b === "snake")) continue;
    }
    if (VOLCANO_BEATS[b]) {
      tickVolcanoMob(w, mo);
    } else if (b === "walk") {
      mo.x += mo.vx * sf;
      if (mo.x < mo.minX) { mo.x = mo.minX; mo.vx = Math.abs(mo.vx); }
      if (mo.x > mo.maxX) { mo.x = mo.maxX; mo.vx = -Math.abs(mo.vx); }
    } else if (b === "hop") {
      if (mo.hy === 0 && mo.hvy === 0) {
        mo.jT -= sf;
        if (mo.jT <= 0) {
          mo.hvy = -1.8; mo.jT = 60 + ((mo.t * 7) % 40);
          var margin = w.modernWorld ? 0 : 2;
          if (mo.x <= mo.minX + margin) mo.dir = 1;
          else if (mo.x >= mo.maxX - margin) mo.dir = -1;
          else if (!w.modernWorld && ((mo.t * 13) | 0) % 3 === 0) mo.dir = -mo.dir;
          mo.vx = 0.4 * mo.dir;
        }
      } else {
        mo.hy += mo.hvy * sf; mo.hvy += 0.12 * sf;
        mo.x = clamp(mo.x + mo.vx * sf, mo.minX, mo.maxX);
        if (mo.hy >= 0) { mo.hy = 0; mo.hvy = 0; mo.vx = 0; }
      }
      mo.y = mo.baseY + Math.round(mo.hy);
    } else if (b === "throw" || b === "spit") {
      /* Monkey windup is 14 ticks (fi 2, nut still in hand). Spawn the nut on the release tick, then hold fi 3. Spit still fires immediately. Same nut pos/vel/hitbox as before. */
      if (b === "throw" && mo.nutPend && mo.fx === 0) {
        mo.nutPend = 0;
        w.bullets.push({ kind: "nut", source: mo, x: mo.x + 6, y: mo.y - 2, vx: 0.45 * mo.dir, vy: -3.1, g: 0.075, life: 260 });
        mo.fx = -10;
      }
      mo.shootT -= sf;
      if (mo.shootT <= 0) {
        mo.shootT = Math.round(lerp(170, 115, mo.d));
        if (nearPlayer(mo)) {
          mo.fx = 14;
          if (b === "throw") { mo.dir = -mo.dir; mo.nutPend = 1; }
          else w.bullets.push({ kind: "fire", sourceKind: mo.kind, x: mo.x + 6, y: mo.y - 3, vx: 0, vy: -3.5, g: 0.065, life: 260 });
        }
      }
    } else if (b === "fly") {
      mo.x += mo.vx * sf;
      if (mo.x < mo.minX) { mo.x = mo.minX; mo.vx = Math.abs(mo.vx); }
      if (mo.x > mo.maxX) { mo.x = mo.maxX; mo.vx = -Math.abs(mo.vx); }
      mo.y = mo.baseY + (mo.amp ? Math.round(Math.sin(mo.t * 0.06) * mo.amp) : Math.floor(mo.t / 8) % 2);
    } else if (b === "sway") {
      mo.y = mo.baseY + Math.round(Math.sin(mo.t * 0.045) * 3.5);
      mo.x = clamp(mo.baseX + Math.sin(mo.t * 0.02) * 14, 2, LW - mo.w - 2);
    } else if (b === "snake") {
      placeSnakeHead(mo);
    } else if (b === "puff") {
      mo.y = mo.baseY + Math.round(Math.sin(mo.t * 0.04) * 1.5);
      mo.x = clamp(mo.baseX + Math.sin(mo.t * 0.015) * 12, 4, LW - mo.w - 4);
      var puffPhase = mo.t % PUFFER_CYCLE;
      mo.big = puffPhase >= PUFFER_INFLATE && puffPhase < PUFFER_RELEASE;
    } else if (b === "wind") {
      mo.x = mod(mo.x + mo.dir * 0.5 * sf, LW);
    } else if (b === "shoot") {
      mo.x += mo.vx * sf;
      if (mo.x < mo.minX) { mo.x = mo.minX; mo.vx = Math.abs(mo.vx); }
      if (mo.x > mo.maxX) { mo.x = mo.maxX; mo.vx = -Math.abs(mo.vx); }
      if (MOBS[mo.kind].freeze) mo.y = mo.baseY + Math.round(Math.sin(mo.t * 0.05) * 2);
      mo.shootT -= sf;
      if (mo.shootT <= 0) {
        mo.shootT = Math.round(lerp(170, 95, mo.d));
        if (nearPlayer(mo)) {
          if (MM.freeze) {
            mo.fx = -12; /* Cast and recovery frames start when the ice shot spawns. */
            w.bullets.push({ kind: "ice", x: mo.x + 6, y: mo.y + 11, vx: 0, vy: 1.2, g: 0, life: 240 });
          }
          else w.bullets.push({ kind: "shot", sourceKind: mo.kind, x: mo.x + 6, y: mo.y + 8, vx: 0, vy: 1.3, g: 0, life: 240 });
        }
      }
    } else if (b === "comet") {
      mo.cT -= sf;
      if (mo.st === "wait" && mo.cT <= 0) { mo.st = "warn"; mo.cT = COMET_WARN_TICKS; }
      else if (mo.st === "warn" && mo.cT <= 0) { mo.st = "go"; mo.cT = COMET_TRAVEL_TICKS; mo.vx = 2.6 * mo.dir; }
      else if (mo.st === "go") {
        mo.x = mod(mo.x + mo.vx * sf + 6, LW + 12) - 6;
        if (mo.cT <= 0) { mo.st = "wait"; mo.cT = 75; mo.vx = 0; mo.dir = -mo.dir; }
      }
    }
  }
  for (i = w.bullets.length - 1; i >= 0; i--) {
    var bu = w.bullets[i];
    for (k = 0; k < w.players.length; k++) {
      var dp = w.players[k];
      if (dp.alive && dp.domeT > 0 && Math.abs(wrapDx(bu.x - (dp.x + 6))) < 20 && Math.abs(bu.y - (dp.y + 8)) < 20) { bu.life = 0; spawnParts(w, bu.x, bu.y, 4, "#7ad8ff", 1.6, 0, 1); }
    }
    var dx = (bu.vx || 0) * sf, dy = bu.vy * sf;
    bu.x += dx; bu.y += dy; bu.vy += (bu.g || 0) * sf;
    if (w.net && w.modernWorld) bu.travel = (bu.travel || 0) + Math.hypot(dx, dy);
    if (--bu.life <= 0 || bu.travel >= MOB_PROJECTILE_RANGE_M * PX_PER_M) w.bullets.splice(i, 1);
  }
  for (i = 0; i < w.items.length; i++) w.items[i].t = (w.items[i].t || 0) + 1;

  const steeringStep = w.step / STEP;
  const airFriction = AIR_FRIC ** steeringStep;
  const gravity = GRAVITY * w.jumpScale;
  for (var pi = 0; pi < w.players.length; pi++) {
    var p = w.players[pi];
    if (p.remote) continue; /* net: remote heroes are placed by NET.frame */
    if (!p.alive) { if (p.y < p.camY + LH + 60) { p.vy = Math.min(p.vy + gravity, 5); p.y += p.vy; } continue; }
    p.pullShrink = 0;
    if (p.startBoostFlight) { stepStartBoost(w, p); continue; }
    if (p.id === 0 && w.tick < w.secondLifeLaunch) continue;
    p.prevY = p.y;
    if (p.iceT > 0) p.iceT--;
    if (p.gravT > 0) p.gravT--;
    addCharge(p, "time", 1);
    if (p.knightGuardT > 0 && --p.knightGuardT === 0) beginAbilityRise(w, p, "ram");
    if (p.robotOverloadT > 0 && --p.robotOverloadT === 0) p.robotMorphAt = w.tick;
    if (p.robotChargeT > 0) p.robotChargeT--;
    if (p.robotBoostT > 0) p.robotBoostT--;
    if (p.domeT > 0) p.domeT--;
    if (p.abFx > 0) p.abFx--;
    if (p.shieldT > 0) p.shieldT--;
    if (p.magnetT > 0) p.magnetT--;
    if (p.invT > 0) p.invT--;
    if (p.freezeT > 0 && --p.freezeT === 0) shedPlayerFrost(w, p);
    if (p.dashT > 0) p.dashT--;
    var inp = inputs[p.id] || { dir: 0, ax: 0 };
    if (p.teleFx > 0) p.teleFx--;
    if (p.ramFx > 0) p.ramFx--;
    if (p.hookFx > 0) p.hookFx--;
    if (p.wallT > 0) { p.wallT--; if (p.wallT === 0) p.wall = 0; }
    /* ninja on a wall: tap the ability button or press away from the wall -> kick up and away */
    var wallKick = p.wall && (inp.ab || (inp.dir || 0) === -p.wall || (inp.ax && Math.sign(inp.ax) === -p.wall && Math.abs(inp.ax) > 0.3));
    if (wallKick) {
      var wsd = p.wall;
      p.vy = JUMP_V * 0.97 * NINJA_WALL_KICK_MUL * w.jumpScale;
      p.vx = -wsd * 2.6; p.face = -wsd; p.wall = 0; p.squash = 4; p.x += -wsd * 2;
      spawnParts(w, wsd < 0 ? 1 : LW - 1, p.y + 10, 6, "#d8f0ff", 1.6, 0.05, 1);
    } else if (inp.ab && useAbility(w, p) && p.id === 0 && w.tick - w.secondLifeAt < SECOND_LIFE_ANIM) {
      w.secondLifeAt = -Infinity;
    }
    if (p.bubbleLiftT > 0 && (p.teleN > 0 || p.hookN > 0 || p.rocketT > 0 || p.dashT > 0 || p.poundT > 0 || p.grabT > 0 || p.wall)) popBubbleLift(w, p);
    if (p.teleN > 0) {
      if (++p.teleT < p.teleN) continue;
      p.teleN = 0;
      beginAbilityRise(w, p, "rune");
    }
    if (p.hookN > 0) {
      var hookMob = p.hookMob, hookPl = p.hookPl;
      if (hookMob ? !hookMob.alive : !hookPl || hookPl.broken) {
        p.hookN = 0; p.hookMob = p.hookPl = null;
        p.vy = -3.2;
        continue;
      }
      updateHookDestination(p);
      p.hookT++;
      var u = p.hookT / p.hookN, hdx = p.htx - p.hx0, hdy = p.hty - p.hy0;
      var arc = Math.min(26, Math.sqrt(hdx * hdx + hdy * hdy) * 0.3) * Math.sin(Math.PI * u);
      var nx = p.hx0 + hdx * u, ny = p.hy0 + hdy * u - arc;
      p.vx = wrapDx(nx - p.x); p.vy = ny - p.y;
      p.x = mod(nx + PW / 2, LW) - PW / 2; p.y = ny;
      if (hdx) p.face = hdx > 0 ? 1 : -1;
      if (p.hookT >= p.hookN) {
        p.hookN = 0; p.hookMob = p.hookPl = null;
        if (hookMob) { killMob(w, hookMob, p, false, true); p.hookFx = 5; }
        else landOn(w, p, hookPl);
        p.vx *= 0.3;
      }
      var hmh = Math.max(0, -(p.y + PH));
      if (hmh > p.maxH) { addCharge(p, "height", (hmh - p.maxH) / PX_PER_M); p.maxH = hmh; }
      collectPickups(w, p, RISE_PICKUP_PAD);
      continue;
    }
    if (p.grabT > 0) {
      var gm = p.grabMob;
      p.grabT--;
      if (gm && gm.alive) { p.x = gm.x - 1; p.y = gm.y + gm.h - 3; }
      p.vx = 0; p.vy = 0;
      if (p.grabT === 0) { p.vy = 1.2; p.invT = Math.max(p.invT, 30); }
      continue;
    }
    var dir = inp.dir || 0;
    if (p.freezeT > 0) { dir = 0; p.vx *= 0.9; }
    else if (inp.ax || dir) {
      /* Players and ranked bots share the same acceleration and speed limits. */
      var cap = MAX_VX * (p.iceT > 0 ? ICE_SPEED_MUL : 1) * (p.robotOverloadT > 0 ? ROBOT_OVERLOAD_MOVE : 1);
      var target: number;
      if (inp.ax) {
        target = cap * clamp(inp.ax, -1, 1);
        dir = inp.ax < -0.12 ? -1 : inp.ax > 0.12 ? 1 : 0;
      } else {
        target = dir * cap;
      }
      var want = target - p.vx;
      var acc = (target * p.vx < 0 ? TURN_ACCEL : ACCEL) * steeringStep;
      if (p.iceT > 0) acc *= ICE_ACCEL_MUL;
      if (p.robotOverloadT > 0) acc *= ROBOT_OVERLOAD_MOVE;
      if (Math.abs(want) <= acc) p.vx = target;
      else p.vx += (want < 0 ? -1 : 1) * acc;
      p.vx = clamp(p.vx, -cap, cap);
    } else {
      p.vx *= airFriction;
      if (Math.abs(p.vx) < 0.04) p.vx = 0;
    }
    // Apply the launch boost after steering so the usual speed cap does not cut it off.
    if (wallKick) p.vx *= NINJA_WALL_KICK_MUL;
    if (dir) p.face = dir;
    if (p.abilityRise) { stepAbilityRise(w, p); continue; }
    for (k = 0; k < w.monsters.length; k++) {
      var h = w.monsters[k];
      if (!h.alive) continue;
      if (h.b === "wind") {
        if (!mobFrozen && Math.abs(h.baseY + h.h / 2 - (p.y + PH / 2)) < WIND_HALF_H) {
          p.vx = clamp(p.vx + h.dir * WIND_PUSH, -MAX_VX * 1.3, MAX_VX * 1.3);
        }
        continue;
      }
      if (h.b !== "pull" || p.rocketT > 0 || mobFrozen) continue;
      if (w.pullFields) {
        applyPullField(w, p, h, dir);
        if (!p.alive) break;
        continue;
      }
      var isHole = h.kind === "hole";
      var crx = (h.w || (isHole ? HOLE_W : 14)) / 2, cry = (h.h || (isHole ? HOLE_H : 14)) / 2;
      var hx = wrapDx(h.x + crx - (p.x + PW / 2)), hy = h.y + cry - (p.y + PH / 2);
      var dist = Math.sqrt(hx * hx + hy * hy);
      var killR = isHole ? HOLE_KILL_RADIUS : WHIRL_CORE;
      var pullR = isHole ? crx * HOLE_PULL_RANGE_MUL : WHIRL_RANGE;
      if (dist < killR) { hurt(w, p, h.kind, h); if (!p.alive) break; continue; }
      if (dist < pullR && !invuln(p)) {
        var fpull = (isHole ? HOLE_PULL_ACCEL : 0.11) * (1 - dist / pullR);
        if (isHole && fpull > HOLE_PULL_ACCEL_CAP) fpull = HOLE_PULL_ACCEL_CAP;
        p.vx += (hx / dist) * fpull;
        p.vy += (hy / dist) * fpull * (isHole ? HOLE_PULL_VY : 0.6);
        if (!isHole) {
          /* Water circles the core clockwise while it pulls inward. */
          p.vx += hy / dist * fpull * 0.55;
          p.vy -= hx / dist * fpull * 0.55;
        }
      }
    }
    if (!p.alive) continue;
    const passiveAscent = p.robotPassiveJump && p.vy < 0;
    const poweredJump = p.robotPoweredJump && (!p.robotPassiveJump || passiveAscent);
    const grav = gravity * (p.gravT > 0 ? 0.72 : 1) * (poweredJump ? ROBOT_OVERLOAD_GRAVITY : 1);
    const fallLimit = 6.5 * w.jumpScale;
    const jumpStep = poweredJump && p.rocketT <= 0 && p.bubbleLiftT <= 0 && p.poundT <= 0
      ? ROBOT_OVERLOAD_JUMP_RATE : 1;
    if (p.dashT > 0 && w.tick % 2 === 0) spawnParts(w, p.x + 6 - p.face * 4, p.y + PH, 2, w.tick % 4 ? "#7ad8ff" : "#d8f8ff", 1.2, 0.08, 2);
    if (p.rocketT > 0) {
      if (--p.rocketT === 0) {
        p.invT = Math.max(p.invT, Math.ceil(ROCKET_EXIT_GRACE_SECONDS / w.step));
      }
      p.vy = -8.2;
      if (w.tick % 2 === 0) spawnParts(w, p.x + 6, p.y + PH + 2, 2, w.tick % 4 ? "#ffd046" : "#ff7830", 1.2, 0.1, 2);
    } else if (p.bubbleLiftT > 0) p.vy = -BUBBLE_LIFT_SPEED;
    else if (p.poundT > 0) p.vy = Math.max(p.vy, 7.5);
    else {
      p.vy = Math.min(p.vy + grav * jumpStep, fallLimit);
      if (p.robotPassiveJump && p.vy >= 0) {
        if (passiveAscent) p.vy = 0;
        p.robotPassiveJump = p.robotPoweredJump = false;
      }
    }
    const fromX = p.x;
    p.x += p.vx * jumpStep;
    p.y += p.vy * jumpStep;
    // Preserve the apex of the original gravity-before-displacement integration at a larger step.
    if (jumpStep > 1 && p.vy < fallLimit) p.y -= grav * jumpStep * (jumpStep - 1) / 2;
    if (p.wallT > 0) {
      /* no wrap-around while the ninja ability is on: stick to the screen edge and slide */
      if (p.x <= 0 && p.vx <= 0) { p.x = 0; if (p.wall !== -1) { p.wall = -1; p.face = -1; } }
      else if (p.x >= LW - PW && p.vx >= 0) { p.x = LW - PW; if (p.wall !== 1) { p.wall = 1; p.face = 1; } }
      else if (p.x > 1 && p.x < LW - PW - 1) p.wall = 0;
      if (p.wall) { p.vx = 0; if (p.vy > 0.9) p.vy = 0.9; if (w.tick % 5 === 0) spawnParts(w, p.wall < 0 ? 1 : LW - 2, p.y + PH - 2, 1, "#e8e0d0", 0.6, 0.02, 1); }
    } else {
      if (p.x < -PW) p.x += LW;
      if (p.x > LW) p.x -= LW;
    }
    if (p.squash > 0) p.squash--;
    if (p.bubbleLiftT > 0 && --p.bubbleLiftT === 0) {
      popBubbleLift(w, p);
      p.vy = p.bubbleJumpV * w.jumpScale;
      if (p.bubbleJumpV < JUMP_V) p.ramFx = 20;
      if (p.robotOverloadT <= 0 && robotPoweredTakeoff(w, p)) {
        p.robotPoweredJump = true;
        p.vy *= ROBOT_OVERLOAD_LAUNCH;
      }
      if (p.id === 0) hopSfx("jump");
    }
    const { contactWidth, contactHeight } = heroHitboxes(p);
    const contactOffsetX = (PW - contactWidth) / 2, contactOffsetY = PH - contactHeight;
    // A fast fall can cross both a mob's silhouette and a platform in one tick.
    const stomp = w.modernCityMobs && p.vy > 0 ? firstContourStomp(w, p, fromX, contactWidth) : null;
    const landed = !p.poundT && landAfterFall(w, p, stomp?.y);
    let finishedMobContacts = false;
    if (stomp && !landed) {
      finishedMobContacts = resolveMobContact(w, p, stomp.mob, stomp.y, true, mobFrozen);
      if (!finishedMobContacts && !p.poundT && p.vy > 0) landAfterFall(w, p);
    }
    var monkeyContact: any = null;
    for (k = 0; !finishedMobContacts && k < w.monsters.length; k++) {
      var m2 = w.monsters[k];
      if (!isTargetableMob(m2)) continue;
      if ((m2.kind === "blob" || m2.kind === "magma") && p.id === 0) {
        var sdx = wrapDx((m2.x + m2.w / 2) - (p.x + PW / 2));
        var sdy = (m2.y + m2.h / 2) - (p.y + PH / 2);
        var threat = Math.abs(sdx) < 36 && sdy > -28 && sdy < 40;
        if (threat && !m2.warn) { m2.warn = 1; hopSfx("warn"); hopVib(8); }
        if (threat) m2.warnT = 18;
      }
      const hurtX = p.x + contactOffsetX, hurtY = p.y + contactOffsetY;
      if (m2.slimeContour || m2.batContour) {
        const attacking = p.knightGuardT > 0 || p.poundT > 0 || p.robotOverloadT > 0 ||
          p.rocketT > 0 || p.dashT > 0 || p.domeT > 0;
        const top = m2.batContour
          ? batContactTop(m2, w.step, hurtX, hurtY, contactWidth, contactHeight, attacking)
          : slimeContactTop(m2, hurtX, hurtY, contactWidth, contactHeight);
        if (top !== Infinity && resolveMobContact(w, p, m2, top, false, mobFrozen)) break;
        continue;
      }
      var bb = m2.kind === "blob" ? blobTopBox(m2) : mobBox(m2);
      var contact = overlapsMobBox(hurtX, hurtY, contactWidth, contactHeight, bb);
      if (!contact && m2.kind === "blob") {
        bb = mobBox(m2);
        contact = overlapsMobBox(hurtX, hurtY, contactWidth, contactHeight, bb);
      }
      if (contact) {
        if (m2.kind === "monkey") monkeyContact = m2;
        var feet = p.y + PH, previousFeet = p.prevY + PH;
        var mid = bb[1] + bb[3] / 2;
        var aboveHead = feet <= mid || previousFeet <= mid;
        var nearTop = feet - bb[1] < 9 || previousFeet <= bb[1] + 5;
        var topHit = p.vy > 0 && (m2.b === "snake" ? aboveHead : nearTop || (m2.kind === "trash" && aboveHead));
        if (resolveMobContact(w, p, m2, bb[1], topHit, mobFrozen)) break;
      } else if (!mobFrozen && m2.b === "heat" && m2.st === "attack" &&
        heatRingHits(m2, hurtX, hurtY, contactWidth, contactHeight)) {
        hurt(w, p, "mob:" + m2.kind, null);
        if (!p.alive) break;
      }
    }
    if (!p.alive || p.abilityRise) continue;
    if (p.poundT > 0) landAfterFall(w, p);
    for (k = 0; k < w.bullets.length; k++) {
      var bl = w.bullets[k];
      if (bl.life <= 0) continue;
      const hit = bl.sourceKind === "salamander" && bl.hitRadius > 0
        ? salamanderFireHits(bl, p.x + contactOffsetX, p.y + contactOffsetY, contactWidth, p.y + PH)
        : overlapsX(p.x + contactOffsetX, contactWidth, bl.x - 1, 3) &&
          bl.y + 4 > p.y + contactOffsetY && bl.y < p.y + PH;
      if (hit) {
        /* Body contact resolves first. Its own overlapping nut must not undo the bounce. */
        if (monkeyContact && bl.kind === "nut" && bl.source === monkeyContact) { bl.life = 0; continue; }
        if (enemyInvuln(p) || p.knightGuardT > 0) { bl.life = 0; continue; }
        bl.life = 0;
        if (bl.kind === "ice") freezePlayer(w, p, p.x + PW / 2 + wrapDx(bl.x - (p.x + PW / 2)), clamp(bl.y + 3, p.y + contactOffsetY, p.y + PH));
        else hurt(w, p, "shot", null, bl.sourceKind || (bl.source && bl.source.kind));
        if (!p.alive) break;
      }
    }
    if (!p.alive) continue;
    collectPickups(w, p);
    var mh = Math.max(0, -(p.y + PH));
    if (mh > p.maxH) { addCharge(p, "height", (mh - p.maxH) / PX_PER_M); p.maxH = mh; }
  }

  var minCam = 1e9;
  const stallTicks = (w.legacyBalance ? 7 : STALL_SCROLL_SECONDS) / w.step;
  for (i = 0; i < w.players.length; i++) {
    var cp = w.players[i];
    if (!cp.alive) continue;
    if (cp.startBoostFlight) { minCam = Math.min(minCam, cp.camY); continue; }
    if (cp.id === 0 && w.tick < w.secondLifeLaunch) continue;
    var target = cp.y - LH * 0.42;
    if (target < cp.camY) cp.camY = target;
    /* Pressure to climb: after the timeout without a new max height, the bottom edge creeps up.
       A climber resets stallT every jump. After ~15s idle the floor catches a camper. */
    if (!w.training && !cp.remote && w.tick > 80) {
      if (cp.maxH > (cp.stallH || 0) + 0.5) { cp.stallH = cp.maxH; cp.stallT = 0; }
      else cp.stallT = (cp.stallT || 0) + 1;
      if (cp.stallT > stallTicks) cp.camY -= 0.28;
    }
    if (cp.camY < minCam) minCam = cp.camY;
  }
  w.cameraY = w.players[0].camY;
  if (minCam < 1e9) generateUntil(w, minCam - (w.players[0].startBoostFlight ? 148 : 80));
  w.fallWarn = 0; w.liftWarn = 0;
  for (i = 0; i < w.players.length; i++) {
    var ep = w.players[i];
    if (!ep.alive || ep.remote) continue;
    if (ep.teleN > 0 || ep.abilityRise) continue;
    if (ep.stallT > stallTicks) w.liftWarn = 1;
    /* Visible/audible warning just before falling off the bottom. */
    if (ep.vy >= 0 && ep.y + PH > ep.camY + LH - 28 && ep.y <= ep.camY + LH) {
      w.fallWarn = 1;
      if (ep.id === 0 && (w.warnSfxT || 0) <= 0) { hopSfx("warn"); w.warnSfxT = 22; }
    }
    /* Below the bottom edge is always death. Platforms below the edge no longer land.
       BUG-14: if already bouncing (vy < 0) at the rim, do not kill. */
    /* Below the bottom edge is always death. Shield (bonus or robot) does not save a fall. */
    if (w.tick > 80 && ep.vy >= 0 && ep.y > ep.camY + LH) {
      killPlayer(w, ep, "fall");
    }
  }
  if (w.warnSfxT > 0) w.warnSfxT--;
  for (i = w.particles.length - 1; i >= 0; i--) {
    var pt = w.particles[i];
    pt.x += pt.vx; pt.y += pt.vy; pt.vy += pt.g; pt.vx *= 0.97;
    if (--pt.life <= 0) w.particles.splice(i, 1);
  }
  for (i = w.items.length - 1; i >= 0; i--) {
    if (w.items[i].popT > 0) w.items[i].popT--;
    if (!w.netObjects && w.items[i].taken && !(w.items[i].popT > 0)) w.items.splice(i, 1);
  }
  if (w.tick % 30 === 0) {
    var cut = -1e9, any = false;
    for (i = 0; i < w.players.length; i++) {
      if (!w.players[i].alive) continue;
      any = true;
      cut = Math.max(cut, w.players[i].camY + LH + 80);
    }
    if (!any) cut = w.cameraY + LH + 80;
    w.platforms = w.platforms.filter(function (a: any) { return a.y < cut; });
    w.monsters = w.monsters.filter(function (a: any) { return (a.home ? a.home.y : a.y) < cut; });
    w.coins = w.coins.filter(function (a: any) {
      if (!a.taken && a.magnetTarget?.alive) return true;
      return w.netObjects ? (a.spawnY ?? a.y) < cut : a.y < cut && !a.taken;
    });
    w.items = w.items.filter(function (a: any) { return a.y < cut && (w.netObjects || !a.taken || a.popT > 0); });
    w.bullets = w.bullets.filter(function (a: any) { return a.y < cut; });
  }
  var alive = 0;
  for (i = 0; i < w.players.length; i++) if (w.players[i].alive) alive++;
  var me = w.players[0];
  if (w.net) { /* net: the server ends the round (NET.frame calls finish) */
  } else if (w.mode === "solo") {
    if (!me.alive && ++w.finishWait > 70) finish(w);
  } else if (me.startBoostFlight) {
    w.finishWait = 0;
  } else if (alive <= 1) {
    if (++w.finishWait > 45) finish(w);
  } else if (!me.alive) {
    if (++w.finishWait > 200) finish(w);
  } else w.finishWait = 0;
}
function finish(w: any) {
  if (w.phase !== "play") return;
  w.phase = "results";
  var arr = w.players.slice().sort(function (a: any, b: any) { return b.maxH - a.maxH; });
  for (var i = 0; i < arr.length; i++) arr[i].place = i + 1;
}
function metersOf(p: any) { return Math.floor(p.maxH / PX_PER_M); }
function gameBotNumber(player: any) {
  return player.botSlot ?? (Number(String(player.name).match(/\d+$/)?.[0]) || player.id);
}

