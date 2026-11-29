#!/usr/bin/env bash
set -euo pipefail
umask 077

image=$1
[[ $image =~ ^hopper-profile:[a-f0-9]{12}$ ]]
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

latest=$(docker exec hopper-postgres sh -ec '
  test "$POSTGRES_DB" = hoppak
  psql -AtX -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1"
')
case "$latest" in
  CampaignEpochAndMapAvailable1795700000000|SecondLife1795710000000|StartBoostAndConsumablePurchases1795720000000|Coolant1795730000000) ;;
  *) echo "Unexpected production migration: $latest" >&2; exit 1 ;;
esac

if [[ $previous == "$image" && $latest == Coolant1795730000000 ]]; then
  echo "Production profile already uses $image"
  exit 0
fi

mkdir -p backups
backup=$(mktemp -d "$PWD/backups/profile.XXXXXXXX")
cp -p docker-compose.yml "$backup/docker-compose.yml"
next=$(mktemp "$PWD/.compose-profile.XXXXXXXX")
trap 'rm -f "$next"' EXIT
cp -p docker-compose.yml "$next"

python3 - "$next" "$previous" "$image" <<'PYTHON'
import re
import sys
from pathlib import Path

target, previous, image = sys.argv[1:]
path = Path(target)
pattern = rf"""(?m)^( +image:[ \t]*)(['"]?){re.escape(previous)}\2([ \t]*(?:\#[^\n]*)?)$"""
updated, count = re.subn(pattern, lambda m: m[1] + m[2] + image + m[2] + m[3], path.read_text())
if count != 1:
    sys.exit("Expected one production profile image in the Compose file")
path.write_text(updated)
PYTHON

docker exec hopper-postgres sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup/database.dump"
test -s "$backup/database.dump"
docker exec -i hopper-postgres pg_restore --list < "$backup/database.dump" >/dev/null
docker compose -p hopper -f "$next" run --rm -T --no-deps -e 'PGOPTIONS=-c lock_timeout=5s' \
  --entrypoint npm profile_prod run migration:run </dev/null
mv "$next" docker-compose.yml

if "${compose[@]}" up -d --no-deps --no-build profile_prod; then
  for _ in {1..25}; do
    if "${compose[@]}" exec -T profile_prod node -e '
      const origin = "http://127.0.0.1:" + (process.env.PORT || 8787);
      Promise.all(["second-life", "start-boost", "coolant"].map(item => fetch(origin + "/api/run/" + item, { method: "POST" })))
        .then(responses => process.exit(responses.every(response => response.status === 401) ? 0 : 1))
        .catch(() => process.exit(1));
    ' </dev/null >/dev/null 2>&1; then
      echo "Production profile is serving $image"
      exit 0
    fi
    sleep 2
  done
fi

cp -p "$backup/docker-compose.yml" docker-compose.yml
"${compose[@]}" up -d --no-deps --no-build profile_prod
echo 'Restored the previous production profile image. The additive schema remains compatible.' >&2
exit 1
