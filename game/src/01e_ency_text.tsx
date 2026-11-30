/* Encyclopedia copy follows the same locale as the rest of the game. */
function encyBlurbText(kind: string, id: string) {
  if (kind === "hero" && id === "ninja") return t("hero.ninja.shurikens");
  if (kind === "hero" && id === "mage") return t("hero.mage.magic_arrow");
  return t("ency.blurb." + kind + "." + id);
}
