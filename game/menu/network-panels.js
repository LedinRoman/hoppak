import { bindCopy, panelUI, portrait, textNode } from "./panel-ui.js";

export function createMatchPanel(game, shell) {
  const screen = document.getElementById("match-screen");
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
  const mapPicker = find("match-map");
  const playerList = find("match-player-list");
  const resetCopy = bindCopy(find("match-copy"), () => share.value, find("match-copy-status"), ui);
  let signature = "";
  let roomCode = "";
  let outcome = "";

  function render() {
    const room = net.room;
    const host = net.isHost();
    const online = net.st === "online";
    const playing = room && room.phase !== "lobby";
    const own = net.mePlayer();
    const hasOpponent = room?.players.some(player => player.pid !== net.you && (player.bot || player.on));
    const waiting = room?.players.some(player => player.pid !== net.you && player.on && !player.bot && !player.ready);
    const maps = room ? shell.maps().filter(map => map.available || map.id === room.map) : [];
    const key = JSON.stringify([shell.language(), room, net.st, net.err, maps.map(map => [map.id, map.name]), outcome]);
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
      resetCopy();
      return;
    }
    if (room.code !== roomCode) {
      roomCode = room.code;
      share.value = roomCode;
      resetCopy();
      screen.querySelector(".match-scroll").scrollTop = 0;
    }
    find("match-player-count").textContent = ui.number(room.players.length) + " / 4";
    const rows = [...room.players].sort((a, b) => a.slot - b.slot).map(player => {
      const me = player.pid === net.you;
      const row = textNode("li", "", "match-player");
      const hero = shell.heroes()[player.kind];
      const name = me ? ui.text("lobby.you") : (player.bot ? ui.text("lobby.bot_named", { n: player.slot }) : player.name);
      const copy = textNode("div", "", "match-player-copy");
      copy.append(textNode("span", name), textNode("small", ui.text(player.bot || player.ready ? "net.ready" : player.on ? "net.wait" : "social.offline")));
      row.append(portrait(hero?.id || "pilot", 42), copy);
      if (host && !me && !playing) {
        const remove = textNode("button", "×", "menu-button match-remove");
        remove.type = "button";
        remove.dataset.kick = String(player.pid);
        remove.setAttribute("aria-label", ui.text("social.remove") + " · " + name);
        row.append(remove);
      }
      return row;
    });
    playerList.replaceChildren(...rows);
    find("match-add-bot").hidden = !host || room.players.length >= 4 || playing;
    find("match-friends").hidden = room.players.length >= 4 || playing;
    find("match-hero").firstElementChild.textContent = ui.text("lobby.hero_label", { name: shell.heroes()[game.getSave().char].name });
    find("match-hero").disabled = !online || playing;
    mapPicker.replaceChildren(...maps.map(map => new Option(ui.text("map." + map.id + ".name"), map.id)));
    mapPicker.value = room.map;
    mapPicker.disabled = !host || !online || playing;
    start.disabled = !online || playing || (host && (!hasOpponent || waiting));
    start.firstElementChild.textContent = ui.text(host ? "lobby.start" : own?.ready ? "lobby.ready" : "lobby.set_ready");
    if (host && online && !playing && (!hasOpponent || waiting)) {
      startNote.textContent = ui.text(hasOpponent ? "lobby.waiting_ready" : "lobby.minimum_players");
      startNote.hidden = false;
    }
    start.dataset.netAction = host ? "net:start" : "net:ready";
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
  find("match-hero").addEventListener("click", () => game.tap("net:hero"));
  find("match-friends").addEventListener("click", () => game.tap("net:friends"));
  mapPicker.addEventListener("change", () => net.chooseMap(mapPicker.value));
  playerList.addEventListener("click", event => {
    const button = event.target.closest("button[data-kick]");
    if (button && net.isHost()) game.tap("net:kick" + button.dataset.kick);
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
