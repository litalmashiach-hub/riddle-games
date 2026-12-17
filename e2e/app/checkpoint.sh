#!/bin/bash
# TEST ONLY. Every 5 min, the results so far go to the results branch (publish-out.sh), so that a run whose Mac
# dies ("The hosted runner lost communication with the server") still leaves what it saw. The big raw logs are
# left out; their last lines go in tail-*.txt.
#   checkpoint.sh <out dir> <label>      (needs CHECKPOINT_URL, the repository's push address)
OUT="$1"; LABEL="$2"
[ -z "${CHECKPOINT_URL:-}" ] && exit 0
HERE="$(cd "$(dirname "$0")" && pwd)"
while :; do
  sleep 300
  # TEST ONLY (JzjaS): crash reports of the app or WebKit so far, so a Mac that is lost still leaves them.
  mkdir -p "$OUT/crashes"
  find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'SimRender*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
  "$HERE/publish-out.sh" "$OUT" "$LABEL" "checkpoint $(date -u +%H:%M:%S)" 2>&1 | grep -E "publish-out|M " | tail -n 8
done
