/* Compiled with the shared game world by build-ranked-sim.js. */
const RANKED_BOT_DIFFICULTY = [
  { reaction: 7, precision: 6, takeoff: 2, hazardLookahead: 10, detours: false },
  { reaction: 6, precision: 8, takeoff: 4, hazardLookahead: 12, detours: false },
  { reaction: 4, precision: 11, takeoff: 13, hazardLookahead: 28, detours: true },
  { reaction: 3, precision: 14, takeoff: 25, hazardLookahead: 53, detours: true },
  { reaction: 1, precision: 16, takeoff: 33, hazardLookahead: 64, detours: true },
  { reaction: 1, precision: 18, takeoff: 36, hazardLookahead: 64, detours: true },
] as const;
type RankedBotDifficulty = (typeof RANKED_BOT_DIFFICULTY)[number];

function rankedHazards(world: any, bot: any) {
  const top = bot.camY, bottom = top + LH;
  return world.monsters.filter((mob: any) => mob.alive && mobInView(mob, top, bottom));
}

function rankedReflect(x: number, vx: number, ticks: number, min: number, max: number) {
  const width = max - min;
  if (width <= 0) return min;
  const travel = mod(x - min + vx * ticks, width * 2);
  return min + Math.min(travel, width * 2 - travel);
}

const RANKED_FLIGHT_TICKS = 64;
const RANKED_FORECAST_INTERVAL = 5;

type RankedObstacle = { box: number[]; padding: number; behavior: string; stompable: boolean };
type RankedForecast = { tick: number; frames: RankedObstacle[][] };

function rankedForecast(world: any, takeoff: number): RankedForecast {
  // Run the real platform and enemy updates in an isolated copy with stationary players.
  const active = world.players.filter((p: any) => p.isBot && p.alive);
  const near = (y: number) => active.some((p: any) => Math.abs(p.y - y) < 280);
  const platforms = new Map<any, any>();
  const copyPlatform = (platform: any) => {
    if (!platform) return null;
    if (!platforms.has(platform)) platforms.set(platform, { ...platform });
    return platforms.get(platform);
  };
  const monsters = world.monsters.filter((mob: any) => mob.alive && mob.b !== "wind" && near(mob.y))
    .map((mob: any) => ({ ...mob, home: copyPlatform(mob.home) }));
  const prediction = {
    ...world, nextY: -Infinity, netObjects: null,
    platforms: [...platforms.values()], monsters,
    players: world.players.map((p: any) => ({ ...p, remote: true })),
    bullets: world.bullets.filter((b: any) => near(b.y)).map((b: any) => ({ ...b })),
    coins: [], items: [], particles: [], abilityShots: [],
  };
  const frames: RankedObstacle[][] = [];
  const horizon = RANKED_FLIGHT_TICKS + takeoff + RANKED_FORECAST_INTERVAL;
  if (!monsters.length && !prediction.bullets.length) {
    return { tick: world.tick, frames: Array.from({ length: horizon + 1 }, () => []) };
  }
  for (let t = 0; t <= horizon; t++) {
    const obstacles: RankedObstacle[] = [];
    for (const mob of prediction.monsters) {
      if (!mob.alive) continue;
      const heat = mob.b === "heat" && mob.st === "attack";
      const padding = heat ? heatRingRadius(mob) : mob.b === "pull" ? 11 : 2;
      const box = mobBox(mob);
      if (mob.kind === "blob") {
        const head = blobTopBox(mob);
        box[3] += box[1] - head[1];
        box[1] = head[1];
      }
      obstacles.push({ box, padding, behavior: mob.b,
        stompable: !heat && mob.b !== "pull" && !(mob.b === "puff" && mob.big) });
    }
    for (const bullet of prediction.bullets) {
      if (bullet.life > 0) obstacles.push({ box: [bullet.x - 1, bullet.y, 3, 4], padding: 2,
        behavior: "bullet", stompable: false });
    }
    frames.push(obstacles);
    if (t < horizon) tickWorld(prediction, {});
  }
  return { tick: world.tick, frames };
}

function rankedLandingReward(platform: any, spring: boolean) {
  if (spring || platform.type === "bubble") return 43;
  if (platform.type === "bounce" || platform.type === "grav") return 30;
  if (platform.type === "lava") return 13;
  return 0;
}

