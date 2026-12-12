
import { bindBonusOptions } from "./commerce.js";
import { loadLottie, panelUI, stageArtUrl, textNode } from "./panel-ui.js";
import { showLeagueRules } from "./league-rules.js";

const searchCover = "menu/art/leagues/search.webp";
let searchAssets;
let searchImage;

function warmLeagueSearch() {
  if (!searchImage) {
    searchImage = new Image();
    searchImage.fetchPriority = "low";
    searchImage.src = stageArtUrl(searchCover);
  }
  if (!searchAssets) {
    const read = async name => {
      const response = await fetch(stageArtUrl("menu/art/leagues/" + name + ".json"));
      if (!response.ok) throw new Error("Missing league animation");
      return response.json();
    };
    searchAssets = Promise.all([loadLottie(), read("search-orbit"), read("seat-connected")])
      .then(([lottie, orbit, burst]) => ({ lottie, orbit, burst }))
      .catch(() => { searchAssets = undefined; return null; });
  }
  return searchAssets;
}

export function createLeaguePanel(game, shell) {
  const screen = document.getElementById("league-screen");
  const find = id => screen.querySelector("#league-" + id);
  const scroll = screen.querySelector(".league-scroll");
  const cover = find("cover");
  const overview = find("overview");
  const status = find("status");
  const statusText = find("status-text");
  const activeNote = find("active-note");
  const action = find("action");
  const board = find("board");
  const rows = find("rows");
  const boosts = find("boosts");
  const renderBoosts = bindBonusOptions(game, shell, find("bonus-options"), scroll);
  const ui = panelUI(shell);
  const rulesDialog = document.getElementById("league-rules-dialog");
  const rulesBody = rulesDialog.querySelector("#league-rules-body");
  const rulesButton = find("rules-open");
  const footerOptions = find("footer-options");
  const seenRules = new Set();
  let displayedRules = "";
  let introOwner = "";
  let signature = "";
  let standings = "";
  let nextAction = "";
  let focusBoardPosition = 0;
  let choosingBonuses = false;
  let searchWarmed = false;

  function rulesSeen(owner) {
    if (seenRules.has(owner)) return true;
    try { return localStorage.getItem("hoppak.league-rules." + owner) === "1"; }
    catch { return false; }
  }

  function dismissRules() {
    if (introOwner) {
      seenRules.add(introOwner);
      try { localStorage.setItem("hoppak.league-rules." + introOwner, "1"); }
      catch { /* Keep the acknowledgement for this visit. */ }
    }
    introOwner = "";
    rulesDialog.close();
  }

  function openRules(state, firstVisit = false) {
    if (!state.data?.rules || rulesDialog.open) return;
    introOwner = firstVisit ? state.owner : "";
    rulesBody.scrollTop = 0;
    rulesDialog.showModal();
  }

  function renderStandings(entries) {
    const key = JSON.stringify([shell.language(), entries]);
    if (standings === key) return;
    standings = key;
    const visible = [];
    let lastPlace = 0;
    for (const entry of entries) {
      if (entry.place > lastPlace + 1) {
        const gap = document.createElement("tr");
        gap.className = "league-board-gap";
        gap.setAttribute("aria-hidden", "true");
        const cell = textNode("td", "···");
        cell.colSpan = 3;
        gap.append(cell);
        visible.push(gap);
      }
      lastPlace = entry.place;
      const row = document.createElement("tr");
      row.toggleAttribute("data-own", Boolean(entry.me));
      const place = textNode("td", ui.number(entry.place));
      if (entry.movement) {
        const up = entry.movement > 0;
        const marker = textNode("span", up ? "↑" : "↓", "league-movement");
        marker.setAttribute("aria-label", ui.text(up ? "league.promote" : "league.demote"));
        row.dataset.movement = up ? "up" : "down";
        place.append(" ", marker);
      }
      row.append(place, textNode("td", entry.name), textNode("td", ui.number(entry.rating)));
      visible.push(row);
    }
    rows.replaceChildren(...visible);
  }

  function render() {
    const state = shell.league();
    const data = state.data;
    const picker = state.activeMatch ? null : shell.bonuses();
    const key = JSON.stringify([shell.language(), state, picker]);
    if (signature === key) return;
    signature = key;

    if (picker && !choosingBonuses) focusBoardPosition = scroll.scrollTop;
    const pickerChanged = choosingBonuses !== Boolean(picker);
    choosingBonuses = Boolean(picker);
    overview.hidden = !data;
    footerOptions.hidden = !data?.rules;
    cover.hidden = !state.cover;
    if (state.cover && cover.getAttribute("src") !== state.cover) cover.src = state.cover;
    screen.style.setProperty("--league-accent", state.accent || "#ffe0a4");
    if (data) {
      find("tier").textContent = ui.text("league." + data.tier) + " · " + ui.number(data.group);
      find("rating").textContent = ui.text("league.points", { n: ui.number(data.rating) });
      find("tickets").textContent = ui.text("league.tickets_count", {
        n: ui.number(data.tickets), limit: ui.number(data.ticketLimit),
      });
      find("tickets-reset").textContent = state.ticketsReset.toLocaleLowerCase(shell.language());
      find("cycle-end").textContent = state.cycleEnd.toLocaleLowerCase(shell.language());
      if (data.rules) {
        const key = JSON.stringify([shell.language(), data.rules]);
        if (displayedRules !== key) {
          displayedRules = key;
          showLeagueRules(rulesBody, ui, data.rules);
        }
        if (state.owner && !state.activeMatch && !picker && !rulesSeen(state.owner)) openRules(state, true);
      }
    }

    let message = state.connectionError || state.error;
    let label = "";
    nextAction = "";
    if (state.activeMatch) {
      message = "";
      activeNote.textContent = ui.text("league.active_notice");
    } else if (picker) {
      message = "";
      nextAction = "bonus:confirm";
      label = ui.sentence(picker.label);
    } else if (state.error || (!data && !state.loading)) {
      message ||= ui.text("league.unavailable");
      nextAction = "league:retry";
      label = ui.text("common.retry");
    } else if (!data) {
      message = ui.text("league.loading");
    } else if (state.updating) {
      message ||= ui.text("league.rollover");
    } else if (data.tickets > 0) {
      nextAction = "league:search";
      label = ui.text("league.play");
      const connection = navigator.connection;
      if (!searchWarmed && !connection?.saveData && !/(^|-)2g$/.test(connection?.effectiveType || "")) {
        searchWarmed = true;
        warmLeagueSearch();
      }
    } else {
      message ||= ui.text("league.no_tickets");
      nextAction = "league:shop";
      label = ui.text("league.buy_in_shop");
    }
    activeNote.hidden = !state.activeMatch;
    status.hidden = !message;
    statusText.textContent = ui.sentence(message);
    action.hidden = !nextAction;
    action.firstElementChild.textContent = label;
    boosts.hidden = !picker;
    board.hidden = Boolean(picker) || !state.rows.length;
    if (picker) renderBoosts();
    else renderStandings(state.rows);
    if (pickerChanged) scroll.scrollTop = picker ? 0 : focusBoardPosition;
  }

  action.addEventListener("click", () => {
    if (!nextAction) return;
    game.audioUnlock();
    game.tap(nextAction);
    render();
  });
  rulesButton.addEventListener("click", () => openRules(shell.league()));
  rulesDialog.querySelector("#league-rules-done").addEventListener("click", dismissRules);
  rulesDialog.addEventListener("cancel", event => {
    event.preventDefault();
    dismissRules();
  });
  return {
    screen,
    open() { signature = ""; scroll.scrollTop = 0; render(); },
    tick: render,
    close() {
      introOwner = "";
      rulesDialog.close();
    },
    back() {
      if (rulesDialog.open) { dismissRules(); return true; }
      if (!choosingBonuses) return false;
      game.tap("bonus:cancel");
      render();
      action.focus({ preventScroll: true });
      return true;
    },
  };
}

