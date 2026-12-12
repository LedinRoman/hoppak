import { panelUI, portrait, stageArtUrl, textNode } from "./panel-ui.js";
import { createRewardAdPlayer } from "./reward-ad-dialog.js";
import { createShopLooks } from "./shop-looks.js";

const FRAGMENT_PACK_ID = "hero-fragments";

export function createShopPanel(game, shell) {
  const screen = document.getElementById("shop-screen");
  const find = id => screen.querySelector("#" + id);
  const ui = panelUI(shell);
  const list = find("shop-products");
  const scroll = screen.querySelector(".shop-scroll");
  const dialog = find("shop-purchase");
  const adDialog = find("shop-ad-dialog");
  const adPlayer = createRewardAdPlayer(adDialog, { finish: claimAd, close: closeAd, error: failAd });
  const less = find("shop-quantity-less");
  const more = find("shop-quantity-more");
  const pay = find("shop-purchase-pay");
  const status = find("shop-status");
  const template = document.getElementById("shop-product-template");
  const categories = [...screen.querySelectorAll("[data-shop-section]")];
  const looks = createShopLooks(screen, shell, game.profile, render);
  const fragmentReward = find("shop-fragment-reward");
  const fragmentResults = fragmentReward.querySelector("ul");
  let section = "boosts";
  const images = new Map();
  let offer = null;
  let active = null;
  let quantity = 1;
  let busy = false;
  let revision = 0;
  let signature = "";
  let opener = null;
  let adProduct = "";
  let adViewing = null;
  let adAvailable = true;
  let quota = null;
  let adBusy = false;
  let adRevision = 0;
  let quotaRefreshAt = 0;

  function illustration(id, priority) {
    let image = images.get(id);
    if (!image) {
      image = new Image(64, 64);
      image.alt = "";
      image.decoding = "async";
      image.fetchPriority = priority;
      const art = id === FRAGMENT_PACK_ID ? "menu/art/hero-selection/hero-stars-flask.png" : "menu/art/shop/" + id + ".png";
      image.src = stageArtUrl(art);
      if (id === FRAGMENT_PACK_ID) image.dataset.fragmentPack = "";
      images.set(id, image);
    } else if (priority === "high") image.fetchPriority = priority;
    return image;
  }

  function state({ coins, products } = shell.shop()) {
    if (section === "boosts") {
      for (const product of products) {
        product.title = ui.sentence(product.title);
        product.description = ui.sentence(product.description);
      }
      return { coins, products };
    }
    if (section === "other") {
      const pack = quota?.fragmentPack;
      const minCount = pack?.minCount ?? pack?.count;
      const amount = pack?.maxCount > minCount
        ? ui.number(minCount) + "–" + ui.number(pack.maxCount)
        : ui.number(minCount);
      return { coins, products: [
        { id: "league-ticket", title: ui.text("shop.league_ticket"),
          description: ui.text("shop.league_ticket_description"), price: offer?.coins || 500, unavailable: !offer },
        { id: FRAGMENT_PACK_ID, title: ui.text("shop.fragments_title"),
          description: pack ? ui.text("shop.fragments_description", { n: amount }) : "",
          price: pack?.price || 0, sold: pack?.coinAvailable === false, adLimit: pack?.adLimit },
      ] };
    }
    return { coins, products: [] };
  }

  function selectSection(next) {
    section = next;
    status.textContent = "";
    for (const tab of categories) {
      const selected = tab.dataset.shopSection === section;
      tab.setAttribute("aria-pressed", String(selected));
      tab.classList.toggle("menu-button--play", selected);
    }
    scroll.scrollTop = 0;
    render();
  }

  for (const tab of categories) tab.addEventListener("click", () => selectSection(tab.dataset.shopSection));
  fragmentReward.querySelector("[data-fragments-done]").addEventListener("click", () => fragmentReward.close());

  function showFragmentReward(reward) {
    const heroes = shell.heroes();
    fragmentResults.replaceChildren(...Object.entries(reward).map(([id, count]) => {
      const hero = heroes.find(item => item.id === id);
      const item = document.createElement("li");
      const image = new Image(36, 36);
      image.alt = "";
      image.src = stageArtUrl("menu/art/hero-portraits/large/" + id + "@2x.png");
      item.append(image, textNode("span", hero?.name || id), textNode("strong", "+" + ui.number(count)));
      return item;
    }));
    fragmentReward.showModal();
  }

  function render() {
    const shop = shell.shop();
    const { coins, products } = state(shop);
    const ready = shell.ready();
    looks.render(section, shop, ready);
    list.hidden = section === "looks" || section === "animations";
    const next = JSON.stringify([section, coins, products, busy, ready, shell.language(), quota, adBusy, adAvailable]);
    if (signature === next) return;
    signature = next;
    ui.balance(find("shop-balance"), coins);
    const rows = products.map(product => {
      const row = template.content.firstElementChild.cloneNode(true);
      row.dataset.product = product.id;
      row.querySelector(".shop-art img").replaceWith(illustration(product.id, "high"));
      row.querySelector("h3").textContent = product.title;
      row.querySelector("p").textContent = product.description;
      const stock = row.querySelector(".shop-stock");
      stock.hidden = product.stock === undefined;
      if (!stock.hidden) stock.textContent = ui.text("shop.in_stock", { n: ui.number(product.stock) });
      const action = row.querySelector(".shop-price");
      const ad = row.querySelector(".shop-ad");
      action.dataset.shopItem = product.id;
      const unaffordable = !product.pending && coins < product.price;
      action.disabled = !ready || busy || product.unavailable || product.sold || !product.price || unaffordable;
      action.toggleAttribute("data-unaffordable", unaffordable || Boolean(product.unavailable));
      action.firstElementChild.textContent = product.sold ? ui.text("daily.claimed") : product.price ? ui.number(product.price) : "—";
      action.toggleAttribute("data-sold", Boolean(product.sold));
      if (product.sold) action.querySelector("img").remove();
      const adLimit = product.adLimit ?? quota?.repeatable?.[product.id];
      const eligibleForAd = Boolean(product.price) && !product.unavailable && (unaffordable || Boolean(adLimit));
      ad.hidden = !ready || busy || !adAvailable || (!eligibleForAd && product.id !== "league-ticket");
      if (!ad.hidden) {
        const remaining = quota?.remaining?.[product.id];
        const limit = adLimit ?? quota?.limit ?? 3;
        const separator = adLimit ? "/" : " / ";
        const count = (remaining == null ? "—" : ui.number(remaining)) + separator + ui.number(limit);
        ad.dataset.shopAd = product.id;
        ad.disabled = adBusy || !eligibleForAd || !(remaining > 0);
        ad.querySelector(".shop-ad-quota").textContent = count;
        ad.setAttribute("aria-label", ui.text("shop.watch_ad") + " · " + product.title + ", " + count);
      }
      return row;
    });
    const focus = document.activeElement?.dataset;
    const focused = focus?.shopItem || focus?.shopAd;
    const position = scroll.scrollTop;
    list.replaceChildren(...rows);
    scroll.scrollTop = position;
    focusProduct(focused);
  }

  function focusProduct(id) {
    if (!id || screen.hidden) return;
    list.querySelector('[data-shop-ad="' + id + '"]:enabled, [data-shop-item="' + id + '"]:enabled')?.focus({ preventScroll: true });
  }

  function details() {
    const { coins, products } = state();
    const product = products.find(candidate => candidate.id === active);
    if (!product) return;
    const single = product.id === "league-ticket" || product.id === FRAGMENT_PACK_ID;
    const max = single ? 1 : Math.max(1, Math.floor(coins / product.price));
    const retryQuantity = product.pending?.quantity;
    quantity = retryQuantity || Math.min(max, quantity);
    const art = find("shop-purchase-art");
    art.src = illustration(product.id, "high").src;
    art.toggleAttribute("data-fragment-pack", product.id === FRAGMENT_PACK_ID);
    find("shop-purchase-title").textContent = product.title;
    find("shop-purchase-description").textContent = product.description;
    find("shop-quantity").value = ui.number(quantity);
    dialog.querySelector(".shop-quantity-row").hidden = single;
    less.disabled = busy || !!retryQuantity || quantity <= 1;
    more.disabled = busy || !!retryQuantity || quantity >= max;
    pay.disabled = busy || product.unavailable || product.sold || !product.price || (!retryQuantity && coins < quantity * product.price);
    find("shop-purchase-total").textContent = busy ? ui.text("shop.wait") : ui.number(quantity * product.price);
  }

  function refreshOffer() {
    const request = ++revision;
    shell.ticket().then(value => {
      if (request !== revision) return;
      offer = value;
      render();
      if (dialog.open) details();
    }).catch(() => {});
  }

  function applyQuota(response) {
    if (response?.ok && response.data?.quota) {
      quota = response.data.quota;
      if (typeof response.data.available === "boolean") adAvailable = response.data.available;
      quotaRefreshAt = Date.now() + (quota.resetSeconds + 1) * 1000;
    } else {
      quotaRefreshAt = Date.now() + 10000;
    }
  }

  async function refreshQuota() {
    const request = ++adRevision;
    quotaRefreshAt = Infinity;
    const response = await game.profile.shopAdQuota();
    if (request !== adRevision) return;
    applyQuota(response);
    render();
  }

  async function openAd(offerId) {
    const request = ++adRevision;
    adBusy = true;
    render();
    const response = await game.profile.startShopAd(offerId);
    if (request !== adRevision) return;
    adBusy = false;
    applyQuota(response);
    if (response?.ok && response.data?.opened) {
      if (offerId !== "league-ticket" && offerId !== FRAGMENT_PACK_ID) game.tap("shop:ad:items:" + offerId);
      status.textContent = "";
      adProduct = offerId;
      adViewing = { offer: offerId, requestId: response.data.requestId };
      adPlayer.open(response.data.videoUrl, response.data.watchSeconds);
    } else {
      status.textContent = ui.text("shop.ads_soon");
    }
    render();
  }

  list.addEventListener("click", event => {
    const button = event.target.closest("[data-shop-item], [data-shop-ad]");
    if (!button || button.disabled || button.hidden) return;
    const adItem = button.dataset.shopAd;
    if (adItem) {
      void openAd(adItem);
      return;
    }
    active = button.dataset.shopItem;
    quantity = 1;
    opener = button;
    find("shop-purchase-notice").textContent = "";
    details();
    dialog.showModal();
  });
  async function claimAd() {
    const viewing = adViewing;
    if (!viewing) return;
    adViewing = null;
    const request = adRevision;
    adBusy = true;
    adDialog.close();
    render();
    const response = await game.profile.claimShopAd(viewing.offer, viewing.requestId);
    if (request !== adRevision) return;
    adBusy = false;
    applyQuota(response);
    if (response.ok && response.data?.claimed) {
      status.textContent = ui.text("daily.claimed");
      if (viewing.offer === "league-ticket") refreshOffer();
      if (viewing.offer === FRAGMENT_PACK_ID && response.data.reward && !screen.hidden) showFragmentReward(response.data.reward);
    } else {
      status.textContent = ui.text("shop.ads_soon");
    }
    render();
  }

  function closeAd() {
    adViewing = null;
    focusProduct(adProduct);
    adProduct = "";
  }

  function failAd() {
    if (adDialog.open) adDialog.close();
    status.textContent = ui.text("shop.ads_soon");
  }
  find("shop-purchase-cancel").addEventListener("click", () => dialog.close());
  less.addEventListener("click", () => { quantity--; details(); });
  more.addEventListener("click", () => { quantity++; details(); });
  dialog.addEventListener("close", () => {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else if (active) list.querySelector('[data-shop-item="' + active + '"]:enabled')?.focus({ preventScroll: true });
    active = null;
  });
  pay.addEventListener("click", async () => {
    if (!active || busy || pay.disabled) return;
    const item = active;
    const purchase = offer;
    game.audioUnlock();
    busy = true;
    details();
    render();
    let ok = false, reward;
    try {
      if (item === FRAGMENT_PACK_ID) {
        const receipt = await game.profile.buyShopFragmentPack();
        applyQuota(receipt);
        ok = Boolean(receipt.ok && receipt.data?.claimed);
        reward = receipt.data?.reward;
      } else {
        ok = item === "league-ticket" ? await shell.buyTicket(purchase) : await shell.buyItem(item, quantity);
      }
    } catch {
      ok = false;
    } finally {
      busy = false;
    }
    if (item === "league-ticket") {
      offer = null;
      if (!screen.hidden) refreshOffer();
    }
    if (ok) {
      if (dialog.open) dialog.close();
      status.textContent = ui.text("shop.purchased");
      if (reward && !screen.hidden) showFragmentReward(reward);
    } else {
      find("shop-purchase-notice").textContent = ui.text("shop.item_buy_failed");
    }
    render();
    if (dialog.open) details();
  });
  return { screen, warm() {
    const ids = shell.shop().products.map(product => product.id);
    for (const id of [...ids, "league-ticket", FRAGMENT_PACK_ID]) illustration(id, "low");
  }, open() {
    status.textContent = "";
    scroll.scrollTop = 0;
    offer = null;
    quota = null;
    adAvailable = true;
    adBusy = false;
    selectSection(shell.shop().fromLeague ? "other" : "boosts");
    void refreshQuota();
    refreshOffer();
  }, tick() {
    if (!adBusy && Date.now() >= quotaRefreshAt) void refreshQuota();
    render();
  }, close() {
    ++revision;
    ++adRevision;
    if (dialog.open) dialog.close();
    if (adDialog.open) adDialog.close();
    if (fragmentReward.open) fragmentReward.close();
    looks.close();
  } };
}

