#!/bin/bash
# TEST ONLY (branch test/memory-no-inspector). Runs the parts of one job one after another on one Mac, and after
# each part pushes everything so far to the results branch, so a part that hangs loses nothing before it.
#   job.sh <job label> <parts file: lines "label|device|mode|limit seconds|config json">
set -u
JOB="$1"; PARTS="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
publish() {
  ( cd "$ROOT/out" || exit 0
    [ -d .git ] || { git init -q -b results; git config user.name "memory test run"; git config user.email "actions@users.noreply.github.com"; }
    echo "Run $GITHUB_RUN_ID, job $JOB, commit $GITHUB_SHA" > RUN.txt
    git add -A; git commit -q -m "TEST ONLY: memory test results of run $GITHUB_RUN_ID, $JOB" || true
    git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "results:refs/heads/test/memory-noinsp-out/$JOB" || echo "push failed" )
}
mkdir -p "$ROOT/out"
grep -v '^#' "$PARTS" > "$ROOT/out/parts.txt"
while IFS='|' read -r LABEL DEVICE1 DEVICE2 MODE LIMIT CONFIG <&3; do
  [ -z "$LABEL" ] && continue
  echo "=== part $LABEL"
  "$ROOT/e2e/memtest/run.sh" "$LABEL" "$DEVICE1|$DEVICE2" "$MODE" "$LIMIT" "$CONFIG" < /dev/null || echo "part $LABEL ended with an error"
  publish
done 3< "$ROOT/out/parts.txt"
