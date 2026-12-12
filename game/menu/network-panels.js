import { avatarArt, bindCenteredRail, bindCopy, bindScrollEdges, heroFragmentIcon, panelUI, portrait, stageArtUrl, textNode } from "./panel-ui.js";

const botTiers = ["wood", "stone", "copper", "silver", "gold", "diamond"];
const duelOutcomes = { win: "duel.victory", loss: "duel.defeat", draw: "duel.draw" };
const duelRewardArt = { coin: "menu/art/tasks/coin.png", boost: "menu/art/shop/start-boost.png" };

export function createDuelPanel(shell) {
  const screen = document.getElementById("duels-screen");
  const scroll = screen.querySelector(".match-scroll");
  const historySpace = screen.querySelector(".duel-history-space");
  const track = screen.querySelector(".duel-history-track");
  const totals = screen.querySelector("#duel-totals");
  const totalPlayed = screen.querySelector("#duel-total-played");
  const totalWins = screen.querySelector("#duel-total-wins");
  const progress = screen.querySelector("#duel-progress");
  const wins = screen.querySelector("#duel-wins");
  const milestones = screen.querySelector("#duel-milestones");
  const reset = screen.querySelector("#duel-reset");
  const history = screen.querySelector("#duel-history");
  const status = screen.querySelector("#duel-status");
  const retry = screen.querySelector("#duel-history-retry");
  const ui = panelUI(shell);
  let renderedData;
  let renderedLanguage;
  let renderedSecondsLeft;
  let rowStep = 0;
  let rowGap = 0;
  let historyStart = -1;
  let historyLanguage;
  let renderedEntries = [];
  let dateFormat;
  let canLoadMore = false;
  let replayPosition = null;
  let openingReplay = false;

  const updateHistoryEdges = bindScrollEdges(scroll, renderHistory);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let settleTimer;
  let settledTop = 0;
  let touchingHistory = false;

  function scheduleHistorySettle() {
    clearTimeout(settleTimer);
    if (!touchingHistory) settleTimer = setTimeout(settleHistory, 150);
  }

  scroll.addEventListener("scroll", () => {
    scroll.toggleAttribute("data-history-scrolling", true);
    scheduleHistorySettle();
  }, { passive: true });
  scroll.addEventListener("scrollend", settleHistory);
  scroll.addEventListener("touchstart", () => {
    touchingHistory = true;
    clearTimeout(settleTimer);
  }, { passive: true });
  const finishHistoryTouch = event => {
    touchingHistory = event.touches.length > 0;
    scheduleHistorySettle();
  };
  scroll.addEventListener("touchend", finishHistoryTouch, { passive: true });
  scroll.addEventListener("touchcancel", finishHistoryTouch, { passive: true });
  const historySize = new ResizeObserver(fitHistory);
  historySize.observe(historySpace);

  function alignedTop(top) {
    const end = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
    return Math.min(end, Math.max(0, Math.round(top / rowStep) * rowStep));
  }

  function settleHistory() {
    clearTimeout(settleTimer);
    if (screen.hidden || !rowStep || !scroll.clientHeight || touchingHistory) return;
    const current = scroll.scrollTop;
    const moved = current - settledTop;
    let top = alignedTop(current);
    if (top === settledTop && Math.abs(moved) >= rowGap) {
      top = alignedTop(settledTop + Math.sign(moved) * rowStep);
    }
    if (Math.abs(top - current) <= 0.5) {
      settledTop = top;
      scroll.removeAttribute("data-history-scrolling");
    } else if (reducedMotion.matches) {
      settledTop = top;
      scroll.scrollTop = top;
      scroll.removeAttribute("data-history-scrolling");
    } else {
      scroll.scrollTo({ top, behavior: "smooth" });
    }
  }

  function fitHistory() {
    if (screen.hidden || !rowStep || !historySpace.clientHeight) return;
    const rows = Math.max(1, Math.floor((historySpace.clientHeight + rowGap) / rowStep));
    const size = (rows * rowStep - rowGap) + "px";
    if (scroll.style.blockSize === size) return;
    scroll.style.blockSize = size;
    settledTop = alignedTop(scroll.scrollTop);
    scroll.scrollTop = settledTop;
    updateHistoryEdges();
  }

  retry.addEventListener("click", () => {
    scroll.focus({ preventScroll: true });
    shell.loadOlderDuels(renderedData?.historyCursor, true);
  });

  history.addEventListener("click", async event => {
    const button = event.target.closest("[data-duel-replay]");
    if (!button || openingReplay) return;
    openingReplay = true;
    button.disabled = true;
    const matchId = button.dataset.duelReplay;
    const row = historyStart + Array.from(history.children).indexOf(button.closest("li"));
    const offset = row * rowStep - scroll.scrollTop;
    try {
      if (await shell.openDuelReplay(matchId)) replayPosition = { matchId, offset };
    } finally {
      openingReplay = false;
      button.disabled = false;
    }
  });

  function render() {
    const { data, loading, error, historyError } = shell.duels();
    const language = shell.language();
    const entries = data?.history ?? [];
    const message = error || (historyError ? ui.text("duel.progress_unavailable") :
      data && !entries.length ? ui.text("duel.history_empty") : "");
    if (status.textContent !== message) status.textContent = message;
    retry.hidden = !historyError;
    if (scroll.getAttribute("aria-busy") !== String(loading)) scroll.setAttribute("aria-busy", String(loading));
    const secondsLeft = data ? Math.max(0, Math.ceil((data.resetsAt - Date.now()) / 1000)) : null;
    if (secondsLeft !== renderedSecondsLeft || language !== renderedLanguage) {
      renderedSecondsLeft = secondsLeft;
      if (secondsLeft === null) {
        reset.textContent = "";
      } else {
        const time = [Math.floor(secondsLeft / 3600), Math.floor(secondsLeft / 60) % 60, secondsLeft % 60]
          .map(value => String(value).padStart(2, "0")).join(":");
        reset.textContent = ui.text("duel.reset_in", { time });
      }
    }
    const wasReady = canLoadMore;
    canLoadMore = Boolean(data?.historyCursor && !loading && !historyError);
    if (data === renderedData && language === renderedLanguage) {
      if (canLoadMore && !wasReady) renderHistory();
      return;
    }
    if (language !== renderedLanguage) {
      dateFormat = new Intl.DateTimeFormat(language, {
        month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow",
      });
    }
    renderedData = data;
    renderedLanguage = language;

    totals.hidden = !data?.totals;
    totalPlayed.textContent = ui.number(data?.totals?.duels);
    totalWins.textContent = ui.number(data?.totals?.wins);
    const goals = data?.milestones ?? [];
    const finalGoal = goals.at(-1)?.goal || 1;
    progress.hidden = !goals.length;
    wins.max = finalGoal;
    const filled = Math.min(data?.wins ?? 0, finalGoal);
    wins.value = filled;
    const coinGoal = goals.find(milestone => milestone.icon === "coin")?.goal ?? 0;
    wins.style.setProperty("--duel-green-stop", Math.min(100, 100 * coinGoal / Math.max(1, filled)) + "%");
    milestones.replaceChildren(...goals.map(({ goal, icon, reached }) => {
      const item = document.createElement("li");
      const art = duelRewardArt[icon];
      const symbol = art ? new Image(34, 34) : heroFragmentIcon();
      if (art) {
        symbol.src = stageArtUrl(art);
        symbol.alt = "";
      } else {
        symbol.classList.add("duel-fragment");
        symbol.append(textNode("span", "?"));
      }
      item.append(symbol, textNode("span", ui.number(goal), "duel-goal"));
      item.dataset.rewardIcon = icon || "mystery";
      item.style.left = (100 * goal / finalGoal) + "%";
      const goalLabel = ui.text(reached ? "duel.goal_reached" : "duel.goal", { n: ui.number(goal) });
      item.setAttribute("aria-label", icon ? goalLabel + ". " + ui.text("duel.reward_" + icon) : goalLabel);
      item.toggleAttribute("data-reached", reached);
      return item;
    }));
    renderHistory();
  }

  function replayControl(id) {
    return Array.from(history.querySelectorAll("[data-duel-replay]")).find(button => button.dataset.duelReplay === id);
  }

  function renderHistory() {
    if (!rowStep || !scroll.clientHeight || screen.hidden) return;
    const entries = renderedData?.history ?? [];
    const size = Math.max(0, entries.length * rowStep - rowGap) + "px";
    if (track.style.blockSize !== size) track.style.blockSize = size;

    const overscan = 2;
    const top = Math.max(0, scroll.scrollTop);
    const lastVisible = Math.ceil((top + scroll.clientHeight) / rowStep);
    const first = Math.max(0, Math.floor(top / rowStep) - overscan);
    const visible = entries.slice(first, lastVisible + overscan);
    if (first !== historyStart || renderedLanguage !== historyLanguage || visible.length !== renderedEntries.length ||
      visible.some((entry, index) => entry !== renderedEntries[index])) {
      const focused = history.contains(document.activeElement) && document.activeElement.dataset.duelReplay;
      historyStart = first;
      historyLanguage = renderedLanguage;
      renderedEntries = visible;
      history.style.insetBlockStart = (first * rowStep) + "px";
      history.replaceChildren(...visible.map(buildHistoryRow));
      if (focused) (replayControl(focused) ?? scroll).focus({ preventScroll: true });
    }
    if (canLoadMore && lastVisible >= entries.length - 2) shell.loadOlderDuels(renderedData?.historyCursor);
  }

  function buildHistoryRow({ id, outcome, opponent, finishedAt, height, opponentHeight, replayPid }, index) {
    const row = document.createElement("li");
    const identity = document.createElement("div");
    const details = textNode("div", "", "duel-history-details");
    const result = textNode("strong", ui.text(duelOutcomes[outcome]), "duel-history-outcome");
    const name = textNode("span", opponent, "duel-history-opponent");
    name.dir = "auto";
    const date = new Date(finishedAt);
    const time = textNode("time", dateFormat.format(date));
    time.dateTime = date.toISOString();
    identity.append(result, name);
    details.append(time);
    if (height != null && opponentHeight != null) {
      const own = ui.meters(height), rival = ui.meters(opponentHeight);
      const metres = textNode("span", own + " · " + rival, "duel-history-height");
      metres.setAttribute("aria-label", ui.text("duel.history_height", { own, rival }));
      details.append(metres);
    }
    row.dataset.outcome = outcome;
    row.setAttribute("aria-posinset", String(historyStart + index + 1));
    row.setAttribute("aria-setsize", String(renderedData?.totals?.duels ?? -1));
    row.append(identity, details);
    if (id && replayPid != null) {
      const watch = textNode("button", "", "menu-button menu-button--compact duel-watch");
      watch.type = "button";
      watch.dataset.duelReplay = id;
      watch.setAttribute("aria-label", ui.text("duel.replay_watch"));
      watch.title = ui.text("duel.replay_watch");
      row.append(watch);
    }
    return row;
  }
  return { screen, open() {
    const style = getComputedStyle(screen);
    rowGap = parseFloat(style.getPropertyValue("--duel-history-gap"));
    rowStep = parseFloat(style.getPropertyValue("--duel-history-row")) + rowGap;
    render();
    fitHistory();
    const at = replayPosition ? (renderedData?.history?.findIndex(item => item.id === replayPosition.matchId) ?? -1) : -1;
    renderHistory();
    let top = 0;
    if (at >= 0) {
      const offset = Math.min(Math.max(0, replayPosition.offset), scroll.clientHeight - rowStep + rowGap);
      top = at * rowStep - offset;
    }
    settledTop = alignedTop(top);
    scroll.scrollTop = settledTop;
    scroll.removeAttribute("data-history-scrolling");
    updateHistoryEdges();
    if (replayPosition) replayControl(replayPosition.matchId)?.focus({ preventScroll: true });
    replayPosition = null;
  }, close() {
    clearTimeout(settleTimer);
    touchingHistory = false;
    scroll.removeAttribute("data-history-scrolling");
  }, tick: render };
}