export function createTasksPanel(game, shell) {
  const screen = document.getElementById("tasks-screen");
  const ui = panelUI(shell);
  const list = screen.querySelector("#tasks-list");
  const timer = screen.querySelector("#tasks-countdown");
  const balance = screen.querySelector("#tasks-balance");
  const retry = screen.querySelector("#tasks-retry");
  const notice = screen.querySelector("#tasks-announcement");
  const template = document.getElementById("task-card-template");
  const icons = {
    height: "menu/art/tasks/trophy.png",
    collect_coins: "menu/art/hero-selection/coin.png",
    kill_mobs: "menu/art/profile/duel-1.png",
    kill_mob: "menu/art/profile/duel-1.png",
    ranked_runs: "menu/art/shop/league-ticket.png",
    ability_uses: "art64/abilities-staging/pilot-icon.png",
    ability_kills: "art64/abilities-staging/mage-icon.png",
    use_booster: "menu/art/shop/coolant.png",
  };
  const boosterIcons = {
    "item:second-life": "menu/art/shop/second-life.png",
    "item:start-boost": "menu/art/shop/start-boost.png",
    "item:coolant": "menu/art/shop/coolant.png",
  };
  let signature = "";
  let reloading = 0;

  function render() {
    const state = shell.tasks();
    const remaining = ui.text("daily.refresh_in", { time: state.time });
    if (timer.textContent !== remaining) timer.textContent = remaining;
    if (state.expires && Date.now() >= state.expires && !state.busy && reloading !== state.expires) {
      reloading = state.expires;
      game.tap("daily:reload");
    }
    const next = JSON.stringify([shell.language(), state.coins, state.items, state.busy, state.error, state.claiming]);
    if (signature === next) return;
    signature = next;
    ui.balance(balance, state.coins);
    retry.hidden = state.busy || state.items.length > 0;
    notice.textContent = state.error || (state.busy && !state.items.length ? ui.text("net.connecting") : "");
    const rows = state.items.map(task => {
      const row = template.content.firstElementChild.cloneNode(true);
      const ready = !task.claimed && task.progress >= task.target;
      const title = row.querySelector(".task-name");
      title.textContent = task.title;
      title.id = "task-title-" + task.id;
      row.dataset.state = task.claimed ? "claimed" : ready ? "ready" : "active";
      const runScope = ui.text("daily.run");
      const repeatsScope = task.title.toLocaleLowerCase(shell.language()).includes(runScope.toLocaleLowerCase(shell.language()));
      row.querySelector(".task-scope").textContent = task.scope === "run" && !repeatsScope ? runScope : "";
      const icon = row.querySelector(".task-symbol img");
      if (task.objective === "hero_runs") {
        icon.replaceWith(portrait(task.hero_id || "pilot", 32));
      } else {
        const booster = task.objective === "use_booster" ? boosterIcons[task.booster_key] : undefined;
        icon.src = stageArtUrl(booster || icons[task.objective] || icons.height);
        if (task.objective === "kill_mob" && task.mob_id) {
          shell.guideIcon("mobs", task.mob_id, { map: task.map_id }).then(sprite => {
            if (sprite && icon.isConnected) icon.src = sprite.toDataURL();
          }).catch(() => {});
        }
      }
      row.querySelector(".task-reward span").textContent = "+" + ui.number(task.reward_coins);
      row.querySelector(".task-counter").textContent = ui.taskProgress(task);
      const progress = row.querySelector("progress");
      progress.value = task.progress;
      progress.max = task.target;
      progress.setAttribute("aria-labelledby", title.id);
      const claim = row.querySelector(".task-claim");
      claim.hidden = !ready;
      claim.disabled = state.busy;
      claim.dataset.claimTask = task.action;
      claim.firstElementChild.textContent = ui.text("daily.claim");
      const claimed = row.querySelector(".task-claimed");
      claimed.hidden = !task.claimed;
      claimed.textContent = ui.text("daily.claimed");
      return row;
    });
    const focused = document.activeElement?.dataset.claimTask;
    list.replaceChildren(...rows);
    if (focused) Array.from(list.querySelectorAll("[data-claim-task]:enabled:not([hidden])"))
      .find(button => button.dataset.claimTask === focused)?.focus({ preventScroll: true });
  }
  retry.addEventListener("click", () => game.tap("daily:reload"));
  list.addEventListener("click", event => {
    const claim = event.target.closest("button[data-claim-task]:enabled:not([hidden])");
    if (claim) game.tap(claim.dataset.claimTask);
  });
  return { screen, open() {
    signature = "";
    screen.querySelector(".tasks-scroll").scrollTop = 0;
    render();
  }, tick: render };
}

