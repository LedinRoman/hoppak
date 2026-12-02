export function stageArtUrl(path) {
  return window.hoppakArt?.[path] || path;
}

export function angleText(value, locale) {
  return String(value || "").toLocaleLowerCase(locale).replace(/(^|[.!?]\s+)(\p{L})/gu,
    (_match, prefix, letter) => prefix + letter.toLocaleUpperCase(locale));
}

export function panelUI(shell) {
  function number(value) { return Number(value || 0).toLocaleString(shell.language()); }
  return {
    text(key, values) { return angleText(shell.text(key, values), shell.language()); },
    sentence(value) {
      const locale = shell.language();
      return value === value.toLocaleUpperCase(locale) ? angleText(value, locale) : value;
    },
    number,
    taskProgress(task) {
      const n = number(task.progress);
      const goal = number(task.target);
      return task.objective === "height" ? shell.text("unit.meter_progress", { n, goal }) : n + " / " + goal;
    },
    meters(value) {
      return shell.text("unit.meters", { n: Number(value || 0).toLocaleString(shell.language()) }).toLocaleLowerCase(shell.language());
    },
  };
}

export async function copyField(field) {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    field.focus();
    field.select();
    return document.execCommand("copy");
  }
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
