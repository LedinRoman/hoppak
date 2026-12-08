/* Compiled with the shared game world by build-ranked-sim.js. */
function rankedBotSkill(tier: number, identity: number) {
  const rng = mulberry32(Math.imul(identity, 0x9e3779b1) ^ 0x4b7a70e9);
  return clamp(0.28 + tier * 0.105 + (rng() - 0.5) * 0.44, 0.06, 0.98);
}

function rankedHazards(world: any, bot: any) {
  const top = bot.camY, bottom = top + LH;
  return world.monsters.filter((mob: any) =>
    mob.alive && mob.b !== "wind" && mob.kind !== "trash" && mob.kind !== "monkey" &&
    (mob.b !== "comet" || mob.st === "go") && mobInView(mob, top, bottom));
}

function rankedThreat(world: any, bot: any, hazards: any[], steer: number, skill: number) {
  const { contactWidth, contactHeight } = heroHitboxes(bot);
  const contactOffsetX = (PW - contactWidth) / 2;
  const gravity = GRAVITY * world.jumpScale * (bot.gravT > 0 ? 0.72 : 1);
  const steeringStep = world.step / STEP;
  const airFriction = AIR_FRIC ** steeringStep;
  const cap = bot.iceT > 0 ? MAX_VX * ICE_SPEED_MUL : MAX_VX;
  const acceleration = (bot.iceT > 0 ? ICE_ACCEL_MUL : 1) * steeringStep;
  const ahead = Math.round(5 + skill * 11);
  const collisionBoxes = hazards.filter(mob => Math.abs(mob.y - bot.y) < 135)
    .map(mob => ({ mob, box: mobBox(mob) }));
  const bullets = world.bullets.filter((bullet: any) => bullet.life > 0 && Math.abs(bullet.y - bot.y) < 135 &&
    bullet.y >= bot.camY && bullet.y <= bot.camY + LH);
  if (!collisionBoxes.length && !bullets.length) return ahead + 1;
  let x = bot.x, y = bot.y, vx = bot.vx, vy = bot.vy;
  const desired = steer * cap;
  for (let tick = 1; tick <= ahead; tick++) {
    const accel = (desired * vx < 0 ? TURN_ACCEL : ACCEL) * acceleration;
    vx = steer ? vx + clamp(desired - vx, -accel, accel) : vx * airFriction;
    x = mod(x + vx + PW / 2, LW) - PW / 2;
    const previousFeet = y + PH;
    vy = bot.bubbleLiftT > tick ? -BUBBLE_LIFT_SPEED : Math.min(vy + gravity, 6.5 * world.jumpScale);
    y += vy;
    const feet = y + PH;
    for (const { mob, box } of collisionBoxes) {
      if (mob.b === "pull") {
        const dx = wrapDx(mob.x + mob.w / 2 - x - PW / 2);
        if (Math.hypot(dx, mob.y + mob.h / 2 - y - PH / 2) < (mob.kind === "hole" ? 34 : 24)) return tick;
        continue;
      }
      const heat = mob.b === "heat" && mob.st === "attack";
      const padding = heat ? 12 : 2;
      const [left, top, width, height] = box;
      const stomp = vy > 0 && previousFeet <= top + 5 && !(mob.b === "puff" && mob.big) && !heat;
      if (stomp || feet < top - padding || feet - contactHeight > top + height + padding) continue;
      if (overlapsX(x + contactOffsetX, contactWidth, left + (mob.vx || 0) * tick - padding, width + 2 * padding)) return tick;
    }
    for (const bullet of bullets) {
      if (bullet.life < tick) continue;
      const bx = bullet.x + (bullet.vx || 0) * tick;
      const by = bullet.y + bullet.vy * tick + (bullet.g || 0) * tick * (tick - 1) / 2;
      if (by + 5 > feet - contactHeight && by < feet && overlapsX(x + contactOffsetX, contactWidth, bx - 2, 5)) return tick;
    }
  }
  return ahead + 1;
}

