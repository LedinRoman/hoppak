/* Encyclopedia copy keyed by hero, mob, and map IDs. Keep paragraphs short for the pixel font. */
var ENCY_BLURB: any = {
  ru: {
    hero: {
      pilot: "КАПИТАН ЛЕТАЕТ БЕЗ САМОЛЁТА. РАНЕЦ ДАЁТ КОРОТКИЙ РЫВОК ВВЕРХ.",
      pirate: "ПРОМЕНЯЛ МАЧТУ НА КРЮК. БЬЁТ МОБА ВЫШЕ И ОТСКАКИВАЕТ. БЕЗ ЦЕЛИ ЦЕПЛЯЕТСЯ ЗА ВЕРХНЮЮ ПЛАТФОРМУ.",
      ninja: "СТЕНА ДЛЯ НЕГО КАК СТУПЕНЬКА. ВКЛЮЧИ СПОСОБНОСТЬ, ПРИЦЕПИСЬ К КРАЮ И ТАПНИ ДЛЯ ОТСКОКА.",
      robot: "ПРОЧНЫЙ КОРПУС, ЕЩЁ ПРОЧНЕЕ ЩИТ. ЩИТ БЛОКИРУЕТ ОДИН УДАР.",
      mage: "У НЕГО СВОЙ ЛИФТ. ШЕСТЬ МОНЕТ ЗАРЯЖАЮТ ТЕЛЕПОРТ НА БЕЗОПАСНУЮ ПЛАТФОРМУ НА 40-50 М ВЫШЕ.",
      knight: "ЩИТ ВПЕРЁД! ТАРАН БЬЁТ ВНИЗ И ПОДБРАСЫВАЕТ ВВЕРХ ОТ МОБА ИЛИ ПЛАТФОРМЫ. НА СТАРТЕ ДВА ЗАРЯДА."
    },
    mob: {
      blob: "МЕДЛЕННО ПОЛЗЁТ ПО КРЫШЕ. ПРЫГАЙ СВЕРХУ, ЧТОБЫ ОТ НЕГО ОТСКОЧИТЬ.",
      trash: "ЗАНЯЛ МЕСТО НА КРЫШЕ. СБОКУ ОТТАЛКИВАЕТ, СВЕРХУ СРАБАТЫВАЕТ КАК СТУПЕНЬКА.",
      bat: "ВЫЛЕТАЕТ ИЗ ТЕМНОТЫ И ПЕРЕСЕКАЕТ ЭКРАН. ЗАХОДИ НА НЕЁ СВЕРХУ.",
      hole: "ТЯНЕТ ГЕРОЯ К ЦЕНТРУ. ДЕРЖИСЬ НА РАССТОЯНИИ И ОБХОДИ ВОРОНКУ ПО КРАЮ.",
      ufo: "ЛЕТАЕТ МЕЖДУ ПЛАТФОРМАМИ И СТРЕЛЯЕТ. ПРОСКАКИВАЙ МИМО, ПОКА ПУТЬ СВОБОДЕН.",
      frog: "СКАЧЕТ ПО СВОЕЙ ПЛАТФОРМЕ. ДОЖДИСЬ, КОГДА ЖАБА ПРИЗЕМЛИТСЯ, И ПРЫГАЙ СВЕРХУ.",
      parrot: "ЛЕТИТ ПОПЕРЁК ЭКРАНА И НЫРЯЕТ ВНИЗ. СЛЕДИ ЗА ЕГО ТРАЕКТОРИЕЙ.",
      snake: "СВИСАЕТ С ПЛАТФОРМЫ И ХВАТАЕТ СБОКУ. ПОПАДИ СВЕРХУ ПО ГОЛОВЕ, ЧТОБЫ ОТСКОЧИТЬ.",
      monkey: "КИДАЕТ ОРЕХИ ПО ДУГЕ. СБОКУ ОТТАЛКИВАЕТ. СВЕРХУ ОТ НЕЁ МОЖНО ОТСКОЧИТЬ.",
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
      whirl: "ТЕЧЕНИЕ ЗАКРУЧИВАЕТ К ЦЕНТРУ. ДЕРЖИСЬ ПОДАЛЬШЕ ОТ ВОРОНКИ.",
      alien: "ПАТРУЛИРУЕТ ПЛАТФОРМУ. ПРЫГАЙ СВЕРХУ ИЛИ ОБХОДИ.",
      comet: "МИГАЕТ ПЕРЕД РЫВКОМ ПОПЕРЁК ЭКРАНА. ХВОСТ БЕЗОПАСЕН."
    },
    map: {
      city: "НОЧНЫЕ КРЫШИ И СВЕТЯЩИЕСЯ ОКНА. ИЩИ ПРУЖИНЫ, ЧТОБЫ ПЕРЕПРЫГНУТЬ СРАЗУ НЕСКОЛЬКО ПЛАТФОРМ.",
      jungle: "ПРИГОТОВЬСЯ ПРЫГАТЬ С ВЕТКИ НА ВЕТКУ. УПРУГИЕ ПЛАТФОРМЫ ПОДБРАСЫВАЮТ ВЫШЕ ОБЫЧНОГО.",
      ice: "ПОСЛЕ ПРЫЖКА СО ЛЬДА ГЕРОЙ СИЛЬНЕЕ ДВИГАЕТСЯ ВБОК. ЛЕДЯНОЙ СЛЕД У НОГ ПОКАЗЫВАЕТ, ЧТО ЭФФЕКТ ЕЩЁ ДЕЙСТВУЕТ.",
      lava: "РАСКАЛЁННАЯ ПЛАТФОРМА ПОДБРАСЫВАЕТ ВВЕРХ И РУШИТСЯ. НА ОБРАТНОМ ПУТИ ИЩИ ДРУГУЮ ОПОРУ.",
      aqua: "ПУЗЫРЬ ПОДНИМАЕТ ГЕРОЯ. РУЛИ ВБОК. КОГДА ПУЗЫРЬ ЛОПНЕТ, ГЕРОЙ ПРЫГНЕТ.",
      space: "АНТИГРАВИТАЦИОННЫЕ ПЛАТФОРМЫ НА МИГ ОСЛАБЛЯЮТ ПРИТЯЖЕНИЕ ПОСЛЕ ПРЫЖКА."
    }
  },
  en: {
    hero: {
      pilot: "THE CAPTAIN FLIES WITHOUT A PLANE. THE JETPACK GIVES HIM A SHORT UPWARD BURST.",
      pirate: "TRADED HIS MAST FOR A HOOK. HIT A MOB ABOVE AND BOUNCE. WITH NO TARGET, GRAB THE HIGHEST PLATFORM.",
      ninja: "A WALL IS JUST ANOTHER STEP. ACTIVATE THE SKILL, CLING TO THE EDGE, THEN TAP TO JUMP OFF.",
      robot: "TOUGH SHELL, TOUGHER SHIELD. THE SHIELD BLOCKS ONE HIT.",
      mage: "HE BROUGHT HIS OWN LIFT. SIX COINS CHARGE A TELEPORT TO A SAFE PLATFORM 40-50 M ABOVE.",
      knight: "SHIELD FIRST! DIVE DOWN AND BOUNCE OFF A MOB OR PLATFORM. START WITH TWO CHARGES."
    },
    mob: {
      blob: "CRAWLS SLOWLY ALONG THE ROOF. LAND ON TOP TO BOUNCE.",
      trash: "CLAIMED A SPOT ON THE ROOF. IT BUMPS YOU SIDEWAYS. USE IT AS A STEP FROM ABOVE.",
      bat: "SWOOPS OUT OF THE DARK AND CROSSES THE SCREEN. APPROACH FROM ABOVE.",
      hole: "PULLS THE HERO TOWARD ITS CORE. KEEP YOUR DISTANCE AND GO AROUND.",
      ufo: "FLIES BETWEEN PLATFORMS AND FIRES. JUMP PAST WHEN THE WAY IS CLEAR.",
      frog: "HOPS ALONG ITS PLATFORM. WAIT FOR IT TO LAND, THEN STOMP FROM ABOVE.",
      parrot: "FLIES ACROSS THE SCREEN AND DIVES. WATCH WHICH WAY IT IS HEADING.",
      snake: "HANGS FROM A PLATFORM AND GRABS FROM THE SIDE. LAND ON ITS HEAD TO BOUNCE.",
      monkey: "LOBS NUTS IN AN ARC. BRUSH ITS SIDE AND YOU GET BUMPED. LAND ON TOP TO BOUNCE.",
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
      whirl: "THE CURRENT SPIRALS INWARD. STAY CLEAR OF THE CORE.",
      alien: "PATROLS A PLATFORM. STOMP IT OR GO AROUND.",
      comet: "FLASHES BEFORE DASHING ACROSS THE SCREEN. THE TAIL IS SAFE."
    },
    map: {
      city: "ROOFTOPS AND LIT WINDOWS AFTER DARK. LOOK FOR SPRINGS TO SKIP SEVERAL PLATFORMS AT ONCE.",
      jungle: "JUMP FROM BRANCH TO BRANCH. SPRINGY PLATFORMS SEND YOU HIGHER THAN A NORMAL JUMP.",
      ice: "JUMP OFF ICE FOR STRONGER SIDEWAYS MOVEMENT. AN ICY TRAIL AT YOUR FEET SHOWS THE BOOST IS ACTIVE.",
      lava: "A HOT PLATFORM BOUNCES YOU UP AND CRUMBLES. LOOK FOR A NEW PLACE TO LAND ON THE WAY BACK DOWN.",
      aqua: "RIDE A BUBBLE UP AND STEER SIDEWAYS. WHEN IT POPS, YOU JUMP.",
      space: "ANTI-GRAVITY PADS BRIEFLY REDUCE GRAVITY AFTER A JUMP."
    }
  }
};
function encyBlurbText(kind: string, id: string): string {
  var lang = (typeof gameLanguage === "function") ? gameLanguage() : "ru";
  var pack = ENCY_BLURB[lang] || ENCY_BLURB.ru;
  var group = pack && pack[kind];
  return (group && group[id]) || "";
}
