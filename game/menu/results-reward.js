import { loadLottie, panelUI, stageArtUrl } from "./panel-ui.js";
import { createRewardAdPlayer } from "./reward-ad-dialog.js";

let assets;
function loadReel() {
  if (!assets) {
    const model = fetch(stageArtUrl("menu/art/rewards/multiplier.json")).then(response => {
      if (!response.ok) throw new Error("Reward animation unavailable");
      return response.json();
    });
    assets = Promise.all([loadLottie(), model]).catch(error => {
      assets = null;
      throw error;
    });
  }
  return assets;
}

export function createResultsReward(screen, game, shell) {
  const section = screen.querySelector(".results-reward");
  const reel = section.querySelector(".reward-reel");
  const button = section.querySelector("button");
  const status = section.querySelector(".reward-result");
  const coin = screen.querySelector("#results-earned + img");
  const dialog = document.getElementById("results-video-dialog");
  const player = createRewardAdPlayer(dialog, { finish: finishVideo, close: closeVideo, error: videoError });
  const ui = panelUI(shell);
  const demoAllowed = location.pathname.startsWith("/stage/");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let active;

  function setStatus(key, values) {
    status.textContent = key ? ui.text(key, values) : "";
  }

  function enable() {
    const offering = active && (active.demo || (active.available && active.eligible));
    const visible = active && (active.demo || (active.hasCoins && active.available !== false));
    section.hidden = !active?.world.runVideoReward && !active?.pending && !visible;
    button.disabled = !offering || active.busy;
  }

  async function refreshOffer(state) {
    state.checkOfferAt = Infinity;
    const response = await game.profile.runVideoOffer();
    if (active !== state) return;
    if (response.ok) {
      state.available = response.data?.available === true;
      state.demo = demoAllowed && (!state.available || !state.world.runId);
    } else {
      state.demo = demoAllowed && !game.profile.live;
      state.checkOfferAt = Date.now() + 4000;
    }
    enable();
  }

  function settle(state, receipt) {
    if (!receipt.demo) state.world.runVideoReward = receipt;
    if (active !== state) return;
    state.pending = null;
    state.maskedBalance = null;
    button.hidden = true;
    setStatus(receipt.demo ? "results.reward_demo_bonus" : "results.reward_bonus", { n: ui.number(receipt.bonus) });
    status.append(coin.cloneNode());
    reel.setAttribute("aria-label", ui.text("results.reward_selected", { n: receipt.multiplier }));
  }

  function reveal(state, receipt) {
    if (active !== state || !state.animation) return settle(state, receipt);
    const stop = state.stops[receipt.multiplier - 2];
    if (motion.matches) {
      state.animation.goToAndStop(stop, true);
      return settle(state, receipt);
    }
    state.pending = receipt;
    state.animation.loop = false;
    state.animation.addEventListener("complete", () => settle(state, receipt));
    state.animation.playSegments([state.animation.firstFrame + state.animation.currentFrame, stop + 1], true);
  }

  function failed(state, code) {
    if (active !== state) return;
    state.busy = false;
    state.maskedBalance = null;
    if (code === "VIDEO_UNAVAILABLE") {
      state.available = false;
      state.demo = demoAllowed;
    }
    setStatus(code === "RUN_REWARD_PENDING" ? "results.reward_pending" : "results.reward_error");
    enable();
  }

  button.addEventListener("click", async () => {
    const state = active;
    if (!state || button.disabled || button.hidden) return;
    state.busy = true;
    setStatus();
    enable();
    if (state.demo) {
      state.previewing = true;
      player.open(null, 5);
      return;
    }
    const response = await game.profile.runVideo(state.world.runId);
    if (active !== state) return;
    if (!response.ok) return failed(state, response.data?.error);
    if (response.data.multiplier) return reveal(state, response.data);
    state.viewingId = response.data.viewingId;
    player.open(response.data.videoUrl, response.data.watchSeconds);
  });

  async function finishVideo() {
    const state = active;
    if (state?.previewing) {
      state.previewing = false;
      dialog.close();
      const roll = Math.random();
      const multiplier = roll < .50 ? 2 : roll < .75 ? 3 : roll < .90 ? 4 : 5;
      const base = shell.result()?.earned || 24;
      reveal(state, { multiplier, bonus: base * (multiplier - 1), demo: true });
      return;
    }
    const viewingId = state?.viewingId;
    if (!viewingId) return;
    state.viewingId = null;
    state.maskedBalance = shell.result()?.balance;
    dialog.close();
    const response = await game.profile.runVideo(state.world.runId, viewingId);
    if (response.ok) reveal(state, response.data);
    else failed(state, response.data?.error);
  }

  function videoError() {
    const state = active;
    if (!state?.viewingId) return;
    state.viewingId = null;
    dialog.close();
    failed(state);
  }

  function closeVideo() {
    if (active?.previewing || active?.viewingId) {
      active.previewing = false;
      active.viewingId = null;
      active.busy = false;
      enable();
    }
  }

  return {
    open() {
      const world = game.getWorld();
      if (!world) return;
      const state = active = { world, available: null, eligible: false, busy: false, checkOfferAt: Infinity };
      button.hidden = false;
      enable();
      setStatus();
      reel.setAttribute("aria-label", ui.text("results.reward_multipliers"));
      reel.textContent = "×2–×5";

      loadReel().then(([lottie, model]) => {
        if (active !== state) return;
        reel.replaceChildren();
        state.stops = model.markers.filter(marker => marker.cm.startsWith("×")).map(marker => marker.tm);
        const idle = model.markers.find(marker => marker.cm === "idle");
        const still = model.markers.find(marker => marker.cm === "reduced-motion");
        const animation = state.animation = lottie.loadAnimation({
          container: reel, renderer: "canvas", autoplay: false, loop: false, animationData: JSON.parse(JSON.stringify(model)),
        });
        animation.addEventListener("DOMLoaded", () => {
          const receipt = world.runVideoReward;
          if (receipt) animation.goToAndStop(state.stops[receipt.multiplier - 2], true);
          else if (motion.matches) animation.goToAndStop(still.tm, true);
          else {
            animation.loop = true;
            animation.playSegments([idle.tm, idle.tm + idle.dr], true);
          }
        });
      }).catch(() => {});
      if (world.runVideoReward) settle(state, world.runVideoReward);
      else void refreshOffer(state);
    },

    close() {
      if (active?.pending && !active.pending.demo) active.world.runVideoReward = active.pending;
      active?.animation?.destroy();
      active = null;
      if (dialog.open) dialog.close();
    },

    display(run) {
      if (active) {
        active.hasCoins = run.earned > 0;
        active.eligible = Boolean(active.world.runId) && active.hasCoins;
        if (Date.now() >= active.checkOfferAt && !active.busy) void refreshOffer(active);
        enable();
      }
      return {
        balance: active?.maskedBalance ?? run.balance,
        bonus: active?.world.runVideoReward?.bonus || 0,
      };
    },
  };
}
