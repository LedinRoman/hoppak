import { createHeroUnlock } from "./hero-unlock.js";
import { createHeroStars } from "./hero-stars.js";
import { bindCenteredRail, createHeroCooldownLine, stageArtUrl } from "./panel-ui.js";
import { createBonusesPanel, createShopPanel, createTasksPanel } from "./commerce.js";
import { createChestsPanel } from "./chests.js";
import { createMatchPanel, createFriendsPanel, createDuelPanel, createDuelReplayControls } from "./network-panels.js";
import { createLeaguePanel, createMatchSearchPanel } from "./league-panel.js";
import { createAvatarPanel, createAvatarUnlockDialog, createProfilePanel, createResultsPanel, createRecordsPanel, createSessionPanel, createLevelRewardDialog } from "./info-panels.js";
import { createGuidePanel } from "./guide-panel.js";
import { createSettingsPanel } from "./settings-panel.js";

const startScreen = document.getElementById("start-screen");
const chestShortcut = startScreen.querySelector('[data-screen="chests"]');
const homeActions = document.getElementById("start-actions");
const tasksShortcut = homeActions.querySelector('[data-screen="tasks"]');
const playActions = document.getElementById("play-actions");
const playButton = homeActions.querySelector('[data-screen="play"]');
const leagueButton = playActions.querySelector('[data-screen="leagues"]');
const leagueLockNote = document.getElementById("league-lock-note");
const duelButton = playActions.querySelector('[data-screen="duels"]');
const duelLockNote = document.getElementById("duel-lock-note");
const campaignScreen = document.getElementById("campaign-screen");
const campaignList = document.getElementById("campaign-maps");
const campaignComingSoon = document.getElementById("campaign-coming-soon");
const campaignScroll = document.getElementById("campaign-scroll");
const campaignMapTemplate = document.getElementById("campaign-map-template");
const campaignError = document.getElementById("campaign-error");
const heroPicker = document.getElementById("hero-picker");
const heroRail = document.getElementById("hero-rail");
const centerHero = bindCenteredRail(heroRail, item => {
  const index = Number(item.dataset.hero);
  if (index !== previewHeroIndex) previewHero(index);
});
const heroPickerCopy = document.getElementById("hero-picker-copy");
const heroPickerName = document.getElementById("hero-picker-name");
const heroPickerAbility = document.getElementById("hero-picker-ability");
const heroPickerAbilityIcon = document.getElementById("hero-picker-ability-icon");
const heroPickerDescription = document.getElementById("hero-picker-description");
const heroPickerCooldown = document.getElementById("hero-picker-cooldown");
const heroPickerSeal = document.getElementById("hero-picker-seal");
const heroPickerWallet = document.getElementById("hero-picker-wallet");
const heroPickerWalletValue = document.getElementById("hero-picker-wallet-value");
const heroPickerChoose = document.getElementById("hero-picker-choose");
const heroPickerActionLabel = document.getElementById("hero-picker-action-label");
const heroPickerActionCoin = document.getElementById("hero-picker-action-coin");
const heroPickerError = document.getElementById("hero-picker-error");
const pickerCanvas = document.getElementById("picker-hero");
const pickerUpcoming = document.getElementById("picker-hero-upcoming");
const pickerContext = pickerCanvas.getContext("2d");
const unlockCanvas = document.getElementById("picker-hero-unlock");
const heroUnlock = createHeroUnlock(unlockCanvas);
let pickerFrame = null;
const gameArea = document.getElementById("wrap");
const gameCanvas = document.getElementById("c");
const pauseDialog = document.getElementById("pause-screen");
const tutorialDialog = document.getElementById("tutorial-screen");
const tutorialTitle = document.getElementById("tutorial-title");
const tutorialBody = document.getElementById("tutorial-body");
const tutorialPrimary = document.getElementById("tutorial-primary");
const tutorialDismiss = document.getElementById("tutorial-dismiss");
let tutorialLayout = "";
const pauseResume = document.getElementById("pause-resume");
const pauseHome = document.getElementById("pause-home");
const pauseRotate = document.getElementById("pause-rotate");
const pauseSound = document.getElementById("pause-sound");
const resumeCountdown = document.getElementById("resume-countdown");
const playBonusStatus = document.getElementById("play-bonus-status");
const playBonusIcon = playBonusStatus.querySelector("img");
const playBonusText = playBonusStatus.querySelector("span");
const playBonusRetry = document.getElementById("play-bonus-retry");
const heroCanvas = document.getElementById("menu-hero");
const heroContext = heroCanvas.getContext("2d");
const heroStage = heroCanvas.parentElement;
const heroFrameHeight = 204;
const errorNotice = document.getElementById("menu-error");
const loader = document.getElementById("game-loading");
const loaderLabel = document.getElementById("game-loading-label");
const loaderPercent = document.getElementById("game-loading-percent");
const loaderBar = document.getElementById("game-loading-progress");
const loaderRetry = document.getElementById("game-loading-retry");
let bootLoading = loader ? { done: 0, total: 1 } : null;
let backgroundLoading = null;
const game = window.__hoppak;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const shell = game?.menuShell;
const heroStars = shell ? createHeroStars(game, shell) : null;
const menuInvite = document.getElementById("menu-invite");
const inviteCopy = document.getElementById("menu-invite-copy");
const inviteSender = document.getElementById("menu-invite-sender");
const inviteJoin = menuInvite.querySelector('[data-screen="invite:join"]');
const inviteClose = menuInvite.querySelector('[data-screen="invite:close"]');
const panels = shell ? new Map([
  ["items", createShopPanel(game, shell)],
  ["bonuses", createBonusesPanel(game, shell)],
  ["daily", createTasksPanel(game, shell)],
  ["chests", createChestsPanel(game, shell)],
  ["friends", createFriendsPanel(game, shell)],
  ["profile", createProfilePanel(game, shell)],
  ["profile-avatars", createAvatarPanel(game, shell)],
  ["leaderboard", createRecordsPanel(game, shell)],
  ["notice", createSessionPanel(game, shell)],
  ["ency", createGuidePanel(game, shell)],
  ["settings", createSettingsPanel(game, shell)],
  ["net", createMatchPanel(game, shell)],
  ["duels", createDuelPanel(shell)],
  ["duel-search", createMatchSearchPanel(shell, "duel")],
  ["league", createLeaguePanel(game, shell)],
  ["league-search", createMatchSearchPanel(shell, "league")],
  ["results", createResultsPanel(game, shell)],
]) : new Map();
const showLevelReward = shell ? createLevelRewardDialog(shell) : null;
const showAvatarUnlock = shell ? createAvatarUnlockDialog(shell) : null;
const replayControls = shell ? createDuelReplayControls(shell, () => {
  game.tap("duel:replay:back");
  synchronizeView();
}) : null;
const localizedMenu = document.querySelectorAll("[data-menu-text]");
const localizedAria = document.querySelectorAll("[data-menu-aria]");
let activePanel = null;
let nextPanelTick = 0;
const panelBackActions = {
  items: "back", daily: "back", chests: "back", friends: "friend:back", profile: "prof:close",
  ency: "back", settings: "set", net: "net:back", results: "menu", bonuses: "bonus:cancel",
  "profile-avatars": "prof:avatars:back", leaderboard: "board:back", league: "league:back", "league-search": "league:cancel",
  duels: "duel:back", "duel-search": "duel:cancel",
};
const upcomingHeroes = [
  ["hood", "menu.coming_hood"],
  ["helm", "menu.coming_helm"],
].map(([id, label]) => ({
  id, label, name: "Coming soon", available: false, upcoming: true,
}));

