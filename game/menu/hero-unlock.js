"use strict";

export function createHeroUnlock(canvas) {
  const context = canvas.getContext("2d");
  const duration = 1040;
  const colors = ["#cdbcde", "#917fa7", "#f7d29d"];
  let state = null;

  function jitter(index) {
    let value = index + 1;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
  }

  function draw(time) {
    if (!state) return false;
    const elapsed = Math.max(0, time - state.start);
    if (elapsed >= duration) return false;
    const { image, size, cells } = state;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
    context.globalCompositeOperation = "destination-out";
    context.fillStyle = "#000";
    for (const cell of cells) {
      if (elapsed >= cell.release) context.fillRect(cell.x, cell.y, size, size);
    }

    context.globalCompositeOperation = "source-over";
    for (const cell of cells) {
      if (!cell.particle) continue;
      const age = (elapsed - cell.release) / 270;
      if (age < 0 || age > 1) continue;
      const x = Math.round(cell.x + age * size * (4 + 8 * cell.drift));
      const y = Math.round(cell.y - age * size * (2 + 7 * cell.drift));
      const width = Math.max(1, Math.round(size * (age < .4 ? .8 : .45)));
      context.globalAlpha = 1 - age;
      context.fillStyle = cell.color;
      context.fillRect(x, y, width, width);
    }
    context.globalAlpha = 1;
    return true;
  }

  return {
    get frame() { return state?.frame ?? null; },
    start(source, viewport, frame) {
      if (!context || !frame || !viewport || !source.width || !source.height) return false;
      const image = document.createElement("canvas");
      image.width = canvas.width = source.width;
      image.height = canvas.height = source.height;
      const snapshot = image.getContext("2d", { willReadFrequently: true });
      snapshot.drawImage(source, 0, 0);
      const size = Math.max(2, Math.round(3 * viewport.scaleX));
      const columns = Math.ceil(image.width / size);
      const rows = Math.ceil(image.height / size);
      const occupied = new Uint8Array(columns * rows);
      let pixels;
      try { pixels = snapshot.getImageData(0, 0, image.width, image.height).data; } catch {}
      let left = columns, right = 0, top = rows, bottom = 0;
      if (pixels) {
        for (let y = 0; y < image.height; y++) {
          const row = Math.floor(y / size);
          for (let x = 0; x < image.width; x++) {
            if (!pixels[(y * image.width + x) * 4 + 3]) continue;
            const column = Math.floor(x / size);
            occupied[row * columns + column] = 1;
            left = Math.min(left, column);
            right = Math.max(right, column);
            top = Math.min(top, row);
            bottom = Math.max(bottom, row);
          }
        }
      } else {
        occupied.fill(1);
        left = top = 0;
        right = columns - 1;
        bottom = rows - 1;
      }

      const cells = [];
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) {
          const index = row * columns + column;
          if (!occupied[index]) continue;
          const horizontal = (column - left) / Math.max(1, right - left);
          const vertical = (bottom - row) / Math.max(1, bottom - top);
          const drift = jitter(index);
          cells.push({
            x: column * size, y: row * size, drift,
            release: 105 + (horizontal * .47 + vertical * .27 + drift * .26) * 625,
            particle: Boolean(pixels) && drift < .29,
            color: colors[index % colors.length],
          });
        }
      }
      if (!cells.length) return false;
      state = { image, size, cells, frame, start: performance.now() };
      context.imageSmoothingEnabled = false;
      canvas.hidden = false;
      draw(state.start);
      return true;
    },
    draw,
    stop() {
      state = null;
      canvas.hidden = true;
    },
  };
}
