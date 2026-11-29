/* Compiled with the shared game world by build-ranked-sim.js. */
const RECOVERY_LIMIT = 1000 * PX_PER_M;
const RECOVERY_CHANCE = [0.45, 0.60, 0.70, 0.80, 0.95, 1];
const BASELINE_SECONDS = [84, 82, 80, 78, 76, 74];
const REACTION_TICKS = [5, 4, 3, 2, 1, 1];

function rankedSteering(world: any, bot: any) {
  const feet = bot.y + PH;
  const gravity = bot.gravT > 0 ? GRAVITY * 0.72 : GRAVITY;
  const velocity = bot.vy + gravity / 2;
  const speed = bot.iceT > 0 ? MAX_VX * ICE_SPEED_MUL : MAX_VX;
  const centre = bot.x + PW / 2;
  let bestScore = -Infinity;
  let steering = 0;
  for (const platform of world.platforms) {
    const gap = platform.y - feet;
    if (platform.broken || platform.y > bot.camY + LH || gap < -190 || (bot.vy >= 0 && gap < -2)) continue;
    const discriminant = velocity * velocity + 2 * gravity * gap;
    if (discriminant < 0) continue;
    const ticks = Math.max(1, Math.ceil((Math.sqrt(discriminant) - velocity) / gravity));
    if (ticks > 70) continue;
    const edge = LW - platform.w - 4;
    const sweep = platform.type === "move" ? mod(platform.x - 2 + ticks * platform.vx, edge * 2) : 0;
    const x = platform.type === "move" ? 2 + Math.min(sweep, edge * 2 - sweep) : platform.x;
    const dx = wrapDx(x + platform.w / 2 - centre);
    const toward = bot.vx * Math.sign(dx);
    const acceleration = toward < 0 ? TURN_ACCEL : ACCEL;
    const accelerateFor = clamp((speed - toward) / acceleration, 0, ticks);
    const reach = toward * accelerateFor + acceleration * accelerateFor * (accelerateFor + 1) / 2 +
      speed * (ticks - accelerateFor);
    if (Math.abs(dx) > Math.max(0, reach) + platform.w / 2 + 2) continue;
    const risk = world.monsters.some((mob: any) => mob.alive && mob.b !== "wind" &&
      Math.abs(mob.y - platform.y) < 32 &&
      Math.abs(wrapDx(mob.x + mob.w / 2 - x - platform.w / 2)) < (mob.b === "pull" ? 40 : 24));
    const jump = platform.spring || platform.type === "bounce" || platform.type === "grav";
    const score = -gap - Math.abs(dx) * 0.2 + (jump ? 28 : 0) - (risk ? 44 : 0);
    if (score <= bestScore) continue;
    bestScore = score;
    steering = clamp((dx - bot.vx * Math.min(ticks, 6)) / Math.max(6, ticks * 0.6), -1, 1);
  }
  return bestScore > -Infinity ? steering : botDir(bot, world);
}

function rankedRecovery(bot: any) {
  bot.rocketT = 36;
  bot.invT = Math.max(bot.invT, 50);
  bot.freezeT = bot.grabT = bot.poundT = 0;
  bot.grabMob = null;
}

export function rankedBots(seed: number, map: string, width: number, tier: number, seats: { pid: number; slot: number; kind: number; bot: boolean }[]) {
  LW = width;
  LH = 346;
  const world = createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map);
  world.net = true;
  const spawn = [74, 22, 124, 48];
  const recoveryRng = mulberry32(seed ^ 0x4b7a70e9);
  const recovery = new Set(seats.filter(seat => seat.bot && recoveryRng() < RECOVERY_CHANCE[tier]).map(seat => seat.pid));
  world.players = seats.map(seat => {
    const bot = newPlayer(seat.pid, seat.kind, makeLook(seat.kind, 'base', 'none'), spawn[seat.slot], !!seat.bot);
    bot.remote = !seat.bot;
    bot.react = REACTION_TICKS[tier];
    bot.bias = (seat.slot % 2 ? -1 : 1) * (5 - tier) * 2;
    return bot;
  });
  const reactions = world.players.map(() => 0);
  return {
    step(remote: (number[] | null)[], dead: boolean[]) {
      const inputs: Record<number, unknown> = {};
      const pace = Math.min(RECOVERY_LIMIT, RECOVERY_LIMIT * world.tick * STEP / BASELINE_SECONDS[tier]);
      for (const p of world.players) {
        if (dead[p.id]) { p.alive = false; continue; }
        if (p.remote) {
          const state = remote[p.id];
          if (state) { p.x = state[0]; p.y = state[1]; p.camY = Math.min(p.camY, p.y - LH * 0.42); }
          continue;
        }
        if (!p.alive) continue;
        // A short lift catches up a bot that stalls or falls behind the baseline.
        if (recovery.has(p.id) && p.maxH < RECOVERY_LIMIT && !p.rocketT && !p.hookN && !p.teleN &&
          (p.stallT > 110 || p.maxH < pace - (24 - tier * 2) * PX_PER_M)) rankedRecovery(p);
        if (world.tick % p.react === 0) reactions[p.id] = rankedSteering(world, p);
        inputs[p.id] = { dir: 0, ax: reactions[p.id], ab: botWantsAb(world, p) };
      }
      tickWorld(world, inputs);
      for (const p of world.players) {
        if (p.alive || dead[p.id] || !recovery.has(p.id) || p.maxH >= RECOVERY_LIMIT) continue;
        // Scheduled eliminations come from the room. Only terrain mistakes can be recovered here.
        p.alive = true;
        if (p.why === "fall") rankedRecovery(p);
        else { p.shieldT = 20; p.invT = Math.max(p.invT, 50); }
        p.why = "";
      }
      return world.players.filter(p => !p.remote).map(p => ({
        pid: p.id, alive: p.alive,
        state: [p.x, p.y, p.vx, p.vy, p.face, p.alive ? 1 : 0, p.maxH,
          (p.abFx > 0 ? 1 : 0) | (p.squash > 3 ? 2 : 0) | (p.domeT > 0 ? 4 : 0) |
          (p.shieldT > 0 ? 8 : 0) | (p.rocketT > 0 ? 16 : 0) | (p.dashT > 0 ? 64 : 0) |
          (p.freezeT > 0 ? 512 : 0) | (p.magnetT > 0 ? 1024 : 0) | (p.bubbleLiftT > 0 ? 32768 : 0)],
      }));
    },
  };
}
