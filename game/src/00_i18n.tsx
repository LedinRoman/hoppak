/* The locale list and offline messages are inserted by build.sh. */
type GameMessage = string | Record<string, string>;
type GameDictionary = Record<string, GameMessage>;
declare const GAME_I18N_BUILTIN: Record<string, GameDictionary>;
declare const GAME_I18N_LANGUAGES: Record<string, string>;
declare const HOP_I18N_DEV: boolean;

var gameLanguageKey = "hoppak.language";
var gameLanguageChoice = "en";
var gameTranslations: Record<string, GameDictionary> = Object.create(null);
var gamePluralRules: Record<string, Intl.PluralRules> = Object.create(null);
var gameMissingTranslations = new Set<string>();
var gameDisplayMessages: Record<string, Map<string, string>> = Object.create(null);
const gameMessageParameter = /\{([a-z][a-z0-9_]*)\}/gi;

function supportsGameLanguage(locale: unknown): locale is string {
  return typeof locale === "string" && Object.prototype.hasOwnProperty.call(GAME_I18N_LANGUAGES, locale);
}

function telegramGameLanguage() {
  var tg = (window as any).Telegram?.WebApp;
  var raw = tg?.initDataUnsafe?.user?.language_code;
  // The game can start before Telegram's async SDK finishes loading.
  if (!raw) {
    var fragment = window.location.hash.slice(1);
    var launch = new URLSearchParams(fragment.slice(fragment.indexOf("?") + 1));
    var data = launch.get("tgWebAppData") || new URLSearchParams(window.location.search).get("tgWebAppData");
    if (data) {
      try {
        raw = JSON.parse(new URLSearchParams(data).get("user") || "null")?.language_code;
      } catch (_e) {}
    }
  }
  return resolveGameLanguage(raw);
}

function resolveGameLanguage(raw: unknown) {
  if (typeof raw !== "string") return undefined;
  const locale = raw.trim().toLowerCase().replace(/_/g, "-");
  const exact = Object.keys(GAME_I18N_LANGUAGES).find(supported => supported.toLowerCase() === locale);
  const primary = locale.split("-")[0];
  const base = primary === "in" ? "id" : primary === "tl" ? "fil" : primary;
  return exact || (supportsGameLanguage(base) ? base : base === "pt" ? "pt-BR" : undefined);
}

try {
  var storedGameLanguage = resolveGameLanguage(localStorage.getItem(gameLanguageKey));
} catch (_e) {}

const preferredGameLanguage = storedGameLanguage || telegramGameLanguage();
if (preferredGameLanguage && GAME_I18N_BUILTIN[preferredGameLanguage]) gameLanguageChoice = preferredGameLanguage;
const pendingGameLanguages = new Map<string, Promise<boolean>>();

function fetchLocaleJson(url: string, timeout: number, options?: RequestInit) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  return fetch(url, { ...options, signal: controller.signal })
    .then(response => response.ok ? response.json() : null)
    .finally(() => window.clearTimeout(timer));
}

function loadBuiltinGameLanguage(locale: string) {
  if (GAME_I18N_BUILTIN[locale]) return Promise.resolve(true);
  const existing = pendingGameLanguages.get(locale);
  if (existing) return existing;

  const path = (window as any).hoppakArt?.["i18n/" + locale + ".json"];
  if (!path || !supportsGameLanguage(locale)) return Promise.resolve(false);
  const early = (window as any).hoppakLanguageAsset;
  const load = (early?.language === locale ? early.response : Promise.resolve(null))
    .then((catalog: GameDictionary | null) => catalog || fetchLocaleJson(path, 5000))
    .then((catalog: GameDictionary | null) => {
      if (!catalog || Array.isArray(catalog) || typeof catalog["menu.play_label"] !== "string") return false;
      GAME_I18N_BUILTIN[locale] = catalog;
      return true;
    }).catch(() => false).finally(() => pendingGameLanguages.delete(locale));
  pendingGameLanguages.set(locale, load);
  return load;
}

function gameLanguage() { return gameLanguageChoice; }
function gameLanguageLabel() { return GAME_I18N_LANGUAGES[gameLanguage()]; }
function gameDirection(locale = gameLanguage()): "ltr" | "rtl" {
  return locale === "ar" || locale === "fa" ? "rtl" : "ltr";
}

