/** Glyphs the client 5×7 font can draw. Same set as FONT in game/src/01_core.tsx. */
const FONT_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZАБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ.-:,+?!/()%●→←✓▶↑·▼';
const FONT = new Set(FONT_CHARS.split(''));

/** Preserves the original spelling while checking that the legacy canvas can draw it. */
export function fontName(raw: string | null | undefined, max = 16): string | null {
  if (!raw) return null;
  const name = String(raw);
  for (const ch of name.toUpperCase()) if (!FONT.has(ch)) return null;
  const t = name.trim().slice(0, max);
  return t || null;
}

/** Telegram first name, else @username, else a stable hopp-xxxx from the player id. */
export function displayName(first: string | null, username: string | null, playerId: string): string {
  return fontName(first) || fontName(username) || ('hopp-' + String(playerId || '').replace(/-/g, '').slice(0, 4));
}
