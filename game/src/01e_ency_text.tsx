/* Encyclopedia copy follows the same locale as the rest of the game. */
function encyBlurbText(kind: string, id: string) {
  if (kind !== "hero") return t("ency.blurb." + kind + "." + id);
  return t("hero.effect." + id, {
    runeRise: MAGE_RUNE_M,
    guard: KNIGHT_GUARD_SECONDS,
    ramRise: KNIGHT_RAM_M,
    duration: ROBOT_OVERLOAD_SECONDS,
    jumpBoost: Math.round((ROBOT_OVERLOAD_HEIGHT - 1) * 100),
    moveBoost: Math.round((ROBOT_OVERLOAD_MOVE - 1) * 100),
  });
}

function heroCooldownText(hero: { charge: string; need: number }) {
  return hero.charge === "time" ? t("hero.cooldown_seconds", { n: Math.round(hero.need * STEP) }) : "";
}
