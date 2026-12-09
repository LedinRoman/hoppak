export function stageArtUrl(path) {
  return window.hoppakArt?.[path] || path;
}

export function createHeroCooldownLine(text, label) {
  const line = document.createElement("p");
  line.className = "hero-cooldown";
  const icon = document.createElement("img");
  icon.src = stageArtUrl("menu/art/hero-selection/cooldown-clock.png");
  icon.width = 18;
  icon.height = 18;
  icon.alt = label;
  line.append(icon, text);
  return line;
}

export function angleText(value, locale) {
  const text = String(value ?? "");
  if (text !== text.toLocaleUpperCase(locale)) return text;
  return text.toLocaleLowerCase(locale).replace(/(^|[.!?]\s+)(\p{L})/gu,
    (_match, prefix, letter) => prefix + letter.toLocaleUpperCase(locale))
    .replace(/(^|[^\p{L}])(fps|xp|ufo|нло)(?=$|[^\p{L}])/giu,
      (_match, prefix, abbreviation) => prefix + abbreviation.toLocaleUpperCase(locale));
}

export function panelUI(shell) {
  function number(value) { return Number(value || 0).toLocaleString(shell.language()); }
  return {
    text(key, values) { return angleText(shell.text(key, values), shell.language()); },
    sentence(value) {
      const locale = shell.language();
      return angleText(value, locale);
    },
    number,
    balance(node, value) {
      node.textContent = number(value);
      node.parentElement.setAttribute("aria-label", shell.text("unit.coins", { n: value }));
    },
    taskProgress(task) {
      const n = number(task.progress);
      const goal = number(task.target);
      const progress = n + " / " + goal;
      return task.objective === "height" ? shell.text("unit.meters", { n: progress }).toLocaleLowerCase(shell.language()) : progress;
    },
    meters(value) {
      return shell.text("unit.meters", { n: Number(value || 0).toLocaleString(shell.language()) }).toLocaleLowerCase(shell.language());
    },
  };
}

async function copyValue(value, container) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const active = document.activeElement;
    const field = document.createElement("textarea");
    field.value = value;
    field.readOnly = true;
    field.tabIndex = -1;
    field.className = "copy-buffer";
    container.append(field);
    field.select();
    try { return document.execCommand("copy"); }
    finally {
      field.remove();
      active?.focus({ preventScroll: true });
    }
  }
}

export function bindCopy(button, read, status, ui) {
  const label = button.querySelector("span");
  let timer = 0;
  let revision = 0;
  function reset() {
    revision++;
    window.clearTimeout(timer);
    label.textContent = ui.text("social.copy");
    status.textContent = "";
    status.removeAttribute("data-copied");
  }
  button.addEventListener("click", async () => {
    const value = read();
    if (!value) return;
    const attempt = ++revision;
    let copied = false;
    try { copied = await copyValue(value, button.closest("dialog") || document.body); }
    catch { /* Clipboard permission can also block the selection fallback. */ }
    if (attempt !== revision) return;
    status.textContent = ui.text(copied ? "social.copied" : "social.copy_failed");
    status.toggleAttribute("data-copied", copied);
    if (copied) label.textContent = ui.text("social.copied_label");
    window.clearTimeout(timer);
    timer = window.setTimeout(reset, 2200);
  });
  return reset;
}