const screens = {
  shop: "shop",
  tasks: "daily",
  chests: "chests",
  profile: "acct",
  friends: "tab:friends",
  encyclopedia: "ency",
  settings: "set",
  campaign: "camp",
  leagues: "tab:leagues",
  duels: "duel:open",
  "duel-search": "duel:search",
  "duel-cancel": "duel:cancel",
  "duel-back": "duel:back",
  "friendly-match": "net:menu",
  "settings-tutorial": "tutorial:open",
  "settings-feedback": "set:feedback",
  "profile-avatars": "prof:avatars",
  "profile-login": "prof:login",
  "profile-logout": "prof:logout",
  "profile-leaderboard": "prof:leaderboard",
  "results-home": "menu",
  "results-repeat": "rematch",
  "results-share": "results:share",
  "bonuses-confirm": "bonus:confirm",
  "league-search-cancel": "league:cancel",
};

const knownMaps = new Set();
const campaignArt = new Map();
const lastMapKey = "hoppak.menu.lastMap";
let lastPlayedMap = "city";
let view = "";
let locale = "";
let heroState = "";
let heroPickerInMatch = false;
let campaignState = "";
let loadingCampaignMap = "";
let backShown = false;
let inviteId = "";
let returnFocus = null;
let pendingAction = false;
let heldPointer = null;
let heroViewport = null;
let pickerViewport = null;
let heroRoster = [];
let previewHeroIndex = 0;
let displayedHeroCoins = null;

function distance(value) {
  return value.toLocaleString(locale || "en").replace(/\u00a0/g, "\u202f");
}

function readLastPlayedMap() {
  try {
    const saved = window.localStorage.getItem(lastMapKey);
    if (knownMaps.has(saved)) return saved;
  } catch {
    // Storage may be disabled in an embedded browser.
  }
  const { bg, mapBest } = game.getSave();
  return knownMaps.has(bg) && mapBest[bg] > 0 ? bg : "city";
}

function rememberLastPlayedMap(id) {
  if (!knownMaps.has(id) || id === lastPlayedMap) return;
  lastPlayedMap = id;
  document.documentElement.dataset.menuMap = id;
  try {
    window.localStorage.setItem(lastMapKey, id);
  } catch {
    // Keep the new background for the current session.
  }
}

window.addEventListener("hoppak-progress-reset", () => rememberLastPlayedMap("city"));

function campaignKey() {
  const { owned, mapBest, coins } = game.getSave();
  const maps = Array.from(knownMaps, id => (owned["map:" + id] ? 1 : 0) + ":" + (mapBest[id] || 0));
  return [locale, shell.ready(), coins, shell.pendingPurchase(), shell.preparingRun() && loadingCampaignMap, ...maps].join("|");
}

function renderCampaign(preservePosition = false) {
  const scroll = campaignScroll.scrollTop;
  const focusedMap = document.activeElement?.dataset.map;
  const rows = document.createDocumentFragment();
  const maps = shell.maps();
  const coins = game.getSave().coins;
  const ready = shell.ready();
  const pending = shell.pendingPurchase();
  let current = null;

  for (const [index, map] of maps.entries()) {
    const row = campaignMapTemplate.content.firstElementChild.cloneNode(true);
    const button = row.querySelector("button");
    const nameElement = row.querySelector(".campaign-map-name");
    button.dataset.map = map.id;

    if (!map.available) {
      button.disabled = true;
      nameElement.textContent = heroText(shell.text("shop.unavailable_short"));
      row.querySelector(".campaign-map-thumb").hidden = false;
      row.querySelector(".campaign-map-chevron").hidden = true;
      const previous = maps[index - 1];
      const hint = row.querySelector(".campaign-map-hint");
      if (map.unlockable) {
        const price = distance(map.price);
        button.dataset.screen = "campaign-unlock";
        button.disabled = !ready || coins < map.price;
        hint.textContent = pending === "menu:map:" + index
          ? heroText(shell.text("shop.confirm", { n: price }))
          : shell.text("menu.unlock_price", { n: price });
        hint.hidden = false;
      } else if (previous?.available && previous.goal && previous.best < previous.goal) {
        hint.textContent = shell.text("menu.complete_previous_map");
        hint.hidden = false;
      }
    } else {
      const name = heroText(map.name);
      const completed = !map.goal || map.best >= map.goal;
      const best = distance(map.best);
      const goal = distance(map.goal);
      const metric = shell.text("unit.meters", { n: completed ? best : best + " / " + goal }).toLocaleLowerCase(locale);
      nameElement.textContent = name;
      button.disabled = !ready;
      button.setAttribute("aria-label", shell.text(completed ? "menu.map_best" : "menu.map_progress", { name, n: best, goal }));

      row.querySelector(".campaign-map-art").replaceWith(campaignImage(map.id, "high"));
      if (shell.preparingRun() && loadingCampaignMap === map.id) {
        row.setAttribute("data-loading", "");
        const status = row.querySelector(".campaign-map-loading");
        status.textContent = shell.text("menu.loading_map");
        status.hidden = false;
        button.setAttribute("aria-disabled", "true");
        button.removeAttribute("aria-label");
      } else if (completed) {
        const record = row.querySelector(".campaign-record");
        record.textContent = " · " + metric;
        record.hidden = false;
      } else {
        const progress = row.querySelector(".campaign-progress");
        const meter = row.querySelector(".campaign-meter");
        progress.textContent = metric;
        progress.hidden = false;
        meter.max = map.goal;
        meter.value = map.best;
        meter.hidden = false;
      }

      if (map.id === lastPlayedMap) {
        row.dataset.current = "";
        current = button;
      }
    }
    rows.append(row);
  }

  rows.append(campaignComingSoon);
  campaignList.replaceChildren(rows);
  campaignState = campaignKey();
  campaignScroll.scrollTop = preservePosition ? scroll : 0;
  if (!preservePosition && current && lastPlayedMap !== "city") current.scrollIntoView({ block: "nearest" });
  if (preservePosition && knownMaps.has(focusedMap)) {
    campaignList.querySelector('[data-map="' + focusedMap + '"]:enabled')?.focus({ preventScroll: true });
  }
  return (current?.disabled ? null : current) || campaignList.querySelector("button:enabled");
}

