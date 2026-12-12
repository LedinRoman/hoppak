#!/bin/bash
# Builds hoppak.page.tsx (Page source), hoppak.js (local), page-build/hop.canvas.tsx
# (minified Page upload) and, with `site`, the deploy folder game/site/.
#
#   ./build.sh
#       Local hoppak.js (no baked server) + page-build. On file:// or localhost
#       without a server, ОНЛАЙН shows «НЕТ СВЯЗИ» and never opens a WebSocket.
#
#   HOP_SERVER=https://76-13-250-251.sslip.io ./build.sh site
#       Also writes game/site/ (index.html + hoppak.js) with that origin baked in:
#       wss://<host>/ws and https://<host>/api/health.
#       Default HOP_SERVER for the site target is https://76-13-250-251.sslip.io
#       The release target publishes the same interface as staging with production links.
set -e
cd "$(dirname "$0")"
# Build-time version for Settings and versions.json. The default SHA is the current commit.
# Override with HOP_BUILD_LABEL / HOP_BUILD_SHA if needed.
DEFAULT_BUILD_LABEL="v0.96"
MODERN_SITE=0
if [ "${1:-}" = "staging" ] || [ "${1:-}" = "release" ]; then
  MODERN_SITE=1
  DEFAULT_BUILD_LABEL="v$(< staging/VERSION)"
fi
BUILD_LABEL="${HOP_BUILD_LABEL:-${HOP_VER_LABEL:-$DEFAULT_BUILD_LABEL}}"
BUILD_SHA="${HOP_BUILD_SHA:-$(git -C .. rev-parse --short HEAD 2>/dev/null || true)}"
export BUILD_LABEL BUILD_SHA
BUILD_DEFS=""
if [ -n "${BUILD_LABEL}" ]; then BUILD_DEFS="${BUILD_DEFS} --define:HOP_BUILD_LABEL=\"${BUILD_LABEL}\""; fi
if [ -n "${BUILD_SHA}" ]; then BUILD_DEFS="${BUILD_DEFS} --define:HOP_BUILD_SHA=\"${BUILD_SHA}\""; fi
echo "build version ${BUILD_LABEL} · ${BUILD_SHA:-?}"
ESB="${ESB:-/tmp/esb/node_modules/.bin/esbuild}"
HOP_MODERN_SITE="$MODERN_SITE" python3 - << 'I18N'
import base64, json, os
from pathlib import Path

