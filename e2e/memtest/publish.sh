#!/bin/bash
# TEST ONLY (branch test/page-growth-run, test/safari-page-growth, test/safari-screen-holder, here test/safari-left-screens). Sends everything in out/ so far to the
# results branch test/safari-left-screens-out/<job>. Called by job.sh after each part, and by run.sh after each snapshot, so a job that
# runs out of time still leaves its snapshots.
#   publish.sh <job label>
JOB="$1"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/out" || exit 0
[ -d .git ] || { git init -q -b results; git config user.name "memory test run"; git config user.email "actions@users.noreply.github.com"; }
echo "Run $GITHUB_RUN_ID, job $JOB, commit $GITHUB_SHA" > RUN.txt
git add -A; git commit -q -m "TEST ONLY: memory test results of run $GITHUB_RUN_ID, $JOB" || true
git push -q -f "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "results:refs/heads/test/safari-left-screens-out/$JOB" || echo "push failed"
