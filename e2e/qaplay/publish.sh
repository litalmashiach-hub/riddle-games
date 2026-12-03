#!/bin/bash
# TEST ONLY (branch test/qa-ipad-*). Sends everything one job has so far to its own results branch,
# test/qa-ipad-ta-out/<label>, after each part, so a part that hangs loses nothing before it.
#   publish.sh <label> <part>
set -u
LABEL="$1"; PART="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
D="$ROOT/out/$LABEL"
[ -d "$D" ] || exit 0
cd "$D" || exit 0
# One publish at a time (a periodic one may run beside a part's own).
n=0; until mkdir "$D.lock" 2> /dev/null; do n=$((n + 1)); [ "$n" -gt 60 ] && rmdir "$D.lock" 2> /dev/null; sleep 3; done
trap 'rmdir "$D.lock"' EXIT
[ -d .git ] || { git init -q -b results; git config user.name "qa play-through run"; git config user.email "actions@users.noreply.github.com"; }
echo "Run $GITHUB_RUN_ID, job $LABEL, harness commit $GITHUB_SHA, game commit ${GAME_SHA:-?}, part $PART" > RUN.txt
git add -A
git commit -q -m "TEST ONLY: QA play-through results of run $GITHUB_RUN_ID, $LABEL, after $PART" || true
for i in 1 2 3 4; do
  git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "results:refs/heads/test/qa-ipad-ta-out/$LABEL" && break
  sleep $((i * 5))
done
