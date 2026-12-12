import { panelUI, stageArtUrl } from "./panel-ui.js";

const STAR_SLOTS = 3;
const COIN_ART = "menu/art/hero-selection/coin.png";
const PORTRAIT_ART = "menu/art/hero-portraits/large/";

function paintStars(element, filled, slots) {
  const stars = [];
  for (let index = 0; index < slots; index++) {
    const star = document.createElement("span");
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
  const payment = document.getElementById("hero-stars-payment");
  const price = document.getElementById("hero-stars-price");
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
    trigger.dataset.stars = String(level);
    trigger.setAttribute("aria-label", ui.text("hero.stars.rating", { hero: hero.name, n: level }));
  }

  function resource(kind, amount) {
    const isCoin = kind === "coins";
    const wrapper = document.createElement("span");
    wrapper.className = "menu-wallet hero-stars-resource";
    wrapper.dataset.resource = kind;
    const value = document.createElement("span");
    value.textContent = ui.number(amount);
    const art = document.createElement("img");
    art.src = stageArtUrl(isCoin ? COIN_ART : PORTRAIT_ART + hero.id + "@2x.png");
    art.alt = "";
    art.width = art.height = 24;
    wrapper.setAttribute("role", "img");
    wrapper.setAttribute("aria-label", ui.text(isCoin ? "unit.coins" : "hero.stars.fragments", { n: value.textContent }));
    wrapper.append(value, art);
    return wrapper;
  }

  function render() {
    const level = count();
    const balance = state?.fragments[hero.id] ?? 0;
    const cost = state?.costs[level];
    const coins = state?.coins ?? 0;
    const coinCost = state?.coinCosts[level];
    const tierLimit = state?.tierLimits[hero.id] ?? hero.starEffects.length;
    const canShowPrice = Boolean(state && !inMatch && hero.available && level < tierLimit);
    title.textContent = ui.text("hero.stars.title_for", { hero: hero.name });
    summary.hidden = !state;
    if (state) summary.replaceChildren(resource("fragments", balance), resource("coins", coins));
    const rows = [];
    for (let tier = 1; tier <= STAR_SLOTS; tier++) {
      const unlocked = tier <= level;
      const row = document.createElement("li");
      row.toggleAttribute("data-unlocked", unlocked);
      row.toggleAttribute("data-unavailable", tier > tierLimit);
      row.toggleAttribute("data-next", tier === level + 1 && tier <= tierLimit);
      const rating = document.createElement("span");
      rating.className = "hero-stars-icons";
      rating.setAttribute("role", "img");
      rating.setAttribute("aria-label", ui.text(unlocked ? "hero.stars.unlocked" : "hero.stars.tier", { n: tier }));
      paintStars(rating, unlocked ? tier : 0, tier);
      const effect = document.createElement("span");
      effect.className = "hero-stars-effect";
      if (unlocked && hero.starEffects[tier - 1]) {
        effect.textContent = hero.starEffects[tier - 1];
      } else {
        effect.setAttribute("data-spoiler", "");
        effect.setAttribute("role", "img");
        effect.setAttribute("aria-label", ui.text("hero.stars.hidden"));
        effect.textContent = "???";
      }
      row.append(rating, effect);
      rows.push(row);
    }
    list.replaceChildren(...rows);

    payment.hidden = !canShowPrice;
    if (canShowPrice) price.replaceChildren(resource("fragments", cost), resource("coins", coinCost));
    const missingFragments = canShowPrice ? Math.max(0, cost - balance) : 0;
    const missingCoins = canShowPrice ? Math.max(0, coinCost - coins) : 0;
    let notice = "";
    if (error) notice = ui.text(error);
    else if (!state && busy) notice = ui.text("net.connecting");
    else if (inMatch) notice = ui.text("hero.stars.in_match");
    else if (!hero.available) notice = ui.text("hero.stars.unlock_hero");
    else if (level === STAR_SLOTS) notice = ui.text("hero.stars.max");
    else if (missingFragments) notice = ui.text("hero.stars.short", { n: ui.number(missingFragments) });
    else if (missingCoins) notice = ui.text("hero.stars.short_coins", { n: ui.number(missingCoins) });
    status.textContent = notice;
    status.hidden = !notice;
    retry.hidden = !error || !!state;
    retry.disabled = busy;
    upgrade.hidden = !canShowPrice;
    upgrade.disabled = busy || missingFragments > 0 || missingCoins > 0;
    upgrade.textContent = ui.text(busy ? "shop.wait" : "hero.stars.upgrade_label");
    if (!upgrade.disabled && !upgrade.hidden) upgrade.setAttribute("aria-label",
      ui.text("hero.stars.upgrade", { fragments: ui.number(cost), coins: ui.number(coinCost) }));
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
    if (result?.ok && result.data?.state?.coinCosts?.length === STAR_SLOTS) state = result.data.state;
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
    const coinCost = state.coinCosts[star - 1];
    busy = true;
    error = "";
    render();
    const result = await game.profile.upgradeHero(hero.id, star, coinCost).catch(() => null);
    if (!current(key)) return;
    busy = false;
    if (result?.ok && result.data?.state?.coinCosts?.length === STAR_SLOTS) {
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
      if (dialog.open) render();
      else paintTrigger(hero.stars);
    },
    close() { if (dialog.open) dialog.close(); },
  };
}
