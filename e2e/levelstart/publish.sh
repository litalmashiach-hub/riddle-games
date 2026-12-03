#!/bin/bash
# TEST ONLY (branch test/level-start-loss-run). Sends everything in out/ so far to the results branch
# test/level-start-loss-out/<job>.   publish.sh <job label>
JOB="$1"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/out" || exit 0
[ -d .git ] || { git init -q -b results; git config user.name "level start test run"; git config user.email "actions@users.noreply.github.com"; }
echo "Run $GITHUB_RUN_ID, job $JOB, commit $GITHUB_SHA" > RUN.txt
git add -A; git commit -q -m "TEST ONLY: level start test results of run $GITHUB_RUN_ID, $JOB" || true
git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "results:refs/heads/test/level-start-loss-out/$JOB" || echo "push failed"
