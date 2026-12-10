#!/bin/bash
# save.sh <file> <job>: TEST ONLY. Keeps a results file on the branch test/ipad-window-controls-VvjXm-iphone-out, in the
# folder <job>, so that it survives a lost runner. Retries a few times; never fails the job.
set -u
F="$1"; JOB="$2"; B="test/ipad-window-controls-VvjXm-iphone-out"
URL="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
for i in 1 2 3 4; do
  D=$(mktemp -d)
  git -C "$D" init -q
  git -C "$D" config user.name "qa test"; git -C "$D" config user.email "qa@example.invalid"
  if git -C "$D" fetch -q --depth 1 "$URL" "$B" 2>/dev/null; then git -C "$D" checkout -q FETCH_HEAD; else git -C "$D" checkout -q --orphan out; fi
  mkdir -p "$D/$JOB"; cp "$F" "$D/$JOB/"
  git -C "$D" add -A
  git -C "$D" commit -q -m "results: $JOB $(basename "$F") (run ${GITHUB_RUN_ID})" || { rm -rf "$D"; exit 0; }
  if git -C "$D" push -q "$URL" "HEAD:refs/heads/$B" 2>/dev/null; then echo "saved $JOB/$(basename "$F")"; rm -rf "$D"; exit 0; fi
  rm -rf "$D"; sleep $((i * 7))
done
echo "could not save $F"
exit 0