function rankedContestedLanding(bot: any, platform: any, x: number, when: number, nearby: any[]) {
  const fragile = platform.type === "break" || platform.type === "bubble" || platform.type === "lava";
  return nearby.some(peer => {
    const gap = platform.y - peer.y - PH;
    if (gap < -3 || gap > 70 || peer.vy <= 0 || !fragile && peer.robotOverloadT <= 0) return false;
    const approach = Math.max(1, Math.ceil(gap / Math.max(1, peer.vy)));
    if (approach > 14 || approach > when || approach === when && peer.id > bot.id) return false;
    const peerX = mod(peer.x + peer.vx * approach + PW / 2, LW) - PW / 2;
    return overlapsX(peerX, PW, x, platform.w);
  });
}

function rankedRiseSteer(world: any, bot: any, forecast: RankedObstacle[][]) {
  const { startY, distance, duration, tick, kind } = bot.abilityRise;
  const remaining = duration - tick;
  const feet = startY - distance + PH;
  const rune = kind === "rune";
  const platforms = world.platforms.filter((platform: any) => !platform.broken && platform.owner == null &&
    (rune ? platform.y <= feet && platform.y >= feet - 78 : platform.y >= feet && platform.y < feet + 144));
  if (!platforms.length || remaining > 33) return 0;

  const { contactWidth, contactHeight } = heroHitboxes(bot);
  const room = contactWidth / 2;
  let best = -Infinity, steer = 0;
  for (const platform of platforms) {
    const time = remaining + Math.min(20, rune ? 10 : Math.ceil(Math.sqrt((platform.y - feet) / GRAVITY)));
    const center = platform.x + platform.w / 2;
    for (const fraction of [0, -0.3, 0.3]) {
      const target = center + platform.w * fraction;
      const dx = wrapDx(target - bot.x - PW / 2);
      const danger = forecast[time].some(obstacle => {
        const [left, top, width, height] = obstacle.box, pad = obstacle.padding;
        if (rune && obstacle.behavior !== "pull") return false;
        return top - pad < platform.y + 10 && top + height + pad > feet - contactHeight &&
          overlapsX(target - room, contactWidth, left - pad, width + pad * 2);
      });
      const score = (rune ? rankedLandingReward(platform, platform.spring) : 0) -
        Math.abs(platform.y - feet) * 0.6 - Math.abs(dx) - (danger ? 175 : 0);
      if (score <= best) continue;
      best = score;
      steer = clamp((dx - bot.vx * Math.min(remaining, 6)) / Math.max(4, remaining * 0.7), -1, 1);
    }
  }
  return steer;
}

function rankedTakeoffRisk(bot: any, platform: any, spring: boolean, after: number, forecast: RankedObstacle[][], takeoff: number) {
  const { contactHeight } = heroHitboxes(bot);
  const bubble = platform.type === "bubble";
  const robot = bot.robotOverloadT > after + 1;
  const protection = Math.max(bot.invT, bot.rocketT, bot.dashT, bot.domeT, bot.shieldT,
    bot.knightGuardT, bot.robotOverloadT);
  const cap = MAX_VX * (robot ? ROBOT_OVERLOAD_MOVE : platform.type === "ice" ? ICE_SPEED_MUL : 1);
  const step = robot ? ROBOT_OVERLOAD_JUMP_RATE : 1;
  const jump = spring ? SPRING_V : platform.type === "bounce" ? -7.3 : platform.type === "lava" ? -6.7 :
    platform.type === "grav" ? -6.3 : bubble ? -BUBBLE_LIFT_SPEED : JUMP_V;
  const gravity = GRAVITY * (robot ? ROBOT_OVERLOAD_GRAVITY : platform.type === "grav" ? 0.72 : 1);
  const checks = [];
  let feet = platform.y, vy = jump * (robot ? ROBOT_OVERLOAD_LAUNCH : 1);
  for (let t = 0; t <= takeoff; t++) {
    const time = after + t;
    if (t && (!bubble || robot)) vy = Math.min(0, vy + gravity * step);
    if (t) feet += vy * step;
    if (protection > time) {
      checks.push([]);
      continue;
    }
    const ranges: { left: number; width: number }[] = [];
    for (const hazard of forecast[time]) {
      const [left, top, width, height] = hazard.box, pad = hazard.padding;
      if (feet >= top - pad && feet - contactHeight < top + height + pad) {
        ranges.push({ left: left - pad, width: width + 2 * pad });
      }
    }
    checks.push(ranges);
  }
  if (!checks.some(ranges => ranges.length)) return () => 0;

  const { contactWidth } = heroHitboxes(bot);
  const offset = (PW - contactWidth) / 2;
  return (x: number, vx: number) => {
    let latest = 0;
    for (const steer of [0, -0.5, 0.5, -1, 1]) {
      let cx = x, vel = vx, t = 0;
      for (; t <= takeoff; t++) {
        if (t) {
          const target = steer * cap;
          const accel = vel * target < 0 ? TURN_ACCEL : ACCEL;
          vel = steer ? vel + clamp(target - vel, -accel, accel) : vel * AIR_FRIC;
          cx += vel * step;
          if (bot.wallT > after + t) cx = clamp(cx, 0, LW - PW);
          else if (cx < -PW) cx += LW;
          else if (cx > LW) cx -= LW;
        }
        if (checks[t].some(range => overlapsX(cx + offset, contactWidth, range.left, range.width))) break;
      }
      if (t > takeoff) return 0;
      latest = Math.max(t, latest);
    }
    return 160 - latest * 2;
  };
}