export function createMatchSearchPanel(shell, mode) {
  const screen = document.getElementById(mode + "-search-screen");
  const find = id => screen.querySelector("#" + mode + "-search-" + id);
  const slots = [...screen.querySelectorAll(".league-search-slot")];
  const orbitNode = find("orbit");
  const tier = find("tier");
  const count = find("count");
  const time = find("elapsed");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const ui = panelUI(shell);
  const bursts = new Map();
  let assets;
  let orbit;
  let generation = 0;
  let seats = 0;
  let signature = "";

  function animate(container, data, loop, autoplay) {
    return assets.lottie.loadAnimation({
      container, renderer: "canvas", animationData: JSON.parse(JSON.stringify(data)), loop, autoplay,
      rendererSettings: { clearCanvas: true, preserveAspectRatio: "xMidYMid meet" },
    });
  }

  function removeBurst(slot) {
    const previous = bursts.get(slot);
    if (!previous) return;
    previous.destroy();
    bursts.delete(slot);
  }

  function showBurst(slot) {
    if (!assets || reducedMotion.matches) return;
    removeBurst(slot);
    const animation = animate(slot.querySelector(".league-search-burst"), assets.burst, false, true);
    bursts.set(slot, animation);
    animation.addEventListener("complete", () => removeBurst(slot));
  }

  function render() {
    const { data, search } = mode === "duel" ? shell.duels() : shell.league();
    if (!search) return;
    const key = JSON.stringify([shell.language(), data?.tier, search]);
    if (signature === key) return;
    signature = key;
    if (tier) tier.textContent = data ? ui.text("league." + data.tier) : "";
    const countText = ui.number(search.seats) + " / " + ui.number(slots.length);
    if (count.textContent !== countText) count.textContent = countText;
    const elapsed = search.elapsed;
    time.dateTime = "PT" + elapsed + "S";
    time.textContent = ui.number(Math.floor(elapsed / 60)) + ":" +
      (elapsed % 60).toLocaleString(shell.language(), { minimumIntegerDigits: 2 });
    time.setAttribute("aria-label", ui.text("league.searching", { n: ui.number(elapsed) }));
    if (search.seats === seats) return;
    slots.forEach((slot, index) => {
      const occupied = index < search.seats;
      slot.toggleAttribute("data-occupied", occupied);
      if (occupied && index >= seats) showBurst(slot);
      if (!occupied) removeBurst(slot);
    });
    seats = search.seats;
  }

  return {
    screen,
    open() {
      const current = ++generation;
      find("cover").src = stageArtUrl(searchCover);
      seats = 0;
      signature = "";
      render();
      warmLeagueSearch().then(loaded => {
        if (!loaded || current !== generation) return;
        assets = loaded;
        orbit = animate(orbitNode, assets.orbit, true, !reducedMotion.matches);
        orbit.addEventListener("DOMLoaded", () => {
          if (current !== generation) return;
          orbitNode.dataset.playing = "";
          if (reducedMotion.matches) orbit.goToAndStop(32, true);
          else slots.slice(0, seats).forEach(showBurst);
        });
      });
    },
    close() {
      generation++;
      orbit?.destroy();
      orbit = undefined;
      bursts.forEach((_animation, slot) => removeBurst(slot));
      delete orbitNode.dataset.playing;
      assets = undefined;
    },
    tick: render,
  };
}

