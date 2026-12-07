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
  close.textContent = STAGING_UI_FONT ? menuLabel(t("common.close")) : t("common.close");
  if (STAGING_UI_FONT) close.className = "menu-button menu-button--wide";
  else close.style.cssText = "padding:9px 12px; border:1px solid #f6ecd0; background:#1a1430; color:inherit; font:inherit;";
  close.addEventListener("click", () => dialog.close());
  const send = document.createElement("button");
  send.type = "submit";
  send.textContent = STAGING_UI_FONT ? menuLabel(t("feedback.send")) : t("feedback.send");
  if (STAGING_UI_FONT) send.className = "menu-button menu-button--wide menu-button--play";
  else send.style.cssText = "padding:9px 12px; border:1px solid #f6ecd0; background:#62e6be; color:#171525; font:inherit;";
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
  if (STAGING_UI_FONT) {
    dialog.removeAttribute("style");
    dialog.id = "friends-referral-dialog";
  dialog.className = "friends-dialog friends-action-dialog menu-dialog";
  }
  const title = document.createElement("h2");
  title.textContent = label;
  const note = document.createElement("p");
  note.textContent = t("social.referral_reward", { n: referral.coins });
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.className = "friends-copy-feedback";
  const buttons = document.createElement("div");
  buttons.className = "friends-referral-actions";
  if (!STAGING_UI_FONT) buttons.style.cssText = "display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;";
  const close = document.createElement("button");
  close.type = "button";
  close.autofocus = true;
  close.className = "friends-referral-close";
  const locale = gameLanguage();
  const closeLabel = t("common.close").toLocaleLowerCase(locale);
  close.textContent = closeLabel.charAt(0).toLocaleUpperCase(locale) + closeLabel.slice(1);
  close.addEventListener("click", () => dialog.close());
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "menu-button menu-button--wide menu-button--play";
  const action = document.createElement("span");
  action.textContent = t(referral.enabled ? "social.copy_referral" : "profile.login_telegram");
  copy.append(action);
  copy.addEventListener("click", async () => {
    if (!referral.enabled) {
      dialog.close();
      PROFILE.startTelegramWebLogin();
      return;
    }
    try {
      await navigator.clipboard.writeText(referral.url);
      status.textContent = t("social.referral_copied");
    } catch (_error) {
      if (!dialog.open) return;
      const input = document.createElement("input");
      input.readOnly = true;
      input.tabIndex = -1;
      input.value = referral.url;
      input.className = "referral-copy-buffer";
      if (!STAGING_UI_FONT) input.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
      dialog.append(input);
      try {
        input.select();
        input.setSelectionRange(0, input.value.length);
        status.textContent = document.execCommand("copy") ? t("social.referral_copied") : t("common.retry");
      } catch (_copyError) {
        status.textContent = t("common.retry");
      } finally {
        input.remove();
        copy.focus({ preventScroll: true });
      }
    }
  });
  buttons.append(copy, close);
  dialog.append(title, note, status, buttons);
  return dialog;
}
