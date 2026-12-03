import { panelUI, portrait, stageArtUrl, textNode } from "./panel-ui.js";

export function createProfilePanel(game, shell) {
  const screen = document.getElementById("profile-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const avatarToggle = find("profile-avatar-toggle");
  const avatarPortrait = find("profile-portrait");
  const avatarPicker = find("profile-avatar-picker");
  const avatars = find("profile-avatar-options");
  const avatarNotice = find("profile-avatar-notice");
  const cup = find("profile-league-cup");
  let signature = "";
  let picking = false;
  let saving = false;
  let error = false;

  function avatarArt(tier) {
    return stageArtUrl(tier ? "menu/art/leagues/cup-" + tier + ".png" : "menu/art/profile/default-avatar.png");
  }

  function render() {
    const data = shell.account();
    const { best, coins } = game.getSave();
    const message = shell.message();
    const telegramLink = data.login && shell.telegramStageLink();
    const key = JSON.stringify([data, best, coins, shell.language(), message, telegramLink, picking, saving, error]);
    if (signature === key) return;
    signature = key;
    find("profile-name").textContent = data.name;
    const portraitSrc = avatarArt(data.avatarTier);
    if (avatarPortrait.getAttribute("src") !== portraitSrc) avatarPortrait.src = portraitSrc;
    avatarToggle.disabled = !data.tiers.length;
    avatarToggle.setAttribute("aria-label", ui.text("profile.avatar"));
    avatarToggle.setAttribute("aria-expanded", String(picking && !avatarToggle.disabled));
    avatarPicker.hidden = !picking || avatarToggle.disabled;
    if (!avatarPicker.hidden) {
      const focused = document.activeElement?.dataset.avatarTier;
      avatars.replaceChildren(...["", ...data.tiers].map(tier => {
        const name = ui.text(tier ? "league." + tier : "profile.default_avatar");
        const option = textNode("button", "", "profile-avatar-option");
        option.type = "button";
        option.dataset.avatarTier = tier;
        option.disabled = saving;
        option.title = name;
        option.setAttribute("aria-label", name);
        option.setAttribute("aria-pressed", String(tier === data.avatarTier));
        const icon = new Image(40, 40);
        icon.alt = "";
        icon.src = avatarArt(tier);
        option.append(icon);
        return option;
      }));
      if (focused !== undefined) avatars.querySelector('[data-avatar-tier="' + focused + '"]:enabled')?.focus({ preventScroll: true });
    }
    avatarNotice.hidden = !error;
    if (error) avatarNotice.textContent = ui.text("menu.open_failed");
    find("profile-league").hidden = !data.league;
    if (data.league) {
      const cupArt = avatarArt(data.league.tier);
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
    find("profile-best").textContent = ui.meters(best);
    ui.balance(find("profile-coins"), coins);
    const auth = find("profile-auth");
    const telegram = find("profile-telegram");
    telegram.hidden = !telegramLink;
    if (telegramLink) telegram.href = telegramLink;
    auth.hidden = !data.logout && (!data.login || !!telegramLink);
    auth.classList.toggle("menu-button--play", data.login);
    auth.classList.toggle("menu-button--featured", data.login);
    auth.dataset.screen = data.logout ? "profile-logout" : "profile-login";
    auth.firstElementChild.textContent = ui.text(data.logout ? "profile.logout" : "profile.telegram_sign_in");
    find("profile-login-note").hidden = !data.login;
    const status = find("profile-auth-status");
    status.textContent = ui.sentence(message);
    status.hidden = !message;
  }

  avatarToggle.addEventListener("click", () => {
    picking = !picking;
    error = false;
    render();
  });
  avatars.addEventListener("click", async event => {
    const selected = event.target.closest("[data-avatar-tier]");
    if (!selected || saving) return;
    if (selected.getAttribute("aria-pressed") === "true") {
      picking = false;
      render();
      avatarToggle.focus({ preventScroll: true });
      return;
    }
    game.audioUnlock();
    error = false;
    saving = true;
    render();
    let saved = false;
    try {
      const tier = selected.dataset.avatarTier;
      saved = await shell.chooseAvatar(tier ? "league:" + tier : "profile");
    } finally {
      saving = false;
      if (saved) picking = false;
      else error = true;
      if (!screen.hidden) {
        render();
        if (saved) avatarToggle.focus({ preventScroll: true });
      }
    }
  });

  return {
    screen,
    open() { signature = ""; picking = false; error = false; screen.querySelector(".profile-scroll").scrollTop = 0; render(); },
    tick: render,
    back() {
      if (!picking) return false;
      picking = false;
      render();
      avatarToggle.focus({ preventScroll: true });
      return true;
    },
  };
}

export function createResultsPanel(game, shell) {
  const screen = document.getElementById("results-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const scroll = screen.querySelector(".results-scroll");
  let signature = "";

  function updateScrollPrompt() {
    screen.toggleAttribute("data-more-results", scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > 2);
  }
  scroll.addEventListener("scroll", updateScrollPrompt, { passive: true });
  new ResizeObserver(updateScrollPrompt).observe(scroll);

  function render() {
    const run = shell.result();
    if (!run) return;
    const key = JSON.stringify([shell.language(), run]);
    if (signature === key) return;
    signature = key;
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
    record.textContent = ranked ? ui.sentence(ranked.reason)
      : ui.text(run.newBest ? "results.new_record" : "results.map_record", { n: ui.number(run.record) });
    record.hidden = !record.textContent;
    record.toggleAttribute("data-best", !ranked && run.newBest);
    find("results-ranked").hidden = !ranked;
    find("results-repeat-label").textContent = ui.text(ranked ? "menu.leagues" : "results.restart");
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
    find("results-earned").textContent = "+" + ui.number(run.earned);
    ui.balance(find("results-balance"), run.balance);
    const limit = find("results-limit");
    limit.textContent = run.limit;
    limit.hidden = !run.limit;
    const showStandings = run.squad || Boolean(ranked);
    find("results-standings").hidden = !showStandings;
    find("results-player-list").replaceChildren(...(showStandings ? run.standings.map(player => {
      const row = textNode("li", "", "results-player");
      row.toggleAttribute("data-own", player.own);
      row.append(textNode("span", ui.number(player.place), "results-place"), portrait(player.hero, 36),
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
    updateScrollPrompt();
  }
  return { screen, available: () => !!shell.result(), open() {
    signature = "";
    scroll.scrollTop = 0;
    shell.refreshResultTasks();
    render();
  }, tick: render };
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
  const link = screen.querySelector("#session-telegram");
  const note = screen.querySelector("#session-note");
  const status = screen.querySelector("#session-status");
  const ui = panelUI(shell);
  button.addEventListener("click", () => { game.tap("session:takeover"); render(); });
  function render() {
    const body = ui.text(link.hidden ? "session.replaced_body" : "session.replaced_browser");
    if (note.textContent !== body) note.textContent = body;
    const message = ui.sentence(shell.message());
    if (message !== status.textContent) status.textContent = message;
    status.hidden = !message;
    button.disabled = shell.sessionBusy();
  }
  return { screen, open() {
    const url = shell.telegramStageLink();
    if (url) link.href = url;
    link.hidden = !url;
    button.hidden = !!url;
    render();
  }, tick: render };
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
