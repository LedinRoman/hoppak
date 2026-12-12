#!/usr/bin/env bash
set -euo pipefail
umask 077

image=$1
version=${2:-0.92}
room_image=${3:-}
reset_097_heroes=${4:-false}
[[ $image =~ ^hopper-profile:[a-f0-9]{12}$ ]]
[[ -z $room_image || $room_image == "hopper-game:${image#hopper-profile:}" ]]
[[ $version != 0.93 || -n $room_image ]]
[[ $version != 0.94 || -n $room_image ]]
[[ ( $version != 0.97 && $version != 0.98 ) || -n $room_image ]]
[[ $reset_097_heroes == false || ( $reset_097_heroes == true && $version == 0.97 ) ]]
cd /srv/hopper
compose=(docker compose -p hopper -f docker-compose.yml)
[[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' hopper-postgres) == pg_prod ]]
[[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' hopper-postgres) == "$PWD/docker-compose.yml" ]]
[[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' hopper-profile) == "$PWD/docker-compose.yml" ]]

previous=$("${compose[@]}" config --format json | python3 -c '
import json, sys
from urllib.parse import urlparse
profile = json.load(sys.stdin)["services"]["profile_prod"]
url = urlparse(profile["environment"]["DATABASE_URL"])
if url.hostname != "pg_prod" or url.path != "/hoppak":
    sys.exit("Unexpected database for production profile")
print(profile["image"])
')
[[ $previous == hopper-profile:* ]]
[[ $(docker inspect --format '{{.Config.Image}}' hopper-profile) == "$previous" ]]

latest_migration() { docker exec hopper-postgres sh -ec '
  test "$POSTGRES_DB" = hoppak
  psql -AtX -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1"
'; }
latest=$(latest_migration)
target=Coolant1795730000000
if [[ $version == 0.93 ]]; then target=FriendsAndRunStats1795740000000; fi
if [[ $version == 0.94 ]]; then target=DailyTaskTranslations1795870000000; fi
if [[ $version == 0.95 ]]; then target=ImproveGameTranslations1795950000000; fi
if [[ $version == 0.96 ]]; then target=RankedRefillsAndTelemetry1795970000000; fi
if [[ $version == 0.97 ]]; then target=BanglaFilipinoTranslations1796360000000; fi
if [[ $version == 0.98 ]]; then target=ShopFragmentQuantity1797063600000; fi
if [[ $version == 0.96 && -z $room_image && $latest != "$target" ]]; then
  echo 'Deploy the rooms with the initial 0.96 migration.' >&2
  exit 1
fi
case "$latest" in
  "$target") ;;
  BanglaFilipinoTranslations1796360000000|RunVideoRewards1796370000000|SmoothMotionTranslation1796380000000|ShopAdDailyLimit1796390000000|EnableAdRewards1796400000000)
    [[ $version == 0.98 ]] ;;
  SessionActivity1796410000000|LeagueCityRequirementTranslation1796420000000|BatGuideTranslation1796430000000|RetireUnavailableMobTasks1796440000000|RankedMatchPlacePoints1796450000000|Duels1797062400000|DuelHistory1797062500000|DuelAvatarAchievements1797062600000|PlayerChests1797062700000|DuelReplays1797062800000|PlayerHeroUpgrades1797062900000|PirateHookTranslations1797063100000|DuelDailyRewards1797063200000|ShopCatalog1797063300000|PlayerLooksTranslations1797063400000|HeroStarTranslations1797063500000)
    [[ $version == 0.98 ]] ;;
  RunEliminatedAt1796310000000|UmberstatsConversions1796320000000|DisplaySettingsTranslations1796330000000|BrowserProfileSessions1796340000000|TemporaryProfileTranslations1796350000000) [[ $version == 0.97 ]] ;;
  CampaignEpochAndMapAvailable1795700000000|SecondLife1795710000000|StartBoostAndConsumablePurchases1795720000000|Coolant1795730000000) ;;
  FriendsAndRunStats1795740000000|RankedLeagues1795750000000|RankedPointLosses1795760000000|RankedGroupsOfHundred1795770000000|RankedRatingStep1795780000000|RankedLeagueBots1795790000000|RankedGroupOccupancy1795800000000|PlayerEncyclopedia1795810000000|DailyTaskCatalog1795820000000|PlayerDailyTasks1795820100000|GameTranslationLocales1795830000000|DailyTaskRewards1795840000000|ScopedDailyTaskAssignments1795850000000|HeroAbilityTranslations1795860000000)
    [[ $version == 0.94 || $version == 0.95 ]] ;;
  DailyTaskTranslations1795870000000|PlayerFeedback1795880000000|PlayerRegistrationUtm1795890000000|PlayerReferrals1795900000000|PlayerTutorial1795910000000|DailyTaskEligibility1795920000000|StartingBonusReservations1795930000000|ShopAdClicks1795940000000)
    [[ $version == 0.95 ]] ;;
  ImproveGameTranslations1795950000000|PlayerProgression1795960000000)
    [[ $version == 0.96 ]] ;;
  RankedRefillsAndTelemetry1795970000000|ProfileAppearanceAndRunRewards1795980000000|StagingMenuTranslations1795990000000|PlayerProgressReset1796000000000|LeagueCupAvatars1796010000000|LeagueTicketShopTranslation1796020000000)
    [[ $version == 0.97 ]] ;;
  *) echo "Unexpected production migration: $latest" >&2; exit 1 ;;
