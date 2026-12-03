#!/bin/bash
# TEST ONLY (branch test/rating-prompt-mac-test). Sends what one job has so far to its own results branch,
# test/rating-prompt-out/<label>, after each part, so a part that hangs loses nothing before it.
# As e2e/qaplay/publish.sh on test/qa-whole-branch-ff143d1.
#   publish.sh <label> <part>
set -u
LABEL="$1"; PART="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
D="$ROOT/out/$LABEL"
[ -d "$D" ] || exit 0
cd "$D" || exit 0
[ -d .git ] || { git init -q -b results; git config user.name "rating-prompt run"; git config user.email "actions@users.noreply.github.com"; }
echo "Run $GITHUB_RUN_ID, job $LABEL, harness commit $GITHUB_SHA, game commit ${GAME_SHA:-?}, part $PART" > RUN.txt
git add -A
git commit -q -m "TEST ONLY: rating-prompt results of run $GITHUB_RUN_ID, $LABEL, after $PART" || true
for i in 1 2 3 4; do
  git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "results:refs/heads/test/qa-rating-ipad-out/$LABEL" && break
  sleep $((i * 5))
done
