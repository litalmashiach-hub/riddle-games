#!/bin/bash
# TEST ONLY (branch test/ipad-largest-text-LNst4). Puts one job's results into the folder <label>/ of the one results branch (OUT_BRANCH), beside the
# other job's, by a plain push on top of what is there (never a forced one), tried again if the other job pushed
# first. Results of an earlier run or attempt under the same label are kept, moved to <label>-earlier-<its id>/.
#   publish-out.sh <out dir> <label> <note> [final]      (needs CHECKPOINT_URL, the repository's push address)
OUT="$1"; LABEL="$2"; NOTE="$3"; FINAL="${4:-}"
[ -z "${CHECKPOINT_URL:-}" ] && exit 0
[ -d "$OUT" ] || exit 0
REPO="${RUNNER_TEMP:-/tmp}/hang-out-repo-$LABEL"
G=(git -C "$REPO" -c user.name="qa-largest-text run" -c user.email="actions@users.noreply.github.com")
if [ ! -d "$REPO/.git" ]; then
  git init -q -b results "$REPO"
  "${G[@]}" remote add origin "$CHECKPOINT_URL"
fi
EX=(--exclude appium.txt --exclude unified.txt --exclude host-coresim.txt --exclude "*.png" --exclude "*spindump.txt")
[ -z "$FINAL" ] && EX+=(--exclude '*.gz')
for i in 1 2 3 4 5 6; do
  if "${G[@]}" fetch -q --depth 1 origin "$OUT_BRANCH" 2> /dev/null; then "${G[@]}" reset -q --hard FETCH_HEAD; fi
  if [ -f "$REPO/$LABEL/ATTEMPT.txt" ] && ! cmp -s "$REPO/$LABEL/ATTEMPT.txt" "$OUT/ATTEMPT.txt"; then
    "${G[@]}" mv "$LABEL" "$LABEL-earlier-$(tr -cd '0-9-' < "$REPO/$LABEL/ATTEMPT.txt")"
  fi
  mkdir -p "$REPO/$LABEL"
  rsync -a --delete "${EX[@]}" "$OUT/" "$REPO/$LABEL/" 2> /dev/null
  tail -n 400 "$OUT/appium.txt" > "$REPO/$LABEL/tail-appium.txt" 2> /dev/null
  tail -n 200 "$OUT/unified.txt" > "$REPO/$LABEL/tail-unified.txt" 2> /dev/null
  "${G[@]}" add -A
  "${G[@]}" commit -q -m "TEST ONLY: $LABEL, $NOTE" || true
  "${G[@]}" push -q origin "HEAD:refs/heads/$OUT_BRANCH" 2> /dev/null && exit 0
  sleep $((RANDOM % 20 + 5))
done
echo "publish-out: could not push $LABEL ($NOTE)"
exit 1