export function bindBonusOptions(game, shell, list, scroll) {
  const ui = panelUI(shell);
  let signature = "";

  function render() {
    const state = shell.bonuses();
    if (!state) return;
    const next = JSON.stringify([shell.language(), state]);
    if (signature === next) return;
    signature = next;
    const focused = document.activeElement?.dataset.bonus;
    const position = scroll.scrollTop;
    list.replaceChildren(...state.items.map(item => {
      const row = document.createElement("li");
      const button = textNode("button", "", "bonus-option");
      button.type = "button";
      button.dataset.bonus = item.id;
      button.disabled = !item.stock;
      button.setAttribute("aria-pressed", String(item.selected));
      const image = new Image(52, 52);
      image.className = "bonus-art";
      image.alt = "";
      image.src = stageArtUrl("menu/art/shop/" + item.id + ".png");
      const copy = textNode("span", "", "bonus-copy");
      copy.append(textNode("span", ui.sentence(item.title), "bonus-name"),
        textNode("span", ui.text("shop.in_stock", { n: ui.number(item.stock) }), "bonus-stock"));
      const check = textNode("span", "", "bonus-check");
      check.setAttribute("aria-hidden", "true");
      button.append(image, copy, check);
      row.append(button);
      return row;
    }));
    scroll.scrollTop = position;
    if (focused) list.querySelector('[data-bonus="' + focused + '"]:enabled')?.focus({ preventScroll: true });
  }
  list.addEventListener("click", event => {
    const button = event.target.closest("[data-bonus]:enabled");
    if (!button) return;
    game.audioUnlock();
    game.tap("bonus:toggle:" + button.dataset.bonus);
    render();
  });
  return render;
}

export function createBonusesPanel(game, shell) {
  const screen = document.getElementById("bonuses-screen");
  const scroll = screen.querySelector(".bonuses-scroll");
  const list = screen.querySelector("#bonus-options");
  const confirm = screen.querySelector("#bonuses-confirm-label");
  const ui = panelUI(shell);
  const renderOptions = bindBonusOptions(game, shell, list, scroll);

  function render() {
    const state = shell.bonuses();
    if (!state) return;
    screen.dataset.menuMap = state.map;
    confirm.textContent = ui.sentence(state.label);
    renderOptions();
  }
  return { screen, open() { scroll.scrollTop = 0; render(); }, tick: render };
}
