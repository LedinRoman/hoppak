import { bindCenteredRail, panelUI, stageArtUrl, textNode } from "./panel-ui.js";

const ICON_DIR = "menu/art/menu-icons/";
const COIN = "menu/art/hero-selection/coin.png";
const portrait = (id, folder = "large") => "menu/art/hero-portraits/" + folder + "/" + id + "@2x.png";

function art(path, size, className = "") {
  const image = new Image(size, size);
  image.className = className;
  image.src = stageArtUrl(path);
  image.alt = "";
  image.draggable = false;
  return image;
}

function button(label, primary = false) {
  const action = textNode("button", "", "menu-button menu-button--wide" + (primary ? " menu-button--play" : ""));
  action.type = "button";
  action.append(textNode("span", label));
  return action;
}

export function createShopLooks(screen, shell, profile, update) {
  const ui = panelUI(shell);
  const rail = screen.querySelector("#shop-hero-rail");
  const list = screen.querySelector("#shop-look-products");
  const strip = rail.parentElement;
  const previous = strip.querySelector("[data-shop-hero-prev]");
  const next = strip.querySelector("[data-shop-hero-next]");
  const empty = screen.querySelector("#shop-appearance-empty");
  const scroll = screen.querySelector(".shop-scroll");
  const status = screen.querySelector("#shop-status");
  const preview = screen.querySelector("#shop-preview-dialog");
  const canvas = preview.querySelector("canvas");
  const context = canvas.getContext("2d");
  const platform = art("menu/art/platform.png", 96);
  const purchase = screen.querySelector("#shop-look-purchase");
  const pay = purchase.querySelector("[data-look-pay]");
  const notice = purchase.querySelector(".shop-purchase-notice");
  const selection = { looks: "", animations: "common" };
  let category = "";
  let pending = null;
  let busy = false;
  let revision = 0;
  let previewRevision = 0;
  let railSignature = "";
  let lastSelected = "";
  let listSignature = "";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const centerHero = bindCenteredRail(rail, option => chooseHero(option));

  function label(hero, skin) {
    if (skin === "ghost") return ui.text("shop.skin_ghost", { hero: hero.name });
    return ui.text(skin === "ashen" ? "shop.skin_ashen" : "shop.skin_classic");
  }

  function restoreFocus(skin) {
    if (screen.hidden || !skin) return;
    const row = list.querySelector('[data-skin="' + skin + '"]');
    (row?.querySelector("[data-look-action]:enabled") || row?.querySelector("[data-look-preview]"))?.focus({ preventScroll: true });
  }

  function showPreview(hero, skin) {
    if (!context) return;
    const request = ++previewRevision;
    preview.querySelector("h2").textContent = label(hero, skin);
    preview.showModal();
    const draw = () => {
      if (request !== previewRevision || !preview.open) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = false;
      const center = canvas.width / 2;
      const feet = canvas.height - 24;
      if (platform.complete && platform.naturalWidth) context.drawImage(platform, center - 63, feet - 1, 126, 23);
      shell.drawHero(context, center, feet, 0, true, hero.index, 6, { hop: 0, pose: "idle" }, skin);
    };
    draw();
    void shell.shopSkinArt(hero.index, false).then(draw, () => {});
    if (!platform.complete) void platform.decode().then(draw, () => {});
  }

  async function change(hero, skin, buy) {
    if (busy) return;
    const request = revision;
    busy = true;
    pay.disabled = true;
    update();
    let ok = false;
    try {
      ok = await profile.changeShopSkin(hero.id, skin, buy);
    } catch {
      ok = false;
    } finally {
      if (request === revision) {
        busy = false;
        pay.disabled = false;
        if (purchase.open) {
          if (ok) purchase.close();
          else notice.textContent = ui.text("shop.item_buy_failed");
        } else {
          status.textContent = ok ? "" : ui.text("shop.skin_failed");
        }
        update();
        if (!purchase.open) restoreFocus(skin);
      }
    }
  }

  function confirm(hero, skin, price) {
    pending = { hero, skin };
    purchase.querySelector("[data-look-name]").textContent = label(hero, skin);
    pay.firstElementChild.textContent = ui.number(price);
    notice.textContent = "";
    purchase.showModal();
  }

  preview.querySelector("[data-preview-close]").addEventListener("click", () => preview.close());
  purchase.querySelector("[data-look-cancel]").addEventListener("click", () => purchase.close());
  purchase.addEventListener("close", () => {
    if (!purchase.open) {
      restoreFocus(pending?.skin);
      pending = null;
    }
  });
  pay.addEventListener("click", () => {
    if (pending) void change(pending.hero, pending.skin, true);
  });

  function chooseHero(option, move) {
    if (!option) return;
    if (move) centerHero(option, motion.matches ? "auto" : "smooth");
    if (selection[category] === option.dataset.shopHero) return;
    selection[category] = option.dataset.shopHero;
    scroll.scrollTop = 0;
    update();
  }

  function syncRail(selected) {
    const active = rail.querySelector('[data-shop-hero="' + selected + '"]');
    lastSelected = selected;
    for (const option of rail.children) option.setAttribute("aria-pressed", String(option === active));
    previous.disabled = !active?.previousElementSibling;
    next.disabled = !active?.nextElementSibling;
    return active;
  }

  function drawRail(heroes, selected) {
    const choices = category === "animations"
      ? [{ id: "common", name: ui.text("shop.animations_common"), available: true }, ...heroes]
      : heroes;
    const nextSignature = JSON.stringify([choices.map(({ id, name, available }) => [id, name, available]), category, shell.language()]);
    if (nextSignature === railSignature) {
      if (selected !== lastSelected) syncRail(selected);
      return;
    }
    railSignature = nextSignature;
    strip.setAttribute("aria-label", ui.text(category === "animations" ? "shop.animations_heroes" : "shop.looks_heroes"));
    const focused = document.activeElement?.dataset.shopHero;
    rail.replaceChildren(...choices.map(({ id, name, available }) => {
      const common = id === "common";
      const option = textNode("button", "", "hero-portrait");
      option.type = "button";
      option.dataset.shopHero = id;
      option.disabled = !available;
      option.setAttribute("aria-controls", "shop-appearance-content");
      option.setAttribute("aria-label", available ? name : ui.text("shop.skin_hero_locked", { hero: name }));
      option.toggleAttribute("data-locked", !available);
      const image = common ? ICON_DIR + "friends@2x.png" : portrait(id, available ? "large" : "silhouettes");
      option.append(art(image, 60, "hero-portrait-art"));
      if (common) option.append(textNode("span", name));
      if (!available) option.append(art(ICON_DIR + "league-lock@2x.png", 20, "hero-portrait-lock"));
      return option;
    }));
    centerHero(syncRail(selected), "auto");
    if (focused) rail.querySelector('[data-shop-hero="' + focused + '"]:enabled')?.focus({ preventScroll: true });
  }

  function step(forward) {
    const active = rail.querySelector("[data-centered]");
    const neighbor = forward ? active?.nextElementSibling : active?.previousElementSibling;
    chooseHero(neighbor, true);
    return neighbor;
  }

  previous.addEventListener("click", () => step(false));
  next.addEventListener("click", () => step(true));
  rail.addEventListener("click", event => {
    const option = event.target.closest("[data-shop-hero]");
    if (option && !option.disabled) chooseHero(option, true);
  });
  rail.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const forward = (event.key === "ArrowRight") !== (document.documentElement.dir === "rtl");
    step(forward)?.focus({ preventScroll: true });
  });

  function card(hero, skin, account, price, coins, ready) {
    const title = label(hero, skin);
    const owned = skin === "classic" || account?.owned?.includes(skin);
    const selected = (account?.selected || "classic") === skin;
    const row = textNode("li", "", "shop-product shop-look");
    row.dataset.skin = skin;
    row.toggleAttribute("data-equipped", selected);
    const copy = textNode("div", "", "shop-product-copy");
    copy.append(textNode("h3", title));
    const illustration = textNode("div", "", "shop-art");
    const image = art(portrait(hero.id), 64);
    image.style.filter = shell.heroSkinFilter(hero.id, skin);
    illustration.append(image);

    const actions = textNode("div", "", "shop-look-actions");
    const tryOn = button(ui.text("shop.preview_try"));
    tryOn.setAttribute("aria-label", tryOn.textContent + " · " + title);
    tryOn.setAttribute("aria-haspopup", "dialog");
    tryOn.dataset.lookPreview = "";
    tryOn.addEventListener("click", () => showPreview(hero, skin));
    const action = button(selected ? ui.text("shop.skin_in_use")
      : owned ? ui.text("shop.skin_equip") : price ? ui.number(price) : "—", !selected);
    action.dataset.lookAction = "";
    action.disabled = !ready || busy || selected || (!owned && (!price || coins < price));
    if (!owned) {
      action.dataset.lookPrice = "";
      action.setAttribute("aria-label", title + " · " + ui.text("unit.coins", { n: ui.number(price) }));
      action.setAttribute("aria-haspopup", "dialog");
      action.append(art(COIN, 16, "shop-coin"));
    }
    action.addEventListener("click", () => {
      if (!owned) confirm(hero, skin, price);
      else void change(hero, skin, false);
    });
    actions.append(tryOn, action);
    row.append(illustration, copy, actions);
    return row;
  }

  return {
    render(section, { coins, activeHero, heroSkins, skinPrice }, ready) {
      category = section;
      const visible = section === "looks" || section === "animations";
      screen.toggleAttribute("data-shop-appearance", visible);
      strip.hidden = !visible;
      if (!visible) {
        empty.hidden = list.hidden = true;
        railSignature = "";
        return;
      }
      const heroes = shell.heroes();
      const fallback = heroes.find(hero => hero.available && hero.id === activeHero) || heroes.find(hero => hero.available);
      const selected = heroes.find(hero => hero.id === selection[section]);
      const hero = selected || fallback;
      drawRail(heroes, section === "animations" && selection.animations === "common" ? "common" : hero?.id);
      list.hidden = section !== "looks" || !hero?.available;
      empty.hidden = !list.hidden;
      if (list.hidden) {
        empty.textContent = ui.text(section === "animations" ? "shop.animations_empty" : "shop.skin_unlock_first");
        return;
      }

      const appearance = heroSkins[hero?.id];
      const next = JSON.stringify([hero?.id, hero?.name, appearance, coins, skinPrice, ready, busy, shell.language()]);
      if (next === listSignature) return;
      listSignature = next;
      const focus = document.activeElement?.closest("[data-skin]")?.dataset.skin;
      const skins = hero?.id === "pirate" ? ["classic", "ashen", "ghost"] : ["classic", "ghost"];
      list.replaceChildren(...(hero ? skins.map(skin => card(hero, skin, appearance, skinPrice, coins, ready)) : []));
      restoreFocus(focus);
    },
    close() {
      ++revision;
      ++previewRevision;
      busy = false;
      pay.disabled = false;
      pending = null;
      selection.looks = "";
      selection.animations = "common";
      if (purchase.open) purchase.close();
      if (preview.open) preview.close();
    },
  };
}
