import { panelUI, portrait, textNode } from "./panel-ui.js";

export function createProfilePanel(game, shell) {
  const screen = document.getElementById("profile-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  let signature = "";

  function render() {
    const data = shell.account();
    const { best, coins } = game.getSave();
    const key = JSON.stringify([data, best, coins, shell.language()]);
    if (signature === key) return;
    signature = key;
    find("profile-name").textContent = data.name;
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
    find("profile-coins").textContent = ui.number(coins);
    const auth = find("profile-auth");
    auth.hidden = !data.login && !data.logout;
    auth.dataset.screen = data.logout ? "profile-logout" : "profile-login";
    auth.firstElementChild.textContent = ui.text(data.logout ? "profile.logout" : "profile.login_telegram");
  }

  return { screen, open() { signature = ""; screen.querySelector(".profile-scroll").scrollTop = 0; render(); },
    tick: render };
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
