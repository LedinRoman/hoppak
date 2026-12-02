import { panelUI, portrait, textNode } from "./panel-ui.js";

export function createProfilePanel(game, shell) {
  const screen = document.getElementById("profile-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const avatar = find("profile-avatar");
  const image = find("profile-portrait");
  const dialog = find("profile-avatar-dialog");
  const choices = find("profile-avatar-choices");
  const error = find("profile-avatar-error");
  let signature = "";
  let busy = false;

  function picture(id) {
    return id === "profile" ? "menu/art/menu-icons/profile@3x.png"
      : "menu/art/hero-portraits/large/" + id + "@3x.png";
  }

  function renderChoices() {
    const current = shell.account().avatar;
    choices.replaceChildren(...[{ id: "profile", name: ui.text("profile.title") }, ...shell.heroes()].map(choice => {
      const button = textNode("button", "", "menu-button profile-avatar-choice");
      button.type = "button";
      button.dataset.avatar = choice.id;
      button.setAttribute("aria-label", choice.name);
      button.setAttribute("aria-pressed", String(current === choice.id));
      const icon = new Image(48, 48);
      icon.src = picture(choice.id);
      icon.alt = "";
      button.append(icon);
      return button;
    }));
  }

  function render() {
    const data = shell.account();
    const { best, coins } = game.getSave();
    const key = JSON.stringify([data, best, coins, shell.language(), shell.ready()]);
    if (signature === key) return;
    signature = key;
    avatar.disabled = !shell.ready();
    image.src = picture(data.avatar);
    find("profile-name").textContent = data.name;
    find("profile-level").textContent = data.level === undefined ? "—" : ui.text("progression.level", { n: ui.number(data.level) });
    find("profile-best").textContent = ui.meters(best);
    find("profile-coins").textContent = ui.number(coins);
    const auth = find("profile-auth");
    auth.hidden = !data.login && !data.logout;
    auth.dataset.screen = data.logout ? "profile-logout" : "profile-login";
    auth.firstElementChild.textContent = ui.text(data.logout ? "profile.logout" : "profile.login_telegram");
    screen.querySelector('[data-screen="profile-career"]').hidden = data.level === undefined;
  }

  avatar.addEventListener("click", () => {
    error.textContent = "";
    renderChoices();
    dialog.showModal();
  });
  find("profile-avatar-cancel").addEventListener("click", () => dialog.close());
  choices.addEventListener("click", async event => {
    const button = event.target.closest("button[data-avatar]");
    if (!button || busy) return;
    if (button.dataset.avatar === shell.account().avatar) {
      dialog.close();
      return;
    }
    busy = true;
    for (const choice of choices.children) choice.disabled = true;
    try {
      if (!await shell.setAvatar(button.dataset.avatar)) throw Error("Avatar update failed");
      render();
      if (dialog.open) dialog.close();
    } catch {
      error.textContent = ui.text("menu.open_failed");
    } finally {
      busy = false;
      for (const choice of choices.children) choice.disabled = false;
    }
  });
  dialog.addEventListener("close", () => { if (!screen.hidden) avatar.focus({ preventScroll: true }); });
  return { screen, open() { signature = ""; screen.querySelector(".profile-scroll").scrollTop = 0; render(); },
    tick: render, close() { if (dialog.open) dialog.close(); } };
}

export function createResultsPanel(game, shell) {
  const screen = document.getElementById("results-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  let signature = "";

  function render() {
    const run = shell.result();
    if (!run) return;
    const key = JSON.stringify([shell.language(), run]);
    if (signature === key) return;
    signature = key;
    find("results-map").textContent = ui.text("map." + game.getWorld().map + ".name");
    find("results-meters").textContent = ui.meters(run.meters);
    const record = find("results-record");
    record.textContent = ui.text(run.newBest ? "results.new_record" : "results.map_record", { n: ui.number(run.record) });
    record.toggleAttribute("data-best", run.newBest);
    find("results-earned").textContent = "+" + ui.number(run.earned);
    find("results-balance").textContent = ui.number(run.balance);
    const limit = find("results-limit");
    limit.textContent = run.limit;
    limit.hidden = !run.limit;
    find("results-standings").hidden = !run.squad;
    find("results-player-list").replaceChildren(...(run.squad ? run.standings.map(player => {
      const row = textNode("li", "", "results-player");
      row.toggleAttribute("data-own", player.own);
      row.append(textNode("span", ui.number(player.place), "results-place"), portrait(player.hero, 36),
        textNode("span", player.own ? ui.text("lobby.you") : player.name),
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
  }
  return { screen, available: () => !!shell.result(), open() {
    signature = "";
    screen.querySelector(".results-scroll").scrollTop = 0;
    shell.refreshResultTasks();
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
