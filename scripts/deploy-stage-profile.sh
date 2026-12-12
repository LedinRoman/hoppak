#!/usr/bin/env bash
set -euo pipefail
umask 077

image=$1
[[ $image =~ ^hoppak-staging-profile:[a-f0-9]{12}$ ]]
cd /srv/hopper-staging
compose=(docker compose -p hopper-staging -f docker-compose.yml)
[[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' hs-postgres) == hopper-staging ]]
[[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' hs-profile) == "$PWD/docker-compose.yml" ]]

previous=$("${compose[@]}" config --format json | python3 -c '
import json, sys
from urllib.parse import urlparse
config = json.load(sys.stdin)
profile = config["services"]["profile"]
url = urlparse(profile["environment"]["DATABASE_URL"])
if url.hostname != "postgres" or url.path != "/hoppak_staging":
    sys.exit("Unexpected database for staging profile")
print(profile["image"])
')
[[ $previous == hoppak-staging-profile:* ]]

latest=$(docker exec hs-postgres sh -ec '
  test "$POSTGRES_DB" = hoppak_staging
  psql -AtX -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1"
')
case "$latest" in
  StartBoostAndConsumablePurchases1795720000000|Coolant1795730000000|FriendsAndRunStats1795740000000|RankedLeagues1795750000000|RankedPointLosses1795760000000|RankedGroupsOfHundred1795770000000|RankedRatingStep1795780000000|RankedLeagueBots1795790000000|RankedGroupOccupancy1795800000000|PlayerEncyclopedia1795810000000|DailyTaskCatalog1795820000000|PlayerDailyTasks1795820100000|GameTranslationLocales1795830000000|DailyTaskRewards1795840000000|ScopedDailyTaskAssignments1795850000000|HeroAbilityTranslations1795860000000|DailyTaskTranslations1795870000000|PlayerFeedback1795880000000|PlayerRegistrationUtm1795890000000|PlayerReferrals1795900000000|PlayerTutorial1795910000000|DailyTaskEligibility1795920000000|StartingBonusReservations1795930000000|ShopAdClicks1795940000000|ImproveGameTranslations1795950000000|PlayerProgression1795960000000|RankedRefillsAndTelemetry1795970000000) ;;
  ProfileAppearanceAndRunRewards1795980000000|StagingMenuTranslations1795990000000|PlayerProgressReset1796000000000|LeagueCupAvatars1796010000000) ;;
  LeagueTicketShopTranslation1796020000000|DisplaySettingsTranslations1796030000000|RunEliminatedAt1796310000000|UmberstatsConversions1796320000000|BrowserProfileSessions1796340000000|TemporaryProfileTranslations1796350000000|BanglaFilipinoTranslations1796360000000|RunVideoRewards1796370000000|SmoothMotionTranslation1796380000000|ShopAdDailyLimit1796390000000|EnableAdRewards1796400000000|SessionActivity1796410000000) ;;
  LeagueCityRequirementTranslation1796420000000|BatGuideTranslation1796430000000|RetireUnavailableMobTasks1796440000000|RankedMatchPlacePoints1796450000000|Duels1797062400000|DuelHistory1797062500000|DuelAvatarAchievements1797062600000|PlayerChests1797062700000|DuelReplays1797062800000|PlayerHeroUpgrades1797062900000|PirateHookTranslations1797063100000|DuelDailyRewards1797063200000|ShopCatalog1797063300000) ;;
  PlayerLooksTranslations1797063400000|HeroStarTranslations1797063500000|ShopFragmentQuantity1797063600000) ;;
  *) echo "Unexpected staging migration: $latest" >&2; exit 1 ;;
esac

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
    sys.exit("Expected one staging profile image in the Compose file")
path.write_text(updated)
PYTHON

docker exec hs-postgres sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup/database.dump"
test -s "$backup/database.dump"
docker exec -i hs-postgres pg_restore --list < "$backup/database.dump" >/dev/null
docker compose -p hopper-staging -f "$next" run --rm -T --no-deps --entrypoint npm profile run migration:run </dev/null
docker exec -i hs-postgres sh -ec '
  test "$POSTGRES_DB" = hoppak_staging
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
' <<'SQL'
INSERT INTO game_settings (key, value, updated_by)
VALUES ('ranked_stage_bots', jsonb_build_object('seed', floor(random() * 2147483647)::int), 'staging-deploy')
ON CONFLICT (key) DO NOTHING;
BEGIN;
SELECT pg_advisory_xact_lock(179575, 1);
WITH activation AS (
  INSERT INTO game_settings (key, value, updated_by)
  VALUES ('player_progression_started', '{"enabled":true}', 'staging-deploy')
  ON CONFLICT (key) DO NOTHING RETURNING key
)
INSERT INTO player_league_badge (player_id, tier)
SELECT member.player_id, badges.tier
FROM activation CROSS JOIN ranked_player member
CROSS JOIN LATERAL generate_series(0, member.tier) AS badges(tier)
ON CONFLICT DO NOTHING;
INSERT INTO game_settings (key, value, updated_by)
VALUES ('ranked_ticket_refill', '{"enabled":true}', 'staging-deploy')
ON CONFLICT (key) DO NOTHING;
COMMIT;
SELECT objective, count(*) AS variants FROM daily_task_catalog GROUP BY objective ORDER BY objective;
SELECT count(*) AS tasks, min(id) AS first_id, max(id) AS last_id,
  md5(string_agg(row_to_json(task)::text, E'\n' ORDER BY id)) AS catalog_checksum
FROM daily_task_catalog task;
SQL
mv "$next" docker-compose.yml

if "${compose[@]}" up -d --no-deps --no-build profile; then
  for _ in {1..30}; do
    if "${compose[@]}" exec -T profile node -e '
      const origin = "http://127.0.0.1:" + (process.env.PORT || 8787);
      const checks = ["stats", "social", "progression"].map(path => fetch(origin + "/api/profile/" + path));
      checks.push(fetch(origin + "/api/profile/feedback", { method: "POST" }));
      checks.push(fetch(origin + "/api/profile/avatar", { method: "POST" }));
      Promise.all(checks)
        .then(responses => process.exit(responses.every(response => response.status === 401) ? 0 : 1))
        .catch(() => process.exit(1))
    ' </dev/null >/dev/null 2>&1; then
      echo "Staging profile is serving $image"
      exit 0
    fi
    sleep 2
  done
fi

cp -p "$backup/docker-compose.yml" docker-compose.yml
"${compose[@]}" up -d --no-deps --no-build profile
echo 'Restored the previous staging profile image' >&2
exit 1
