#!/bin/bash
# TEST ONLY (task 4SCYD). Puts one job's results into <label>/ of the results branch (OUT_BRANCH), on top of what is
# there (never forced), tried again if the other job got there first.
#   publish.sh <out dir> <label>          (needs CHECKPOINT_URL, the repository's address with the job's token, and OUT_BRANCH)
OUT="$1"; LABEL="$2"
[ -z "${CHECKPOINT_URL:-}" ] && exit 0
[ -d "$OUT" ] || exit 0
REPO="${RUNNER_TEMP:-/tmp}/stall-out-$LABEL"
G=(git -C "$REPO" -c user.name="qa-ipad run" -c user.email="actions@users.noreply.github.com")
[ -d "$REPO/.git" ] || { git init -q -b results "$REPO"; "${G[@]}" remote add origin "$CHECKPOINT_URL"; }
for i in 1 2 3 4 5 6; do
  if "${G[@]}" fetch -q --depth 1 origin "$OUT_BRANCH" 2> /dev/null; then "${G[@]}" reset -q --hard FETCH_HEAD; fi
  mkdir -p "$REPO/$LABEL"
  rsync -a --delete --exclude appium.txt "$OUT/" "$REPO/$LABEL/" 2> /dev/null
  "${G[@]}" add -A
  "${G[@]}" commit -q -m "TEST ONLY: reopen-stall results, $LABEL, run ${GITHUB_RUN_ID:-local}" || true
  "${G[@]}" push -q origin "HEAD:refs/heads/$OUT_BRANCH" 2> /dev/null && exit 0
  sleep $((RANDOM % 20 + 5))
done
echo "publish: could not save the results of $LABEL"
exit 1