export function createDuelReplayControls(shell, leave) {
  const controls = document.getElementById("duel-replay-controls");
  const players = document.getElementById("duel-replay-players");
  const time = document.getElementById("duel-replay-time");
  const seek = document.getElementById("duel-replay-seek");
  const toggle = document.getElementById("duel-replay-toggle");
  const back = document.getElementById("duel-replay-back");
  const ui = panelUI(shell);
  let signature = "";
  let scrubbing = false;

  const clock = ms => {
    const seconds = Math.floor(ms / 1000);
    return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  };
  const showTime = (elapsed, duration) => { time.textContent = clock(elapsed) + " / " + clock(duration); };
  seek.addEventListener("input", () => {
    scrubbing = true;
    showTime(Number(seek.value), Number(seek.max));
  });
  seek.addEventListener("change", () => {
    shell.seekDuelReplay(Number(seek.value));
    scrubbing = false;
  });
  toggle.addEventListener("click", () => shell.toggleDuelReplay());
  back.addEventListener("click", leave);
  players.addEventListener("click", event => {
    const button = event.target.closest("[data-replay-player]");
    if (button) shell.followDuelReplay(Number(button.dataset.replayPlayer));
  });

  return {
    focus: () => back.focus({ preventScroll: true }),
    tick(visible) {
      const state = visible ? shell.duelReplay() : null;
      controls.hidden = !state;
      if (!state) { signature = ""; scrubbing = false; return; }
      if (!scrubbing) {
        seek.max = state.duration;
        seek.value = Math.round(state.elapsed);
        showTime(state.elapsed, state.duration);
      }
      const label = ui.text(state.playing ? "play.pause" : state.elapsed >= state.duration ? "results.restart" : "duel.replay_play");
      if (toggle.textContent !== label) toggle.textContent = label;
      const key = JSON.stringify([shell.language(), state.players.map(({ pid, name }) => [pid, name])]);
      if (signature !== key) {
        signature = key;
        players.replaceChildren(...state.players.map(({ pid, name }) => {
          const button = textNode("button", name, "duel-replay-player");
          button.type = "button";
          button.dataset.replayPlayer = pid;
          button.append(textNode("span", ""));
          return button;
        }));
      }
      state.players.forEach(({ pid, height, alive }, index) => {
        const button = players.children[index];
        button.setAttribute("aria-pressed", String(pid === state.focus));
        button.disabled = !alive;
        button.lastElementChild.textContent = ui.meters(height);
      });
    },
  };
}

