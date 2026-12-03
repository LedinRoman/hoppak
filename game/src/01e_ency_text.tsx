/* Encyclopedia copy follows the same locale as the rest of the game. */
function encyBlurbText(kind: string, id: string) {
  const hero = kind === "hero" ? CHARS.find(character => character.id === id) : null;
  const key = "ency.blurb." + kind + "." + (hero?.ab === "overload" ? "robot_overload" : id);
  if (!hero) return t(key);
  return t(key, {
    runeRise: MAGE_RUNE_M,
    guard: KNIGHT_GUARD_SECONDS,
    ramRise: KNIGHT_RAM_M,
    duration: ROBOT_OVERLOAD_SECONDS,
    jumpBoost: Math.round((ROBOT_OVERLOAD_HEIGHT - 1) * 100),
    moveBoost: Math.round((ROBOT_OVERLOAD_MOVE - 1) * 100),
    charge: Math.round(hero.charge === "time" ? hero.need * STEP : hero.need),
  });
}
