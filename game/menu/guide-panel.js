import { createHeroCooldownLine, panelUI, textNode } from "./panel-ui.js";
import { showLeagueRules } from "./league-rules.js";

export function createGuidePanel(game, shell) {
  const screen = document.getElementById("guide-screen");
  const ui = panelUI(shell);

  const scroll = screen.querySelector(".guide-scroll");
  const categories = screen.querySelector(".guide-categories");
  const collection = screen.querySelector("#guide-collection");
  const title = screen.querySelector("#guide-section-title");
  const description = screen.querySelector("#guide-description");
  const entries = screen.querySelector("#guide-entries");
  const bonusIcon = screen.querySelector("#guide-bonus-art");
  let selected = null;
  let leagueView = "";
  const placeholder = "menu/art/menu-icons/tasks@2x.png";

  function showSprite(target, section, id, variant) {
    shell.guideIcon(section, id, variant).then(source => {
      if (!source) return;
      const art = document.createElement("canvas");
      art.width = source.width;
      art.height = source.height;
      art.getContext("2d").drawImage(source, 0, 0);
      target.replaceChildren(art);
    }).catch(() => { /* Keep the fallback icon when art is unavailable. */ });
  }

  function mobVariants(entry, section) {
    const variants = document.createElement("div");
    variants.className = "guide-mob-variants";
    variants.style.setProperty("--guide-variant-count", entry.variants.length);
    for (const variant of entry.variants) {
      const figure = document.createElement("figure");
      const art = textNode("span", "", "guide-entry-art");
      art.setAttribute("aria-hidden", "true");
      figure.append(art);
      showSprite(art, section, entry.id, variant);
      if (variant.caption) figure.append(textNode("figcaption", ui.sentence(variant.caption)));
      variants.append(figure);
    }
    return variants;
  }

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

    if (entry.open && (section === "mobs" || section === "bonuses")) showSprite(art, section, entry.id);
    const label = document.createElement("span");
    label.textContent = entry.open ? ui.sentence(entry.title) : ui.text("shop.unavailable_short");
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
        paragraph.textContent = ui.sentence(note);
        content.append(paragraph);
      }
      if (entry.cooldown) content.append(createHeroCooldownLine(entry.cooldown, shell.text("hero.cooldown_label")));
      if (entry.variants?.length) {
        const showVariants = () => {
          if (!card.open) return;
          content.append(mobVariants(entry, section));
          card.removeEventListener("toggle", showVariants);
        };
        card.addEventListener("toggle", showVariants);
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
    if (section === "leagues") intro = shell.leagueRules() ? "" : shell.leagueCityRequirement();
    title.textContent = button.querySelector("[data-menu-text]").textContent;
    description.textContent = intro;
    description.hidden = !intro;
    if (section === "leagues") {
      leagueView = "";
      renderLeagues(catalog);
    } else entries.replaceChildren(...list.map(entry => makeCard(entry, section)));
    categories.hidden = true;
    collection.hidden = false;
    scroll.scrollTop = 0;
    title.focus({ preventScroll: true });
  }

  function renderLeagues(catalog) {
    const rules = shell.leagueRules();
    const signature = JSON.stringify([shell.language(), rules, catalog]);
    if (signature === leagueView) return;
    leagueView = signature;
    if (rules) {
      description.hidden = true;
      const panel = textNode("div", "", "league-rules");
      showLeagueRules(panel, ui, rules, shell.leagueCityRequirement());
      entries.replaceChildren(panel);
    } else entries.replaceChildren(...catalog.map(entry => makeCard(entry, "leagues")));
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
      if (!bonusIcon.firstChild) showSprite(bonusIcon, "bonuses", "shield");
      showCategories();
    },
    tick() {
      if (selected?.dataset.guideSection !== "leagues") return;
      renderLeagues(shell.guide("leagues"));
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
