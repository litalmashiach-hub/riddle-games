#!/bin/bash
# TEST ONLY (branch test/level-start-loss-run). Runs the parts of one job one after another on one Mac and sends
# what it has after each.   job.sh <job label> <parts file: lines "label|device|fall-back|limit seconds|stop seconds|config json">
set -u
JOB="$1"; PARTS="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export LEVELSTART_JOB="$JOB"
mkdir -p "$ROOT/out"
grep -v '^#' "$PARTS" > "$ROOT/out/parts.txt"
while IFS='|' read -r LABEL DEVICE1 DEVICE2 LIMIT STOP CONFIG <&3; do
  [ -z "$LABEL" ] && continue
  echo "=== part $LABEL"
  "$ROOT/e2e/levelstart/run.sh" "$LABEL" "$DEVICE1|$DEVICE2" "$LIMIT" "$STOP" "$CONFIG" < /dev/null || echo "part $LABEL ended with an error"
  "$ROOT/e2e/levelstart/publish.sh" "$JOB"
done 3< "$ROOT/out/parts.txt"
