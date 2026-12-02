export function stageArtUrl(path) {
  return window.hoppakArt?.[path] || path;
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

export function centerRailItem(rail, item, behavior) {
  if (!item) return;
  const viewport = rail.getBoundingClientRect();
  const card = item.getBoundingClientRect();
  rail.scrollBy({ left: card.left + card.width / 2 - viewport.left - viewport.width / 2, behavior });
}

export function bindRailWheel(rail) {
  rail.parentElement.addEventListener("wheel", event => {
    if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    let movement = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) movement *= 16;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) movement *= rail.clientWidth;
    const before = rail.scrollLeft;
    rail.scrollLeft += getComputedStyle(rail).direction === "rtl" ? -movement : movement;
    if (rail.scrollLeft !== before) event.preventDefault();
  }, { passive: false });
}