esac

services=(profile_prod)
previous_room=''
if [[ -n $room_image ]]; then
  services+=(game)
  [[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' hopper-game-1) == game ]]
  [[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' hopper-game-1) == "$PWD/docker-compose.yml" ]]
  previous_room=$(docker inspect --format '{{.Config.Image}}' hopper-game-1)
  [[ $previous_room == hopper-game || $previous_room == hopper-game:* ]]
fi

activate_release() {
  [[ $version == 0.96 || $version == 0.97 || $version == 0.98 ]] || return 0
  docker exec -i hopper-postgres sh -ec '
    test "$POSTGRES_DB" = hoppak
    psql -qAtX -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
  ' <<'SQL' || return
BEGIN;
INSERT INTO game_settings (key, value, updated_by)
VALUES ('player_progression_started', '{"enabled":true}', 'production-deploy'),
       ('ranked_ticket_refill', '{"enabled":true}', 'production-deploy')
ON CONFLICT (key) DO NOTHING;
DO $release_flags$
BEGIN
  IF (SELECT count(*) FROM game_settings
      WHERE key IN ('player_progression_started', 'ranked_ticket_refill')
        AND value @> '{"enabled":true}'::jsonb) <> 2 THEN
    RAISE EXCEPTION 'Production release features are disabled';
  END IF;
END;
$release_flags$;
COMMIT;
SQL
  if [[ $reset_097_heroes == true ]]; then
    docker exec hopper-profile node scripts/reset-release-097-heroes.cjs --apply
  fi
}

if [[ $previous == "$image" && $latest == "$target" && $previous_room == "$room_image" ]]; then
  activate_release
  echo "Production services already use $image${room_image:+ and $room_image}"
  exit 0
fi

mkdir -p backups
backup=$(mktemp -d "$PWD/backups/profile.XXXXXXXX")
cp -p docker-compose.yml "$backup/docker-compose.yml"
next=$(mktemp "$PWD/.compose-profile.XXXXXXXX")
candidates=()
cleanup() {
  rm -f "$next"
  for name in "${candidates[@]}"; do docker rm -f "$name" >/dev/null 2>&1 || true; done
}
trap cleanup EXIT
cp -p docker-compose.yml "$next"

python3 - "$next" "$previous" "$image" "$room_image" "$version" 3< <("${compose[@]}" config --format json) <<'PYTHON'
import json
import os
import re
import sys
from pathlib import Path

target, previous, image, room_image, version = sys.argv[1:]
path = Path(target)
pattern = rf"""(?m)^( +image:[ \t]*)(['"]?){re.escape(previous)}\2([ \t]*(?:\#[^\n]*)?)$"""
updated, count = re.subn(pattern, lambda m: m[1] + m[2] + image + m[2] + m[3], path.read_text())
if count != 1:
    sys.exit("Expected one production profile image in the Compose file")
if room_image:
    game = list(re.finditer(r"(?m)^([ ]+)game:[ \t]*(?:#[^\n]*)?\n", updated))
    if len(game) != 1:
        sys.exit("Expected one production game service in the Compose file")
    game = game[0]
    indent = len(game[1])
    tail = updated[game.end():]
    boundary = re.search(rf"(?m)^[ ]{{0,{indent}}}[^ #\s]", tail)
    game_end = game.end() + (boundary.start() if boundary else len(tail))
    body = updated[game.end():game_end]
    child = min(len(match) for match in re.findall(r"(?m)^([ ]+)[^ #\s]", body))
    image_line = re.compile(r"(?m)^" + " " * child + r"image:[^\n]*$")
    body, count = image_line.subn(f"{' ' * child}image: {room_image}", body)
    if count > 1:
        sys.exit("Expected at most one image for the production game service")
    if count == 0:
        body = f"{' ' * child}image: {room_image}\n" + body
    if version in ("0.94", "0.95", "0.96", "0.97", "0.98"):
        with os.fdopen(3) as current_config:
            services = json.load(current_config)["services"]
        prefix = " " * child
        game_networks = services["game"].get("networks") or {"default": None}
        database_networks = services["pg_prod"].get("networks") or {"default": None}
        profile_networks = services["profile_prod"].get("networks") or {"default": None}
        shared = set(database_networks).intersection(profile_networks)
        if not shared:
            sys.exit("Production profile and database have no shared Compose network")
        if not set(game_networks).intersection(shared):
            network = sorted(shared)[0]
            if services["game"].get("network_mode"):
                sys.exit("Unexpected network mode on the production game service")
            header = re.search(rf"(?m)^{prefix}networks:[ \t]*(?:#[^\n]*)?\n", body)
            if not header:
                inline = re.search(rf"(?m)^{prefix}networks:[ \t]*[^\n]*\n", body)
                if inline:
                    joined = json.dumps({**game_networks, network: {}})
                    body = body[:inline.start()] + f"{prefix}networks: {joined}\n" + body[inline.end():]
                else:
                    body += prefix + "networks:\n" + "".join(
                        f"{prefix}  - {json.dumps(key)}\n" for key in (*game_networks, network))
            else:
                tail = body[header.end():]
                boundary = re.search(rf"(?m)^[ ]{{0,{child}}}(?!-[ \t])[^ #\s]", tail)
                end = header.end() + (boundary.start() if boundary else len(tail))
                block = body[header.end():end]
                first = re.search(r"(?m)^( +)([^#\s])", block)
                if first and first[2] != "-":
                    line = f"{first[1]}{json.dumps(network)}: {{}}\n"
                else:
                    indent = first[1] if first else prefix + "  "
                    line = f"{indent}- {json.dumps(network)}\n"
                body = body[:header.end()] + line + body[header.end():]
            print("Added the profile database network to the production game service")
        if not services["game"].get("environment", {}).get("DATABASE_URL"):
            db = services["profile_prod"]["environment"]["DATABASE_URL"].replace("$", "$$")
            env = re.search(rf"(?m)^{prefix}environment:[ \t]*(?:\{{\}}|\[\])?[ \t]*(?:#[^\n]*)?\n", body)
            if not env:
                if re.search(rf"(?m)^{prefix}environment:", body):
                    sys.exit("Expected a block environment for the production game service")
                body += f"{prefix}environment:\n{prefix}  DATABASE_URL: {json.dumps(db)}\n"
            else:
                tail = body[env.end():]
                boundary = re.search(rf"(?m)^[ ]{{0,{child}}}(?!-[ \t])[^ #\s]", tail)
                end = env.end() + (boundary.start() if boundary else len(tail))
                block = body[env.end():end]
                first = re.search(r"(?m)^( +)([^#\s])", block)
                if first and first[2] == "-":
                    line = f"{first[1]}- {json.dumps('DATABASE_URL=' + db)}\n"
                    block = re.sub(r"(?m)^ +-[ \t]+['\"]?DATABASE_URL(?:[=\s'\"]|$)[^\n]*\n", "", block)
                else:
                    space = first[1] if first else prefix + "  "
                    line = f"{space}DATABASE_URL: {json.dumps(db)}\n"
                    block = re.sub(r"(?m)^ +['\"]?DATABASE_URL['\"]?[ \t]*:[^\n]*\n", "", block)
                body = body[:env.start()] + f"{prefix}environment:\n" + line + block + body[end:]
    updated = updated[:game.end()] + body + updated[game_end:]
path.write_text(updated)
PYTHON

docker compose -p hopper -f "$next" config --format json | python3 -c '
import json, sys
from urllib.parse import urlparse
services = json.load(sys.stdin)["services"]
for service, image in [("profile_prod", sys.argv[1]), ("game", sys.argv[2])]:
    if not image:
        continue
    config = services[service]
    if config.get("image") != image:
        sys.exit("Unexpected image for production " + service)
    database = config.get("environment", {}).get("DATABASE_URL")
    if service == "game" and not database and sys.argv[3] not in ("0.94", "0.95", "0.96", "0.97", "0.98"):
        continue
    url = urlparse(database or "")
    if url.hostname != "pg_prod" or url.path != "/hoppak":
        sys.exit("Unexpected database for production " + service)
if sys.argv[2] and sys.argv[3] in ("0.94", "0.95", "0.96", "0.97", "0.98"):
    shared = set(services["game"].get("networks") or {"default": None})
    for service in ("profile_prod", "pg_prod"):
        shared.intersection_update(services[service].get("networks") or {"default": None})
    if not shared:
        sys.exit("The production game service cannot reach the profile database network")
' "$image" "$room_image" "$version"

docker exec hopper-postgres sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup/database.dump"
test -s "$backup/database.dump"
docker exec -i hopper-postgres pg_restore --list < "$backup/database.dump" >/dev/null
docker compose -p hopper -f "$next" run --rm -T --no-deps -e 'PGOPTIONS=-c lock_timeout=5s' \
  --entrypoint npm profile_prod run migration:run </dev/null
[[ $(latest_migration) == "$target" ]]

probe() {
  docker exec -e "HOP_RELEASE=$version" -e "HOP_ROLE=$2" -e "HOP_PROBE_LOG=${3:-}" "$1" node -e '
    const origin = "http://127.0.0.1:" + (process.env.PORT || 8787);
    const call = (route, status, method) => fetch(origin + route, {method, signal: AbortSignal.timeout(2000)})
      .then(response => {
        if (process.env.HOP_PROBE_LOG) console.log(route, response.status, "expected", status);
        return response.status === status;
      }).catch(error => {
        if (process.env.HOP_PROBE_LOG) console.log(route, error.cause?.code || error.name);
        return false;
      });
    const tests = [call("/api/health", 200)];
    if (process.env.HOP_ROLE === "profile") {
      for (const item of ["second-life", "start-boost", "coolant"]) tests.push(call("/api/run/" + item, 401, "POST"));
      if (["0.93", "0.94", "0.95", "0.96", "0.97", "0.98"].includes(process.env.HOP_RELEASE)) {
        for (const path of ["stats", "social", "social/invites"]) tests.push(call("/api/profile/" + path, 401));
      }
      if (["0.94", "0.95", "0.96", "0.97", "0.98"].includes(process.env.HOP_RELEASE)) tests.push(call("/api/profile/daily", 401));
      if (process.env.HOP_RELEASE === "0.95") tests.push(call("/api/profile/feedback", 401, "POST"));
      if (process.env.HOP_RELEASE === "0.95") tests.push(call("/api/profile/tutorial/resolve", 401, "POST"));
      if (process.env.HOP_RELEASE === "0.95") tests.push(call("/api/profile/shop/ad-clicks", 401, "POST"));
      if (["0.96", "0.97", "0.98"].includes(process.env.HOP_RELEASE)) {
        tests.push(call("/api/profile/progression", 401));
        tests.push(call("/api/profile/progression/claim", 401, "POST"));
        tests.push(call("/api/profile/ranked/refill", 401, "POST"));
      }
      if (process.env.HOP_RELEASE === "0.98") {
        tests.push(call("/api/profile/hero-upgrades", 401));
        tests.push(call("/api/profile/shop/ad-quota", 401));
        tests.push(call("/api/profile/shop/ad-claim", 401, "POST"));
        tests.push(call("/api/profile/run-video", 401));
        tests.push(call("/api/profile/duels", 401, "POST"));
      }
    }
    if (["0.94", "0.95", "0.96", "0.97", "0.98"].includes(process.env.HOP_RELEASE)) tests.push(call("/api/profile/ranked/minimums", 200));
    Promise.all(tests).then(results => process.exit(results.every(Boolean) ? 0 : 1)).catch(() => process.exit(1));
  ' </dev/null
}

startup_details() {
  docker inspect --format 'State={{.State.Status}} Exit={{.State.ExitCode}}' "$1" 2>/dev/null || true
  docker logs --tail 40 "$1" 2>&1 | python3 -c '
import re, sys
for line in sys.stdin:
    message = re.sub(r"\x1b\[[0-9;]*m", "", line)
    if re.search(r"Error|error|ERR|Exception|denied|refused|not found|retry|address already|FATAL|Nest application", message):
        message = re.sub(r"\b[a-zA-Z][\w+.-]*://\S+", "[URL redacted]", message)
        print(message.rstrip()[:500])
' || true
}

if [[ $version == 0.94 || $version == 0.95 || $version == 0.96 || $version == 0.97 || $version == 0.98 ]]; then
  for service in "${services[@]}"; do
    role=game
    [[ $service != profile_prod ]] || role=profile
    name="hopper-candidate-${role}-${image#hopper-profile:}"
    candidates+=("$name")
    docker compose -p hopper -f "$next" run -d --no-deps --name "$name" "$service" >/dev/null
    ready=false
    for _ in {1..12}; do
      if probe "$name" "$role" >/dev/null 2>&1; then ready=true; break; fi
      sleep 2
    done
    if [[ $ready != true ]]; then
      echo "Production candidate $role did not pass readiness. Current services are still running." >&2
      probe "$name" "$role" verbose || true
      startup_details "$name"
      exit 1
    fi
    echo "Production candidate $role passed readiness"
    docker rm -f "$name" >/dev/null
  done
fi

if [[ -n $room_image ]]; then
  idle=false
  for _ in {1..60}; do
    if "${compose[@]}" exec -T game node -e '
      fetch("http://127.0.0.1:" + (process.env.PORT || 8787) + "/api/health", { signal: AbortSignal.timeout(2000) })
        .then(r => r.json()).then(h => process.exit(h.ok && h.rooms === 0 ? 0 : 1)).catch(() => process.exit(1));
    ' </dev/null >/dev/null 2>&1; then idle=true; break; fi
    sleep 5
  done
  if [[ $idle != true ]]; then echo 'Production still has rooms or is unavailable; the game container was left running.' >&2; exit 1; fi
fi
if [[ $version == 0.94 ]]; then
  docker exec -i hopper-postgres sh -ec '
    test "$POSTGRES_DB" = hoppak
    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
  ' <<'SQL'
INSERT INTO game_settings (key, value, updated_by)
VALUES ('ranked_bots', jsonb_build_object('seed', floor(random() * 2147483647)::int), 'production-deploy')
ON CONFLICT (key) DO NOTHING;
SQL
fi
mv "$next" docker-compose.yml

if "${compose[@]}" up -d --no-deps --no-build "${services[@]}"; then
  for _ in {1..25}; do
    if probe hopper-profile profile >/dev/null 2>&1 && { [[ -z $room_image ]] || probe hopper-game-1 game >/dev/null 2>&1; } && activate_release; then
      echo "Production services are serving $image${room_image:+ and $room_image}"
      exit 0
    fi
    sleep 2
  done
fi

startup_details hopper-profile
if [[ -n $room_image ]]; then startup_details hopper-game-1; fi
cp -p "$backup/docker-compose.yml" docker-compose.yml
"${compose[@]}" up -d --no-deps --no-build "${services[@]}"
echo 'Restored the previous production service images. The additive schema remains compatible.' >&2
exit 1