function rankedSteering(world: any, bot: any, hazards: any[], skill: number) {
  const feet = bot.y + PH;
  const gravity = GRAVITY * world.jumpScale * (bot.gravT > 0 ? 0.72 : 1);
  const velocity = bot.vy + gravity / 2;
  const speed = bot.iceT > 0 ? MAX_VX * ICE_SPEED_MUL : MAX_VX;
  const centre = bot.x + PW / 2;
  let bestScore = -Infinity;
  let steering = 0;
  for (const platform of world.platforms) {
    const gap = platform.y - feet;
    if (platform.broken || platform.y < bot.camY || platform.y > bot.camY + LH ||
        (platform.owner != null && platform.owner !== bot.id) || gap < -190 || (bot.vy >= 0 && gap < -2)) continue;
    const discriminant = velocity * velocity + 2 * gravity * gap;
    if (discriminant < 0) continue;
    const ticks = Math.max(1, Math.ceil((Math.sqrt(discriminant) - velocity) / gravity));
    if (ticks > 70) continue;
    const edge = LW - platform.w - 4;
    const sweep = platform.type === "move" ? mod(platform.x - 2 + ticks * platform.vx, edge * 2) : 0;
    const x = platform.type === "move" ? 2 + Math.min(sweep, edge * 2 - sweep) : platform.x;
    const dx = wrapDx(x + platform.w / 2 + bot.bias - centre);
    const toward = bot.vx * Math.sign(dx);
    const acceleration = (toward < 0 ? TURN_ACCEL : ACCEL) * world.step / STEP;
    const accelerateFor = clamp((speed - toward) / acceleration, 0, ticks);
    const reach = toward * accelerateFor + acceleration * accelerateFor * (accelerateFor + 1) / 2 +
      speed * (ticks - accelerateFor);
    if (Math.abs(dx) > Math.max(0, reach) + platform.w / 2 + 2) continue;
    const risk = hazards.some((mob: any) =>
      Math.abs(mob.y - platform.y) < 32 &&
      Math.abs(wrapDx(mob.x + mob.w / 2 - x - platform.w / 2)) < (mob.b === "pull" ? 40 : 24));
    const jump = platform.spring || platform.type === "bounce" || platform.type === "grav";
    const score = -gap - Math.abs(dx) * (0.7 - skill * 0.48)
      + (jump ? 12 + skill * 20 : 0) - (risk ? 15 + skill * 85 : 0);
    if (score <= bestScore) continue;
    bestScore = score;
    steering = clamp((dx - bot.vx * Math.min(ticks, 6)) / Math.max(6, ticks * 0.6), -1, 1);
  }
  return steering;
}

function rankedAbility(world: any, bot: any, hazards: any[], skill: number, threat: boolean) {
  if (!abReady(bot) || bot.teleN || bot.hookN || bot.rocketT || bot.poundT || bot.wallT) return false;
  const danger = threat && !invuln(bot) && bot.shieldT <= 0;
  const low = bot.vy > 1 && bot.y > bot.camY + LH * (0.85 - skill * 0.19);
  const ability = CHARS[bot.kind].ab;
  if (ability === "shield" || ability === "dome") return danger;
  if (ability === "overload") return !bot.grabT && bot.vy > 0 && hasLandablePlat(world, bot);
  if (ability === "wall") return danger || (skill > 0.5 && hazards.length > 1);
  if (ability === "pound") return skill > 0.45 && bot.vy > 0 &&
    hazards.some(mob => isTargetableMob(mob) && mob.y >= bot.y + PH && mob.y - bot.y - PH < 32 &&
      Math.abs(wrapDx(mob.x + mob.w / 2 - bot.x - PW / 2)) < PW / 2);
  if (bot.grabT > 0) return ability === "dash" || ability === "hook" || ability === "tele";
  if (ability === "hook") return low || (danger && bot.vy < 0) ||
    (skill > 0.6 && hazards.some(mob => isTargetableMob(mob) && mob.y < bot.y - 70));
  return low || (danger && (ability === "dash" || ability === "tele"));
}

