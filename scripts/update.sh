#!/usr/bin/env bash
#
# Scheduled self-heal. Instagram changes and yt-dlp gets patched to follow it,
# so the image is rebuilt periodically to pick up a current extractor.
#
# An unattended update that silently breaks the service is worse than no
# update at all, so this verifies afterwards and rolls back to the previous
# image if the new one cannot resolve a reel.
#
#   ./scripts/update.sh
#
# Env:
#   SMOKE_URL   public base URL to verify against (default https://ig.snfx.dev)
#   SMOKE_REEL  shortcode used for the check — change it if the default post
#               is ever deleted, or the check will fail for the wrong reason
set -uo pipefail

cd "$(dirname "$(readlink -f "$0")")/.." || exit 1

BASE="${SMOKE_URL:-https://ig.snfx.dev}"
REEL="${SMOKE_REEL:-DZNbpe_uYnd}"

log() { printf '%s  %s\n' "$(date -Is)" "$*"; }

verify() { bash scripts/smoke.sh "$BASE" "$REEL" >/dev/null 2>&1; }

log "=== update starting ==="

# Confirm the service is healthy *before* touching it. If it is already broken,
# a rollback target would just restore a broken state, and the rebuild is
# probably the fix rather than the risk.
if verify; then
  healthy_before=1
  log "pre-update check: healthy"
else
  healthy_before=0
  log "pre-update check: ALREADY FAILING (rebuilding anyway — this may be the fix)"
fi

if [[ $healthy_before -eq 1 ]] && docker image inspect embedfixer:latest >/dev/null 2>&1; then
  docker tag embedfixer:latest embedfixer:rollback
  log "tagged known-good image as embedfixer:rollback"
fi

# --pull refreshes the Node base image; --no-cache forces the yt-dlp layer to
# re-download rather than reuse whatever version was current at first build.
if ! docker compose build --pull --no-cache embedfixer; then
  log "BUILD FAILED — leaving the running container untouched"
  log "=== update aborted ==="
  exit 1
fi

docker compose up -d
sleep 15

if verify; then
  log "post-update check: healthy"
  log "=== update complete ==="
  exit 0
fi

log "post-update check: FAILED"

if ! docker image inspect embedfixer:rollback >/dev/null 2>&1; then
  log "no rollback image available — service needs a human"
  log "=== update finished with errors ==="
  exit 1
fi

log "rolling back to previous image"
docker tag embedfixer:rollback embedfixer:latest
docker compose up -d --force-recreate
sleep 15

if verify; then
  log "rollback succeeded — service healthy on the previous image"
  log "NOTE: the new build is broken. Instagram may have changed in a way the"
  log "      current yt-dlp cannot handle yet, or the smoke reel was deleted."
else
  log "ROLLBACK ALSO FAILING — needs a human"
fi

log "=== update finished with errors ==="
exit 1
