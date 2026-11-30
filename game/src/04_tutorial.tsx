const TUTORIAL_STEPS = ["right", "left", "coin", "stomp", "ability"] as const;
type TutorialStep = typeof TUTORIAL_STEPS[number];

const TUTORIAL_COPY = {
  ru: {
    title: "Обучение", intro: "Цель — подняться как можно выше. Герой сам отпрыгивает, когда приземляется на платформу. Управляй только движением в стороны.",
    start: "Начать", skip: "Пропустить", cancel: "Выйти", retry: "Повторить шаг",
    fallen: "Попробуй ещё раз. Если упасть ниже экрана, забег заканчивается. Здесь можно повторять сколько угодно.",
    right: ["Прыжок вправо", "Зажми правую половину экрана или стрелку →. Отпусти над подсвеченной платформой и приземлись на неё."],
    left: ["Прыжок влево", "Зажми левую половину экрана или стрелку ←. Перелети на подсвеченную платформу. Герой отскочит сам."],
    coin: ["Собери монету", "Пролети через монету справа. Монеты из обычных забегов можно тратить на героев и бонусы в магазине."],
    stomp: ["Прыгни на моба", "Поднимись над слизнем справа и приземлись ему на голову. Удар сбоку опасен. Если не выходит, дождись вершины прыжка."],
    stomped: "Отлично! Прыжок сверху засчитан.",
    ability: ["Примени способность", "Рывок Капитана заряжается со временем."],
    swipe: "Когда кольцо светится, проведи вверх ↑ или нажми пробел.", doubleTap: "Когда кольцо светится, быстро тапни дважды или нажми пробел.",
    done: "Можно в забег", finish: "Высота вверху — результат забега. Достигни 2000 м в Городе, чтобы открыть путь к следующей карте. В Справочнике есть описание героев, мобов и платформ.",
    play: "Играть", menu: "Меню",
  },
  en: {
    title: "Tutorial", intro: "Climb as high as you can. Your hero bounces automatically when landing on a platform. You steer left and right.",
    start: "Start", skip: "Skip", cancel: "Exit", retry: "Retry lesson",
    fallen: "Try again. Falling below the screen ends a run. You can retry as often as you like here.",
    right: ["Bounce right", "Hold the right side of the screen or the right arrow key. Release above the highlighted platform and land on it."],
    left: ["Bounce left", "Hold the left side of the screen or the left arrow key. Jump to the highlighted platform. Your hero bounces on landing."],
    coin: ["Collect a coin", "Fly through the coin on the right. Spend coins from regular runs on heroes and boosts in the shop."],
    stomp: ["Stomp a monster", "Get above the slime on the right and land on its head. Hitting it from the side is dangerous. Try steering at the top of your jump."],
    stomped: "Nice! You stomped the slime.",
    ability: ["Use your ability", "The Captain's dash recharges over time."],
    swipe: "When the ring glows, swipe up ↑ or press Space.", doubleTap: "When the ring glows, double tap or press Space.",
    done: "Ready to jump", finish: "The height at the top is your run score. Reach 2,000 m in the City to work toward opening the next map. Check the Guide for heroes, monsters and platforms.",
    play: "Play", menu: "Menu",
  },
};

function tutorialCopy() { return TUTORIAL_COPY[gameLanguage() === "ru" ? "ru" : "en"]; }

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
