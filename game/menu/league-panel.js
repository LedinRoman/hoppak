import { panelUI, textNode } from "./panel-ui.js";

export function createLeaguePanel(game, shell) {
  const screen = document.getElementById("league-screen");
  const find = id => screen.querySelector("#league-" + id);
  const scroll = screen.querySelector(".league-scroll");
  const cover = find("cover");
  const overview = find("overview");
  const status = find("status");
  const statusText = find("status-text");
  const seats = find("seats");
  const action = find("action");
  const board = find("board");
  const rows = find("rows");
  const ui = panelUI(shell);
  let signature = "";
  let standings = "";
  let nextAction = "";

  function renderStandings(entries) {
    const key = JSON.stringify([shell.language(), entries]);
    if (standings === key) return;
    standings = key;
    board.hidden = !entries.length;
    rows.replaceChildren(...entries.map(entry => {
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
      return row;
    }));
  }

  function render() {
    const state = shell.league();
    const data = state.data;
    const coins = game.getSave().coins;
    const key = JSON.stringify([shell.language(), state, coins]);
    if (signature === key) return;
    signature = key;

    overview.hidden = !data;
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
    }

    let message = state.refillMessage || state.connectionError || state.error;
    let label = "";
    let disabled = false;
    nextAction = "";
    if (state.search) {
      message = ui.text("league.searching", { n: ui.number(state.search.elapsed) });
      nextAction = "league:cancel";
      label = ui.text("league.cancel");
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
    } else {
      message ||= ui.text("league.no_tickets");
      if (data.refill) {
        const { tickets, coins: price } = data.refill;
        nextAction = "league:refill";
        label = state.refilling ? "…" : ui.text("league.refill_offer", { n: ui.number(tickets), coins: ui.number(price) });
        disabled = state.loading || state.refilling || coins < price;
        if (coins < price && !state.refillMessage && !state.connectionError) {
          message += " · " + ui.text("shop.need", { n: ui.number(price - coins) });
        }
      }
    }
    status.hidden = !message;
    statusText.textContent = ui.sentence(message);
    seats.hidden = !state.search;
    if (state.search) seats.textContent = ui.number(state.search.seats) + " / 4";
    action.hidden = !nextAction;
    action.disabled = disabled;
    action.firstElementChild.textContent = label;
    action.classList.toggle("menu-button--featured", nextAction !== "league:cancel");
    action.classList.toggle("menu-button--play", nextAction !== "league:cancel");
    renderStandings(state.rows);
  }

  action.addEventListener("click", () => {
    if (!nextAction || action.disabled) return;
    game.audioUnlock();
    game.tap(nextAction);
    render();
  });
  return { screen, open() { signature = ""; scroll.scrollTop = 0; render(); }, tick: render };
}
