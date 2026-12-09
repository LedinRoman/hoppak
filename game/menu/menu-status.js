import { panelUI, stageArtUrl } from "./panel-ui.js";

/* Coins, level and the daily login gift above the main menu. */
export function createMenuStatus(game, shell) {
  const ui = panelUI(shell);
  const bar = document.getElementById("menu-status");
  const coins = document.getElementById("menu-status-coins");
  const level = document.getElementById("menu-status-level");
  const gift = document.getElementById("menu-status-gift");
  const dialog = document.getElementById("login-reward");
  const note = document.getElementById("login-reward-note");
  const days = document.getElementById("login-reward-days");
  const claim = document.getElementById("login-reward-claim");
  const coinArt = stageArtUrl("menu/art/hero-selection/coin.png");
  let offer = null;
  let owner = "";
  let loading = false;
  let busy = false;
  let shownFor = "";
  let signature = "";
  let retryAt = 0;

  function profile() { return game.profile?.profile || null; }

  async function load() {
    const current = profile();
    if (loading || !current?.id || owner === current.id || Date.now() < retryAt) return;
    loading = true;
    const response = await game.profile.loginReward();
    loading = false;
    if (profile()?.id !== current.id) return;
    if (!response.ok || !response.data?.ok) { retryAt = Date.now() + 30000; return; }
    owner = current.id;
    offer = response.data;
    update();
    // A brand-new player goes straight to the first run; the gift waits for the next visit.
    if (!offer.claimed && game.getSave().best > 0 && shownFor !== owner && !document.querySelector("dialog[open]")) {
      shownFor = owner;
      open();
    }
  }

  function renderDays() {
    days.replaceChildren(...offer.rewards.map((reward, index) => {
      const day = index + 1;
      const item = document.createElement("li");
      item.toggleAttribute("data-today", day === offer.streak);
      item.toggleAttribute("data-done", day < offer.streak || (day === offer.streak && offer.claimed));
      const label = document.createElement("span");
      label.textContent = ui.text("login.day", { n: ui.number(day) });
      const amount = document.createElement("strong");
      amount.textContent = ui.number(reward.coins);
      const coin = document.createElement("img");
      coin.src = coinArt;
      coin.width = coin.height = 14;
      coin.alt = "";
      amount.append(coin);
      item.append(label, amount);
      if (reward.item) {
        const bonus = document.createElement("small");
        bonus.textContent = "+ " + shell.text(reward.item.slice("item:".length).replace("-", "_") + ".title");
        item.append(bonus);
      }
      return item;
    }));
    note.textContent = offer.claimed ? ui.text("login.come_back") : ui.text("login.streak", { n: ui.number(offer.streak) });
    claim.hidden = offer.claimed;
  }

  function open() {
    if (!offer || dialog.open) return;
    renderDays();
    dialog.showModal();
  }

  function update() {
    const current = profile();
    const save = game.getSave();
    const show = shell.ready() && !!save;
    if (bar.hidden === show) bar.hidden = !show;
    if (!show) return;
    if (current?.id && owner && owner !== current.id) { owner = ""; offer = null; }
    if (current?.id && !owner) void load();
    const progression = current?.progression;
    const next = JSON.stringify([shell.language(), save.coins, progression?.level, offer?.claimed]);
    if (next === signature) return;
    signature = next;
    ui.balance(coins, save.coins);
    level.hidden = !progression;
    if (progression) level.textContent = ui.text("progression.level", { n: ui.number(progression.level) });
    gift.hidden = !offer || offer.claimed;
  }

  gift.addEventListener("click", open);
  document.getElementById("login-reward-close").addEventListener("click", () => dialog.close());
  claim.addEventListener("click", async () => {
    if (busy || !offer || offer.claimed) return;
    busy = true;
    claim.disabled = true;
    const response = await game.profile.claimLoginReward();
    busy = false;
    claim.disabled = false;
    if (response.ok && response.data?.ok) {
      game.profile.track?.("login_reward_claim", { streak: offer.streak });
      offer = { ...offer, claimed: true };
      game.sfxPlay?.("coin");
      renderDays();
      update();
    }
  });

  return { update };
}
