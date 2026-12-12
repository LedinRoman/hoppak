type DuelReplayFrame = [number, number, number, number, number, number, number, number, number, number[] | null];
type DuelReplayPose = {
  t: number; x: number; y: number; vx: number; vy: number; f: number; a: number; m: number; ps: number;
  fx: number[] | null; landAt?: number; landY?: number;
};
type DuelReplayEvent =
  | { e: "dead"; pid: number; why?: string }
  | { e: "brk" | "rst"; id: number; k: string }
  | { e: "mob"; id: string; restore?: boolean; fxAt?: number }
  | { e: "coin" | "item"; i: number; seq?: number; restore?: boolean }
  | { e: "shuriken"; shots: [number, number, number, number, number, number][] };
type DuelReplayData = {
  version: number;
  seed: number; map: string; g: string; lw: number; duration: number;
  players: { pid: number; slot: number; name: string; kind: number; stars?: number; skin?: HeroSkinStyle; samples: DuelReplayFrame[] }[];
  events: [number, DuelReplayEvent][];
};
type DuelReplayInterpolator = (world: ReturnType<typeof createWorld>, player: ReturnType<typeof newPlayer>,
  samples: DuelReplayPose[], at: number) => void;

function createDuelReplay(data: DuelReplayData, ownPid: number, interpolate: DuelReplayInterpolator) {
  let elapsed = 0;
  let playing = true;
  let eventCursor = 0;
  const eliminated = new Set<number>();
  const actors = data.players;
  let focus = actors.some(actor => actor.pid === ownPid) ? ownPid : actors[0].pid;

  function makeWorld() {
    const first = actors[0].kind;
    const w = createWorld(data.seed, "solo", first, makeLook(first, "base", "none"), data.map, data.g, true);
    w.net = w.netDuel = true;
    w.mode = "squad";
    w.players = actors.map((actor, i) => Object.assign(
      newPlayer(i, actor.kind, makeLook(actor.kind, "base", "none", actor.skin), NET_XS[actor.slot], false, w.legacyBalance, w.step,
        w.legacyHeroAbilities ? 0 : actor.stars),
      { pid: actor.pid, name: actor.name, remote: true },
    ));
    return w;
  }

  let w = makeWorld();
  const stepMs = w.step * 1000;
  const tracks = actors.map(actor => {
    const poses: DuelReplayPose[] = [{ t: 0, x: NET_XS[actor.slot], y: -PH, vx: 0, vy: 0, f: 1, a: 1, m: 0, ps: 0, fx: null }];
    for (const [t, x, y, vx, vy, f, a, m, ps, fx] of actor.samples) {
      const previous = poses[poses.length - 1];
      const previousLandAge = previous.fx?.[PEER_LAND_AGE] ?? 0;
      const landAge = fx?.[PEER_LAND_AGE] || 0;
      const landY = fx?.[PEER_LAND_Y];
      const landAt = !landAge ? undefined
        : previousLandAge > 0 && landAge >= previousLandAge && previous.landY === landY
          ? previous.landAt
          : Math.max(Math.min(previous.t + 1, t), t - (landAge - 1) * stepMs);
      const pose = { t, x, y, vx, vy, f, a, m, ps, fx, landAt, landY };
      if (previous.t === t) poses[poses.length - 1] = pose;
      else poses.push(pose);
    }
    return poses;
  });

  function moveActors(at: number) {
    w.peerRenderTime = at;
    for (let index = 0; index < tracks.length; index++) {
      const track = tracks[index];
      let low = 0, high = track.length;
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (track[mid].t <= at) low = mid;
        else high = mid;
      }
      const player = w.players[index];
      const pose = track[low];
      player.alive = Boolean(pose.a) && !eliminated.has(player.pid);
      interpolate(w, player, track.slice(low, low + 2), at);
    }
    generateUntil(w, Math.min(...w.players.map((p: ReturnType<typeof newPlayer>) => p.camY)) - 80);
  }

  function applyEvents(at: number) {
    while (eventCursor < data.events.length && data.events[eventCursor][0] <= at) {
      const [time, event] = data.events[eventCursor++];
      if (event.e === "dead") {
        eliminated.add(event.pid);
        const player = w.players[actors.findIndex(actor => actor.pid === event.pid)];
        if (player) { player.alive = false; player.why = event.why || "fall"; }
      } else if (event.e === "brk" || event.e === "rst") {
        applyPlatformEvent(w, event.id, event.e, event.k);
      } else if (event.e === "mob") {
        if (w.netObjects) applyNetWorldObject(w, event, !!event.restore, Math.max(0, Math.round(((event.fxAt ?? at) - at) / stepMs)));
        else if (!event.restore) applyMobEvent(w, event.id);
      } else if (event.e === "coin" || event.e === "item") {
        if (w.netObjects && event.seq != null) applyNetWorldObject(w, { e: event.e, seq: event.seq }, !!event.restore);
        else if (!event.restore) applyPickupEvent(w, event.e, event.i, event.seq);
      } else if (event.e === "shuriken") {
        for (const [x, y, dx, dy, duration, delay] of event.shots) {
          const tick = Math.floor(time / stepMs) + delay;
          if (w.tick <= tick + duration + 5) w.abilityShots.push({ x, y, dx, dy, duration, linger: 5, tick });
        }
      }
    }
  }

  function frameAt(at: number) {
    moveActors(at);
    applyEvents(at);
    const watched = w.players[actors.findIndex(actor => actor.pid === focus)];
    const survivor = w.players.find((p: ReturnType<typeof newPlayer>) => p.alive);
    if (!watched.alive && survivor) focus = survivor.pid;
    w.cameraY = (!watched.alive && survivor ? survivor : watched).camY;
  }

  function seek(ms: number) {
    if (!Number.isFinite(ms)) return;
    elapsed = clamp(ms, 0, data.duration);
    eventCursor = 0;
    eliminated.clear();
    w = makeWorld();
    w.tick = Math.floor(elapsed / stepMs);
    frameAt(elapsed);
  }
  seek(0);

  return {
    ownPid,
    world: () => w,
    advance(ms: number) {
      if (!playing) return;
      elapsed = Math.min(elapsed + ms, data.duration);
      while ((w.tick + 1) * stepMs <= elapsed) {
        frameAt((w.tick + 1) * stepMs);
        tickWorld(w, []);
      }
      frameAt(elapsed);
      if (elapsed >= data.duration) playing = false;
    },
    seek,
    toggle() {
      if (elapsed >= data.duration) { seek(0); playing = true; }
      else playing = !playing;
    },
    follow(pid: number) {
      const player = w.players[actors.findIndex(actor => actor.pid === pid)];
      if (player?.alive) { focus = pid; w.cameraY = player.camY; }
    },
    controls: () => ({
      elapsed, duration: data.duration, playing, focus,
      players: actors.map((actor, index) => ({
        pid: actor.pid, name: actor.pid === ownPid ? t('lobby.you') : actor.name,
        alive: w.players[index].alive, height: metersOf(w.players[index]),
      })),
    }),
  };
}