function campaignImage(id, priority) {
  let image = campaignArt.get(id);
  if (!image) {
    image = new Image();
    image.className = "campaign-map-art";
    image.alt = "";
    image.decoding = "async";
    image.fetchPriority = priority;
    image.src = stageArtUrl("menu/art/map-previews/panoramas/" + id + ".webp");
    campaignArt.set(id, image);
  } else if (priority === "high") image.fetchPriority = "high";
  return image;
}

function heroText(value) {
  return shell.label(value);
}

function heroKey() {
  const save = game.getSave();
  const profile = game.profile.confirmedProfile();
  return [locale, save.char, profile?.id, profile?.progressResetAt, ...Object.entries(profile?.heroStars || {}),
    ...Array.from({ length: 6 }, (_, index) => Boolean(save.owned["char:" + index]))].join("|");
}

function updateHeroPickerWallet(hero) {
  const coins = game.getSave().coins;
  if (coins !== displayedHeroCoins) {
    displayedHeroCoins = coins;
    const formatted = distance(coins);
    heroPickerWalletValue.textContent = formatted.replace(/\u202f/g, "\u2009");
    heroPickerWallet.setAttribute("aria-label", shell.text("menu.balance_label", { n: formatted }));
    heroPickerWallet.title = shell.text("unit.coins", { n: coins });
  }
  const locked = !hero.available && !hero.upcoming;
  const unaffordable = locked && coins < hero.price;
  const disabled = !shell.ready() || hero.upcoming || unaffordable || Boolean(heroUnlock.frame);
  if (heroPickerChoose.disabled !== disabled) heroPickerChoose.disabled = disabled;
  heroPickerChoose.toggleAttribute("data-unaffordable", unaffordable);
  const confirming = locked && shell.pendingPurchase() === "menu:hero:" + hero.index;
  heroPickerActionCoin.hidden = !locked || confirming;
  if (locked) {
    const price = distance(hero.price);
    const caption = confirming ? heroText(shell.text("shop.confirm", { n: "" }).trim()) : price;
    if (heroPickerActionLabel.textContent !== caption) heroPickerActionLabel.textContent = caption;
    const title = shell.text(unaffordable ? "menu.hero_locked" : "menu.buy_price", { n: price });
    const label = confirming ? heroText(shell.text("shop.confirm", { n: price })) : title;
    if (heroPickerChoose.title !== title) heroPickerChoose.title = title;
    if (heroPickerChoose.getAttribute("aria-label") !== label) heroPickerChoose.setAttribute("aria-label", label);
  }
}

function stopHeroUnlock() {
  if (!heroUnlock.frame) return;
  heroUnlock.stop();
  heroPicker.removeAttribute("data-unlocking");
  const hero = heroRoster[previewHeroIndex];
  heroPickerSeal.hidden = hero.available;
  updateHeroPickerWallet(hero);
}

function previewHero(index, immediate = false) {
  const count = heroRoster.length;
  if (!count) return null;
  shell.cancelPurchase();
  const next = (index % count + count) % count;
  if (next !== previewHeroIndex) {
    stopHeroUnlock();
    pickerFrame = null;
  }
  previewHeroIndex = next;
  const hero = heroRoster[previewHeroIndex];
  const upcoming = Boolean(hero.upcoming);
  heroStars.update(hero, heroPickerInMatch);
  const locked = !hero.available && !upcoming;
  heroPickerCopy.hidden = !hero.available;
  heroPickerName.textContent = hero.available ? hero.name : "";
  heroPickerAbility.textContent = hero.available ? heroText(hero.ability) : "";
  if (hero.available && heroPickerAbilityIcon.getAttribute("src") !== hero.abilityIcon) {
    heroPickerAbilityIcon.src = hero.abilityIcon;
  }
  heroPickerDescription.textContent = hero.available ? heroText(hero.description) : "";
  heroPickerCooldown.replaceChildren();
  if (hero.available && hero.cooldown) {
    heroPickerCooldown.append(createHeroCooldownLine(hero.cooldown, shell.text("hero.cooldown_label")));
  }
  heroPicker.toggleAttribute("data-locked", locked);
  heroPickerSeal.hidden = hero.available && !heroUnlock.frame;
  if (!hero.available) heroPickerSeal.setAttribute("aria-label", shell.text(hero.label || "menu.hero_locked", { n: distance(hero.price || 0) }));
  else heroPickerSeal.removeAttribute("aria-label");
  heroPickerChoose.toggleAttribute("data-upcoming", upcoming);
  heroPickerChoose.toggleAttribute("data-priced", locked);
  if (!locked) heroPickerChoose.removeAttribute("title");
  pickerUpcoming.hidden = !upcoming;
  pickerCanvas.hidden = upcoming;
  if (upcoming) {
    pickerUpcoming.src = "menu/art/hero-portraits/coming-soon/" + hero.id + "-full.png";
    heroPickerActionLabel.textContent = heroText(shell.text("menu.coming_soon"));
  } else {
    heroPickerActionLabel.removeAttribute("lang");
    heroPickerActionLabel.textContent = locked ? "" : heroText(shell.text("shop.select"));
  }
  if (hero.available) heroPickerChoose.setAttribute("aria-label", shell.text("menu.hero_select", { name: hero.name }));
  else heroPickerChoose.removeAttribute("aria-label");
  updateHeroPickerWallet(hero);

  for (const choice of heroRail.children) {
    choice.setAttribute("aria-pressed", String(Number(choice.dataset.hero) === previewHeroIndex));
  }
  const active = heroRail.children[previewHeroIndex];
  centerHero(active, immediate || reducedMotion.matches ? "auto" : "smooth");
  return active;
}

