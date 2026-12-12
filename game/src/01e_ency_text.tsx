/* Encyclopedia copy follows the same locale as the rest of the game. */
function encyBlurbText(kind: string, id: string) {
  if (kind !== "hero") return t("ency.blurb." + kind + "." + id);
  const baseAbility = id === "ninja" || id === "robot" || id === "mage";
  return t((baseAbility ? "hero.base_effect." : "hero.effect.") + id, {
    runeRise: MAGE_RUNE_M,
    guard: KNIGHT_GUARD_SECONDS,
    ramRise: KNIGHT_RAM_M,
    duration: ROBOT_OVERLOAD_SECONDS,
    jumpBoost: Math.round((ROBOT_OVERLOAD_HEIGHT - 1) * 100),
    moveBoost: Math.round((ROBOT_OVERLOAD_MOVE - 1) * 100),
  });
}

function heroCooldownText(hero: { id: string; charge: string; need: number }, stars = 0) {
  if (hero.charge !== "time") return "";
  const seconds = hero.need * STEP - (heroPerks(hero.id, stars).cooldownReduction || 0);
  return t("hero.cooldown_seconds", { n: new Intl.NumberFormat(gameLanguage()).format(seconds) });
}
