type TutorialStep = "right" | "left" | "coin" | "stomp" | "ability";
/* Three short lessons. Coins and the ability are discovered in the first real run. */
const TUTORIAL_STEPS: readonly TutorialStep[] = ["right", "left", "stomp"];

function setUpTutorialLesson(w: any, step: TutorialStep | undefined) {
  const mid = Math.round(LW / 2);
  w.nextY = -Infinity;
  w.platforms = [mkPlat(mid - 32, 0, 64, "normal", 0)];
  w.monsters = []; w.coins = []; w.items = [];
  if (step === "right" || step === "left") {
    const target = mkPlat(mid + (step === "right" ? 25 : -69), -48, 44, "normal", 1);
    w.platforms.push(target);
    return { target, x: target.x + target.w / 2, y: target.y - 5 };
  }
  if (step === "coin") {
    const target = { x: mid + 32, y: -56, taken: false };
    addPickup(w, "coin", target);
    w.platforms.push(mkPlat(mid + 18, -27, 52, "normal", 1));
    return { target, x: target.x + 3, y: target.y };
  }
  if (step === "stomp") {
    const x = mid + 32;
    const home = mkPlat(mid + 20, -32, 50, "normal", 1);
    const target = mkMob("blob", x, home.y - MOBS.blob.h, 0, { home });
    w.monsters.push(target);
    w.platforms.push(home);
    return { target, x: x + target.w / 2, y: target.y };
  }
  if (step === "ability") w.platforms.push(mkPlat(mid - 23, -105, 46, "normal", 1));
  return null;
}