function rankedPlan(world: any, bot: any, hazards: any[], difficulty: RankedBotDifficulty, forecast: RankedObstacle[][]) {
  const bottom = bot.camY + LH;
  const platforms = world.platforms.filter((platform: any) => !platform.broken && platform.y <= bottom &&
    platform.y >= bot.y - 235 && (platform.owner == null || platform.owner === bot.id));
  const nearby = world.players.filter((peer: any) => peer !== bot && peer.alive && !peer.abilityRise &&
    !peer.hookN && !peer.teleN && !peer.rocketT && Math.abs(peer.y - bot.y) < 130);
  const winds = hazards.filter(mob => mob.b === "wind");
  const bonuses = world.items.filter((item: any) => !item.taken && Math.abs(item.y - bot.y) < 200 &&
    (item.kind === "rocket" || item.kind === "shield"));
  const { contactWidth, contactHeight, pickupWidth, pickupHeight } = heroHitboxes(bot);
  const offset = (PW - contactWidth) / 2;
  const pickupOffset = (PW - pickupWidth) / 2;
  const powered = bot.robotPoweredJump;
  const baseStep = powered ? ROBOT_OVERLOAD_JUMP_RATE : 1;
  const projected = [];
  let feet = bot.y + PH, vy = bot.vy;
  for (let tick = 1; tick <= RANKED_FLIGHT_TICKS && feet <= bottom + PH; tick++) {
    const ice = bot.iceT > tick;
    const rocket = bot.rocketT >= tick, bubble = bot.bubbleLiftT >= tick;
    const step = rocket || bubble ? 1 : baseStep;
    const gravity = GRAVITY * (bot.gravT > tick ? 0.72 : 1) * (powered ? ROBOT_OVERLOAD_GRAVITY : 1);
    const previousFeet = feet;
    vy = rocket ? -8.2 : bubble ? -BUBBLE_LIFT_SPEED : Math.min(vy + gravity * step, 6.5);
    feet += vy * step - (step > 1 && vy < 6.5 ? gravity * step * (step - 1) / 2 : 0);
    if (bubble && bot.bubbleLiftT === tick) vy = bot.bubbleJumpV;
    const landings = vy <= 0 ? [] : platforms
      .filter(platform => previousFeet <= platform.y + 3 && feet >= platform.y && !(platform.lifeT > 0 && platform.lifeT <= tick))
      .map(platform => {
        const x = platform.type === "move" ? rankedReflect(platform.x, platform.vx, tick, 2, LW - platform.w - 2) : platform.x;
        const contested = rankedContestedLanding(bot, platform, x, tick, nearby);
        return { platform, x, contested, rise: new Map<boolean, (x: number, vx: number) => number>() };
      });
    const protectedNow = Math.max(bot.invT, bot.rocketT, bot.dashT, bot.domeT, bot.shieldT,
      bot.knightGuardT, bot.robotOverloadT) > tick;
    const hitRanges: { x: number; width: number }[] = [];
    if (!protectedNow && tick <= difficulty.hazardLookahead) {
      for (const hazard of forecast[tick]) {
        const [left, top, width, height] = hazard.box, padding = hazard.padding;
        const stomp = hazard.stompable && vy > 0 && (hazard.behavior === "snake" ? previousFeet <= top + height / 2
          : previousFeet <= top + 5 || feet < top + 8);
        if (stomp || feet < top - padding || feet - contactHeight > top + height + padding) continue;
        hitRanges.push({ x: left - padding, width: width + padding * 2 });
      }
    }
    const wind = winds.reduce((sum, mob) => Math.abs(mob.baseY + mob.h / 2 - (feet - PH / 2)) < WIND_HALF_H
      ? sum + mob.dir * WIND_PUSH : sum, 0);
    const boost = (bot.robotOverloadT > tick ? ROBOT_OVERLOAD_MOVE : 1);
    const items = bonuses.filter(item =>
      item.y - BONUS_PICKUP_OFFSET + BONUS_PICKUP_SIZE > feet - pickupHeight && item.y - BONUS_PICKUP_OFFSET < feet);
    projected.push({ feet, step, landings, hitRanges, items, wind,
      cap: MAX_VX * boost * (ice ? ICE_SPEED_MUL : 1), accel: boost * (ice ? ICE_ACCEL_MUL : 1) });
  }

  const steps = difficulty.precision;
  let best = -Infinity, bestSteer = 0, safeFor = 0;
  let hasLanding = false;
  function evaluate(steer: number, initial: number, hold: number) {
    let x = bot.x, vx = bot.vx, score = -335 - Math.abs(initial), bonus = 0, safety = projected.length;
    let landed = false;
    for (let i = 0; i < projected.length; i++) {
      const { step, cap, accel, wind, landings, hitRanges, items } = projected[i];
      const input = i < hold ? initial : steer;
      const target = input * cap;
      const adjust = (target * vx < 0 ? TURN_ACCEL : ACCEL) * accel;
      vx = input ? clamp(vx + clamp(target - vx, -adjust, adjust), -cap, cap) : vx * AIR_FRIC;
      vx = clamp(vx + wind, -Math.max(cap, MAX_VX * 1.3), Math.max(cap, MAX_VX * 1.3));
      x += vx * step;
      if (bot.wallT > i + 1) x = clamp(x, 0, LW - PW);
      else if (x < -PW) x += LW;
      else if (x > LW) x -= LW;
      if (hitRanges.some(hit => overlapsX(x + offset, contactWidth, hit.x, hit.width))) {
        safety = i;
        score = -900 + i * 4;
        break;
      }
      for (const item of items) {
        if (!overlapsX(x + pickupOffset, pickupWidth, item.x - BONUS_PICKUP_OFFSET, BONUS_PICKUP_SIZE)) continue;
        if (item.kind === "rocket") {
          score = (bot.baseY ?? 0) - projected[i].feet + 180 - i;
          landed = true;
          break;
        }
        bonus = Math.max(bonus, bot.shieldT > 100 ? 10 : 42);
      }
      if (landed) break;
      const landing = landings.find(({ platform, x: left }) => overlapsX(x + LAND_PAD_X, PW - LAND_PAD_X * 2, left, platform.w));
      if (!landing) continue;
      const { platform, x: left, rise, contested } = landing;
      const centerError = Math.abs(wrapDx(x + PW / 2 - left - platform.w / 2 - bot.bias));
      const spring = platform.spring && centerError < PW / 2 + 5;
      if (!rise.has(spring)) rise.set(spring, rankedTakeoffRisk(bot, platform, spring, i + 1, forecast, difficulty.takeoff));
      const risk = rise.get(spring)!(x, vx);
      score = (bot.baseY ?? 0) - platform.y + rankedLandingReward(platform, spring)
        - i * 0.48 - centerError * 0.8 - Math.abs(vx) * 2 + bonus - risk - (contested ? 65 : 0);
      landed = true;
      break;
    }
    if (score <= best) return;
    best = score;
    bestSteer = initial;
    safeFor = safety;
    hasLanding = landed;
  }
  for (let control = -steps; control <= steps; control++) {
    evaluate(control / steps, control / steps, 0);
  }
  if (difficulty.detours && best < 10) {
    for (const initial of [-1, 0, 1]) {
      for (let control = -steps; control <= steps; control += 3) evaluate(control / steps, initial, 8);
    }
  }
  return { steer: bestSteer, threat: safeFor < 12, landing: hasLanding };
}

