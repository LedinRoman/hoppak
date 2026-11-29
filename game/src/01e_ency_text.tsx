/* Encyclopedia card descriptions.
   This is the table to edit: placeholder copy for now.
   Roman will replace each line with lore and a short joke.
   Heroes are keyed by CHARS id, mobs by kind, maps by MAPS id.
   HUD font S wraps these lines; it never shrinks the type. Keep them short. */
var ENCY_BLURB: any = {
  ru: {
    hero: {
      pilot: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      pirate: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      ninja: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      robot: "ВКЛЮЧАЕТ ЩИТ, КАК БОНУС.",
      mage: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      knight: "ПИКЕ ЩИТОМ ВНИЗ. ДО ДВУХ ЗАРЯДОВ. С ПЛАТФОРМЫ — СУПЕРПРЫЖОК."
    },
    mob: {
      blob: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      trash: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      bat: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      hole: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      ufo: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      frog: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      parrot: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      snake: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      monkey: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      penguin: "ХОДИТ ПО ПЛАТФОРМЕ. УВЕРНИСЬ СБОКУ ИЛИ ПРЫГНИ СВЕРХУ.",
      owl: "ЛЕТАЕТ ПОПЕРЁК ЭКРАНА. ПРЫЖОК СВЕРХУ ПОЗВОЛЯЕТ ОТСКОЧИТЬ.",
      frost: "СТРЕЛЯЕТ ЛЬДОМ ВНИЗ. ПОПАДАНИЕ НЕНАДОЛГО ЗАМОРАЖИВАЕТ ГЕРОЯ.",
      wind: "ПОЛОСА ВЕТРА СНОСИТ ГЕРОЯ ВБОК. УРОНА НЕТ.",
      armadillo: "СВОРАЧИВАЕТСЯ И КАТИТСЯ ПО ПЛАТФОРМЕ. ПРЫГАЙ НА НЕГО СВЕРХУ.",
      salamander: "РАЗОГРЕВАЕТ ГОРЛО И ПЛЮЁТСЯ ЛАВОЙ ПО ДУГЕ.",
      ashray: "СКЛАДЫВАЕТ КРЫЛЬЯ ПЕРЕД РЫВКОМ. ОПАСНО ТОЛЬКО ТЕЛО.",
      cinderspirit: "ДВЕ ВСПЫШКИ ПРЕДУПРЕЖДАЮТ О ВОЛНЕ ЖАРА. ОТСКАКИВАЙ ПОСЛЕ ВОЛНЫ.",
      crab: "ХОДИТ БОКОМ ПО ПЛАТФОРМЕ И ЩЁЛКАЕТ КЛЕШНЁЙ.",
      ray: "ПЛЫВЁТ ПОПЕРЁК ЭКРАНА. ПРЫГАЙ НА НЕГО СВЕРХУ.",
      bob: "ПОКАЧИВАЕТСЯ В ВОДЕ. ОПАСЕН КУПОЛ, ЩУПАЛЬЦА БЕЗОПАСНЫ.",
      puffer: "РАЗДУВАЕТ ЩЁКИ, ЗАТЕМ ВЫПУСКАЕТ ИГЛЫ. ПРЫГАЙ НА НЕЁ, КОГДА ОНА СДУЕТСЯ.",
      whirl: "ТЕЧЕНИЕ ЗАКРУЧИВАЕТ К ЦЕНТРУ. ДЕРЖИСЬ ПОДАЛЬШЕ ОТ ВОРОНКИ."
    },
    map: {
      city: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      jungle: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      lava: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА.",
      aqua: "ПУЗЫРИ ПОДБРАСЫВАЮТ, ЛОПАЮТСЯ И ВЫРАСТАЮТ ЗАНОВО.",
      space: "ПОКА ЗАГЛУШКА. ЗДЕСЬ БУДЕТ ИСТОРИЯ И ШУТКА."
    }
  },
  en: {
    hero: {
      pilot: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      pirate: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      ninja: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      robot: "TURNS ON THE SHIELD, SAME AS THE BONUS.",
      mage: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      knight: "DIVE WITH THE SHIELD. UP TO TWO CHARGES. SUPER JUMP FROM A PLATFORM."
    },
    mob: {
      blob: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      trash: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      bat: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      hole: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      ufo: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      frog: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      parrot: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      snake: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      monkey: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      penguin: "PATROLS A PLATFORM. DODGE OR STOMP FROM ABOVE.",
      owl: "FLIES ACROSS THE SCREEN. STOMP IT TO BOUNCE.",
      frost: "SHOOTS ICE DOWNWARD. A HIT BRIEFLY FREEZES THE HERO.",
      wind: "A BAND OF WIND PUSHES THE HERO SIDEWAYS WITHOUT DAMAGE.",
      armadillo: "CURLS UP AND ROLLS ALONG THE PLATFORM. STOMP IT FROM ABOVE.",
      salamander: "HEATS UP ITS THROAT AND LOBS A GLOB OF LAVA.",
      ashray: "TUCKS ITS WINGS BEFORE DASHING. ONLY THE BODY CAN HIT YOU.",
      cinderspirit: "TWO FLASHES WARN OF A HEAT WAVE. STOMP THE SPIRIT AFTER THE WAVE.",
      crab: "SCUTTLES ALONG A PLATFORM AND SNAPS ITS CLAW.",
      ray: "GLIDES ACROSS THE SCREEN. STOMP IT FROM ABOVE.",
      bob: "SWAYS IN THE WATER. ONLY THE BELL CAN HIT YOU.",
      puffer: "PUFFS ITS CHEEKS BEFORE RAISING ITS SPINES. STOMP IT AFTER IT DEFLATES.",
      whirl: "THE CURRENT SPIRALS INWARD. STAY CLEAR OF THE CORE."
    },
    map: {
      city: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      jungle: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      lava: "PLACEHOLDER. LORE AND A JOKE GO HERE.",
      aqua: "BUBBLES BOOST YOUR JUMP, POP, AND THEN GROW BACK.",
      space: "PLACEHOLDER. LORE AND A JOKE GO HERE."
    }
  }
};
function encyBlurbText(kind: string, id: string): string {
  var lang = (typeof gameLanguage === "function") ? gameLanguage() : "ru";
  var pack = ENCY_BLURB[lang] || ENCY_BLURB.ru;
  var group = pack && pack[kind];
  return (group && group[id]) || "";
}