export function createMatchPanel(game, shell) {
  const screen = document.getElementById("match-screen");
  const scroll = screen.querySelector(".match-scroll");
  const updateScrollEdges = bindScrollEdges(scroll);
  const find = id => screen.querySelector("#" + id);
  const net = game.net;
  const ui = panelUI(shell);
  const form = find("match-join");
  const code = find("match-join-code");
  const codeError = find("match-code-error");
  const share = find("match-room-code");
  const start = find("match-start");
  const startNote = find("match-start-note");
  const retryCode = find("match-retry-code");
  const mapPicker = find("match-map-picker");
  const mapRail = find("match-map-rail");
  const mapArrows = mapPicker.querySelectorAll("[data-map-step]");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const playerList = find("match-player-list");
  const resetCopy = bindCopy(find("match-copy"), () => share.value, find("match-copy-status"), ui);
  let signature = "";
  let roomCode = "";
  let outcome = "";
  let mapState = "";
  let roomMap = "";
  let pendingMap = "";
  const centerMap = bindCenteredRail(mapRail, selectMap);

  function prioritizeMapImage(image) {
    image.fetchPriority = "high";
    image.loading = "eager";
  }

  function renderMaps(room, maps, host, editable) {
    const options = host ? maps : maps.filter(map => map.id === room.map);
    const next = JSON.stringify([shell.language(), room.instance, options.map(map => [map.id, map.name, map.available]), editable]);
    const rebuild = next !== mapState;
    if (!rebuild && roomMap === room.map) return;
    roomMap = room.map;
    if (rebuild) {
      mapState = next;
      pendingMap = "";
      const focused = document.activeElement?.dataset.matchMap;
      const items = options.map(map => {
        const card = textNode("button", "", "match-map-card");
        card.type = "button";
        card.dataset.matchMap = map.id;
        card.disabled = !editable || !map.available;
        const image = new Image(960, 320);
        image.alt = "";
        if (map.id === roomMap) prioritizeMapImage(image);
        else image.loading = "lazy";
        image.decoding = "async";
        image.draggable = false;
        image.src = stageArtUrl("menu/art/map-previews/panoramas/" + map.id + ".webp");
        card.append(image, textNode("span", ui.text("map." + map.id + ".name")));
        return card;
      });
      mapRail.replaceChildren(...items);
      for (const button of mapArrows) {
        button.hidden = options.length <= 1;
        button.disabled = !editable;
      }
      if (focused && editable) items.find(card => card.dataset.matchMap === focused && !card.disabled)?.focus({ preventScroll: true });
    }
    for (const card of mapRail.children) {
      const selected = card.dataset.matchMap === roomMap;
      card.setAttribute("aria-pressed", String(selected));
      if (selected) prioritizeMapImage(card.firstElementChild);
    }
    if (!pendingMap || pendingMap === roomMap) {
      pendingMap = "";
      centerMap(mapRail.querySelector('[aria-pressed="true"]'), rebuild || reducedMotion.matches ? "auto" : "smooth");
    }
  }

  function selectMap(card, focus = false) {
    if (!card || card.disabled || !net.isHost() || net.st !== "online" || net.room?.phase !== "lobby") return;
    prioritizeMapImage(card.firstElementChild);
    if (focus) card.focus({ preventScroll: true });
    centerMap(card, reducedMotion.matches ? "auto" : "smooth");
    const id = card.dataset.matchMap;
    if (id === (pendingMap || net.room.map)) return;
    pendingMap = id;
    net.chooseMap(id);
  }

  function stepMap(step, focus) {
    const cards = [...mapRail.querySelectorAll("button:enabled")];
    if (cards.length < 2) return;
    const current = cards.findIndex(card => card.dataset.matchMap === (pendingMap || net.room?.map));
    selectMap(cards[(current + step + cards.length) % cards.length], focus);
  }

  function render() {
    const room = net.room;
    const host = net.isHost();
    const online = net.st === "online";
    const playing = room && room.phase !== "lobby";
    const own = net.mePlayer();
    const hasOpponent = room?.players.some(player => player.pid !== net.you && (player.bot || player.on));
    const waiting = room?.players.some(player => player.pid !== net.you && player.on && !player.bot && !player.ready);
    const maps = room ? shell.maps().filter(map => map.available || map.id === room.map) : [];
    const showOtherSkins = shell.settings().showOtherPlayerSkins;
    const key = JSON.stringify([shell.language(), room, net.st, net.err, maps.map(map => [map.id, map.name, map.available]), outcome, showOtherSkins]);
    if (signature === key) return;
    signature = key;
    screen.toggleAttribute("data-in-room", Boolean(room));
    const missing = !room && outcome === "NOT_FOUND";
    find("match-home").hidden = !!room || missing;
    retryCode.hidden = !missing;
    find("match-lobby").hidden = !room;
    start.hidden = !room;
    startNote.hidden = true;
    const connecting = net.st === "connecting" || net.st === "reconnecting" || outcome === "pending";
    find("match-status").textContent = missing ? ui.text("err.not_found")
      : connecting ? ui.text("net.connecting") : ui.sentence(net.err || (outcome ? shell.text("err.connection") : ""));
    find("match-create").disabled = connecting;
    form.querySelector("button").disabled = outcome === "pending";
    if (!room) {
      roomCode = "";
      mapState = "";
      pendingMap = "";
      resetCopy();
      updateScrollEdges();
      return;
    }
    if (room.code !== roomCode) {
      roomCode = room.code;
      share.value = roomCode;
      resetCopy();
      scroll.scrollTop = 0;
    }
    find("match-player-count").textContent = ui.number(room.players.length) + " / 4";
    const focusedBot = document.activeElement?.dataset.botTier;
    const rows = [...room.players].sort((a, b) => a.slot - b.slot).map(player => {
      const me = player.pid === net.you;
      const row = textNode("li", "", "match-player");
      row.toggleAttribute("data-bot", Boolean(player.bot));
      const hero = shell.heroes().find(character => character.index === player.kind);
      const name = me ? ui.text("lobby.you") : (player.bot ? ui.text("lobby.bot_named", { n: player.slot }) : player.name);
      const copy = textNode("div", "", "match-player-copy");
      copy.append(textNode("span", name));
      if (player.bot && host && online && !playing) {
        const level = document.createElement("select");
        level.className = "match-bot-tier";
        level.dataset.botTier = String(player.pid);
        level.setAttribute("aria-label", ui.text("lobby.bot_difficulty") + " · " + name);
        botTiers.forEach((tier, value) => {
          const option = textNode("option", ui.text("league." + tier));
          option.value = String(value);
          level.append(option);
        });
        level.value = String(player.botTier ?? 0);
        copy.append(level);
      } else {
        const label = player.bot && botTiers[player.botTier] ? "league." + botTiers[player.botTier]
          : player.bot || player.ready ? "net.ready" : player.on ? "net.wait" : "social.offline";
        copy.append(textNode("small", ui.text(label)));
      }
      const id = hero?.id || "pilot";
      const image = portrait(id, 42);
      if (me || showOtherSkins) image.style.filter = shell.heroSkinFilter(id, player.skin);
      row.append(image, copy);
      if (host && !me && !playing) {
        const remove = textNode("button", "×", "menu-button menu-button--compact menu-button--danger match-remove");
        remove.type = "button";
        remove.dataset.kick = String(player.pid);
        remove.setAttribute("aria-label", ui.text("social.remove") + " · " + name);
        row.append(remove);
      }
      return row;
    });
    playerList.replaceChildren(...rows);
    if (focusedBot) rows.find(row => row.querySelector("select")?.dataset.botTier === focusedBot)
      ?.querySelector("select")?.focus({ preventScroll: true });
    find("match-add-bot").hidden = !host || room.players.length >= 4 || playing;
    find("match-friends").hidden = room.players.filter(player => player.bot || player.on).length >= 4 || playing;
    find("match-hero").disabled = !online || playing;
    renderMaps(room, maps, host, host && online && !playing);
    start.disabled = !online || playing || (host && (!hasOpponent || waiting));
    start.firstElementChild.textContent = ui.text(host ? "lobby.start" : own?.ready ? "lobby.ready" : "lobby.set_ready");
    if (host && online && !playing && (!hasOpponent || waiting)) {
      startNote.textContent = ui.text(hasOpponent ? "lobby.waiting_ready" : "lobby.minimum_players");
      startNote.hidden = false;
    }
    start.dataset.netAction = host ? "net:start" : "net:ready";
    updateScrollEdges();
  }

  code.addEventListener("input", () => {
    code.value = code.value.replace(/\D/g, "").slice(0, 4);
    codeError.textContent = "";
    code.removeAttribute("aria-invalid");
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!/^\d{4}$/.test(code.value)) {
      codeError.textContent = ui.text("lobby.code_format");
      code.setAttribute("aria-invalid", "true");
      code.focus();
      return;
    }
    code.removeAttribute("aria-invalid");
    code.blur();
    game.audioUnlock();
    outcome = "pending";
    net.join(code.value, undefined, (room, error) => {
      outcome = room ? "" : error || "error";
      render();
      if (outcome === "NOT_FOUND" && !screen.hidden) retryCode.focus({ preventScroll: true });
    });
    render();
  });
  retryCode.addEventListener("click", () => {
    net.err = "";
    outcome = "";
    code.value = "";
    render();
    code.focus();
  });
  find("match-create").addEventListener("click", () => {
    outcome = "";
    game.audioUnlock();
    game.tap("net:create");
    render();
  });
  find("match-add-bot").addEventListener("click", () => game.tap("net:addbot"));
  find("match-friends").addEventListener("click", () => game.tap("net:friends"));
  mapRail.addEventListener("click", event => selectMap(event.target.closest("[data-match-map]")));
  for (const button of mapArrows) button.addEventListener("click", () => stepMap(Number(button.dataset.mapStep), false));
  mapRail.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const forward = (event.key === "ArrowRight") !== (document.documentElement.dir === "rtl");
    stepMap(forward ? 1 : -1, true);
  });
  playerList.addEventListener("click", event => {
    const button = event.target.closest("button[data-kick]");
    if (button && net.isHost()) game.tap("net:kick" + button.dataset.kick);
  });
  playerList.addEventListener("change", event => {
    const level = event.target.closest("select[data-bot-tier]");
    if (level) net.chooseBotTier(Number(level.dataset.botTier), Number(level.value));
  });
  start.addEventListener("click", () => {
    game.audioUnlock();
    if (start.dataset.netAction) game.tap(start.dataset.netAction);
  });
  return { screen, open() {
    signature = "";
    outcome = "";
    codeError.textContent = "";
    code.removeAttribute("aria-invalid");
    render();
  }, tick: render, back() {
    if (!net.room) return false;
    game.tap("net:leave");
    render();
    return true;
  } };
}