export function textNode(tag, text, className = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

export function portrait(id, width) {
  const image = new Image(width, width);
  image.alt = "";
  image.src = "menu/art/hero-portraits/large/" + id + "@2x.png";
  return image;
}

function horizontalCenter(element) {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

export function bindScrollEdges(scroll, onChange) {
  const sections = [...scroll.children];
  function measure() {
    let above = 0, below = 0;
    if (scroll.scrollHeight > scroll.clientHeight) {
      const boxes = sections.map(section => section.getBoundingClientRect()).filter(box => box.height > 0);
      const viewport = scroll.getBoundingClientRect();
      if (boxes.length) {
        above = Math.max(0, viewport.top - boxes[0].top);
        below = Math.max(0, boxes[boxes.length - 1].bottom - viewport.bottom);
      }
    }
    scroll.toggleAttribute("data-scroll-edges", above > 1 || below > 1);
    scroll.style.setProperty("--scroll-above", Math.round(above) + "px");
    scroll.style.setProperty("--scroll-below", Math.round(below) + "px");
    onChange?.(above, below);
  }
  scroll.addEventListener("scroll", measure, { passive: true });
  const observer = new ResizeObserver(measure);
  observer.observe(scroll);
  for (const section of sections) observer.observe(section);
  return measure;
}

export function bindCenteredRail(rail, select) {
  let centered = null;
  let frame = 0;
  let settleTimer = 0;
  let browsing = false;
  let touching = false;
  let scrolled = false;

  function mark(item) {
    if (item === centered) return;
    centered?.removeAttribute("data-centered");
    centered = item;
    centered?.setAttribute("data-centered", "");
  }

  function nearest() {
    if (!rail.clientWidth) return null;
    const center = horizontalCenter(rail);
    let distance = Infinity;
    let nearestItem = null;
    for (const card of rail.children) {
      const offset = Math.abs(horizontalCenter(card) - center);
      if (offset >= distance) continue;
      distance = offset;
      nearestItem = card;
    }
    return nearestItem;
  }

  function center(item, behavior) {
    if (!item) return;
    clearTimeout(settleTimer);
    browsing = false;
    scrolled = false;
    rail.removeAttribute("data-wheel-scrolling");
    mark(item);
    const offset = horizontalCenter(item) - horizontalCenter(rail);
    if (Math.abs(offset) > 1) rail.scrollTo({ left: rail.scrollLeft + offset, behavior });
  }

  function settleAfterScroll() {
    clearTimeout(settleTimer);
    if (touching || !browsing || !scrolled) return;
    settleTimer = setTimeout(() => {
      const item = nearest();
      const wheel = rail.hasAttribute("data-wheel-scrolling");
      if (item && wheel) center(item, "auto");
      else {
        browsing = false;
        scrolled = false;
        rail.removeAttribute("data-wheel-scrolling");
        mark(item);
      }
      if (item) select(item);
    }, 140);
  }

  rail.addEventListener("pointerdown", () => { browsing = true; });
  rail.addEventListener("touchstart", () => {
    browsing = true;
    touching = true;
    clearTimeout(settleTimer);
  }, { passive: true });
  function endTouch(event) {
    if (event.targetTouches.length) return;
    touching = false;
    settleAfterScroll();
  }
  rail.addEventListener("touchend", endTouch, { passive: true });
  rail.addEventListener("touchcancel", endTouch, { passive: true });
  rail.addEventListener("scroll", () => {
    if (!browsing) return;
    scrolled = true;
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (browsing) mark(nearest());
      });
    }
    settleAfterScroll();
  }, { passive: true });

  rail.parentElement.addEventListener("wheel", event => {
    if (event.ctrlKey) return;
    browsing = true;
    if (event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const extent = rail.scrollWidth - rail.clientWidth;
    let movement = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) movement *= 16;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) movement *= rail.clientWidth;
    const rtl = getComputedStyle(rail).direction === "rtl";
    const current = Math.abs(rail.scrollLeft);
    if (extent <= 1 || (movement < 0 && current <= 1) || (movement > 0 && current >= extent - 1)) return;
    event.preventDefault();
    rail.setAttribute("data-wheel-scrolling", "");
    rail.scrollLeft += rtl ? -movement : movement;
  }, { passive: false });

  return center;
}

let lottieLoading;
export function loadLottie() {
  if (window.lottie) return Promise.resolve(window.lottie);
  if (!lottieLoading) {
    lottieLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = stageArtUrl("menu/art/leagues/lottie-light-canvas.min.js");
      script.addEventListener("load", () => window.lottie ? resolve(window.lottie) : reject(), { once: true });
      script.addEventListener("error", () => { script.remove(); reject(); }, { once: true });
      document.head.append(script);
    }).catch(error => { lottieLoading = null; throw error; });
  }
  return lottieLoading;
}
