function createGameDialog(label: string) {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", label);
  dialog.lang = gameLanguage();
  dialog.dir = gameDirection();
  dialog.style.cssText = "width:min(360px, calc(100% - 32px)); max-height:80vh; box-sizing:border-box; overflow:auto; padding:16px; color:#f6ecd0; background:#162040; border:2px solid #f6ecd0; font:600 16px system-ui,sans-serif; touch-action:auto; -webkit-user-select:text; user-select:text;";
  return dialog;
}

function createFeedbackDialog() {
  const dialog = createGameDialog(t("feedback.title"));
  const form = document.createElement("form");
  const title = document.createElement("h2");
  title.textContent = t("feedback.title");
  title.style.cssText = "font-size:18px; margin:0 0 12px;";
  const input = document.createElement("textarea");
  input.placeholder = t("feedback.placeholder");
  input.setAttribute("aria-label", input.placeholder);
  input.required = true;
  input.maxLength = 2000;
  input.rows = 4;
  input.style.cssText = "width:100%; box-sizing:border-box; resize:vertical; padding:10px; color:inherit; background:#1a1430; border:1px solid #9385a8; font:16px system-ui,sans-serif;";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.style.cssText = "font-size:14px; margin:8px 0;";
  const buttons = document.createElement("div");
  buttons.style.cssText = "display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = t("common.close");
  close.style.cssText = "padding:9px 12px; border:1px solid #f6ecd0; background:#1a1430; color:inherit; font:inherit;";
  close.addEventListener("click", () => dialog.close());
  const send = document.createElement("button");
  send.type = "submit";
  send.textContent = t("feedback.send");
  send.style.cssText = "padding:9px 12px; border:1px solid #f6ecd0; background:#62e6be; color:#171525; font:inherit;";
  buttons.append(close, send);
  form.append(title, input, status, buttons);
  dialog.append(form);

  let sending = false;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (sending || !message) return;
    sending = true;
    send.disabled = input.readOnly = true;
    status.textContent = "";
    try {
      if (!await PROFILE.sendFeedback(message)) throw new Error("Feedback submission failed");
      input.value = "";
      status.textContent = t("feedback.sent");
    } catch (_error) {
      status.textContent = t("feedback.error");
    } finally {
      sending = false;
      send.disabled = input.readOnly = false;
    }
  });
  return dialog;
}

function createReferralDialog(referral: { url: string; coins: number; enabled: boolean }) {
  const label = t("social.referral");
  const dialog = createGameDialog(label);
  const title = document.createElement("h2");
  title.textContent = label;
  title.style.cssText = "font-size:18px; margin:0 0 12px;";
  const note = document.createElement("p");
  note.textContent = t("social.referral_reward", { n: referral.coins });
  note.style.cssText = "font-size:15px; margin:0 0 12px;";
  const input = document.createElement("textarea");
  input.setAttribute("aria-label", label);
  input.readOnly = true;
  input.dir = "ltr";
  input.rows = 6;
  input.value = referral.url;
  input.style.cssText = "width:100%; box-sizing:border-box; resize:none; padding:8px; color:inherit; background:#1a1430; border:1px solid #9385a8; font:16px system-ui,sans-serif; overflow-wrap:anywhere;";
  const buttons = document.createElement("div");
  buttons.style.cssText = "display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:10px;";
  const close = document.createElement("button");
  close.type = "button";
  close.autofocus = true;
  close.textContent = t("common.close");
  close.style.cssText = "padding:9px 12px; border:1px solid #f6ecd0; background:#1a1430; color:inherit; font:inherit;";
  close.addEventListener("click", () => dialog.close());
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = t(referral.enabled ? "social.copy" : "profile.login_telegram");
  copy.style.cssText = "padding:9px 12px; border:1px solid #f6ecd0; background:#62e6be; color:#171525; font:inherit;";
  const selectLink = () => {
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
  };
  copy.addEventListener("click", () => {
    if (!referral.enabled) {
      dialog.close();
      PROFILE.startTelegramWebLogin();
      return;
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(input.value).then(() => { copy.textContent = t("social.copied"); }, selectLink);
    } else selectLink();
  });
  buttons.append(close, copy);
  dialog.append(title, note, input, buttons);
  return dialog;
}