export function createFriendsPanel(game, shell) {
  const screen = document.getElementById("friends-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const add = find("friends-add");
  const addDialog = find("friends-add-dialog");
  const removeDialog = find("friends-remove-dialog");
  const form = find("friends-add-form");
  const input = find("friends-code-input");
  const send = form.querySelector('button[type="submit"]');
  const ownCode = find("friends-own-code");
  const resetCopy = bindCopy(find("friends-copy"), () => ownCode.textContent, find("friends-copy-feedback"), ui);
  const formError = find("friends-form-error");
  const empty = find("friends-empty");
  const tools = find("friends-tools");
  const friendTab = find("friends-tab-friends");
  const requestTab = find("friends-tab-requests");
  const friendList = find("friends-list");
  const requestList = find("friends-request-list");
  const template = document.getElementById("friend-card-template");
  let pane = "friends";
  let selectedPeer = "";
  let signature = "";
  let opener = null;

  function friendRow(peer, busy) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector(".friend-name").textContent = peer.name;
    row.querySelector(".friend-avatar img").src = avatarArt(peer.avatar ?? "profile");
    const status = peer.kind === "incoming" ? "social.row_incoming" : peer.kind === "outgoing"
      ? "social.row_outgoing" : peer.online ? "social.online" : "social.offline";
    row.querySelector(".friend-note").textContent = ui.text(status);
    const primary = row.querySelector(".friend-primary");
    primary.hidden = peer.kind !== "incoming" && (peer.kind === "outgoing" || !peer.online);
    primary.disabled = busy;
    primary.dataset.friendAction = peer.kind === "incoming" ? "accept" : "invite";
    primary.dataset.peer = peer.id;
    primary.firstElementChild.textContent = ui.text(peer.kind === "incoming" ? "social.accept" : "social.invite");
    const secondary = row.querySelector(".friend-secondary");
    secondary.classList.toggle("friend-remove", !peer.kind);
    secondary.disabled = busy;
    secondary.dataset.friendAction = "remove";
    secondary.dataset.peer = peer.id;
    secondary.dataset.name = peer.name;
    secondary.dataset.kind = peer.kind || "";
    secondary.firstElementChild.textContent = peer.kind ? ui.text("league.cancel") : "×";
    secondary.setAttribute("aria-label", ui.text(peer.kind ? "league.cancel" : "social.remove") + " · " + peer.name);
    return row;
  }

  function render() {
    const state = shell.friends();
    const { data, busy, loading, live } = state;
    const message = shell.message() || (!data ? ui.text(loading ? "social.loading" : "social.unavailable") : "");
    const key = JSON.stringify([shell.language(), pane, data, busy, live, message]);
    if (signature === key) return;
    signature = key;
    find("friends-feedback").textContent = message;
    add.disabled = !data || busy;
    ownCode.textContent = data?.code || "";
    find("friends-referral").hidden = !data?.referral;
    const friends = data?.friends || [];
    const requests = data?.requests || [];
    const showEmpty = !!data && pane === "friends" && !friends.length;
    empty.hidden = !showEmpty;
    if (showEmpty && add.parentElement !== empty) empty.append(add);
    if (!showEmpty && add.parentElement !== tools) tools.append(add);
    find("friends-requests-empty").hidden = !data || requests.length > 0;
    friendList.replaceChildren(...friends.map(peer => friendRow(peer, busy)));
    requestList.replaceChildren(...requests.map(peer => friendRow(peer, busy)));
    find("friends-panel").hidden = pane !== "friends";
    find("friends-requests").hidden = pane !== "requests";
    for (const [tab, active] of [[friendTab, pane === "friends"], [requestTab, pane === "requests"]]) {
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }
  }

  function setPane(next) {
    pane = next;
    screen.querySelector(".friends-scroll").scrollTop = 0;
    render();
  }

  friendTab.addEventListener("click", () => setPane("friends"));
  requestTab.addEventListener("click", () => setPane("requests"));
  screen.querySelector(".friends-tabs").addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    setPane(event.key === "Home" ? "friends" : event.key === "End" ? "requests" : pane === "friends" ? "requests" : "friends");
    (pane === "friends" ? friendTab : requestTab).focus();
  });
  add.addEventListener("click", () => {
    input.value = "";
    input.removeAttribute("aria-invalid");
    formError.hidden = true;
    send.disabled = true;
    resetCopy();
    opener = add;
    addDialog.showModal();
  });
  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    formError.hidden = true;
    send.disabled = !/^[a-z\d-]{4,16}$/i.test(input.value.trim());
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!shell.friendAction("request", input.value.trim())) {
      formError.textContent = ui.text("social.invalid_code");
      formError.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    addDialog.close();
    setPane("requests");
  });
  find("friends-referral").addEventListener("click", () => game.tap("friend:referral"));
  find("friends-add-cancel").addEventListener("click", () => {
    input.blur();
    addDialog.close();
  });
  find("friends-remove-cancel").addEventListener("click", () => removeDialog.close());
  find("friends-remove-confirm").addEventListener("click", () => {
    if (selectedPeer) shell.friendAction("remove", selectedPeer);
    removeDialog.close();
    render();
  });
  screen.addEventListener("click", event => {
    const button = event.target.closest("button[data-friend-action]:enabled");
    if (!button) return;
    const { peer, friendAction, kind } = button.dataset;
    if (friendAction === "remove" && !kind) {
      opener = button;
      selectedPeer = peer;
      find("friends-remove-title").textContent = ui.text("social.remove_confirm") + " " + button.dataset.name;
      removeDialog.showModal();
    } else {
      shell.friendAction(friendAction, peer);
      render();
    }
  });
  for (const dialog of [addDialog, removeDialog]) {
    dialog.addEventListener("close", () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    });
  }
  return { screen, open() { signature = ""; setPane("friends"); }, tick: render,
    close() { for (const dialog of [addDialog, removeDialog]) if (dialog.open) dialog.close(); } };
}
