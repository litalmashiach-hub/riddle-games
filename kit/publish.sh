#!/usr/bin/env bash
# publish.sh <results folder> <name> <branch>: puts text results on the results branch, after a look for anything secret.
set -euo pipefail
src="$1"; name="$2"; branch="$3"
[ -d "$src" ] && [ -n "$(ls -A "$src")" ] || { echo "no results to keep"; exit 0; }
if grep -rlE -- "-----BEGIN [A-Z ]*PRIVATE KEY|KEYCHAIN_PASSWORD=[0-9a-f]" "$src"; then echo "a result holds something secret: nothing published"; exit 1; fi
git config user.name Claude; git config user.email noreply@anthropic.com
work="$(mktemp -d)/out"; git worktree add --detach "$work" >/dev/null; cd "$work"
for try in 1 2 3 4 5; do
  if git fetch origin "+refs/heads/$branch:refs/remotes/origin/out" 2>/dev/null; then git checkout -q --detach origin/out
  else git checkout -q --orphan "o$try"; git rm -rfq --cached .; git clean -dfxq; fi
  rm -rf "./$name"; mkdir -p "$name"; cp -R "$src"/. "$name/"; git add -f "$name"
  git commit -qm "Results of $name, run ${GITHUB_RUN_ID:-}"
  if git push origin "HEAD:refs/heads/$branch"; then exit 0; fi
  sleep $((try * 5))
done
exit 1