function renderHeroPicker(previousIndex) {
  heroPickerError.hidden = true;
  heroPickerError.textContent = "";
  const heroes = shell.heroes();
  heroRoster = heroPickerInMatch ? heroes.filter(hero => hero.available) : [...heroes, ...upcomingHeroes];
  heroState = heroKey();
  const picks = document.createDocumentFragment();
  for (const [index, hero] of heroRoster.entries()) {
    const button = document.createElement("button");
    button.className = "hero-portrait";
    button.type = "button";
    button.dataset.screen = "hero-preview";
    button.dataset.hero = String(index);
    const locked = !hero.available;
    button.toggleAttribute("data-locked", locked);
    const label = hero.label ? shell.text(hero.label) :
      locked ? shell.text("menu.hero_locked", { n: distance(hero.price) }) : hero.name;
    button.setAttribute("aria-label", label);
    const icon = document.createElement("img");
    let folder = "large";
    if (hero.upcoming) folder = "coming-soon";
    else if (locked) folder = "silhouettes";
    const path = "menu/art/hero-portraits/" + folder + "/" + hero.id;
    icon.className = "hero-portrait-art";
    icon.srcset = path + "@2x.png 2x, " + path + "@3x.png 3x";
    icon.src = path + ".png";
    icon.width = icon.height = 60;
    icon.alt = "";
    icon.draggable = false;
    button.append(icon);
    if (locked) {
      const lock = document.createElement("img");
      lock.className = "hero-portrait-lock";
      const lockPath = "menu/art/menu-icons/league-lock";
      lock.src = lockPath + ".png";
      lock.srcset = lockPath + "@2x.png 2x, " + lockPath + "@3x.png 3x";
      lock.width = lock.height = 20;
      lock.alt = "";
      lock.draggable = false;
      button.append(lock);
    }
    picks.append(button);
  }
  heroRail.replaceChildren(picks);
  const roomHero = heroPickerInMatch ? game.net.mePlayer()?.kind : undefined;
  const equippedKind = roomHero ?? game.getSave().char;
  const equipped = heroRoster.findIndex(hero => hero.index === equippedKind);
  const active = previewHero(previousIndex ?? Math.max(0, equipped), true);
  if (active && previousIndex === undefined) {
    requestAnimationFrame(() => {
      if (view === "heroes" && heroRail.children[previewHeroIndex] === active) centerHero(active, "auto");
    });
  }
  return active;
}

function bindHeroPreviewSwipe() {
  const stage = pickerCanvas.parentElement;
  let start = null;
  stage.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || heroRoster.length < 2 || event.target.closest("button")) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointerup", event => {
    if (start?.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = null;
    if (Math.abs(dx) < 32 || Math.abs(dx) <= Math.abs(dy)) return;
    const step = dx < 0 ? 1 : -1;
    previewHero(previewHeroIndex + (document.documentElement.dir === "rtl" ? -step : step));
  });
  const clearStart = event => {
    if (start?.id === event.pointerId) start = null;
  };
  stage.addEventListener("pointercancel", clearStart);
  stage.addEventListener("lostpointercapture", clearStart);
  stage.addEventListener("dragstart", event => event.preventDefault());
}

function closeHeroPicker() {
  if (window.history.state?.hoppakMenu === "heroes") window.history.back();
}

function desktopTelegram(app = window.Telegram?.WebApp) {
  return app?.platform === "macos" || app?.platform === "tdesktop";
}

function goBack() {
  const dialog = document.querySelector("dialog[open]");
  if (dialog === pauseDialog) { resumePausedRun(); return true; }
  if (dialog === tutorialDialog) { game.tap("tutorial:exit"); return true; }
  if (dialog === playBonusRetry) { leaveBonusRetry(); return true; }
  if (dialog) { dialog.close(); return true; }
  if (view === "duel-replay") {
    game.tap("duel:replay:back");
    synchronizeView();
    return true;
  }
  if (activePanel) {
    if (view === "notice") return false;
    if (!activePanel.back?.()) game.tap(panelBackActions[view]);
    synchronizeView();
    return true;
  }
  if (view === "heroes") closeHeroPicker();
  else if (view === "camp") {
    game.tap("back");
    synchronizeView();
  } else if (view === "menu" && !playActions.hidden) showPlayActions(false, true);
  else if (view === "play" && desktopTelegram()) {
    game.tap("pause");
    syncPause();
  }
  else return false;
  return true;
}

function syncTelegramBack() {
  const app = window.Telegram?.WebApp;
  const desktopPlay = view === "play" && desktopTelegram(app);
  if (desktopTelegram(app) && desktopPlay !== Boolean(app.isClosingConfirmationEnabled)) {
    if (desktopPlay) app.enableClosingConfirmation?.();
    else app.disableClosingConfirmation?.();
  }
  const button = app?.BackButton;
  if (!button) return;
  const show = desktopPlay || view === "duel-replay" || pauseDialog.open || tutorialDialog.open || playBonusRetry.open ||
    (Boolean(activePanel) && view !== "notice" && view !== "league-search" && view !== "duel-search") || view === "heroes" || view === "camp" ||
    (view === "menu" && !playActions.hidden);
  if (show === backShown) return;
  backShown = show;
  if (show) button.show();
  else button.hide();
}

function syncPause() {
  const state = view === "play" ? shell.pauseState() : null;
  const count = state?.countdown || 0;
  if (resumeCountdown.hidden === Boolean(count)) resumeCountdown.hidden = !count;
  if (count && resumeCountdown.textContent !== String(count)) resumeCountdown.textContent = String(count);
  if (!state || count) {
    if (pauseDialog.open) {
      pauseDialog.close();
      syncTelegramBack();
    }
    return;
  }
  pauseResume.hidden = state.rotate;
  pauseRotate.hidden = !state.rotate;
  pauseSound.checked = state.sound;
  if (!pauseDialog.open) {
    pauseDialog.showModal();
    syncTelegramBack();
  }
}

function syncTutorial() {
  const prompt = view === "play" ? shell.tutorialPrompt() : null;
  if (!prompt) {
    if (tutorialDialog.open) {
      tutorialDialog.close();
      if (view === "play" && !pauseDialog.open) gameCanvas.focus({ preventScroll: true });
      syncTelegramBack();
    }
    tutorialLayout = "";
    return;
  }
  const next = prompt.title + "|" + locale;
  if (next !== tutorialLayout) {
    tutorialLayout = next;
    tutorialDialog.dataset.tutorial = prompt.kind;
    tutorialTitle.textContent = heroText(shell.text(prompt.title));
    tutorialBody.textContent = prompt.body;
    tutorialPrimary.firstElementChild.textContent = heroText(shell.text(prompt.primary));
    tutorialPrimary.dataset.tutorialAction = prompt.action;
    tutorialDismiss.firstElementChild.textContent = heroText(shell.text(prompt.dismiss));
  }
  if (!tutorialDialog.open) {
    tutorialDialog.showModal();
    syncTelegramBack();
  }
}

