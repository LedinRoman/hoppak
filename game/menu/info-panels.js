import { createResultsReward } from "./results-reward.js";
import { avatarArt, bindScrollEdges, heroFragmentIcon, panelUI, portrait, textNode } from "./panel-ui.js";

function avatarLabel(ui, { id, goal }) {
  if (goal != null) return ui.text("duel.avatar_goal", { n: ui.number(goal) });
  return ui.text(id === "profile" ? "profile.default_avatar" : "league." + id.slice(7));
}

export function createProfilePanel(game, shell) {
  const screen = document.getElementById("profile-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const avatarPortrait = find("profile-portrait");
  const cup = find("profile-league-cup");
  let signature = "";

  function render() {
    const data = shell.account();
    const { best, coins } = game.getSave();
    const message = shell.message();
    const key = JSON.stringify([data, best, coins, shell.language(), message]);
    if (signature === key) return;
    signature = key;
    find("profile-name").textContent = data.temporary ? ui.text("profile.temporary") : data.name;
    const portraitSrc = avatarArt(data.avatar);
    if (avatarPortrait.getAttribute("src") !== portraitSrc) avatarPortrait.src = portraitSrc;
    find("profile-league").hidden = !data.league;
    if (data.league) {
      const cupArt = avatarArt("league:" + data.league.tier);
      if (cup.getAttribute("src") !== cupArt) cup.src = cupArt;
      find("profile-league-tier").textContent = ui.text("league." + data.league.tier);
      find("profile-league-rating").textContent = ui.text("league.points", { n: ui.number(data.league.rating) });
    }
    const level = data.progression;
    find("profile-level").textContent = level ? ui.text("progression.level", { n: ui.number(level.level) }) : "—";
    find("profile-experience").hidden = !level;
    if (level) {
      const bar = find("profile-xp-bar");
      bar.max = level.xpForNextLevel || 1;
      bar.value = level.xpForNextLevel ? level.xpInLevel : 1;
      find("profile-xp-total").textContent = ui.number(level.xp) + " XP";
      find("profile-xp-next").textContent = level.xpForNextLevel == null ? ui.text("progression.max")
        : shell.text("progression.xp_remaining", { n: ui.number(Math.max(0, level.xpForNextLevel - level.xpInLevel)) });
    }
    find("profile-best").textContent = data.reconnect ? "—" : ui.meters(best);
    const balance = find("profile-coins");
    if (data.reconnect) balance.textContent = "—";
    else ui.balance(balance, coins);
    const auth = find("profile-auth");
    auth.hidden = !data.login && !data.logout;
    auth.classList.toggle("menu-button--play", data.login);
    auth.dataset.screen = data.logout ? "profile-logout" : "profile-login";
    auth.firstElementChild.textContent = ui.text(data.logout ? "profile.logout" : "profile.telegram_sign_in");
    find("profile-login-note").hidden = !data.login;
    const status = find("profile-auth-status");
    status.textContent = ui.sentence(message);
    status.hidden = !message;
  }

  return {
    screen,
    open() { signature = ""; screen.querySelector(".profile-scroll").scrollTop = 0; render(); },
    tick: render,
  };
}

export function createAvatarPanel(game, shell) {
  const screen = document.getElementById("profile-avatars-screen");
  const defaultGrid = screen.querySelector("#profile-default-avatar-option");
  const leagues = screen.querySelector("#profile-league-avatars");
  const leagueGrid = leagues.querySelector("#profile-league-avatar-options");
  const duels = screen.querySelector("#profile-duel-avatars");
  const duelGrid = duels.querySelector("#profile-duel-avatar-options");
  const notice = screen.querySelector("#profile-avatar-notice");
  const ui = panelUI(shell);
  let signature = "";
  let saving = false;
  let error = false;

  function optionFor(avatar, selected) {
    const { id, goal, earned } = avatar;
    const label = avatarLabel(ui, avatar);
    const option = textNode("button", "", "profile-avatar-option");
    option.type = "button";
    option.dataset.avatarId = id;
    option.toggleAttribute("data-locked", !earned);
    option.disabled = !earned || saving;
    option.setAttribute("aria-label", label);
    option.setAttribute("aria-pressed", String(id === selected));
    const icon = new Image(76, 76);
    icon.alt = "";
    icon.src = avatarArt(id);
    option.append(icon);
    if (id !== "profile") {
      option.append(textNode("span", goal == null ? label : ui.number(goal)));
    }
    return option;
  }

  function render() {
    const { avatar, leagueAvatars, duelAvatars } = shell.account();
    const key = JSON.stringify([avatar, leagueAvatars, duelAvatars, shell.language(), saving, error]);
    if (signature === key) return;
    signature = key;
    const focused = document.activeElement?.dataset.avatarId;
    const selected = [...leagueAvatars, ...duelAvatars].some(item => item.id === avatar) ? avatar : "profile";
    defaultGrid.replaceChildren(optionFor({ id: "profile", earned: true }, selected));
    leagueGrid.replaceChildren(...leagueAvatars.map(item => optionFor(item, selected)));
    duelGrid.replaceChildren(...duelAvatars.map(item => optionFor(item, selected)));
    leagues.hidden = !leagueAvatars.length;
    duels.hidden = !duelAvatars.length;
    if (focused) screen.querySelector('[data-avatar-id="' + CSS.escape(focused) + '"]:enabled')?.focus({ preventScroll: true });
    notice.hidden = !error;
    if (error) notice.textContent = ui.text("menu.open_failed");
  }

  screen.addEventListener("click", async event => {
    const option = event.target.closest("[data-avatar-id]:enabled");
    if (!option || saving || option.getAttribute("aria-pressed") === "true") return;
    game.audioUnlock();
    error = false;
    saving = true;
    const id = option.dataset.avatarId;
    render();
    let saved = false;
    try {
      saved = await shell.chooseAvatar(id);
    } catch {
      saved = false;
    } finally {
      saving = false;
      error = !saved;
    }
    if (screen.hidden) return;
    if (saved) game.tap("prof:avatars:back");
    else render();
  });

  return {
    screen,
    open() { signature = ""; error = false; screen.querySelector(".profile-scroll").scrollTop = 0; render(); },
    tick: render,
  };
}

export function createAvatarUnlockDialog(shell) {
  const dialog = document.getElementById("avatar-unlock");
  const title = document.getElementById("avatar-unlock-title");
  const items = document.getElementById("avatar-unlock-items");
  const ui = panelUI(shell);
  const shown = new Map();
  let pending;

  dialog.querySelector("button").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (!pending) return;
    const { owner, ids } = pending;
    pending = undefined;
    shell.acknowledgeAvatars(owner, ids).catch(() => {});
  });

  return view => {
    if (view !== "duels" && view !== "league" && view !== "results") return;
    if (document.querySelector("dialog[open]")) return;
    const { owner, avatars } = shell.avatarNotices(view);
    if (!owner || !avatars.length) return;
    const previous = shown.get(owner) ?? new Set();
    const unseen = avatars.filter(avatar => !previous.has(avatar.id));
    if (!unseen.length) return;
    const ids = unseen.map(avatar => avatar.id);
    items.replaceChildren(...unseen.map(avatar => {
      const item = document.createElement("li");
      const icon = new Image(64, 64);
      icon.src = avatarArt(avatar.id);
      icon.alt = avatarLabel(ui, avatar);
      item.append(icon);
      return item;
    }));
    title.textContent = ui.text(ids.length === 1 ? "profile.avatar_unlocked" : "profile.avatars_unlocked");
    pending = { owner, ids };
    dialog.showModal();
    ids.forEach(id => previous.add(id));
    shown.set(owner, previous);
  };
}