function setGameLanguage(locale: string, remember = true) {
  if (!supportsGameLanguage(locale)) return;
  gameLanguageChoice = locale;
  if (remember) try { localStorage.setItem(gameLanguageKey, locale); } catch (_e) {}
}

function menuLabel(value: unknown, locale = gameLanguage()) {
  const text = String(value ?? "");
  const literal = text.replace(gameMessageParameter, "");
  if (!/\p{Lu}/u.test(literal) || /\p{Ll}/u.test(literal)) return text;
  return text.replace(/\{[a-z][a-z0-9_]*\}|[^{}]+/gi, (part, start: number) => {
    if (part.startsWith("{")) return part;
    return part.replace(/[\p{Lu}\p{M}]+/gu, (word, offset: number) => {
      if (/^(FPS|XP|UFO|НЛО)$/u.test(word) || (locale === "en" && word === "I")) return word;
      const lower = word.toLocaleLowerCase(locale);
      if (lower === "telegram") return "Telegram";
      if (/(?:^|[.!?…]\s+)[\p{P}\p{S}\s]*$/u.test(text.slice(0, start + offset))) {
        return lower.replace(/^\p{L}/u, first => first.toLocaleUpperCase(locale));
      }
      return lower;
    });
  });
}

function t(key: string, params: Record<string, string | number> = {}) {
  var lang = gameLanguage();
  function resolve(locale: string) {
    var message = gameTranslations[locale]?.[key] ?? GAME_I18N_BUILTIN[locale]?.[key];
    if (typeof message === "string" || !message) return message;
    var rules = gamePluralRules[locale] || (gamePluralRules[locale] = new Intl.PluralRules(locale));
    return message[rules.select(Number(params.n))] ?? message.other;
  }
  var text = resolve(lang);
  if (text === undefined) {
    if (typeof HOP_I18N_DEV !== "undefined" && HOP_I18N_DEV && !gameMissingTranslations.has(lang + ":" + key)) {
      gameMissingTranslations.add(lang + ":" + key);
      console.warn("Missing game translation", lang, key);
    }
    lang = "en";
    text = resolve(lang) ?? key;
  }
  const messages = gameDisplayMessages[lang] ||= new Map<string, string>();
  let label = messages.get(text);
  if (label === undefined) {
    label = menuLabel(text, lang);
    messages.set(text, label);
  }
  return label.replace(gameMessageParameter, function (match, name) {
    return Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match;
  });
}

async function loadBrowserGameLanguage(origin: string) {
  try {
    const data = await fetchLocaleJson(origin + "/api/translations?locale=auto", 2000, {
      credentials: "omit",
      cache: "no-store"
    });
    if (data?.version === 1 && supportsGameLanguage(data.locale)) return data.locale;
  } catch (_e) { /* Keep English when the locale service is unavailable. */ }
}

function loadGameTranslations(origin: string, onLoaded: () => void) {
  var locale = gameLanguage();
  if (!origin) return;
  fetch(origin + "/api/translations?locale=" + encodeURIComponent(locale), {
    credentials: "omit",
    signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(5000) : undefined
  }).then(function (response) {
    if (!response.ok) throw new Error("Translation request failed");
    return response.json();
  }).then(function (catalog) {
    if (!catalog || catalog.version !== 1 || !validGameDictionary(catalog[locale], locale)) return;
    gameTranslations[locale] = catalog[locale];
    if (gameLanguage() === locale) onLoaded();
  }).catch(function () { /* Built-in translations are available offline. */ });
}

function validGameDictionary(value: unknown, language: string): value is GameDictionary {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  var builtin = GAME_I18N_BUILTIN[language];
  return !!builtin && Object.keys(builtin).every(function (key) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) return true;
    var fallback = builtin[key], message = (value as GameDictionary)[key];
    if (typeof fallback === "string") return typeof message === "string" && !!message.trim();
    if (!message || typeof message !== "object" || Array.isArray(message)) return false;
    return Object.keys(fallback).every(function (form) {
      return typeof message[form] === "string" && !!message[form].trim();
    });
  });
}
