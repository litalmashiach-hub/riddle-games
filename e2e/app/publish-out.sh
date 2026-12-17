#!/bin/bash
# TEST ONLY. Puts one job's results into the folder <label>/ of the one results branch (OUT_BRANCH), beside the
# other job's, by a plain push on top of what is there (never a forced one), tried again if the other job pushed
# first. Results of an earlier run or attempt under the same label are kept, moved to <label>-earlier-<its id>/.
#   publish-out.sh <out dir> <label> <note> [final]      (needs CHECKPOINT_URL, the repository's push address)
OUT="$1"; LABEL="$2"; NOTE="$3"; FINAL="${4:-}"
[ -z "${CHECKPOINT_URL:-}" ] && exit 0
[ -d "$OUT" ] || exit 0
REPO="${RUNNER_TEMP:-/tmp}/qa-out-repo-$LABEL"
G=(git -C "$REPO" -c user.name="qa-ipad run" -c user.email="actions@users.noreply.github.com")
if [ ! -d "$REPO/.git" ]; then
  git init -q -b results "$REPO"
  "${G[@]}" remote add origin "$CHECKPOINT_URL"
fi
EX=(--exclude appium.txt --exclude unified.txt --exclude '*.png')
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
  # TEST ONLY (NfvbT): two visionOS runs lost their results here without a word; leave out anything over 40 MB and say
  # why a push fails.
  find "$REPO/$LABEL" -type f -size +40M -print -delete
  "${G[@]}" add -A
  "${G[@]}" commit -q -m "TEST ONLY: $LABEL, $NOTE" || true
  "${G[@]}" push -q origin "HEAD:refs/heads/$OUT_BRANCH" 2> "$REPO.push-err" && exit 0
  echo "publish-out: push $i failed: $(tail -c 600 "$REPO.push-err" | sed "s#x-access-token:[^@]*@#x-access-token:***@#g")"
  du -sh "$REPO/$LABEL"; find "$REPO/$LABEL" -type f -size +5M -exec ls -la {} \;
  sleep $((RANDOM % 20 + 5))
done
echo "publish-out: could not push $LABEL ($NOTE)"
exit 1
