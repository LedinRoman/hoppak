/* Compiled with the shared game world by build-ranked-sim.js. */
export function rankedBots(seed: number, map: string, width: number, tier: number, seats: { pid: number; slot: number; kind: number; bot: boolean }[]) {
  LW = width;
  LH = 346;
  const world = createWorld(seed, 'solo', 0, makeLook(0, 'base', 'none'), map);
  world.net = true;
  const spawn = [74, 22, 124, 48];
  world.players = seats.map(seat => {
    const bot = newPlayer(seat.pid, seat.kind, makeLook(seat.kind, 'base', 'none'), spawn[seat.slot], !!seat.bot);
    bot.remote = !seat.bot;
    bot.react = [13, 10, 7, 5, 3, 2][tier];
    bot.bias = (seat.slot % 2 ? -1 : 1) * (7 - tier) * 4;
    return bot;
  });
  const steers = [17, 13, 9, 6, 5, 0];
  const reactions = world.players.map(() => 0);
  return {
    step(remote: (number[] | null)[], dead: boolean[]) {
      const inputs: Record<number, unknown> = {};
      for (const p of world.players) {
        if (dead[p.id]) p.alive = false;
        if (p.remote) {
          const state = remote[p.id];
          if (state) { p.x = state[0]; p.y = state[1]; p.camY = Math.min(p.camY, p.y - LH * 0.42); }
          continue;
        }
        // Beginners hesitate on some jumps. Upper leagues keep aiming and use the normal hero abilities.
        if (world.tick % p.react === 0) reactions[p.id] = botDir(p, world);
        const hesitating = (world.tick + 29 * p.id) % 91 < steers[tier];
        inputs[p.id] = { dir: hesitating ? 0 : reactions[p.id], ax: 0,
          ab: tier >= 2 && botWantsAb(world, p) };
      }
      tickWorld(world, inputs);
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