function rankedAbility(world: any, bot: any, hazards: any[], threat: boolean) {
  if (!abReady(bot) || bot.teleN || bot.hookN || bot.rocketT || bot.poundT || bot.wallT) return false;
  const danger = threat && !invuln(bot) && bot.shieldT <= 0;
  const low = bot.vy > 1 && bot.y > bot.camY + LH * 0.72;
  const ability = CHARS[bot.kind].ab;
  if (ability === "shield" || ability === "dome") return danger;
  if (ability === "overload" || ability === "pound" || ability === "tele") {
    // Keep the opening charge for the first hazards. Leaving overload off at the start
    // also lets everyone on the shared starting platform get their first bounce.
    const opening = ability === "pound" ? 68 : 83;
    return bot.maxH >= opening * PX_PER_M || (danger && world.tick > 10);
  }
  if (ability === "wall") return danger || bot.stallT > 95 || hazards.some(mob =>
    isTargetableMob(mob) && mob.y < bot.y && mob.y > bot.y - 115);
  if (bot.grabT > 0) return ability === "dash" || ability === "hook" || ability === "tele";
  if (ability === "hook") {
    const target = hookTarget(world, bot);
    return !!target && (low || danger || (target.mob || target.pl).y < bot.y - 62);
  }
  return low || danger || (ability === "dash" && bot.vy > -0.5 && bot.vy < 1.25);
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
  const difficulty = RANKED_BOT_DIFFICULTY[tier] ?? RANKED_BOT_DIFFICULTY[0];
  const controls = new Map<number, { after: number; steer: number }>();
  let forecast: RankedForecast | undefined;
  world.players = seats.map(seat => {
    const bot = newPlayer(seat.pid, seat.kind, makeLook(seat.kind, 'base', 'none'), spawn[seat.slot], !!seat.bot);
    bot.remote = !seat.bot;
    if (seat.bot) {
      const identity = seat.rankedBotId ?? (seed ^ (seat.pid + 1));
      const random = mulberry32(Math.imul(identity, 0x9e3779b1) ^ 0x4b7a70e9);
      bot.react = difficulty.reaction;
      bot.bias = (random() - 0.5) * difficulty.reaction;
      controls.set(bot.id, { after: Math.floor(random() * bot.react), steer: 0 });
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
          if (state) {
            [p.x, p.y, p.vx, p.vy] = state;
            p.camY = Math.min(p.camY, p.y - LH * 0.42);
          }
          continue;
        }
        if (!p.alive) continue;
        const control = controls.get(p.id)!;
        let ab = false;
        if (world.tick >= control.after) {
          const hazards = rankedHazards(world, p);
          if (!forecast || world.tick - forecast.tick >= RANKED_FORECAST_INTERVAL) {
            forecast = rankedForecast(world, difficulty.takeoff);
          }
          const frames = forecast.frames.slice(world.tick - forecast.tick);
          control.after = world.tick + p.react;
          if (p.abilityRise) {
            control.steer = rankedRiseSteer(world, p, frames);
          } else {
            const plan = rankedPlan(world, p, hazards, difficulty, frames);
            control.steer = p.wall ? -p.wall : plan.steer;
            ab = rankedAbility(world, p, hazards, plan.threat || !plan.landing);
          }
        }
        inputs[p.id] = { dir: 0, ax: control.steer, ab };
      }
      tickWorld(world, inputs);
      return world.players.filter(p => !p.remote).map(p => ({
        pid: p.id, alive: p.alive, why: p.why,
        fx: world.netObjects && p.alive ? peerPosePacket(p) : undefined,
        state: [p.x, p.y, p.vx, p.vy, p.face, p.alive ? 1 : 0, p.maxH,
          (p.abFx > 0 ? 1 : 0) | (p.squash > 3 ? 2 : 0) | (p.domeT > 0 || p.robotOverloadT > 0 ? 4 : 0) |
          (p.shieldT > 0 ? 8 : 0) | (p.rocketT > 0 ? 16 : 0) | (p.wall ? 32 : 0) | (p.dashT > 0 ? 64 : 0) |
          (p.poundT > 0 ? 128 : 0) | (p.wall < 0 ? 2048 : 0) | (p.wallT > 0 ? 8192 : 0) |
          (p.freezeT > 0 ? 512 : 0) | (p.magnetT > 0 ? 1024 : 0) | (p.bubbleLiftT > 0 ? 32768 : 0)],
      }));
    },
  };
}
