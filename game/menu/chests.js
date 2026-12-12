import { heroFragmentIcon, panelUI, stageArtUrl, textNode } from "./panel-ui.js";
import { createRewardAdPlayer } from "./reward-ad-dialog.js";

const CHEST_KINDS = ["day", "week"];
const CHEST_REFRESH_MS = 60_000;
const CHEST_VISIT_KEY = "hoppak.chests-visited.";
const FRAMES = [
  ["closed", ""],
  ["ajar", "-ajar"],
  ["open", "-open"],
];
const BOOST_TITLES = {
  "start-boost": "start_boost.title",
  "second-life": "second_life.title",
  coolant: "coolant.title",
};

export function createChestsPanel(game, shell) {
  const screen = document.getElementById("chests-screen");
  const ui = panelUI(shell);
  const list = screen.querySelector("#chest-list");
  const template = document.getElementById("chest-card-template");
  const status = screen.querySelector("#chest-status");
  const retry = screen.querySelector("#chest-retry");
  const locked = screen.querySelector(".chest-volcano-lock");
  const balance = screen.querySelector("#chest-balance");
  const rewardDialog = screen.querySelector("#chest-reward");
  const done = rewardDialog.querySelector("[data-chest-done]");
  const adDialog = screen.querySelector("#chest-ad-dialog");
  const adPlayer = createRewardAdPlayer(adDialog, {
    finish: finishAd,
    close() { if (!adDialog.open) viewing = null; },
    error() {
      adDialog.close();
      message = "shop.ads_soon";
      render();
    },
  });
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const images = new Map();
  const art = (kind, suffix = "") =>
    new URL(stageArtUrl("menu/art/chests/" + kind + suffix + ".webp"), document.baseURI).href;
  const cards = CHEST_KINDS.map(kind => {
    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.chest = kind;
    card.querySelector(".chest-illustration").src = art(kind);
    list.append(card);
    return {
      kind,
      title: card.querySelector("h2"),
      cadence: card.querySelector(".chest-condition"),
      coins: card.querySelector("[data-chest-coins]"),
      fragments: card.querySelector("[data-chest-fragments]"),
      boost: card.querySelector("[data-chest-boost]"),
      free: card.querySelector('[data-chest-action="open"]'),
      ad: card.querySelector('[data-chest-action="ad-start"]'),
      adLabel: card.querySelector("[data-chest-ad-label]"),
      adCount: card.querySelector(".chest-ad-count"),
    };
  });
  let session = {};
  let active = false;
  let owner = "";
  let state = null;
  let loading = false;
  let busy = false;
  let loadFailed = false;
  let message = "";
  let rendered = "";
  let refreshAt = Infinity;
  let viewing = null;
  let revealTimer = 0;
  const freeRequests = new Map();
  const pendingAds = new Map();
  const visitedOwners = new Set();

  function rememberVisit() {
    if (!owner || visitedOwners.has(owner)) return;
    visitedOwners.add(owner);
    try { sessionStorage.setItem(CHEST_VISIT_KEY + owner, "1"); } catch {}
  }

  function changeOwner(nextOwner) {
    if (nextOwner === owner) return;
    session = {};
    owner = nextOwner;
    try { if (owner && sessionStorage.getItem(CHEST_VISIT_KEY + owner)) visitedOwners.add(owner); } catch {}
    freeRequests.clear();
    pendingAds.clear();
    state = null;
    loading = false;
    busy = false;
    loadFailed = false;
    refreshAt = Date.now();
    message = "";
    if (adDialog.open) adDialog.close();
    if (rewardDialog.open) rewardDialog.close();
    viewing = null;
  }

  function current(context, player) {
    return context === session && player === owner && player === game.profile.chestOwner();
  }

  function applyState(next) {
    state = next;
    if (active && state.unlocked) rememberVisit();
    const times = CHEST_KINDS.flatMap(kind => {
      const { free, adsLeft, adLimit, freeResetAt, adResetAt } = state.chests[kind];
      return [free ? null : freeResetAt, adsLeft === adLimit ? null : adResetAt];
    }).filter(Boolean).map(time => Date.parse(time));
    const now = Date.now();
    refreshAt = Math.max(now + 1_000, Math.min(now + CHEST_REFRESH_MS, ...times));
  }

  function timeUntil(deadline, now) {
    const minutes = Math.max(1, Math.ceil((Date.parse(deadline) - now) / 60_000));
    const [value, unit] = minutes >= 1440 ? [Math.ceil(minutes / 1440), "day"]
      : minutes >= 60 ? [Math.ceil(minutes / 60), "hour"] : [minutes, "minute"];
    return new Intl.NumberFormat(shell.language(), { style: "unit", unit, unitDisplay: "short" }).format(value);
  }

  function render() {
    const cash = state?.coins ?? shell.shop().coins;
    const isLocked = state ? !state.unlocked : owner && !shell.canOpenChests();
    const now = Date.now();
    const next = JSON.stringify([shell.language(), state, cash, isLocked, busy, loadFailed, message,
      loading, [...freeRequests.keys()], [...pendingAds.keys()], Math.floor(now / 60_000)]);
    if (next === rendered) return;
    rendered = next;
    ui.balance(balance, cash);
    locked.hidden = !isLocked;
    screen.toggleAttribute("data-locked", Boolean(isLocked));
    retry.hidden = !loadFailed;
    status.hidden = !message && !loading;
    status.textContent = message ? ui.text(message) : loading ? ui.text("net.connecting") : "";
    list.hidden = !state;
    for (const card of cards) {
      const { kind } = card;
      const chest = state?.chests[kind];
      if (!chest) continue;
      const canRecoverFree = freeRequests.has(kind);
      const canRecoverAd = pendingAds.has(kind);
      const adReset = chest.adsLeft === 0 && chest.adResetAt;
      card.title.textContent = ui.text("chest." + kind);
      card.cadence.textContent = !chest.free && !isLocked && chest.freeResetAt
        ? ui.text("daily.refresh_in", { time: timeUntil(chest.freeResetAt, now) })
        : ui.text("chest." + kind + "_interval");
      card.coins.textContent = ui.text("chest.coins_range", { min: ui.number(chest.coins[0]), max: ui.number(chest.coins[1]) });
      const [min, max] = chest.fragments;
      card.fragments.closest("li").hidden = max === 0;
      card.fragments.textContent = min === max
        ? ui.text("chest.fragments_exact", { n: ui.number(max) })
        : ui.text("chest.fragments_range", { min: ui.number(min), max: ui.number(max) });
      card.boost.hidden = !chest.boost;
      card.boost.querySelector("span").textContent = ui.text("chest.random_boost");
      card.free.disabled = busy || loading || loadFailed || isLocked || (!chest.free && !canRecoverFree);
      card.free.firstElementChild.textContent = ui.text(canRecoverFree ? "shop.retry" : chest.free || isLocked ? "chest.free" : "daily.claimed");
      card.ad.disabled = busy || loading || loadFailed || isLocked || (!canRecoverAd && (!state.adAvailable || !chest.adsLeft));
      card.adLabel.textContent = ui.text(canRecoverAd ? "shop.retry" : "shop.ad_short");
      card.adCount.textContent = ui.number(chest.adsLeft) + "/" + ui.number(chest.adLimit);
      card.ad.title = isLocked ? ui.text("chest.locked") : !state.adAvailable ? ui.text("shop.ads_soon")
        : adReset ? ui.text("daily.refresh_in", { time: timeUntil(adReset, now) }) : ui.text("shop.watch_ad");
    }
  }

  async function refresh() {
    if (!owner || loading || busy || viewing || rewardDialog.open) return;
    const context = session;
    const player = owner;
    loading = true;
    loadFailed = false;
    message = "";
    if (active) render();
    const response = await game.profile.chestState();
    if (!current(context, player)) return;
    loading = false;
    if (response.ok && response.data?.state) {
      applyState(response.data.state);
    } else {
      refreshAt = Date.now() + CHEST_REFRESH_MS;
      loadFailed = true;
      message = "chest.error";
    }
    if (active) render();
  }

  function reveal() {
    rewardDialog.dataset.phase = "revealed";
    done.focus({ preventScroll: true });
  }

  function showReward(kind, reward) {
    const coins = rewardDialog.querySelector('[data-reward="coins"]');
    const boost = rewardDialog.querySelector('[data-reward="boost"]');
    coins.querySelector("strong").textContent = "+" + ui.number(reward.coins);
    rewardDialog.querySelectorAll('[data-reward="fragments"]').forEach(item => item.remove());
    const fragments = reward.heroFragments ?? (reward.fragments ? { [reward.hero]: reward.fragments } : {});
    for (const [hero, count] of Object.entries(fragments)) {
      const item = document.createElement("li");
      item.dataset.reward = "fragments";
      item.append(heroFragmentIcon(), textNode("strong", "+" + ui.number(count)),
        textNode("span", ui.text("chest.hero_fragments", { hero: ui.text("hero." + hero + ".name") })));
      boost.before(item);
    }
    boost.hidden = !reward.booster;
    if (reward.booster) {
      boost.querySelector("img").src = stageArtUrl("menu/art/shop/" + reward.booster + ".png");
      boost.querySelector("span").textContent = ui.sentence(ui.text(BOOST_TITLES[reward.booster]));
    }
    for (const [frame, suffix] of FRAMES) {
      rewardDialog.style.setProperty("--" + frame + "-art", 'url("' + art(kind, suffix) + '")');
    }
    rewardDialog.toggleAttribute("data-weekly", kind === "week");
    rewardDialog.toggleAttribute("data-animated", !motion.matches);
    rewardDialog.dataset.phase = "opening";
    rewardDialog.showModal();
    if (motion.matches) reveal();
    else revealTimer = setTimeout(reveal, 690);
  }

  function canRetry(response) {
    return !response.status || response.status >= 500;
  }

  async function act(action, kind, requestId) {
    const context = session;
    const player = owner;
    busy = true;
    message = "";
    render();
    const response = await game.profile.chestAction(action, kind, player, requestId);
    if (!current(context, player)) {
      if (player === owner && player === game.profile.chestOwner()) refreshAt = Date.now();
      return;
    }
    busy = false;
    const data = response.data;
    const recoverable = !response.ok && canRetry(response);
    if (!recoverable) {
      if (action === "open") freeRequests.delete(kind);
      if (action === "ad-claim") pendingAds.delete(kind);
    }
    if (response.ok && data?.state) {
      applyState(data.state);
      if (data.claimed) showReward(kind, data.reward);
      else if (data.opened) {
        viewing = { kind, requestId };
        adPlayer.open(data.videoUrl, data.watchSeconds);
      } else if (action === "ad-claim") message = "daily.claim_failed";
      else if (action === "ad-start" && data.state.chests[kind].adsLeft) message = "shop.ads_soon";
    } else if (data?.message === "CHESTS_LOCKED") {
      void refresh();
    } else {
      message = data?.message === "WALLET_FULL" ? "daily.wallet_full" : "chest.error";
    }
    render();
  }

  function finishAd() {
    if (!viewing || !current(session, owner)) return;
    const { kind, requestId } = viewing;
    viewing = null;
    pendingAds.set(kind, requestId);
    adDialog.close();
    void act("ad-claim", kind, requestId);
  }

  list.addEventListener("click", event => {
    const button = event.target.closest("[data-chest-action]:enabled");
    if (!button || busy || !session || !owner || owner !== game.profile.chestOwner()) return;
    game.audioUnlock();
    const { chest: kind } = button.closest(".chest-card").dataset;
    if (button.dataset.chestAction === "open") {
      const requestId = freeRequests.get(kind) || game.profile.chestRequestId();
      freeRequests.set(kind, requestId);
      void act("open", kind, requestId);
    } else if (pendingAds.has(kind)) {
      void act("ad-claim", kind, pendingAds.get(kind));
    } else {
      void act("ad-start", kind, game.profile.chestRequestId());
    }
  });
  retry.addEventListener("click", () => void refresh());
  done.addEventListener("click", () => rewardDialog.close());
  rewardDialog.addEventListener("close", () => { if (!rewardDialog.open) clearTimeout(revealTimer); });

  return {
    screen,
    warm() {
      for (const kind of CHEST_KINDS) {
        for (const [, suffix] of FRAMES) {
          const url = art(kind, suffix);
          if (images.has(url)) continue;
          const image = new Image();
          image.fetchPriority = "low";
          image.src = url;
          images.set(url, image);
        }
      }
    },
    homeNotice(entering) {
      changeOwner(game.profile.chestOwner());
      if (!shell.ready() || !shell.canOpenChests() || !owner) return "";
      if (entering || Date.now() >= refreshAt) void refresh();
      if (!state?.unlocked) return "";
      if (CHEST_KINDS.some(kind => state.chests[kind].free)) return "chest.free";
      const canWatch = state.adAvailable && CHEST_KINDS.some(kind => state.chests[kind].adsLeft > 0);
      return canWatch && !visitedOwners.has(owner) ? "shop.watch_ad" : "";
    },
    open() {
      active = true;
      session = {};
      changeOwner(game.profile.chestOwner());
      if (shell.canOpenChests()) rememberVisit();
      state = null;
      loading = loadFailed = busy = false;
      refreshAt = Date.now();
      message = "";
      screen.querySelector(".chests-scroll").scrollTop = 0;
      this.warm();
      render();
      if (shell.ready()) void refresh();
    },
    tick() {
      changeOwner(game.profile.chestOwner());
      if (shell.ready() && Date.now() >= refreshAt) void refresh();
      render();
    },
    close() {
      active = false;
      session = {};
      loading = busy = false;
      viewing = null;
      clearTimeout(revealTimer);
      if (adDialog.open) adDialog.close();
      if (rewardDialog.open) rewardDialog.close();
    },
  };
}
