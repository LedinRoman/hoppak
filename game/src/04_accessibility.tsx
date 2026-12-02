type CanvasHit = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  value?: number;
};

function createCanvasControls(canvas: HTMLCanvasElement, activateControl: (id: string, value?: number) => void,
  focusControl: (id: string) => void) {
  const root = document.createElement("div");
  root.className = "hoppak-canvas-controls";
  root.setAttribute("role", "group");
  const style = document.createElement("style");
  style.textContent = `
    .hoppak-canvas-controls { position:fixed; inset:0; z-index:10; pointer-events:none; }
    .hoppak-canvas-controls > button, .hoppak-canvas-controls > input {
      position:absolute; appearance:none; -webkit-appearance:none; box-sizing:border-box;
      border:0; padding:0; margin:0; background:transparent; pointer-events:none;
    }
    .hoppak-canvas-controls > input { direction:ltr; }
    .hoppak-canvas-controls > input::-webkit-slider-runnable-track { background:transparent; }
    .hoppak-canvas-controls > input::-webkit-slider-thumb { appearance:none; -webkit-appearance:none; }
    .hoppak-canvas-controls > input::-moz-range-track, .hoppak-canvas-controls > input::-moz-range-thumb {
      border:0; background:transparent;
    }
    .hoppak-canvas-controls > ${stagingPlayArt ? "input" : ""}:focus {
      outline:3px solid #fff2ae; outline-offset:-2px; box-shadow:inset 0 0 0 4px #120b22;
    }
    ${stagingPlayArt ? ".hoppak-canvas-controls > button:focus-visible { background:#fff2ae24; }" : ""}
  `;
  root.append(style);
  (canvas.parentElement || document.body).append(root);
  const oldTabIndex = canvas.getAttribute("tabindex");
  canvas.tabIndex = -1;

  const controls = new Map<string, HTMLButtonElement | HTMLInputElement>();
  const focusByView = new Map<string, string>();
  let lastView = "", lastLayout = "";
  // Native controls consume Enter, Space, and slider keys. Escape and language navigation stay in the game.
  for (const event of ["keydown", "keyup"]) {
    root.addEventListener(event, e => {
      const key = (e as KeyboardEvent).key;
      if (key !== "Escape" && !(lastView === "languages" && (key === "ArrowUp" || key === "ArrowDown"))) e.stopPropagation();
    });
  }
  root.addEventListener("focusin", e => {
    const id = (e.target as HTMLElement)?.dataset.canvasControl;
    if (!id) return;
    focusByView.set(lastView, id);
    focusControl(id);
  });

  return {
    sync(view: string, label: string, modal: boolean, hits: CanvasHit[], scaleX: number, scaleY: number, offsetX: number, offsetY: number) {
      if (!hits.length && lastView === view && controls.size === 0) return;
      const next = new Map<string, CanvasHit>();
      const ordered = hits.filter(hit => hit.label && hit.w > 0 && hit.h > 0).sort((a, b) => a.y - b.y || a.x - b.x);
      for (const hit of ordered) next.set(hit.id, hit);
      const lang = gameLanguage();
      const geometry = [canvas.width, canvas.height, canvas.style.cssText, window.innerWidth, window.innerHeight, scaleX, scaleY, offsetX, offsetY];
      const layout = JSON.stringify([view, label, lang, geometry, Array.from(next.values())]);
      if (layout === lastLayout) return;
      lastLayout = layout;
      const focused = root.contains(document.activeElement);
      const changedView = lastView !== view;
      lastView = view;
      root.lang = lang;
      root.dir = gameDirection(lang);
      root.setAttribute("role", modal ? "dialog" : "group");
      if (modal) root.setAttribute("aria-modal", "true");
      else root.removeAttribute("aria-modal");
      root.setAttribute("aria-label", label);
      root.hidden = next.size === 0;
      for (const [id, element] of controls) {
        if (!next.has(id)) { element.remove(); controls.delete(id); }
      }
      if (!next.size) return;

      const bounds = canvas.getBoundingClientRect();
      const unitX = bounds.width / canvas.width, unitY = bounds.height / canvas.height;
      let position = style.nextElementSibling;
      for (const [id, hit] of next) {
        let element = controls.get(id);
        if (!element) {
          if (hit.value == null) {
            const button = document.createElement("button");
            button.type = "button";
            button.addEventListener("click", () => activateControl(id));
            element = button;
          } else {
            const slider = document.createElement("input");
            slider.type = "range";
            slider.min = "0";
            slider.max = "100";
            slider.step = "10";
            slider.addEventListener("input", () => activateControl(id, Number(slider.value)));
            element = slider;
          }
          element.dataset.canvasControl = id;
          controls.set(id, element);
        }
        element.setAttribute("aria-label", hit.label || "");
        if (element instanceof HTMLInputElement) element.value = String(hit.value);
        element.style.left = `${bounds.left + (offsetX + hit.x * scaleX) * unitX}px`;
        element.style.top = `${bounds.top + (offsetY + hit.y * scaleY) * unitY}px`;
        element.style.width = `${hit.w * scaleX * unitX}px`;
        element.style.height = `${hit.h * scaleY * unitY}px`;
        if (element !== position) root.insertBefore(element, position);
        position = element.nextElementSibling;
      }
      if (focused && (changedView || !root.contains(document.activeElement))) {
        const previous = focusByView.get(view);
        const first = next.keys().next().value;
        (controls.get(previous || "") || controls.get(first || ""))?.focus({ preventScroll: true });
      }
    },
    focus(id: string) { controls.get(id)?.focus({ preventScroll: true }); },
    blur() {
      if (root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    },
    destroy() {
      root.remove();
      if (oldTabIndex === null) canvas.removeAttribute("tabindex");
      else canvas.setAttribute("tabindex", oldTabIndex);
    }
  };
}
