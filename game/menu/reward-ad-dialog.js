export function createRewardAdPlayer(dialog, { finish, close, error }) {
  const placeholder = dialog.querySelector("[data-video-placeholder]");
  const countdown = dialog.querySelector("[data-video-countdown]");
  const closeButton = dialog.querySelector("[data-video-close]");
  const video = dialog.querySelector("video");
  const playButton = dialog.querySelector("[data-video-play]");
  const confirmation = document.getElementById("ad-exit-template").content.firstElementChild.cloneNode(true);
  const title = confirmation.querySelector("h2");
  const note = confirmation.querySelector("p");
  title.id = dialog.id + "-exit-title";
  note.id = dialog.id + "-exit-note";
  confirmation.setAttribute("aria-labelledby", title.id);
  confirmation.setAttribute("aria-describedby", note.id);
  dialog.append(confirmation);

  let timer = 0;
  let sequence = 0;
  let playing = false;
  let deadline = 0;
  let remaining = 0;
  let resumeVideo = false;

  function playVideo() {
    const attempt = sequence;
    return video.play().then(
      () => { if (attempt === sequence) playButton.hidden = true; },
      () => { if (attempt === sequence && playing && !confirmation.open) playButton.hidden = false; },
    );
  }

  function complete() {
    if (!playing || !dialog.open || confirmation.open) return;
    playing = false;
    clearInterval(timer);
    finish();
  }

  function updateCountdown() {
    const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    if (countdown.value !== String(seconds)) countdown.value = String(seconds);
    if (!seconds) complete();
  }

  function schedule() {
    if (!playing || !dialog.open || confirmation.open) return;
    clearInterval(timer);
    if (video.hidden) {
      timer = setInterval(updateCountdown, 100);
      updateCountdown();
    } else if (video.ended) {
      const delay = deadline - performance.now();
      if (delay > 0) timer = setTimeout(complete, delay);
      else complete();
    }
  }

  function requestClose() {
    if (!playing) { dialog.close(); return; }
    if (confirmation.open) return;
    remaining = Math.max(0, deadline - performance.now());
    clearInterval(timer);
    resumeVideo = !video.hidden && !video.paused && !video.ended;
    if (resumeVideo) video.pause();
    confirmation.showModal();
  }

  function keepWatching() {
    confirmation.close();
    if (!playing || !dialog.open) return;
    deadline = performance.now() + remaining;
    if (resumeVideo) void playVideo();
    schedule();
  }

  closeButton.addEventListener("click", requestClose);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    requestClose();
  });
  confirmation.addEventListener("cancel", event => {
    event.preventDefault();
    keepWatching();
  });
  confirmation.querySelector("[data-video-continue]").addEventListener("click", keepWatching);
  confirmation.querySelector("[data-video-leave]").addEventListener("click", () => {
    playing = false;
    confirmation.close();
    dialog.close();
  });

  playButton.addEventListener("click", () => void playVideo());
  video.addEventListener("ended", schedule);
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
    if (confirmation.open) confirmation.close();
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
      countdown.hidden = Boolean(videoUrl);
      dialog.showModal();
      if (videoUrl) {
        video.src = videoUrl;
        void playVideo();
      } else {
        schedule();
      }
    },
  };
}
