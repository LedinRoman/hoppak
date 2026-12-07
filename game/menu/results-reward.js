import { loadLottie, panelUI, stageArtUrl } from "./panel-ui.js";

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
  const placeholder = document.querySelector("#results-video-dialog [data-video-placeholder]");
  const dialog = document.getElementById("results-video-dialog");
  const video = dialog.querySelector("video");
  const play = dialog.querySelector("[data-video-play]");
  const ui = panelUI(shell);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let active;

  function setStatus(key, values) {
    status.textContent = key ? ui.text(key, values) : "";
  }

  function enable() {
    button.disabled = !active || active.busy || !(active.demo || (active.available && active.eligible));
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

  function stopVideo() {
    video.pause();
    video.removeAttribute("src");
    video.load();
    play.hidden = true;
  }

  function failed(state, code) {
    if (active !== state) return;
    state.busy = false;
    state.maskedBalance = null;
    if (code === "VIDEO_UNAVAILABLE") state.available = false;
    setStatus(code === "RUN_REWARD_PENDING" ? "results.reward_pending" : "results.reward_error");
    enable();
  }

  function playVideo() {
    return video.play().then(() => { play.hidden = true; }, () => { play.hidden = false; });
  }

  button.addEventListener("click", async () => {
    const state = active;
    if (!state || button.disabled || button.hidden) return;
    state.busy = true;
    setStatus();
    enable();
    if (state.demo) {
      state.previewing = true;
      placeholder.hidden = false;
      video.hidden = true;
      dialog.showModal();
      return;
    }
    const response = await game.profile.runVideo(state.world.runId);
    if (active !== state) return;
    if (!response.ok) return failed(state, response.data?.error);
    if (response.data.multiplier) return reveal(state, response.data);
    state.viewingId = response.data.viewingId;
    placeholder.hidden = true;
    video.hidden = false;
    video.src = response.data.videoUrl;
    dialog.showModal();
    void playVideo();
  });

  video.addEventListener("ended", async () => {
    const state = active;
    const viewingId = state?.viewingId;
    if (!viewingId) return;
    state.viewingId = null;
    state.maskedBalance = shell.result()?.balance;
    dialog.close();
    const response = await game.profile.runVideo(state.world.runId, viewingId);
    if (response.ok) reveal(state, response.data);
    else failed(state, response.data?.error);
  });

  video.addEventListener("error", () => {
    const state = active;
    if (!state?.viewingId) return;
    state.viewingId = null;
    dialog.close();
    failed(state);
  });
  play.addEventListener("click", () => void playVideo());
  dialog.addEventListener("close", () => {
    stopVideo();
    if (active?.previewing) {
      active.previewing = false;
      const roll = Math.random();
      const multiplier = roll < .50 ? 2 : roll < .75 ? 3 : roll < .90 ? 4 : 5;
      const base = shell.result()?.earned || 24;
      reveal(active, { multiplier, bonus: base * (multiplier - 1), demo: true });
      return;
    }
    if (active?.viewingId) {
      active.viewingId = null;
      active.busy = false;
      enable();
    }
  });

  return {
    open() {
      const world = game.getWorld();
      if (!world) return;
      const state = active = { world, available: false, eligible: false, busy: false };
      button.hidden = false;
      button.disabled = true;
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
      else void game.profile?.runVideoOffer?.().then(response => {
        if (active !== state) return;
        state.available = response.ok && response.data?.available === true;
        state.demo = response.ok && response.data?.available === false;
        enable();
      });
    },

    close() {
      if (active?.pending && !active.pending.demo) active.world.runVideoReward = active.pending;
      active?.animation?.destroy();
      active = null;
      if (dialog.open) dialog.close();
    },

    display(run) {
      if (active) {
        active.eligible = !!active.world.runId && run.earned > 0;
        enable();
      }
      return {
        balance: active?.maskedBalance ?? run.balance,
        bonus: active?.world.runVideoReward?.bonus || 0,
      };
    },
  };
}
