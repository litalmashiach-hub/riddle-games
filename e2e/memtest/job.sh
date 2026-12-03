#!/bin/bash
# TEST ONLY (branch test/memory-no-inspector; test/safari-page-growth: lines "label|device|fall-back|dist dir|limit|config", run by safari-run.sh). Runs the parts of one job one after another on one Mac, and after
# each part pushes everything so far to the results branch, so a part that hangs loses nothing before it.
#   job.sh <job label> <parts file: lines "label|device|mode|limit seconds|config json">
set -u
JOB="$1"; PARTS="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export MEMTEST_JOB="$JOB"
publish() { "$ROOT/e2e/memtest/publish.sh" "$JOB"; }
mkdir -p "$ROOT/out"
grep -v '^#' "$PARTS" > "$ROOT/out/parts.txt"
while IFS='|' read -r LABEL DEVICE1 DEVICE2 DIST LIMIT CONFIG <&3; do
  [ -z "$LABEL" ] && continue
  echo "=== part $LABEL"
  "$ROOT/e2e/memtest/safari-run.sh" "$LABEL" "$DEVICE1|$DEVICE2" "$ROOT/$DIST" "$LIMIT" "$CONFIG" < /dev/null || echo "part $LABEL ended with an error"
  publish
done 3< "$ROOT/out/parts.txt"
