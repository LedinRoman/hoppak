const OCEAN_MOB_ART: Record<string, string> = {
  crab: "oceanCrab", ray: "oceanRay", bob: "oceanJellyfish", puffer: "oceanPuffer", whirl: "oceanWhirlpool",
};

let oceanArt: Promise<void> | undefined;
let oceanArtReady = false;
function prepareOceanArt(priority: "low" | "high") {
  if (oceanArt && priority === "low") return oceanArt;
  const sources = [
    ...Object.values(OCEAN_MOB_ART).map(key => MOB_SPRITES[key].src),
    ...["oceanWhirlCurrent", "oceanLift", "oceanLiftBurst"].map(key => FX64[key].src),
  ];
  const loading = sources.filter(src => src.startsWith("art64/")).map(src => requestStageSprite(src, priority).ready);
  if (!oceanArt) oceanArt = Promise.all(loading).then(() => { oceanArtReady = true; });
  return oceanArt;
}

type OceanMob = {
  kind: string; x: number; y: number; w: number; h: number; baseY: number; t: number;
  alive: boolean; squish: number; vx: number; big: boolean; minX: number; maxX: number;
  home?: {x: number}; prevOceanX?: number; prevOceanY?: number; prevOceanVx?: number;
};

function oceanEase(progress: number) {
  const t = clamp(progress, 0, 1);
  return t * t * (3 - 2 * t);
}

function oceanCrabFrame(distance: number, tick: number) {
  const steps = 12, stride = 10.08;
  const step = Math.floor(mod(distance, stride) / stride * steps + .000001) % steps;
  const age = tick % 96;
  const claw = oceanEase((age - 60) / 7) * (1 - oceanEase((age - 70) / 9));
  return Math.round(claw * 2) * steps + step;
}

function oceanPufferFrame(tick: number, big: boolean, blend: number) {
  const phase = tick % PUFFER_CYCLE;
  const shown = Math.max(0, phase + blend - 1);
  const idle = 16, warn = 10, pop = 6, swim = 12, release = 8, warningTicks = 20;
  if (big) {
    const age = Math.max(0, shown - PUFFER_INFLATE);
    if (age < pop) return idle + warn + Math.floor(age);
    return idle + warn + pop + Math.floor((age - pop) / 2) % swim;
  }
  if (phase >= PUFFER_RELEASE) {
    const age = Math.max(0, shown - PUFFER_RELEASE);
    return idle + warn + pop + swim + Math.min(release - 1, Math.floor(age / (PUFFER_CYCLE - PUFFER_RELEASE) * release));
  }
  const warning = PUFFER_INFLATE - warningTicks;
  if (phase >= warning) {
    const age = Math.max(0, shown - warning);
    return idle + Math.min(warn - 1, Math.floor(age / warningTicks * warn));
  }
  return Math.floor(shown % 32 / 32 * idle);
}

function oceanRayTurnProgress(x: number, velocity: number, edge: number, side: number, radius: number) {
  const approach = 1 - clamp(Math.abs(edge - x) / radius, 0, 1);
  return Math.sign(velocity) === side ? approach / 2 : 1 - approach / 2;
}

function drawOceanRay(ctx: Ctx, mob: OceanMob, cam: number, blend: number) {
  const phase = Math.max(0, mob.t + blend - 1) % 50 / 50;
  const stroke = Math.min(24, Math.floor(phase * 25));
  const driftY = 1.1 * Math.sin(phase * 2 * Math.PI - .55);
  const prevX = mob.prevOceanX ?? mob.x;
  const positionX = lerp(prevX, mob.x, blend);
  const facing = mob.vx < 0 ? -1 : 1;
  const nearLeft = positionX - mob.minX < mob.maxX - positionX;
  const side = nearLeft ? -1 : 1;
  const edge = nearLeft ? mob.minX : mob.maxX;
  const radius = Math.min(10, (mob.maxX - mob.minX) * .33);
  const distance = Math.abs(edge - positionX);
  const turn = radius > 0 ? 1 - clamp(distance / radius, 0, 1) : 0;
  const lean = oceanEase(turn);
  const u = 1 - turn;
  const x = turn > 0 ? edge - side * radius * u * u * (2 - u) : positionX;
  let frame: number, flip: boolean;
  if (turn > 0) {
    const before = oceanRayTurnProgress(prevX, mob.prevOceanVx ?? mob.vx, edge, side, radius);
    const after = oceanRayTurnProgress(mob.x, mob.vx, edge, side, radius);
    const bank = oceanEase(lerp(before, after, blend));
    frame = 26 + Math.round(32 * (side > 0 ? bank : 1 - bank));
    flip = false;
  } else {
    const fade = radius > 0 ? 1 - oceanEase((distance - radius) / (radius * .8)) : 0;
    frame = OCEAN_RAY_STROKE_MAP[stroke][Math.round(fade * 12)];
    flip = facing < 0;
  }
  ctx.translate(x + mob.w / 2, mob.baseY + mob.h / 2 - cam + driftY - 3.4 * lean * lean);
  ctx.rotate(facing * .042 * (1 - lean) + side * .16 * lean);
  return drawMobSprite(ctx, "oceanRay", -mob.w / 2, -mob.h / 2, frame, flip);
}