function resumePausedRun() {
  if (!pauseDialog.open || pauseResume.hidden) return;
  game.tap("resume");
  syncPause();
}

function syncRunBonuses() {
  const notice = view === "play" ? shell.runBonusStatus() : null;
  if (notice) {
    const art = stageArtUrl("menu/art/shop/" + notice.item.id + ".png");
    const label = shell.text(notice.key);
    if (playBonusIcon.getAttribute("src") !== art) playBonusIcon.src = art;
    if (playBonusText.textContent !== label) playBonusText.textContent = label;
  }
  if (playBonusStatus.hidden === Boolean(notice)) playBonusStatus.hidden = !notice;
  const retry = view === "play" && shell.canRetryRunBonuses();
  if (retry === playBonusRetry.open) return;
  if (retry) {
    playBonusRetry.showModal();
  } else {
    playBonusRetry.close();
    if (view === "play" && !pauseDialog.open) gameCanvas.focus({ preventScroll: true });
  }
  syncTelegramBack();
}

function leaveBonusRetry() {
  game.tap("menu");
  syncRunBonuses();
  showPlayActions(false, false);
  synchronizeView();
  playButton.focus({ preventScroll: true });
}

function syncLocale() {
  const next = shell.language();
  if (locale === next) return;
  locale = next;
  displayedHeroCoins = null;
  for (const element of localizedMenu) {
    element.textContent = heroText(shell.text(element.dataset.menuText));
  }
  for (const element of localizedAria) {
    const key = element.dataset.menuAria;
    element.setAttribute("aria-label", shell.text(key));
  }
  for (const navigation of [homeActions, playActions]) navigation.dir = document.documentElement.dir;
  homeActions.setAttribute("aria-label", shell.text("menu.home"));
  playActions.setAttribute("aria-label", shell.text("menu.play_modes"));
  leagueLockNote.textContent = shell.leagueRequirement();
  duelLockNote.textContent = shell.duelRequirement();
  campaignScroll.setAttribute("aria-label", shell.text("menu.campaign_maps"));
  heroRail.parentElement.setAttribute("aria-label", shell.text("menu.choose_hero"));
  heroRail.parentElement.querySelector('[data-screen="hero-prev"]').setAttribute("aria-label", shell.text("menu.previous_hero"));
  heroRail.parentElement.querySelector('[data-screen="hero-next"]').setAttribute("aria-label", shell.text("menu.next_hero"));
  inviteId = "";
}

function syncInvite() {
  const invite = shell.invite();
  if (!invite) {
    if (!menuInvite.hidden) {
      if (view === "play" && menuInvite.contains(document.activeElement)) gameCanvas.focus({ preventScroll: true });
      menuInvite.hidden = true;
      inviteCopy.textContent = "";
    }
    inviteId = "";
    return;
  }
  if (invite.id !== inviteId) {
    inviteId = invite.id;
    inviteSender.textContent = invite.name;
    inviteCopy.textContent = shell.text("menu.invitation", { name: invite.name });
  }
  const top = invite.hudBottom == null ? "" :
    Math.round(gameCanvas.getBoundingClientRect().top + invite.hudBottom) + "px";
  if (menuInvite.style.getPropertyValue("--invite-hud-bottom") !== top) {
    menuInvite.style.setProperty("--invite-hud-bottom", top);
  }
  inviteJoin.hidden = !invite.canJoin;
  inviteJoin.disabled = invite.busy;
  inviteClose.disabled = invite.busy;
  menuInvite.hidden = false;
}

function syncModeAvailability() {
  const available = shell.canOpenLeagues();
  leagueButton.disabled = !available;
  leagueLockNote.hidden = available;
  const duels = shell.canOpenDuels();
  duelButton.disabled = !duels;
  duelLockNote.hidden = duels;
}

function warmMenuAssets() {
  const connection = navigator.connection;
  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "")) return;
  panels.get("items")?.warm();
  panels.get("chests")?.warm();
  campaignImage("city", "low");
  if (lastPlayedMap !== "city") campaignImage(lastPlayedMap, "low");
  shell.warmRun(lastPlayedMap);
}

function waitForImage(image) {
  if (typeof image.decode === "function") return image.decode();
  if (image.complete) return Promise.resolve();
  return new Promise(resolve => {
    image.addEventListener("load", resolve, { once: true });
    image.addEventListener("error", resolve, { once: true });
  });
}

function loadMenuArt(path) {
  const image = new Image();
  image.src = stageArtUrl(path);
  return waitForImage(image);
}

function visibleLoading() {
  return bootLoading || (view === "play" ? null : backgroundLoading);
}

function renderLoading() {
  if (!loader) return false;
  const progress = visibleLoading();
  if (startScreen.inert !== Boolean(progress)) {
    startScreen.inert = Boolean(progress);
    startScreen.toggleAttribute("aria-busy", Boolean(progress));
  }
  if (loaderRetry) loaderRetry.hidden = !progress?.retry;
  if (loader.hasAttribute("data-active") !== Boolean(progress)) {
    loader.toggleAttribute("data-active", Boolean(progress));
    loader.setAttribute("aria-hidden", String(!progress));
  }
  if (!progress) return false;
  const label = shell.text("menu.loading_game");
  if (loaderLabel.textContent !== label) loaderLabel.textContent = label;
  const percent = Math.floor(progress.done * 100 / progress.total);
  if (loaderBar.value !== percent) {
    loaderBar.value = percent;
    loaderPercent.textContent = percent + "%";
  }
  return true;
}

function fullMenuArt() {
  const assets = [...shell.bootAssets(),
    ...[...startScreen.querySelectorAll("img")].map(waitForImage),
    loadMenuArt("ui/menu/btn_sec_idle.png")];
  for (const id of knownMaps) {
    assets.push(loadMenuArt("menu/art/menu-backgrounds/" + id + ".webp"), waitForImage(campaignImage(id, "high")));
  }
  return assets;
}

