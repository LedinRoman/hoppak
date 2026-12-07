export function createRewardAdPlayer(dialog, { finish, close, error }) {
  const placeholder = dialog.querySelector("[data-video-placeholder]");
  const countdown = dialog.querySelector("[data-video-countdown]");
  const video = dialog.querySelector("video");
  const playButton = dialog.querySelector("[data-video-play]");
  let timer = 0;
  let sequence = 0;
  let playing = false;
  let deadline = 0;

  function playVideo() {
    const attempt = sequence;
    return video.play().then(
      () => { if (attempt === sequence) playButton.hidden = true; },
      () => { if (attempt === sequence && playing) playButton.hidden = false; },
    );
  }

  function complete() {
    if (!playing) return;
    playing = false;
    clearInterval(timer);
    finish();
  }

  playButton.addEventListener("click", () => void playVideo());
  video.addEventListener("ended", () => {
    if (!playing) return;
    clearInterval(timer);
    const remaining = deadline - performance.now();
    if (remaining > 0) timer = setTimeout(complete, remaining);
    else complete();
  });
  video.addEventListener("error", () => {
    if (!playing || !video.getAttribute("src")) return;
    playing = false;
    clearInterval(timer);
    error();
  });
  dialog.addEventListener("close", () => {
    sequence++;
    playing = false;
    clearInterval(timer);
    if (video.getAttribute("src")) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    playButton.hidden = true;
    close();
  });

  return {
    open(videoUrl, watchSeconds = 0) {
      sequence++;
      playing = true;
      deadline = performance.now() + watchSeconds * 1000;
      placeholder.hidden = Boolean(videoUrl);
      video.hidden = !videoUrl;
      countdown.hidden = Boolean(videoUrl) || watchSeconds <= 0;
      dialog.showModal();
      if (videoUrl) {
        video.src = videoUrl;
        void playVideo();
      } else if (watchSeconds > 0) {
        const update = () => {
          const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
          if (countdown.value !== String(seconds)) countdown.value = String(seconds);
          if (!seconds) complete();
        };
        timer = setInterval(update, 100);
        update();
      }
    },
  };
}
