import { panelUI } from "./panel-ui.js";

const STAR_SLOTS = 3;

function paintStars(element, filled, slots = STAR_SLOTS) {
  const stars = [];
  for (let index = 0; index < slots; index++) {
    const star = document.createElement("span");
    star.textContent = "★";
    star.toggleAttribute("data-filled", index < filled);
    stars.push(star);
  }
  element.replaceChildren(...stars);
}

export function createHeroStars(game, shell) {
  const ui = panelUI(shell);
  const trigger = document.getElementById("hero-stars-open");
  const dialog = document.getElementById("hero-stars-dialog");
  const title = document.getElementById("hero-stars-title");
  const summary = document.getElementById("hero-stars-summary");
  const list = document.getElementById("hero-stars-tiers");
  const status = document.getElementById("hero-stars-status");
  const upgrade = document.getElementById("hero-stars-upgrade");
  const retry = document.getElementById("hero-stars-retry");
  let hero, inMatch, account, state;
  let busy = false;
  let error = "";
  let request = 0;

  const accountKey = () => {
    const profile = game.profile.confirmedProfile();
    return (profile?.id ?? "") + "/" + (profile?.progressResetAt ?? "");
  };
  const current = key => dialog.open && request === key && account === accountKey();
  const count = () => state?.stars[hero.id] ?? hero.stars;

  function paintTrigger(level) {
    paintStars(trigger.querySelector(".hero-stars-icons"), level);
    trigger.setAttribute("aria-label", ui.text("hero.stars.rating", { hero: hero.name, n: level }));
  }

  function render() {
    const level = count();
    const balance = state?.fragments[hero.id] ?? 0;
    const cost = state?.costs[level];
    const tierLimit = state?.tierLimits[hero.id] ?? hero.starEffects.length;
    title.textContent = ui.text("hero.stars.title_for", { hero: hero.name });
    summary.textContent = state ? ui.text("hero.stars.balance", { n: ui.number(balance) }) : "";
    const rows = [];
    for (let tier = 1; tier <= STAR_SLOTS; tier++) {
      const row = document.createElement("li");
      row.toggleAttribute("data-unlocked", tier <= level);
      row.toggleAttribute("data-unavailable", tier > tierLimit);
      row.toggleAttribute("data-next", tier === level + 1 && tier <= tierLimit);
      const rating = document.createElement("span");
      rating.className = "hero-stars-icons";
      rating.setAttribute("role", "img");
      rating.setAttribute("aria-label", ui.text(tier <= level ? "hero.stars.unlocked" : "hero.stars.tier", { n: tier }));
      paintStars(rating, tier <= level ? tier : 0, tier);
      const effect = document.createElement("span");
      effect.textContent = hero.starEffects[tier - 1] || ui.text("hero.stars.coming_soon");
      row.append(rating, effect);
      if (state && tier > level && tier <= tierLimit) {
        const price = document.createElement("span");
        price.className = "hero-stars-price";
        price.textContent = ui.number(state.costs[tier - 1]);
        price.setAttribute("aria-label", ui.text("hero.stars.balance", { n: price.textContent }));
        row.append(price);
      }
      rows.push(row);
    }
    list.replaceChildren(...rows);
    const notice = error || (!state && busy ? "net.connecting" : inMatch ? "hero.stars.in_match"
      : !hero.available ? "hero.stars.unlock_hero" : level === STAR_SLOTS ? "hero.stars.max" : "");
    status.textContent = notice ? ui.text(notice) : "";
    status.hidden = !notice;
    retry.hidden = !error || !!state;
    retry.disabled = busy;
    upgrade.hidden = !state || inMatch || !hero.available || level >= tierLimit;
    upgrade.disabled = busy || balance < cost;
    if (busy) upgrade.textContent = ui.text("shop.wait");
    else if (balance < cost) upgrade.textContent = ui.text("hero.stars.short", { n: ui.number(cost - balance) });
    else upgrade.textContent = ui.text("hero.stars.upgrade_label");
    if (!upgrade.disabled && !upgrade.hidden) upgrade.setAttribute("aria-label", ui.text("hero.stars.upgrade", { n: ui.number(cost) }));
    else upgrade.removeAttribute("aria-label");
    paintTrigger(level);
  }

  async function refresh() {
    const key = ++request;
    busy = true;
    error = "";
    render();
    const result = await game.profile.heroUpgradeState().catch(() => null);
    if (!current(key)) return;
    busy = false;
    if (result?.ok && result.data?.state) state = result.data.state;
    else error = "hero.stars.error";
    render();
  }

  trigger.addEventListener("click", () => {
    if (!hero || hero.upcoming || dialog.open) return;
    account = accountKey();
    state = null;
    title.textContent = ui.text("hero.stars.title_for", { hero: hero.name });
    dialog.showModal();
    void refresh();
  });
  dialog.querySelector("[data-stars-close]").addEventListener("click", () => dialog.close());
  retry.addEventListener("click", () => { if (!busy) void refresh(); });
  upgrade.addEventListener("click", async () => {
    if (busy || upgrade.disabled || upgrade.hidden) return;
    const key = ++request;
    const star = count() + 1;
    busy = true;
    error = "";
    render();
    const result = await game.profile.upgradeHero(hero.id, star).catch(() => null);
    if (!current(key)) return;
    busy = false;
    if (result?.ok && result.data?.state) {
      state = result.data.state;
      render();
    } else {
      state = null;
      error = "hero.stars.buy_error";
      render();
    }
  });

  return {
    update(next, match) {
      if (dialog.open && (hero?.id !== next.id || account !== accountKey())) dialog.close();
      hero = next;
      inMatch = match;
      trigger.hidden = Boolean(hero.upcoming);
      if (hero.upcoming) return;
      trigger.querySelector(".hero-stars-label").textContent = ui.text("hero.stars.title");
      if (dialog.open) render();
      else paintTrigger(hero.stars);
    },
    close() { if (dialog.open) dialog.close(); },
  };
}