type RankedSimSeat = { pid: number; slot: number; kind: number; bot: boolean; rankedBotId?: number };
export function rankedBots(seed: number, map: string, width: number, tier: number, seats: RankedSimSeat[], generation = WORLD_GEN) {
  LW = width;
  LH = 346;
  const world = createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map, generation, true);
  world.net = true;
  world.netRanked = true;
  world.pickupEvents = [];
  const spawn = [74, 22, 124, 48];
  const controls = new Map<number, { skill: number; after: number; steer: number }>();
  world.players = seats.map(seat => {
    const bot = newPlayer(seat.pid, seat.kind, makeLook(seat.kind, 'base', 'none'), spawn[seat.slot], !!seat.bot, world.legacyBalance, world.step);
    bot.remote = !seat.bot;
    if (seat.bot) {
      const skill = rankedBotSkill(tier, seat.rankedBotId ?? (seed ^ (seat.pid + 1)));
      bot.react = Math.round(lerp(9, 3, skill));
      bot.bias = (seat.slot % 2 ? -1 : 1) * (1 - skill) * 8;
      controls.set(bot.id, { skill, after: bot.react, steer: 0 });
    }
    return bot;
  });
  return {
    applyPlatformEvent(id: number, event: 'brk' | 'rst', kind?: string) {
      applyPlatformEvent(world, id, event, kind);
    },
    takePlatformBreaks() {
      const breaks: { id: number; kind: 'break' | 'lava' | 'bubble' | 'overload' }[] = [];
      for (const platform of world.platforms) {
        if (!platform.netTell) continue;
        platform.netTell = 0;
        if (platform.seq >= 0) breaks.push({ id: platform.seq, kind: platform.netKind || 'break' });
      }
      return breaks;
    },
    applyMobEvent(id: string) { applyMobEvent(world, id); },
    applyPickupEvent(kind: 'coin' | 'item', index: number, seq?: number) { applyPickupEvent(world, kind, index, seq); },
    applyWorldObject(event: NetWorldObject, restore: boolean) {
      applyNetWorldObject(world, event, restore);
    },
    takeWorldEvents() {
      const events: ({ e: 'mob'; id: string; pid: number } | { e: 'coin' | 'item'; seq: number; i: number; pid: number })[] = [];
      for (const mob of world.monsters) {
        if (mob.alive || (world.netObjects ? !mob.netGone : mob.netSent)) continue;
        mob.netGone = false;
        mob.netSent = true;
        events.push({ e: 'mob', id: mobNetId(mob), pid: -1 });
      }
      for (const pickup of world.pickupEvents) events.push({ ...pickup, i: -1 });
      world.pickupEvents.length = 0;
      return events;
    },
    step(remote: (number[] | null)[], dead: boolean[]) {
      const inputs: Record<number, unknown> = {};
      for (const p of world.players) {
        if (dead[p.id]) { p.alive = false; continue; }
        if (p.remote) {
          const state = remote[p.id];
          if (state) { p.x = state[0]; p.y = state[1]; p.camY = Math.min(p.camY, p.y - LH * 0.42); }
          continue;
        }
        if (!p.alive) continue;
        const control = controls.get(p.id)!;
        let ab = false;
        if (world.tick >= control.after) {
          const hazards = rankedHazards(world, p);
          const skill = control.skill;
          const steer = rankedSteering(world, p, hazards, skill);
          const horizon = Math.round(5 + skill * 11);
          let unsafe = rankedThreat(world, p, hazards, steer, skill);
          control.steer = steer;
          if (unsafe <= horizon && !invuln(p) && p.shieldT <= 0) {
            let best = unsafe;
            for (const alternative of [-1, 0, 1]) {
              const result = rankedThreat(world, p, hazards, alternative, skill);
              const score = result - Math.abs(steer - alternative) * (1.4 - skill);
              if (score <= best) continue;
              best = score;
              unsafe = result;
              control.steer = alternative;
            }
          }
          control.after = world.tick + p.react;
          ab = rankedAbility(world, p, hazards, skill, unsafe <= horizon);
        }
        inputs[p.id] = { dir: 0, ax: control.steer, ab };
      }
      tickWorld(world, inputs);
      return world.players.filter(p => !p.remote).map(p => ({
        pid: p.id, alive: p.alive, why: p.why,
        fx: world.netObjects && p.alive ? peerPosePacket(p, world.tick) : undefined,
        state: [p.x, p.y, p.vx, p.vy, p.face, p.alive ? 1 : 0, p.maxH,
          (p.abFx > 0 ? 1 : 0) | (p.squash > 3 ? 2 : 0) | (p.domeT > 0 || p.robotOverloadT > 0 ? 4 : 0) |
          (p.shieldT > 0 ? 8 : 0) | (p.rocketT > 0 ? 16 : 0) | (p.wall ? 32 : 0) | (p.dashT > 0 ? 64 : 0) |
          (p.poundT > 0 ? 128 : 0) | (p.wall < 0 ? 2048 : 0) | (p.wallT > 0 ? 8192 : 0) |
          (p.freezeT > 0 ? 512 : 0) | (p.magnetT > 0 ? 1024 : 0) | (p.bubbleLiftT > 0 ? 32768 : 0)],
      }));
    },
  };
}