async function preloadMenuArt(assets, background = false) {
  const progress = { done: 0, total: assets.length };
  if (loader) {
    if (background) backgroundLoading = progress;
    else bootLoading = progress;
  }
  const advance = () => { progress.done++; };
  const showRetry = () => { progress.retry = true; };
  const timer = window.setTimeout(showRetry, 15000);
  const results = await Promise.allSettled(assets.map(asset => asset.then(advance)));
  window.clearTimeout(timer);
  if (loaderRetry && results.some(result => result.status === "rejected")) {
    showRetry();
    return false;
  }
  return true;
}

async function prepareMenu() {
  const platformArt = shell.heroPlatformArt();
  if (platformArt) document.querySelectorAll("img.hero-platform").forEach(image => { image.src = platformArt; });
  const languageReady = shell.startupLanguage().then(() => {
    syncLocale();
    renderLoading();
    loader?.removeAttribute("data-language-pending");
  });
  const training = await shell.startupTutorial();
  const assets = [...(training ? shell.bootAssets(true) : fullMenuArt()), languageReady];
  if (document.fonts) assets.push(document.fonts.load('17px "Schueler SuperHyperXP Plus"').catch(() => {}));
  if (!await preloadMenuArt(assets)) return;
  window.requestAnimationFrame(() => {
    shell.bootReady();
    syncLocale();
    synchronizeView();
    resizeHeroStages();
    if (view === "menu" && heroViewport) drawJump(heroCanvas, heroContext, heroViewport);
    bootLoading = null;
    renderLoading();
    if (training) {
      window.requestAnimationFrame(async () => {
        if (!await preloadMenuArt(fullMenuArt(), true)) return;
        backgroundLoading = null;
        warmMenuAssets();
      });
    } else if (typeof requestIdleCallback === "function") requestIdleCallback(warmMenuAssets, { timeout: 500 });
    else window.setTimeout(warmMenuAssets, 80);
  });
}

function showPlayActions(open, moveFocus) {
  if (open) {
    syncModeAvailability();
    campaignImage("city", "low");
    for (const map of shell.maps()) {
      if (map.available && map.id !== "city") campaignImage(map.id, "low");
    }
    shell.warmRun(lastPlayedMap);
  }
  homeActions.hidden = open;
  playActions.hidden = !open;
  playButton.setAttribute("aria-expanded", String(open));
  syncTelegramBack();
  if (moveFocus) {
    const target = open ? playActions.querySelector("button") : playButton;
    target.focus({ preventScroll: true });
  }
}

function notice(message) {
  let alert = errorNotice;
  if (!campaignScreen.hidden) alert = campaignError;
  if (!heroPicker.hidden) alert = heroPickerError;
  if (activePanel) alert = activePanel.screen.querySelector(".menu-panel-notice") || errorNotice;
  alert.textContent = message;
  alert.hidden = !message;
}

function setRewardBadge(button, label) {
  const badge = button.querySelector(".menu-reward-badge");
  if (badge.hidden !== !label) badge.hidden = !label;
  if (label) {
    const description = shell.text(label);
    if (button.getAttribute("aria-description") !== description) button.setAttribute("aria-description", description);
  } else button.removeAttribute("aria-description");
}

function syncRewardBadges(entering = false) {
  setRewardBadge(chestShortcut, panels.get("chests").homeNotice(entering));
  setRewardBadge(tasksShortcut, shell.hasDailyReward(entering) ? "daily.claim" : "");
}

function synchronizeView() {
  const gameView = shell.screen();
  if (gameView === "menu") chestShortcut.toggleAttribute("data-locked", !shell.canOpenChests());
  const navigation = window.history.state;
  const room = game.net.room;
  const matchPicker = gameView === "net" && room?.phase === "lobby" &&
    navigation?.matchHeroRoom === (room.instance ?? room.code);
  const homePicker = gameView === "menu" && navigation?.matchHeroRoom == null;
  const next = navigation?.hoppakMenu === "heroes" && (homePicker || matchPicker) ? "heroes" : gameView;
  const candidate = panels.get(next);
  const panel = candidate && (next !== "net" || game.net.sub !== "update") &&
    (!candidate.available || candidate.available()) ? candidate : null;
  if (next === view && panel === activePanel && heroPickerInMatch === matchPicker) return;

  const previous = view;
  const previousPanel = activePanel;
  view = next;
  heroPickerInMatch = matchPicker;
  activePanel = panel;
  previousPanel?.close?.();
  if (previous === "heroes") {
    heroStars.close();
    stopHeroUnlock();
  }
  shell.cancelPurchase();
  const isHome = next === "menu";
  const isCampaign = next === "camp";
  const isHeroPicker = next === "heroes";
  const showCanvas = !isHome && !isCampaign && !isHeroPicker && !activePanel;
  if (next === "play") {
    const run = game.getWorld();
    if (run && !run.training) rememberLastPlayedMap(run.map);
  }
  if (next === "results") {
    showPlayActions(false, false);
    returnFocus = playButton;
  } else if (isHome && !playActions.hidden) {
    syncModeAvailability();
  }
  startScreen.hidden = !isHome;
  if (isHome && !homeActions.hidden) syncRewardBadges(true);
  campaignScreen.hidden = !isCampaign;
  heroPicker.hidden = !isHeroPicker;
  for (const entry of panels.values()) entry.screen.hidden = entry !== activePanel;
  if (activePanel) {
    activePanel.open?.();
    if (returnFocus && activePanel.screen.contains(returnFocus)) {
      returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    } else if (previous !== "duel-replay" || !activePanel.screen.contains(document.activeElement)) {
      activePanel.screen.querySelector("h1")?.focus({ preventScroll: true });
    }
  }
  document.documentElement.toggleAttribute("data-menu-shell", !showCanvas);
  gameArea.inert = !showCanvas;
  if (showCanvas && next !== "play" && next !== "duel-replay") shell.warmCanvasArt();
  gameArea.setAttribute("aria-hidden", String(!showCanvas));
  gameArea.toggleAttribute("data-menu-backdrop", showCanvas && !["play", "duel-replay", "results", "notice", "orientation"].includes(next));
  replayControls?.tick(next === "duel-replay");
  syncTelegramBack();
  if (!showCanvas) document.body.scrollTop = 0;

  if (next === "duel-replay") replayControls?.focus();
  else if (isCampaign || isHeroPicker) {
    const entry = isCampaign ? renderCampaign() : renderHeroPicker();
    if (returnFocus) entry?.focus({ preventScroll: true });
  } else if (isHome && returnFocus) {
    returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  } else if (showCanvas && (previousPanel || previous === "menu" || previous === "camp" || previous === "heroes")) {
    gameCanvas.focus({ preventScroll: true });
  }
}

