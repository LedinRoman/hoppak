#!/usr/bin/env bash
set -euo pipefail
umask 077

image=$1
[[ $image =~ ^hoppak-staging:0\.(94|96|97|98)-[a-f0-9]{12}$ ]]
version=${image#hoppak-staging:}
cd /srv/hopper-staging
exec 9>state/.lock
flock -w 30 9

active=$(cat state/active)
case "$active" in
  blue) inactive=green ;;
  green) inactive=blue ;;
  *) echo 'Unexpected staging game slot' >&2; exit 1 ;;
esac
docker exec staging-caddy grep -Eq "^[[:space:]]*reverse_proxy[[:space:]]+game_$active:8787([[:space:]]|$)" /etc/caddy/active_slot.caddy

blue_before=$(cat state/blue.ver)
green_before=$(cat state/green.ver)
blue=$blue_before
green=$green_before
compose() { BLUE_VER="$blue" GREEN_VER="$green" docker compose -p hopper-staging -f docker-compose.yml "$@"; }
for slot in blue green; do
  container=hs-game_$slot
  [[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$container") == "$PWD/docker-compose.yml" ]]
  [[ $(docker inspect --format '{{.Config.Image}}' "$container") == "hoppak-staging:$(cat "state/$slot.ver")" ]]
done
compose config --format json | python3 -c '
import json, sys
from urllib.parse import urlparse
services = json.load(sys.stdin)["services"]
for slot in ("blue", "green"):
    room = services["game_" + slot]
    url = urlparse(room["environment"]["DATABASE_URL"])
    if room["container_name"] != "hs-game_" + slot or url.hostname != "postgres" or url.path != "/hoppak_staging":
        sys.exit("Unexpected staging game service or database")
'

mkdir -p backups
backup=$(mktemp -d "$PWD/backups/rooms.XXXXXXXX")
cp -p state/{blue,green}.ver "$backup/"
attempted=()
restore() {
  local status=$?
  trap - EXIT
  if (( status != 0 && ${#attempted[@]} > 0 )); then
    set +e
    blue=$blue_before
    green=$green_before
    cp -p "$backup"/{blue,green}.ver state/
    compose up -d --no-deps --no-build "${attempted[@]}"
    echo 'Restored the previous staging room image references' >&2
  fi
  exit "$status"
}
trap restore EXIT

blue=$version
green=$version
for slot in "$inactive" "$active"; do
  attempted+=("game_$slot")
  compose up -d --no-deps --no-build "game_$slot"
  ready=false
  for _ in {1..30}; do
    if compose exec -T "game_$slot" node -e '
      fetch("http://127.0.0.1:" + (process.env.PORT || 8787) + "/api/health", { signal: AbortSignal.timeout(2000) })
        .then(response => response.json())
        .then(data => process.exit(data.ok ? 0 : 1))
        .catch(() => process.exit(1));
    ' </dev/null >/dev/null 2>&1; then ready=true; break; fi
    sleep 2
  done
  if [[ $ready != true ]]; then echo "Staging slot $slot did not become healthy" >&2; exit 1; fi
  echo "Staging slot $slot is serving $image"
done

for slot in blue green; do
  next=$(mktemp "state/.$slot.ver.XXXXXXXX")
  printf '%s\n' "$version" > "$next"
  mv "$next" "state/$slot.ver"
done
