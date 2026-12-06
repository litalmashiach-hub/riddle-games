#!/bin/bash
# TEST ONLY (branch test/ios-touch-clock-1pfFc). Puts out/ into a folder of its own on the results branch
# test/ios-touch-clock-1pfFc-out, on top of what is there (never forced). Needs PUSH_URL.
set -u
R="${RUNNER_TEMP:-/tmp}/out-repo"
D="run-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}"
rm -rf "$R"
git init -q -b results "$R"
mkdir -p "$R/$D"
rsync -a --exclude 'appium.txt*' out/ "$R/$D/" || true
echo "run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}" > "$R/$D/RUN.txt"
git log -3 --format='%H %s' >> "$R/$D/RUN.txt"
[ -f out/appium.txt.gz ] && gunzip -c out/appium.txt.gz | tail -n 600 > "$R/$D/tail-appium.txt"
cd "$R"
git remote add origin "$PUSH_URL"
for i in 1 2 3; do
  if git fetch -q --depth 1 origin test/ios-touch-clock-1pfFc-out 2> /dev/null; then git reset -q FETCH_HEAD; fi
  git add "$D"
  git -c user.name="touch clock run" -c user.email="actions@users.noreply.github.com" commit -q -m "TEST ONLY: readings of $D" || true
  git push -q origin HEAD:refs/heads/test/ios-touch-clock-1pfFc-out && exit 0
  sleep 10
done
exit 1
