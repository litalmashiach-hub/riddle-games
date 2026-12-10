#!/bin/bash
# TEST ONLY (branch test/ipad-topbar-largest-9uKun). Every 5 min, the results so far go to the results branch (publish-out.sh), so that a run whose Mac
# dies ("The hosted runner lost communication with the server") still leaves what it saw. The big raw logs are
# left out; their last lines go in tail-*.txt.
#   checkpoint.sh <out dir> <label>      (needs CHECKPOINT_URL, the repository's push address)
OUT="$1"; LABEL="$2"
[ -z "${CHECKPOINT_URL:-}" ] && exit 0
HERE="$(cd "$(dirname "$0")" && pwd)"
while :; do
  sleep 300
  "$HERE/publish-out.sh" "$OUT" "$LABEL" "checkpoint $(date -u +%H:%M:%S)" > /dev/null 2>&1
done
