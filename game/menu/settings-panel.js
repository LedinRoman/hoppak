import { panelUI } from "./panel-ui.js";

export function createSettingsPanel(game, shell) {
  const screen = document.getElementById("settings-screen");
  const ui = panelUI(shell);

  const scroll = screen.querySelector(".settings-scroll");
  const sliders = Array.from(screen.querySelectorAll(".settings-slider input[type=range]"), range => ({
    range,
    output: screen.querySelector("#" + range.id + "-value"),
    channel: range.dataset.audioChannel,
    displayOption: range.dataset.displayOption,
  }));
  const vibration = screen.querySelector("#settings-vibration");
  const oneFinger = screen.querySelector("#settings-one-finger");
  const smoothMotion = screen.querySelector("#settings-smooth-motion");
  const otherPlayerSkins = screen.querySelector("#settings-other-player-skins");
  const fps = screen.querySelector("#settings-fps");
  bindProgressReset(shell, ui);
  const language = screen.querySelector("#settings-language");
  const gestures = screen.querySelectorAll("[data-gesture]");
  bindTiltControl(shell, ui, screen.querySelector("#settings-tilt"), screen.querySelector("#settings-tilt-status"));
  for (const [locale, label] of shell.settings().languages) {
    const option = new Option(label, locale);
    option.lang = locale;
    language.add(option);
  }

  function render() {
    const state = shell.settings();
    for (const { range, output, channel, displayOption } of sliders) {
      range.value = channel ? Math.round(state.volumes[channel] * 100) : state.display[displayOption];
      output.value = range.value + "%";
      range.setAttribute("aria-valuetext", output.value);
      const min = Number(range.min), max = Number(range.max);
      const fill = (range.valueAsNumber - min) / (max - min) * 100;
      range.style.setProperty("--range-fill", fill + "%");
    }
    vibration.checked = state.vibration;
    oneFinger.checked = state.oneFingerSteering;
    smoothMotion.checked = state.smoothMotion;
    otherPlayerSkins.checked = state.showOtherPlayerSkins;
    fps.checked = state.showFps;
    language.value = state.language;
    for (const button of gestures) {
      button.setAttribute("aria-pressed", String(button.dataset.gesture === state.gesture));
    }
  }

  for (const { range, channel, displayOption } of sliders) {
    range.addEventListener("input", () => {
      if (channel) shell.setVolume(channel, range.valueAsNumber / 100);
      else shell.setDisplay(displayOption, range.valueAsNumber);
      render();
    });
    if (channel) {
      range.addEventListener("change", () => {
        game.audioUnlock();
        if (channel === "effects") game.sfxPlay("tick");
      });
    }
  }
  oneFinger.addEventListener("change", () => { shell.setOneFingerSteering(oneFinger.checked); render(); });
  smoothMotion.addEventListener("change", () => { shell.setSmoothMotion(smoothMotion.checked); render(); });
  otherPlayerSkins.addEventListener("change", () => { shell.setOtherPlayerSkins(otherPlayerSkins.checked); render(); });
  fps.addEventListener("change", () => { shell.setFps(fps.checked); render(); });
  vibration.addEventListener("change", () => { game.tap("vib"); render(); });
  language.addEventListener("change", async () => {
    await shell.setLanguage(language.value);
    render();
  });
  for (const button of gestures) {
    button.addEventListener("click", () => {
      game.tap("set:gesture:" + button.dataset.gesture);
      render();
    });
  }

  return {
    screen,
    open() {
      scroll.scrollTop = 0;
      render();
    },
  };
}

function bindProgressReset(shell, ui) {
  const button = document.getElementById("settings-reset");
  const dialog = document.getElementById("settings-reset-dialog");
  const cancel = document.getElementById("settings-reset-cancel");
  const confirm = document.getElementById("settings-reset-confirm");
  const error = document.getElementById("settings-reset-error");
  const status = document.getElementById("settings-reset-status");
  let target = null;

  button.addEventListener("click", () => {
    target = shell.resetProgressTarget();
    error.textContent = status.textContent = "";
    dialog.showModal();
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (confirm.disabled) event.preventDefault(); });
  confirm.addEventListener("click", async () => {
    confirm.disabled = cancel.disabled = true;
    error.textContent = "";
    try {
      if (await shell.resetProgress(target)) {
        dialog.close();
        status.textContent = ui.text("settings.reset_done");
      } else {
        error.textContent = ui.text("settings.reset_error");
      }
    } catch {
      error.textContent = ui.text("settings.reset_error");
    } finally {
      confirm.disabled = cancel.disabled = false;
    }
  });
}

function bindTiltControl(shell, ui, control, status) {
  const motion = window.DeviceMotionEvent;
  if (!shell.setTilt || !window.isSecureContext || typeof motion !== "function") {
    control.disabled = true;
    status.textContent = ui.text("settings.motion_unavailable");
    return;
  }

  const orientation = window.screen.orientation;
  let enabled = false;
  let acceleration = 0;
  let direction = 0;
  let waitForSignal = 0;

  function reset() {
    acceleration = direction = 0;
    shell.setTiltDirection(0);
  }

  function readMotion(event) {
    if (document.hidden) return;
    const gravity = event.accelerationIncludingGravity;
    const angle = (orientation?.angle ?? window.orientation ?? 0) * Math.PI / 180;
    const rotated = Math.abs(Math.sin(angle)) > .5;
    const axis = rotated ? "y" : "x";
    if (!Number.isFinite(gravity?.[axis])) { reset(); return; }

    const linear = event.acceleration?.[axis];
    const gravityComponent = gravity[axis] - (Number.isFinite(linear) ? linear : 0);
    const gravitySign = window.Telegram?.WebApp?.platform === "ios" ? -1 : 1;
    const screenTilt = gravitySign * gravityComponent * (rotated ? Math.sin(angle) : -Math.cos(angle));
    acceleration = acceleration * .55 + screenTilt * .45;
    const threshold = direction === 0 ? 1.65 : 1.1;
    const next = Math.abs(acceleration) >= threshold ? Math.sign(acceleration) : 0;
    if (next !== direction) {
      direction = next;
      shell.setTiltDirection(direction);
    }

    if (waitForSignal) clearTimeout(waitForSignal);
    waitForSignal = 0;
    if (status.textContent) status.textContent = "";
  }

  function listen(on) {
    if (enabled === on) return;
    enabled = control.checked = on;
    reset();
    window.clearTimeout(waitForSignal);
    waitForSignal = 0;
    if (on) {
      window.addEventListener("devicemotion", readMotion);
      waitForSignal = window.setTimeout(() => {
        waitForSignal = 0;
        if (enabled) status.textContent = ui.text("settings.motion_unavailable");
      }, 1800);
    } else {
      window.removeEventListener("devicemotion", readMotion);
    }
  }

  control.addEventListener("change", async () => {
    status.textContent = "";
    if (!control.checked) {
      listen(false);
      shell.setTilt(false);
      return;
    }
    control.disabled = true;
    try {
      if (typeof motion.requestPermission === "function" && await motion.requestPermission() !== "granted") {
        control.checked = false;
        status.textContent = ui.text("settings.motion_unavailable");
        return;
      }
      shell.setTilt(true);
      listen(true);
    } catch {
      control.checked = false;
      status.textContent = ui.text("settings.motion_unavailable");
    } finally {
      control.disabled = false;
    }
  });

  if (orientation) orientation.addEventListener("change", reset);
  else window.addEventListener("orientationchange", reset);
  document.addEventListener("visibilitychange", reset);
  listen(shell.settings().tilt);
}