export function createResultsPanel(game, shell) {
  const screen = document.getElementById("results-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const scroll = screen.querySelector(".results-scroll");
  const home = screen.querySelector('[data-screen="results-home"]');
  const repeat = screen.querySelector('[data-screen="results-repeat"]');
  const share = screen.querySelector('[data-screen="results-share"]');
  const reward = createResultsReward(screen, game, shell);
  let signature = "";

  const updateScrollEdges = bindScrollEdges(scroll, (_above, below) => {
    screen.toggleAttribute("data-more-results", below > 1);
  });

  function render() {
    const run = shell.result();
    if (!run) return;
    const duel = Boolean(run.duel);
    const rewardState = duel ? null : reward.display(run);
    const key = JSON.stringify([shell.language(), run, rewardState]);
    if (signature === key) return;
    signature = key;
    if (screen.hasAttribute("data-duel") !== duel) {
      screen.toggleAttribute("data-duel", duel);
      if (duel) repeat.before(home);
      else share.after(home);
    }
    find("results-map").textContent = ui.text("map." + game.getWorld().map + ".name");
    const height = find("results-meters");
    const formatted = ui.meters(run.meters);
    const amount = ui.number(run.meters);
    if (formatted.includes(amount)) {
      const [before, after] = formatted.split(amount);
      height.replaceChildren(...[
        before && textNode("span", before), textNode("strong", amount), after && textNode("span", after),
      ].filter(Boolean));
    } else height.textContent = formatted;
    const record = find("results-record");
    const ranked = run.ranked;
    const cover = find("results-league-cover");
    cover.hidden = !ranked?.cover;
    if (ranked?.cover && cover.getAttribute("src") !== ranked.cover) cover.src = ranked.cover;
    record.textContent = run.duel ? ui.text(run.duel) : ranked ? ui.sentence(ranked.reason)
      : ui.text(run.newBest ? "results.new_record" : "results.map_record", { n: ui.number(run.record) });
    record.hidden = !record.textContent;
    record.toggleAttribute("data-best", !ranked && run.newBest);
    find("results-ranked").hidden = !ranked;
    find("results-repeat-label").textContent = ui.text(duel ? "duel.rematch" : ranked ? "menu.leagues" : "results.restart");
    if (ranked) {
      find("results-ranked-place").textContent = ranked.place > 0
        ? ui.number(ranked.place) + " / " + ui.number(ranked.participants)
        : "—";
      const points = find("results-ranked-points");
      points.textContent = ranked.points == null ? "…" : (ranked.points > 0 ? "+" : "") + ui.number(ranked.points);
      points.toggleAttribute("data-gain", ranked.points > 0);
      points.toggleAttribute("data-loss", ranked.points < 0);
      if (ranked.points == null) points.setAttribute("aria-label", ui.text("league.points_pending"));
      else points.removeAttribute("aria-label");
    }
    find("results-coins").hidden = duel;
    const loot = (run.duelRewards ?? []).flatMap(({ coins, fragments }) => [
      coins > 0 && textNode("li", ui.text("duel.reward_coins", { n: ui.number(coins) })),
      ...Object.entries(fragments).map(([hero, count]) => {
        const item = textNode("li", "+" + ui.number(count) + " " +
          ui.text("chest.hero_fragments", { hero: ui.text("hero." + hero + ".name") }));
        item.append(heroFragmentIcon());
        return item;
      }),
    ]).filter(Boolean);
    find("results-duel-reward").hidden = !loot.length;
    find("results-duel-reward-items").replaceChildren(...loot);
    screen.querySelector(".results-reward").hidden = duel;
    share.hidden = duel;
    if (rewardState) {
      find("results-earned").textContent = "+" + ui.number(run.earned + rewardState.bonus);
      ui.balance(find("results-balance"), rewardState.balance);
    }
    const limit = find("results-limit");
    limit.textContent = run.limit;
    limit.hidden = !run.limit;
    const showStandings = run.squad || Boolean(ranked);
    find("results-standings").hidden = !showStandings;
    find("results-player-list").replaceChildren(...(showStandings ? run.standings.map(player => {
      const row = textNode("li", "", "results-player");
      row.toggleAttribute("data-own", player.own);
      const image = portrait(player.hero, 36);
      image.style.filter = shell.heroSkinFilter(player.hero, player.skin);
      row.append(textNode("span", ui.number(player.place), "results-place"), image,
        textNode("span", player.own ? ui.text("lobby.you") : player.name, "results-player-name"),
        textNode("span", ui.meters(player.meters), "results-distance"));
      return row;
    }) : []));
    find("results-progress").hidden = !run.daily.length;
    find("results-task-list").replaceChildren(...run.daily.map(task => {
      const row = textNode("li", "");
      const progress = textNode("span", "", "results-task-progress");
      progress.append(textNode("span", ui.taskProgress(task)));
      if (task.gained > 0) progress.append(textNode("span", "+" + ui.number(task.gained), "results-gain"));
      row.append(textNode("span", task.title), progress);
      return row;
    }));
    updateScrollEdges();
  }
  return { screen, available: () => !!shell.result(), open() {
    signature = "";
    scroll.scrollTop = 0;
    if (!shell.result()?.duel) {
      reward.open();
      shell.refreshResultTasks();
    }
    render();
  }, close: reward.close, tick: render };
}

export function createRecordsPanel(game, shell) {
  const screen = document.getElementById("records-screen");
  const scroll = screen.querySelector(".records-scroll");
  const title = screen.querySelector("#records-filter-title");
  const status = screen.querySelector("#records-status");
  const list = screen.querySelector("#records-list");
  const reload = screen.querySelector('[data-board="board:reload"]');
  const ui = panelUI(shell);
  let signature = "";

  function clipPartialRows() {
    const viewport = scroll.getBoundingClientRect();
    const content = list.getBoundingClientRect();
    const wholeRows = Array.from(list.children, row => row.getBoundingClientRect())
      .filter(row => row.top >= viewport.top - .5 && row.bottom <= viewport.bottom + .5);
    const first = wholeRows[0];
    const last = wholeRows.at(-1);
    const top = first && content.top < viewport.top ? first.top - content.top : 0;
    const bottom = last && content.bottom > viewport.bottom ? content.bottom - last.bottom : 0;
    list.style.clipPath = top || bottom ? `inset(${top}px 0 ${bottom}px)` : "";
  }

  const observer = new ResizeObserver(clipPartialRows);
  observer.observe(scroll);
  observer.observe(list);
  scroll.addEventListener("scroll", clipPartialRows, { passive: true });

  function render() {
    const { map, loading, data } = shell.leaderboard();
    const key = JSON.stringify([shell.language(), map, loading, data]);
    if (signature === key) return;
    signature = key;
    title.textContent = ui.text(map ? "map." + map + ".name" : "profile.overall_ranking");
    const entries = data?.entries || [];
    reload.hidden = loading || !!data;
    const rows = [...entries];
    if (data?.self && !rows.some(row => row.me || row.place === data.self.place)) {
      rows.push({ ...data.self, me: true });
    }
    status.hidden = !!rows.length;
    status.textContent = status.hidden ? "" : ui.text(loading ? "leaderboard.loading" :
      data ? "leaderboard.empty" : "leaderboard.unavailable");
    list.replaceChildren(...rows.map(entry => {
      const row = textNode("li", "", "records-row");
      row.toggleAttribute("data-own", !!entry.me);
      row.append(textNode("span", ui.number(entry.place), "results-place"),
        textNode("span", entry.name, "records-name"),
        textNode("span", ui.meters(entry.height), "results-distance"));
      return row;
    }));
    clipPartialRows();
  }
  screen.addEventListener("click", event => {
    const button = event.target.closest("[data-board]");
    if (!button) return;
    game.tap(button.dataset.board);
    scroll.scrollTop = 0;
    render();
  });
  return { screen, open() { signature = ""; scroll.scrollTop = 0; render(); }, tick: render };
}

export function createSessionPanel(game, shell) {
  const screen = document.getElementById("session-screen");
  const button = screen.querySelector("#session-takeover");
  const note = screen.querySelector("#session-note");
  const status = screen.querySelector("#session-status");
  const ui = panelUI(shell);
  button.addEventListener("click", () => { game.tap("session:takeover"); render(); });
  function render() {
    const body = ui.text("session.replaced_body");
    if (note.textContent !== body) note.textContent = body;
    const message = ui.sentence(shell.message());
    if (message !== status.textContent) status.textContent = message;
    status.hidden = !message;
    button.disabled = shell.sessionBusy();
  }
  return { screen, open: render, tick: render };
}

export function createLevelRewardDialog(shell) {
  const dialog = document.getElementById("level-reward");
  const list = dialog.querySelector("#level-reward-list");
  const close = dialog.querySelector("button");
  const ui = panelUI(shell);
  const itemKey = { "item:second-life": "second_life.title", "item:start-boost": "start_boost.title", "item:coolant": "coolant.title" };
  let opener = null;
  let rewards = [];
  let locale = "";
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); });
  function render() {
    locale = shell.language();
    list.replaceChildren(...rewards.map(reward => {
      const row = document.createElement("li");
      row.append(textNode("strong", ui.text("progression.level", { n: ui.number(reward.level) })),
        textNode("span", "+" + shell.text("unit.coins", { n: reward.coins })));
      if (itemKey[reward.item]) row.append(textNode("span", ui.text(itemKey[reward.item])));
      return row;
    }));
  }
  return function show(view) {
    if (dialog.open) {
      if (locale !== shell.language()) render();
      return;
    }
    if (!["results", "menu", "profile"].includes(view) || document.querySelector("dialog[open]")) return;
    rewards = shell.takeLevelRewards();
    if (!rewards.length) return;
    opener = document.activeElement;
    render();
    dialog.showModal();
  };
}
