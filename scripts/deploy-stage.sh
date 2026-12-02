#!/bin/bash
# Build the `staging` git branch and publish the client to
#   https://staging.76-13-250-251.sslip.io/stage/
#
# Run from a hoppak checkout that can build the game (esbuild at /tmp/esb or $ESB):
#   bash scripts/deploy-stage.sh
#
# Env:
#   HOP_SERVER      default https://staging.76-13-250-251.sslip.io
#   HOP_BUILD_LABEL override the version from game/staging/VERSION (HOP_VER_LABEL is an alias)
#   SSH_KEY         default ~/.ssh/hopper_hostinger
#   SSH_HOST        default root@76.13.250.251
#   SITE_ROOT       default /srv/hopper-staging/site
#   DRY_RUN=1       build locally, do not copy or reload
set -euo pipefail

ORIGIN="${HOP_SERVER:-https://staging.76-13-250-251.sslip.io}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/hopper_hostinger}"
SSH_HOST="${SSH_HOST:-root@76.13.250.251}"
SITE_ROOT="${SITE_ROOT:-/srv/hopper-staging/site}"
REMOTE_STAGE="${SITE_ROOT}/stage"

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"

branch=$(git rev-parse --abbrev-ref HEAD)
if [ "$branch" != "staging" ]; then
  echo "deploy-stage.sh: checkout the staging branch first (now on $branch)" >&2
  exit 1
fi
sha=$(git rev-parse --short=12 HEAD)
echo "building staging $sha  origin=$ORIGIN"

cd game
HOP_SERVER="$ORIGIN" bash build.sh staging
if ! grep -Fq -- "$ORIGIN" site/hoppak.js; then
  echo "HOP_SERVER origin was not baked into site/hoppak.js" >&2
  exit 1
fi

if [ "${DRY_RUN:-}" = "1" ]; then
  echo "DRY_RUN=1: built game/site/, not copying"
  exit 0
fi

ssh() { command ssh -i "$SSH_KEY" -o BatchMode=yes -o StrictHostKeyChecking=yes "$SSH_HOST" "$@"; }
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
TAR=/tmp/hoppak-stage-site-$STAMP.tgz
tar -C "$ROOT/game/site" -czf "$TAR" .
ssh "set -e
  mkdir -p /srv/hopper-staging/backups $REMOTE_STAGE
  if [ -d $REMOTE_STAGE ] && [ -f $REMOTE_STAGE/index.html ]; then
    mkdir -p /srv/hopper-staging/backups/site-stage-$STAMP
    cp -a $REMOTE_STAGE /srv/hopper-staging/backups/site-stage-$STAMP/stage
    echo backed up $REMOTE_STAGE
  fi
"
scp -i "$SSH_KEY" -o BatchMode=yes -o StrictHostKeyChecking=yes "$TAR" "$SSH_HOST:/tmp/hoppak-stage-site.tgz"
ssh "set -e
  mkdir -p $REMOTE_STAGE
  find $REMOTE_STAGE -mindepth 1 -delete
  tar xzf /tmp/hoppak-stage-site.tgz -C $REMOTE_STAGE
  rm -f /tmp/hoppak-stage-site.tgz
  printf '%s\n' '$sha' '${ORIGIN}' \"\$(date -u +%Y-%m-%dT%H:%M:%SZ)\" > $REMOTE_STAGE/DEPLOYED
"
rm -f "$TAR"

echo "deployed $sha to $REMOTE_STAGE"
echo "open ${ORIGIN}/stage/"
