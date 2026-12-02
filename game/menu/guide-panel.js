import { panelUI } from "./panel-ui.js";

export function createGuidePanel(game, shell) {
  const screen = document.getElementById("guide-screen");
  const ui = panelUI(shell);

  const scroll = screen.querySelector(".guide-scroll");
  const categories = screen.querySelector(".guide-categories");
  const collection = screen.querySelector("#guide-collection");
  const title = screen.querySelector("#guide-section-title");
  const description = screen.querySelector("#guide-description");
  const entries = screen.querySelector("#guide-entries");
  let selected = null;
  let leagueView = "";
  const placeholder = "menu/art/menu-icons/tasks@2x.png";

  function makeCard(entry, section) {
    const card = document.createElement(entry.open ? "details" : "div");
    card.className = "guide-card";
    card.toggleAttribute("data-locked", !entry.open);
    const row = document.createElement(entry.open ? "summary" : "div");
    row.className = "guide-entry-row";
    const art = document.createElement("span");
    art.className = "guide-entry-art";
    art.setAttribute("aria-hidden", "true");
    if (entry.open && entry.art) {
      art.append(entry.art);
    } else {
      const image = document.createElement("img");
      image.alt = "";
      if (!entry.open) image.src = "menu/art/menu-icons/league-lock@2x.png";
      else if (section === "heroes") image.src = "menu/art/hero-portraits/large/" + entry.id + "@2x.png";
      else if (section === "maps") {
        art.classList.add("guide-entry-art--map");
        image.src = "menu/art/map-previews/panoramas/" + entry.id + ".webp";
      } else if (entry.id === "bigcoin") image.src = "menu/art/tasks/coin.png";
      else image.src = placeholder;
      art.append(image);
    }

    const label = document.createElement("span");
    label.textContent = entry.open ? entry.title : ui.text("shop.unavailable_short");
    row.append(art, label);
    card.append(row);
    if (entry.open) {
      const chevron = document.createElement("i");
      chevron.className = "guide-chevron";
      chevron.setAttribute("aria-hidden", "true");
      row.append(chevron);
      const content = document.createElement("div");
      content.className = "guide-entry-details";
      for (const note of entry.notes.filter(Boolean)) {
        const paragraph = document.createElement("p");
        paragraph.textContent = note;
        content.append(paragraph);
      }
      card.append(content);
    }
    return card;
  }

  function openSection(button) {
    selected = button;
    const section = button.dataset.guideSection;
    const catalog = shell.guide(section);
    const list = section === "mobs" ? catalog.filter(entry => entry.open) : catalog;
    if (section === "leagues") game.tap("ency:tab:leagues");
    let intro = "";
    if (section === "mobs") intro = list.length
      ? ui.text("ency.opened", { n: list.length, total: catalog.length })
      : ui.text("ency.meet");
    if (section === "leagues") intro = ui.text("league.minimum_hint");
    title.textContent = button.querySelector("span").textContent;
    description.textContent = intro;
    description.hidden = !intro;
    if (section === "leagues") leagueView = JSON.stringify(catalog);
    entries.replaceChildren(...list.map(entry => makeCard(entry, section)));
    categories.hidden = true;
    collection.hidden = false;
    scroll.scrollTop = 0;
    title.focus({ preventScroll: true });
  }

  categories.addEventListener("click", event => {
    const button = event.target.closest("[data-guide-section]");
    if (button) openSection(button);
  });

  function showCategories() {
    collection.hidden = true;
    categories.hidden = false;
    scroll.scrollTop = 0;
  }

  return {
    screen,
    open() {
      selected = null;
      showCategories();
    },
    tick() {
      if (selected?.dataset.guideSection !== "leagues") return;
      const catalog = shell.guide("leagues");
      const signature = JSON.stringify(catalog);
      if (signature === leagueView) return;
      leagueView = signature;
      entries.replaceChildren(...catalog.map(entry => makeCard(entry, "leagues")));
    },
    back() {
      if (!selected) return false;
      showCategories();
      selected.focus({ preventScroll: true });
      selected = null;
      return true;
    },
  };
}