function fitJump(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return null;

  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  // Keep the 72 × 68 pixel-art cells at whole-number scales.
  const spriteScale = width < 144 || height < 148 ? 2 : width < 216 || height < 220 ? 4 : 6;
  return {
    width, height, spriteScale,
    scaleX: pixelWidth / width,
    scaleY: pixelHeight / height,
    room: Math.max(0, Math.min(120, height - heroFrameHeight * spriteScale / 6)),
  };
}

const friendDialog = document.getElementById("friends-add-dialog");
let friendViewport = null;
let friendViewportTimer = 0;

function resizeHeroStages() {
  const { top, right, bottom } = shell.insets();
  const root = document.documentElement;
  const rootStyle = root.style;
  const visual = window.visualViewport;
  const visualHeight = visual?.height || window.innerHeight;
  const telegramHeight = window.Telegram?.WebApp?.viewportHeight;
  const height = Math.min(window.innerHeight, visualHeight, telegramHeight > 0 ? telegramHeight : Infinity);
  const previousHeight = parseFloat(rootStyle.getPropertyValue("--menu-viewport-height")) || height;
  if (friendViewport?.width !== window.innerWidth) friendViewport = null;
  if (friendDialog.open) {
    if (!friendViewport) friendViewport = {
      width: window.innerWidth, height: parseFloat(rootStyle.getPropertyValue("--menu-viewport-height")) || height,
    };
    const y = Math.max(0, visual?.offsetTop || 0);
    friendDialog.style.setProperty("--friend-dialog-top", y + "px");
    friendDialog.style.setProperty("--friend-dialog-bottom", Math.max(0, window.innerHeight - y - height) + "px");
    friendDialog.style.setProperty("--friend-dialog-height", height + "px");
    friendDialog.toggleAttribute("data-compact", height < 440);
    friendDialog.toggleAttribute("data-keyboard-short", height < 300);
  }
  root.toggleAttribute("data-friend-dialog", Boolean(friendViewport));
  rootStyle.setProperty("--friend-view-x", (friendViewport ? visual?.offsetLeft || 0 : 0) + "px");
  rootStyle.setProperty("--friend-view-y", (friendViewport ? visual?.offsetTop || 0 : 0) + "px");
  rootStyle.setProperty("--menu-viewport-height", (friendViewport?.height || height) + "px");
  rootStyle.setProperty("--menu-safe-top", Math.max(0, top) + "px");
  rootStyle.setProperty("--menu-safe-right", Math.max(0, right) + "px");
  rootStyle.setProperty("--menu-safe-bottom", Math.max(0, bottom) + "px");
  if (height < previousHeight && document.activeElement?.id === "match-join-code") {
    const form = document.getElementById("match-join");
    const scroll = form.closest(".match-scroll");
    const visible = scroll.getBoundingClientRect();
    const inputs = form.getBoundingClientRect();
    if (inputs.bottom > visible.bottom) scroll.scrollTop += inputs.bottom - visible.bottom + 5;
  }
  heroViewport = fitJump(heroCanvas) || heroViewport;
  pickerViewport = fitJump(pickerCanvas) || pickerViewport;
}

function drawJump(canvas, context, viewport, index, frame) {
  const { width, height, scaleX, scaleY, room, spriteScale } = viewport;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  context.imageSmoothingEnabled = false;
  return shell.drawHero(context, width / 2, height, room, reducedMotion.matches, index, spriteScale, frame);
}

function tick(time) {
  syncLocale();
  synchronizeView();
  const loading = renderLoading();
  if (!loading) {
    syncPause();
    syncTutorial();
    syncRunBonuses();
  }
  if (time >= nextPanelTick) {
    syncInvite();
    activePanel?.tick?.();
    if (view === "duel-replay") replayControls?.tick(true);
    if (!loading) {
      if (view === "menu" && !homeActions.hidden) syncRewardBadges();
      showAvatarUnlock?.(view);
      showLevelReward?.(view);
    }
    nextPanelTick = time + 120;
  }
  if (view === "menu") {
    if (heroViewport) drawJump(heroCanvas, heroContext, heroViewport);
    if (!playActions.hidden) syncModeAvailability();
  }
  if (view === "camp" && campaignState !== campaignKey()) renderCampaign(true);
  if (view === "heroes") {
    if (heroState !== heroKey()) renderHeroPicker(previewHeroIndex);
    const hero = heroRoster[previewHeroIndex];
    if (hero) {
      updateHeroPickerWallet(hero);
      if (!hero.upcoming && pickerViewport) {
        if (heroUnlock.frame && (reducedMotion.matches || pickerCanvas.width !== unlockCanvas.width ||
          pickerCanvas.height !== unlockCanvas.height || !heroUnlock.draw(time))) stopHeroUnlock();
        pickerFrame = drawJump(pickerCanvas, pickerContext, pickerViewport, hero.index, heroUnlock.frame);
      }
    }
  }
  window.requestAnimationFrame(tick);
}

function press(event) {
  const button = event.target.closest("button[data-screen]");
  if (!button || button.disabled || !event.isPrimary || event.button !== 0 || pendingAction) return;
  heldPointer = { button, id: event.pointerId };
  button.dataset.pointerHeld = "";
  if (button.dataset.screen === "campaign-start") shell.warmRun(button.dataset.map);
}

function release(event) {
  if (heldPointer?.id !== event.pointerId) return;
  delete heldPointer.button.dataset.pointerHeld;
  heldPointer = null;
}