function drawOceanMob(ctx: Ctx, mob: OceanMob, cam: number, blend: number) {
  const art = OCEAN_MOB_ART[mob.kind];
  if (!art || mob.kind === "whirl") return false;
  if (!mob.alive && mob.squish <= 0) return true;
  ctx.save();
  if (!mob.alive) ctx.globalAlpha *= mob.squish / 10;
  const tick = Math.max(0, mob.t + blend - 1);
  let drawn: boolean;
  if (mob.kind === "ray") drawn = drawOceanRay(ctx, mob, cam, blend);
  else {
    const x = lerp(mob.prevOceanX ?? mob.x, mob.x, blend);
    const y = lerp(mob.prevOceanY ?? mob.y, mob.y, blend);
    const frame = mob.kind === "crab" ? oceanCrabFrame(x - (mob.home?.x ?? 0), tick)
      : mob.kind === "bob" ? Math.floor(tick % 64 / 2) : oceanPufferFrame(mob.t, mob.big, blend);
    drawn = drawMobSprite(ctx, art, x, y - cam, frame, false);
  }
  ctx.restore();
  return drawn;
}

function drawOceanWhirlField(ctx: Ctx, mob: OceanMob, cam: number, blend: number) {
  const art = fx64Sheet("oceanWhirlCurrent");
  if (!art) return;
  const tick = Math.max(0, mob.t + blend - 1);
  const period = 2 * Math.PI, cycle = tick / 96, drain = cycle % 1, spin = tick / 192;
  const diameter = TUNED_WHIRL_RADIUS * OCEAN_WHIRL_ART.currentSize / OCEAN_WHIRL_ART.currentExtent;
  const centerX = mob.x + mob.w / 2, centerY = mob.y + mob.h / 2 - cam;
  const trace = (angle: number, size: number, opacity: number) => {
    ctx.save();
    ctx.rotate(angle);
    ctx.globalAlpha *= opacity;
    ctx.drawImage(art, -size / 2, -size / 2, size, size);
    ctx.restore();
  };
  const drawAt = (x: number) => {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.translate(x, centerY);
    trace(period * spin, diameter, .50 + .046 * Math.sin(period * cycle - .66));
    trace(period * (spin + .12 + .25 * drain), diameter * (.94 - .47 * drain), .38 * Math.sin(Math.PI * drain) ** .8);
    ctx.restore();
  };
  drawAt(centerX);
  if (centerX < TUNED_WHIRL_RADIUS) drawAt(centerX + LW);
  if (centerX > LW - TUNED_WHIRL_RADIUS) drawAt(centerX - LW);
}

function drawOceanWhirlCore(ctx: Ctx, mob: OceanMob, cam: number, blend: number) {
  const art = fx64Sheet("oceanWhirlCore");
  if (!art) return false;
  const {coreSize, coreExtent, cols} = OCEAN_WHIRL_ART;
  const turn = Math.max(0, mob.t + blend - 1) / 96;
  const angle = 2 * Math.PI * turn;
  const frame = Math.min(23, Math.floor(turn % 1 * 24));
  const diameter = 18.1 * (1 + .025 * Math.sin(angle)) * coreSize / coreExtent;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.translate(mob.x + mob.w / 2, mob.y + mob.h / 2 - cam);
  ctx.rotate(angle);
  ctx.drawImage(art, frame % cols * coreSize, Math.floor(frame / cols) * coreSize, coreSize, coreSize,
    -diameter / 2, -diameter / 2, diameter, diameter);
  ctx.restore();
  return true;
}

const OCEAN_LIFT_SIZE = 38;
const OCEAN_LIFT_POP_FRAMES = 10;
function oceanLiftShape(age: number) {
  const t = clamp(age / BUBBLE_LIFT_TICKS, 0, 1);
  const grow = oceanEase(age / 6);
  const breathe = Math.sin(Math.PI * t) * Math.sin(4.4 * Math.PI * t);
  const stretch = Math.sin(Math.PI * clamp((age - 27) / 8, 0, 1));
  return {
    width: (.76 + .24 * grow) * (1 + .05 * breathe + .075 * stretch),
    height: (.28 + .72 * grow) * (1 - .042 * breathe - .068 * stretch),
    alpha: .56 + .44 * grow,
  };
}

function drawOceanLiftBubble(ctx: Ctx, cx: number, cy: number, age: number) {
  const art = fx64Sheet("oceanLift");
  if (!art) { drawLiftBubble(ctx, Math.round(cx), Math.round(cy)); return; }
  const pose = oceanLiftShape(age), {size, anchorX, anchorY, top} = OCEAN_LIFT_ART;
  const w = OCEAN_LIFT_SIZE * pose.width, h = OCEAN_LIFT_SIZE * pose.height;
  ctx.save();
  ctx.globalAlpha *= pose.alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(art, cx - anchorX * w / size, cy - (anchorY - top) * OCEAN_LIFT_SIZE / size - top * h / size, w, h);
  ctx.restore();
}

function drawOceanLiftBurst(ctx: Ctx, cx: number, cy: number, age: number, liftAge: number) {
  const art = fx64Sheet("oceanLiftBurst");
  if (!art) { drawBubblePop(ctx, cx, cy, BUBBLE.popTicks - age); return; }
  if (age >= OCEAN_LIFT_POP_FRAMES) return;
  const pose = oceanLiftShape(liftAge), {size, anchorX, anchorY, top, popColumns: cols} = OCEAN_LIFT_ART;
  const centerY = cy - (anchorY - top) * OCEAN_LIFT_SIZE / size * (1 - pose.height);
  const w = OCEAN_LIFT_SIZE * pose.width, h = OCEAN_LIFT_SIZE * pose.height;
  const frame = Math.floor(age);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(art, frame % cols * size, Math.floor(frame / cols) * size, size, size,
    cx - anchorX * w / size, centerY - anchorY * h / size, w, h);
  ctx.restore();
}
