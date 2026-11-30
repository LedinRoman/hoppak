/* Encyclopedia copy follows the same locale as the rest of the game. */
function encyBlurbText(kind: string, id: string) {
  if (kind === "hero" && id === "ninja") return t("hero.ninja.shurikens");
  return t("ency.blurb." + kind + "." + id);
}