function act(event) {
  const button = event.target.closest("button[data-screen]");
  if (!button || button.disabled || pendingAction) return;

  const screen = button.dataset.screen;
  if (screen === "hero-preview") {
    previewHero(Number(button.dataset.hero));
    return;
  }
  if (screen === "hero-prev" || screen === "hero-next") {
    previewHero(previewHeroIndex + (screen === "hero-next" ? 1 : -1));
    return;
  }
  pendingAction = true;
  button.dataset.pressed = "";
  const fromKeyboard = event.detail === 0;
  notice("");
  game.audioUnlock();

  queueMicrotask(() => {
    try {
      if (screen === "play" || screen === "back-to-home") {
        shell.cancelRunPreparation();
        showPlayActions(screen === "play", fromKeyboard);
      } else if (screen === "heroes" || screen === "match-hero") {
        const room = game.net.room;
        if (screen === "match-hero" && (view !== "net" || room?.phase !== "lobby")) return;
        shell.cancelRunPreparation();
        returnFocus = fromKeyboard ? button : null;
        const matchHeroRoom = screen === "match-hero" ? room.instance ?? room.code : null;
        window.history.pushState({ ...window.history.state, hoppakMenu: "heroes", matchHeroRoom }, "");
        synchronizeView();
      } else if (screen === "hero-back") {
        closeHeroPicker();
      } else if (screen === "hero-confirm") {
        const hero = heroRoster[previewHeroIndex];
        if (view !== "heroes" || !hero || hero.upcoming) return;
        const result = heroPickerInMatch
          ? (game.net.chooseHero(hero.index) ? "selected" : "blocked")
          : shell.chooseHero(hero.index);
        if (result === "selected" && hero.available) closeHeroPicker();
        else if (result === "selected") {
          if (!reducedMotion.matches && pickerFrame?.hero === hero.id && heroUnlock.start(pickerCanvas, pickerViewport, pickerFrame)) {
            heroPicker.setAttribute("data-unlocking", "");
          }
          renderHeroPicker(previewHeroIndex);
        }
        else if (result === "blocked") notice(shell.text("menu.open_failed"));
        else updateHeroPickerWallet(hero);
      } else if (screen === "campaign-start" || screen === "campaign-unlock") {
        if (view !== "camp" || button.getAttribute("aria-disabled") === "true") return;
        loadingCampaignMap = button.dataset.map;
        const result = shell.chooseMap(button.dataset.map);
        if (result === "blocked") notice(shell.text("menu.open_failed"));
        synchronizeView();
        if (view === "camp" && result !== "blocked") renderCampaign(true);
      } else if (screen === "invite:join" || screen === "invite:close") {
        game.tap(screen);
        synchronizeView();
      } else if (activePanel && screen.endsWith("-back")) {
        goBack();
      } else if (screen === "campaign-back") {
        game.tap("back");
        synchronizeView();
      } else {
        returnFocus = fromKeyboard ? button : null;
        game.tap(screens[screen]);
        synchronizeView();
      }
    } catch (error) {
      console.error(error);
      notice(shell.text("menu.open_failed"));
    } finally {
      delete button.dataset.pressed;
      pendingAction = false;
    }
  });
}

if (shell && heroContext && pickerContext) {
  for (const map of shell.maps()) knownMaps.add(map.id);
  lastPlayedMap = readLastPlayedMap();
  document.documentElement.dataset.menuMap = lastPlayedMap;
  loaderRetry?.addEventListener("click", () => window.location.reload());
  shell.setBackHandler(goBack);
  shell.setResultsHandler(() => {
    // Open the results panel in the simulation frame that ended the run.
    syncPause();
    synchronizeView();
  });
  pauseResume.addEventListener("click", resumePausedRun);
  pauseDialog.addEventListener("cancel", event => {
    event.preventDefault();
    resumePausedRun();
  });
  pauseHome.addEventListener("click", () => {
    game.tap("menu");
    syncPause();
    showPlayActions(false, false);
    synchronizeView();
    playButton.focus({ preventScroll: true });
  });
  pauseSound.addEventListener("change", () => {
    game.tap("vol:mute");
    syncPause();
  });
  window.__tgReady?.then(() => {
    syncTelegramBack();
    resizeHeroStages();
    const tg = window.Telegram?.WebApp;
    for (const event of ["safeAreaChanged", "contentSafeAreaChanged", "fullscreenChanged", "viewportChanged", "activated"]) {
      tg?.onEvent?.(event, resizeHeroStages);
    }
  });
  syncLocale();
  synchronizeView();
  resizeHeroStages();
  const heroStageObserver = new ResizeObserver(resizeHeroStages);
  heroStageObserver.observe(heroStage);
  heroStageObserver.observe(pickerCanvas.parentElement);
  window.addEventListener("resize", resizeHeroStages);
  window.visualViewport?.addEventListener("resize", resizeHeroStages);
  window.visualViewport?.addEventListener("scroll", () => { if (friendViewport) resizeHeroStages(); });
  friendDialog.addEventListener("close", () => {
    window.clearTimeout(friendViewportTimer);
    friendViewportTimer = window.setTimeout(() => {
      if (friendDialog.open) return;
      friendViewport = null;
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
      resizeHeroStages();
    }, 600);
  });
  document.getElementById("friends-add").addEventListener("click", resizeHeroStages);
  window.addEventListener("popstate", synchronizeView);
  tutorialPrimary.addEventListener("click", () => {
    game.audioUnlock();
    game.tap(tutorialPrimary.dataset.tutorialAction);
  });
  tutorialDismiss.addEventListener("click", () => game.tap("tutorial:exit"));
  tutorialDialog.addEventListener("cancel", event => {
    event.preventDefault();
    game.tap("tutorial:exit");
  });
  playBonusRetry.querySelector("[data-bonus-retry]").addEventListener("click", () => {
    game.tap("bonuses:retry");
    syncRunBonuses();
  });
  playBonusRetry.querySelector("[data-bonus-home]").addEventListener("click", leaveBonusRetry);
  playBonusRetry.addEventListener("cancel", event => {
    event.preventDefault();
    leaveBonusRetry();
  });
  bindHeroPreviewSwipe();
  heroRail.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const forward = (event.key === "ArrowRight") !== (document.documentElement.dir === "rtl");
    previewHero(previewHeroIndex + (forward ? 1 : -1))?.focus({ preventScroll: true });
  });
  for (const section of [menuInvite, startScreen, campaignScreen, heroPicker, ...Array.from(panels.values(), panel => panel.screen)]) {
    section.addEventListener("pointerdown", press);
    section.addEventListener("click", act);
  }
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  // The actual game receives keyboard input only while its screen is visible.
  for (const type of ["keydown", "keyup"]) {
    document.addEventListener(type, event => {
      if (menuInvite.contains(event.target)) { event.stopPropagation(); return; }
      if (visibleLoading()) {
        event.stopPropagation();
        return;
      }
      if (startScreen.hidden && campaignScreen.hidden && heroPicker.hidden && !activePanel && !document.querySelector("dialog[open]")) return;
      const pauseShortcut = pauseDialog.open && event.code === "KeyP" && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (type === "keydown" && (event.key === "Escape" || pauseShortcut) && !pendingAction) {
        if ((event.repeat && (pauseDialog.open || playBonusRetry.open)) || goBack()) event.preventDefault();
      }
      event.stopPropagation();
    });
  }
  window.requestAnimationFrame(tick);
  void prepareMenu();
}