def png_uri(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")

core = Path("src/01_core.tsx").read_text(encoding="utf-8")
header, core = core.split("\n", 1)
languages = json.loads(Path("i18n/locales.json").read_text(encoding="utf-8"))
staging_art = os.environ["HOP_MODERN_SITE"] == "1"
catalog = {lang: json.loads(Path(f"i18n/{lang}.json").read_text(encoding="utf-8"))
           for lang in languages if not staging_art or lang in ("en", "ru")}
localization = Path("src/00_i18n.tsx").read_text(encoding="utf-8")
parts = [header, "var GAME_I18N_LANGUAGES = " + json.dumps(languages, ensure_ascii=False) + ";",
         "var GAME_I18N_BUILTIN = " + json.dumps(catalog, ensure_ascii=False) + ";",
         "\n".join(line for line in localization.splitlines() if not line.startswith("declare const GAME_I18N_")), core]
art_dir = Path("art64")
hero_ids = ("pilot", "pirate", "ninja", "robot", "mage", "knight")
hero_dir = art_dir / ("heroes-staging" if staging_art else "heroes")
heroes = {name: (hero_dir / f"{name}.png").as_posix() if staging_art else png_uri(hero_dir / f"{name}.png")
          for name in hero_ids}
art = Path("src/01b_art64.tsx").read_text(encoding="utf-8")
hero_slot = '"hero":{}'
coin_slot = '"coin":{}'
if hero_slot not in art or coin_slot not in art:
    raise ValueError("Missing hero or coin atlas slot in src/01b_art64.tsx")
coin = {"src": png_uri(Path("menu/art/hero-selection/coin.png"))}
parts.append(art.replace(hero_slot, '"hero":' + json.dumps(heroes, separators=(",", ":")), 1)
                .replace(coin_slot, '"coin":' + json.dumps(coin, separators=(",", ":")), 1))
run_coin = {"n": 8, "cw": 28, "ch": 28, "src": png_uri(art_dir / "coin-run.png")}
parts.append("ART64.runCoin = " + json.dumps(run_coin, separators=(",", ":")) + ";")
run_treasure = {
    "n": 4, "fw": 42, "fh": 42, "timing": [40, 6, 6, 6], "ax": 21, "ay": 21,
    "src": png_uri(art_dir / "treasure-run.png"),
}
parts.append("BONUS64.bigcoin = " + json.dumps(run_treasure, separators=(",", ":")) + ";")
platform_dir = art_dir / "platforms-staging"
parts.append("ART64.plat.normal_lava.src = " + json.dumps(png_uri(platform_dir / "normal_lava.png")) + ";")
parts.append("ART64.plat.normal_lava.outlined = true;")
if staging_art:
    platform_names = (
        "bounce", "break", "bubble", "grav", "ice", "lava", "move",
        "normal_aqua", "normal_city", "normal_ice", "normal_jungle", "normal_space",
        "spring", "spring_compressed", "spring_extended",
    )
    for name in platform_names:
        parts.append(f"ART64.plat.{name}.src = " + json.dumps(png_uri(platform_dir / f"{name}.png")) + ";")
    for name, base in (("bubble_pop", "bubble"), ("grav_active", "grav")):
        src = json.dumps(png_uri(platform_dir / f"{name}.png"))
        parts.append(f"ART64.plat.{name} = {{ ...ART64.plat.{base}, src: {src} }};")
    parts.append("ART64.stagedPlatforms = true;")
parts.append("FX64.iceTrail = { src: " + json.dumps(png_uri(art_dir / "ice-trail.png")) + " };")
parts.append("FX64.iceBolt = { src: " + json.dumps(png_uri(art_dir / "glacier-ice-bolt.png")) + " };")
parts.append("FX64.windMist = { src: " + json.dumps(png_uri(art_dir / "glacier-wind-mist.png")) + " };")
parts.append("FX64.secondLife = { src: " + json.dumps(png_uri(art_dir / "second-life.png")) + " };")
parts.append("FX64.startBoost = { src: " + json.dumps(png_uri(art_dir / "start-boost.png")) + " };")
parts.append("FX64.coolant = { src: " + json.dumps(png_uri(art_dir / "coolant.png")) + " };")
parts.extend(Path(f"src/{name}.tsx").read_text(encoding="utf-8")
             for name in ("01c_draw64", "01d_hudfont", "01e_ency_text", "01f_slime_shapes", "01g_bat_hitboxes", "02_world", "03_draw"))
def volcano_sprite(filename):
    path = art_dir / "volcano" / filename
    return path.as_posix() if staging_art else png_uri(path)

volcano_frames = {
    "armadillo": dict(fw=192, fh=160, n=15, cols=5, ox=-5, oy=-9, scale=0.125, lavaLight=True),
    "salamander": dict(fw=324, fh=216, n=6, cols=3, ox=-14.775, oy=-19.7, scale=0.1375, lavaLight=True),
    "ashray": dict(fw=256, fh=176, n=84, cols=8, ox=-18.815628692, oy=-13.8965232068, scale=0.191873417722, smooth=True),
    "cinderspirit": dict(fw=224, fh=224, n=17, cols=5, ox=-7.86, oy=-7.055625, scale=0.12375, smooth=True),
}
volcano = {kind: dict(src=volcano_sprite(f"{kind}.png"), **frame) for kind, frame in volcano_frames.items()}
parts.append("Object.assign(MOB_SPRITES, " + json.dumps(volcano, separators=(",", ":")) + ");")
for effect, filename in (("salamanderFire", "salamander-fire.png"), ("cinderspiritWave", "cinderspirit-wave.png")):
    parts.append(f"FX64.{effect} = " + json.dumps(dict(src=volcano_sprite(filename))) + ";")
parts.append("const ASHRAY_BANK = " + (art_dir / "volcano" / "ashray-bank.json").read_text() + ";")
ocean_frames = {
    "crab": (48, 30, -5, -7),
    "ray": (54, 36, -5.5, -5),
    "bob": (38, 42, -3.5, -2),
    "puffer": (40, 38, -4, -3.5),
}
ocean = {
    kind: dict(src=png_uri(art_dir / "ocean" / f"{kind}.png"), fw=fw, fh=fh, n=4, ox=ox, oy=oy, scale=0.5)
    for kind, (fw, fh, ox, oy) in ocean_frames.items()
}
ocean["whirl"] = dict(src=png_uri(art_dir / "ocean" / "whirl.png"), fw=40, fh=40, n=4, ox=-4.5, oy=-4.5, scale=0.575)
parts.append("Object.assign(MOB_SPRITES, " + json.dumps(ocean, separators=(",", ":")) + ");")
ocean_animation = json.loads((art_dir / "ocean" / "animation.json").read_text())
def ocean_sprite(filename):
    path = art_dir / "ocean" / filename
    if staging_art:
        return path.as_posix()
    return "data:image/webp;base64," + base64.b64encode(path.read_bytes()).decode("ascii")

for kind, spec in ocean_animation["sprites"].items():
    filename = spec.pop("file")
    parts.append(f"MOB_SPRITES.{kind} = " + json.dumps(dict(src=ocean_sprite(filename), **spec)) + ";")
for effect, filename in ocean_animation["effects"].items():
    parts.append(f"FX64.{effect} = " + json.dumps(dict(src=ocean_sprite(filename))) + ";")
for name, key in (("OCEAN_WHIRL_ART", "whirl"), ("OCEAN_LIFT_ART", "lift"), ("OCEAN_RAY_STROKE_MAP", "rayStrokeMap")):
    parts.append(f"const {name} = " + json.dumps(ocean_animation[key], separators=(",", ":")) + ";")
parts.append(Path("src/03_ocean_draw.tsx").read_text(encoding="utf-8"))
space_frames = {"alien": (38, 46, -3.5, -9), "comet": (68, 40, -11, -6)}
space = {
    kind: dict(src=png_uri(art_dir / "space" / f"{kind}.png"), fw=fw, fh=fh, n=4, ox=ox, oy=oy, scale=0.5)
    for kind, (fw, fh, ox, oy) in space_frames.items()
}
parts.append("Object.assign(MOB_SPRITES, " + json.dumps(space, separators=(",", ":")) + ");")
slime_sheet = art_dir / "mobs-staging" / "slime.png"
slime_src = slime_sheet.as_posix() if staging_art else png_uri(slime_sheet)
parts.append("MOB_SPRITES.blob = { ...SLIME_SPRITE, src: " + json.dumps(slime_src) + " };")
city_bat_sheet = art_dir / "mobs-staging" / "city-bat.png"
city_bat_src = city_bat_sheet.as_posix() if staging_art else png_uri(city_bat_sheet)
parts.append("MOB_SPRITES.cityBat = { ...CITY_BAT_SPRITE, src: " + json.dumps(city_bat_src) + " };")
snake_sheet = art_dir / "mobs-staging" / "jungle-snake.png"
snake_src = snake_sheet.as_posix() if staging_art else png_uri(snake_sheet)
parts.append("MOB_SPRITES.snake = { ...JUNGLE_SNAKE_SPRITE, src: " + json.dumps(snake_src) + " };")
monkey_sheet = art_dir / "mobs-staging" / "jungle-monkey.png"
monkey_src = monkey_sheet.as_posix() if staging_art else png_uri(monkey_sheet)
parts.append("MOB_SPRITES.monkey = { ...JUNGLE_MONKEY_SPRITE, src: " + json.dumps(monkey_src) + " };")
parrot_sheet = art_dir / "mobs-staging" / "jungle-parrot.png"
parrot_src = parrot_sheet.as_posix() if staging_art else png_uri(parrot_sheet)
parts.append("MOB_SPRITES.parrot = { ...JUNGLE_PARROT_SPRITE, src: " + json.dumps(parrot_src) + " };")
penguin_sheet = art_dir / "mobs-staging" / "glacier-penguin.png"
penguin_src = penguin_sheet.as_posix() if staging_art else png_uri(penguin_sheet)
parts.append("MOB_SPRITES.penguin = { ...GLACIER_PENGUIN_SPRITE, src: " + json.dumps(penguin_src) + " };")
owl_sheet = art_dir / "mobs-staging" / "glacier-owl.png"
owl_src = owl_sheet.as_posix() if staging_art else png_uri(owl_sheet)
parts.append("MOB_SPRITES.owl = { ...GLACIER_OWL_SPRITE, src: " + json.dumps(owl_src) + " };")
frost_sheet = art_dir / "mobs-staging" / "glacier-frost-spirit.png"
frost_src = frost_sheet.as_posix() if staging_art else png_uri(frost_sheet)
parts.append("MOB_SPRITES.frost = { ...GLACIER_FROST_SPRITE, src: " + json.dumps(frost_src) + " };")
wind_sheet = art_dir / "mobs-staging" / "glacier-blizzard.png"
wind_src = wind_sheet.as_posix() if staging_art else png_uri(wind_sheet)
parts.append("MOB_SPRITES.wind = { ...GLACIER_WIND_SPRITE, src: " + json.dumps(wind_src) + " };")
city_sprites = {
    "trash": ("trash", dict(fw=256, fh=256, n=2, cols=1, ox=-4, oy=-12, scale=0.125, smooth=True)),
}
for kind, (name, sprite) in city_sprites.items():
    sheet = art_dir / "mobs-staging" / f"{name}.png"
    sprite["src"] = sheet.as_posix() if staging_art else png_uri(sheet)
    parts.append(f"MOB_SPRITES.{kind} = " + json.dumps(sprite, separators=(",", ":")) + ";")
if staging_art:
    frog = dict(src=(art_dir / "mobs-staging" / "jungle-frog.png").as_posix(),
                fw=128, fh=128, n=4, ox=-10, oy=-23, scale=0.25)
    parts.append("MOB_SPRITES.jungleFrog = " + json.dumps(frog, separators=(",", ":")) + ";")
    # Each 10 × 10 atlas is a four-second loop sampled at 25 FPS, one frame per two game ticks.
    hazard_scale = 0.575
    hazards = {
        kind: dict(src=(art_dir / "hazards-staging" / f"{kind}.png").as_posix(), fw=96, fh=96,
                   n=100, cols=10, frameTicks=2, ox=(hitbox - 96 * hazard_scale) / 2,
                   oy=(hitbox - 96 * hazard_scale) / 2, scale=hazard_scale)
        for kind, hitbox in (("hole", 17), ("whirl", 14))
    }
    parts.append("Object.assign(MOB_SPRITES, " + json.dumps(hazards, separators=(",", ":")) + ");")
parts.extend(Path(f"src/{name}.tsx").read_text(encoding="utf-8") for name in ("net", "profile", "04_tutorial", "04_feedback", "04_accessibility", "04_duel_replay", "04_shell"))
Path("hoppak.page.tsx").write_text("\n".join(parts), encoding="utf-8")
I18N
python3 - << 'PY'
src = open("hoppak.page.tsx", encoding="utf-8").read()
game = src.split("/* @@APP */")[0]
game = game.split("\n", 1)[1]  # drop grok/canvas import
open("/tmp/hoppak.game.ts", "w", encoding="utf-8").write(game + "\n;(function(){var c=document.getElementById('c');if(c){window.__hoppak=startHoppak(c);}})();\n")
PY
$ESB /tmp/hoppak.game.ts --loader:.ts=ts --format=iife --target=es2017 ${HOP_I18N_DEV:+--define:HOP_I18N_DEV=true} ${BUILD_DEFS} --outfile=hoppak.js --log-level=warning
sed -i "1i /* Хоппак ${BUILD_LABEL} — generated from hoppak.page.tsx by build.sh, do not edit */" hoppak.js
mkdir -p page-build
$ESB hoppak.page.tsx --minify --line-limit=900 --charset=utf8 --format=esm --jsx=preserve --loader:.tsx=tsx --target=es2017 --define:HOP_PAGE=true ${BUILD_DEFS} --outfile=/tmp/hop.min.tsx --log-level=warning
python3 - << 'PY'
import re
t = open("/tmp/hop.min.tsx", encoding="utf-8").read().strip()
m = re.search(r"export\{([A-Za-z_$][\w$]*) as default\};?\s*$", t)
t = t[:m.start()] + "export default " + m.group(1) + ";"
# esbuild --line-limit wraps strings with backslash+newline. The Canvas TSX
# compiler may not honour that, which would corrupt data-URI sprite sheets.
# Rewrite as concatenation: "aaa" + \n "bbb"
lines = t.split("\n")
out = []
i = 0
while i < len(lines):
    line = lines[i]
    if line.endswith("\\") and not line.endswith("\\\\"):
        out.append(line[:-1] + '"+')
        i += 1
        if i < len(lines):
            lines[i] = '"' + lines[i]
        continue
    out.append(line)
    i += 1
t = "\n".join(out)
open("page-build/hop.canvas.tsx", "w", encoding="utf-8").write("// @ts-nocheck\n" + t + "\n")
print("page bytes", len(t.encode()))
PY
node --check hoppak.js && echo "js ok $(wc -c < hoppak.js) bytes"
python3 -c 'import json,os; from pathlib import Path; Path("versions.json").write_text(json.dumps({"version": os.environ["BUILD_LABEL"], "sha": os.environ.get("BUILD_SHA",""), "label": os.environ["BUILD_LABEL"]}, indent=2)+"\n"); print("versions.json", os.environ["BUILD_LABEL"], os.environ.get("BUILD_SHA",""))'

if [ "${1:-}" = "site" ] || [ "$MODERN_SITE" = 1 ]; then
  SITE_ORIGIN="${HOP_SERVER:-https://76-13-250-251.sslip.io}"
  mkdir -p site
  if [ -f versions.json ]; then cp versions.json site/versions.json; fi
  DEFS="--define:HOP_SERVER=\"${SITE_ORIGIN}\""
  HTML_SRC="index.html"
  SITE_FLAGS=""
  if [ -n "${HOP_API:-}" ]; then DEFS="${DEFS} --define:HOP_API=\"${HOP_API}\""; fi
  # HOP_STAGING selects the modern interface.
  if [ "$MODERN_SITE" = 1 ]; then
    DEFS="${DEFS} --define:HOP_STAGING=true"
    HTML_SRC="index.staging.html"
    SITE_FLAGS="--minify --charset=utf8"
  fi
  $ESB /tmp/hoppak.game.ts --loader:.ts=ts --format=iife --target=es2017 \
    ${DEFS} ${BUILD_DEFS} ${SITE_FLAGS} \
    --outfile=site/hoppak.js --log-level=warning
  sed -i "1i /* Хоппак ${BUILD_LABEL} site — HOP_SERVER baked in, do not edit */" site/hoppak.js
  HTML_SRC="$HTML_SRC" python3 - << 'PYHTML'
import os, re
from pathlib import Path
source = Path(os.environ['HTML_SRC'])
label = 'Хоппак ' + os.environ['BUILD_LABEL']
html, count = re.subn(r'<title>[^<]*</title>', lambda _: '<title>' + label + '</title>', source.read_text(encoding='utf-8'), count=1)
if count != 1:
    raise SystemExit('Missing title in ' + str(source))
Path('site/index.html').write_text(html, encoding='utf-8')
print('site html', source, label)
print('site js', Path('site/hoppak.js').stat().st_size, 'bytes')
PYHTML
  echo "site origin ${SITE_ORIGIN}"
  cp tg-boot.js site/tg-boot.js
  if [ "$MODERN_SITE" = 1 ]; then
    mkdir -p site/menu
    for style in menu campaign heroes panels chests; do cp "menu/$style.css" site/menu/; done
    cp -R menu/art site/menu/
    "$ESB" menu/menu.js --bundle --format=iife --target=es2017 --outfile=site/menu/menu.js --log-level=warning
    cp -R staging/backgrounds site/
    mkdir -p site/i18n site/art64
    cp i18n/*.json site/i18n/
    cp -R art64/heroes-staging art64/hazards-staging art64/mobs-staging site/art64/
    mkdir -p site/art64/volcano
    cp art64/volcano/*.png site/art64/volcano/
    mkdir -p site/art64/ocean
    cp art64/ocean/*.webp site/art64/ocean/
    mkdir -p site/art64/abilities-staging
    cp art64/abilities-staging/*.png site/art64/abilities-staging/
    cp art64/platforms-staging/normal_city.png site/menu/art/platform.png
  fi
  # Cache-bust like the live page: first 8 hex chars of SHA-1 of the file bytes.
  python3 - << 'PY'
import hashlib, json, re
from pathlib import Path
site = Path("site")
html_path = site / "index.html"
html = html_path.read_text(encoding="utf-8")
asset_marker = "/* stage asset URLs */ {}"
if asset_marker in html:
    assets = {}
    for folder in ("menu/art/menu-backgrounds", "menu/art/map-previews/panoramas",
                   "menu/art/shop", "menu/art/chests", "menu/art/profile", "menu/art/hero-selection", "menu/art/leagues", "backgrounds", "art64/heroes-staging",
                   "art64/hazards-staging", "art64/mobs-staging", "art64/abilities-staging", "art64/volcano", "i18n"):
        for path in sorted((site / folder).iterdir()):
            if path.suffix not in (".png", ".webp", ".json", ".js") or path.name == "locales.json":
                continue
            url = path.relative_to(site).as_posix()
            assets[url] = f"{url}?v={hashlib.sha1(path.read_bytes()).hexdigest()[:8]}"
    html = html.replace(asset_marker, json.dumps(assets, separators=(",", ":")), 1)
    css = site / "menu/menu.css"
    css.write_text(re.sub(r'url\("(art/menu-backgrounds/[^"]+)"\)',
        lambda match: 'url("' + assets["menu/" + match[1]][5:] + '")',
        css.read_text(encoding="utf-8")), encoding="utf-8")
    for src, url in assets.items():
        html = html.replace('src="' + src + '"', 'src="' + url + '"')
def stamp(html, name, file):
    ver = hashlib.sha1(Path(file).read_bytes()).hexdigest()[:8]
    new, n = re.subn(
        r'((?:src|href)="' + re.escape(name) + r')(?:\?v=[0-9a-fA-F]*)?(")',
        r'\1?v=' + ver + r'\2',
        html,
        count=1,
    )
    if n != 1:
        raise SystemExit("cache-bust: script tag not found: " + name)
    print("cache", name, ver)
    return new
html = stamp(html, "tg-boot.js", "site/tg-boot.js")
html = stamp(html, "hoppak.js", "site/hoppak.js")
if 'href="menu/menu.css"' in html:
    for name in ("menu/menu.css", "menu/campaign.css", "menu/heroes.css", "menu/panels.css", "menu/chests.css", "menu/menu.js"):
        html = stamp(html, name, "site/" + name)
html_path.write_text(html, encoding="utf-8")
PY
  rm -rf site/audio
  mkdir -p site/audio
  cp -R audio/. site/audio/
  mkdir -p site/ui/tab site/ui/grid site/ui/portrait site/ui/menu site/ui/map_thumbs site/ui/map_detail site/ui/ency
  cp -R ui/tab/. site/ui/tab/
  cp -R ui/grid/. site/ui/grid/
  cp -R ui/portrait/. site/ui/portrait/
  cp -R ui/menu/. site/ui/menu/
  if [ -d ui/map_thumbs ]; then cp -R ui/map_thumbs/. site/ui/map_thumbs/; fi
  if [ -d ui/map_detail ]; then cp -R ui/map_detail/. site/ui/map_detail/; fi
  if [ -d ui/ency ]; then cp -R ui/ency/. site/ui/ency/; fi
  mkdir -p site/ui/fonts
  cp -R ui/fonts/. site/ui/fonts/
  if [ "$MODERN_SITE" = 1 ]; then
    cp -R staging/fonts/. site/ui/fonts/
  fi
  node --check site/hoppak.js && echo "site js ok $(wc -c < site/hoppak.js) bytes"
  # confirm the origin string is baked in
  grep -o "${SITE_ORIGIN}" site/hoppak.js | head -1 | sed "s/^/baked: /"
fi
