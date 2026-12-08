#!/bin/bash
# TEST ONLY. One iPhone job of .github/workflows/qa-l5-labels-app.yml: Appium and its driver, then for each build
# ("fix", then "launch") the app put in place and played by ios-play.sh, level 5 only, with the label check.
#   l5-job.sh            runs both builds on $SIM
#   l5-job.sh summary    prints the run logs' main lines
#   l5-job.sh publish    puts the results on the results branch ($OUT_BRANCH), one folder per device and build
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
DEV=$(echo "$SIM" | tr 'A-Z' 'a-z' | tr -cs 'a-z0-9' '-' | sed 's/-$//')
FLAGS="fps=6 labels5=5 labels5-lock=3 hint-look=false level-minutes=60"
if [ "${1:-}" = "summary" ]; then
  for B in fix launch; do
    echo "== $DEV-$B"
    grep -hE "L05 labels (after|in lock):|won by|not won|run stopped|done:|calibration" "out/$DEV-$B/run-log.txt" | cut -c1-600
  done
  exit 0
fi
if [ "${1:-}" = "publish" ]; then
  pkill -f checkpoint.sh || true
  sleep 10
  for B in fix launch; do
    L="$DEV-$B"
    [ -d "out/$L" ] || continue
    echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $L, branch commit ${GITHUB_SHA:-?}" > "out/$L/RUN.txt"
    git log -3 --format='%H %s' >> "out/$L/RUN.txt"
    cp build-trees.txt "out/$L/" 2> /dev/null || true
    [ -f "out/$L/ATTEMPT.txt" ] || echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "out/$L/ATTEMPT.txt"
    e2e/app/publish-out.sh "out/$L" "$L" "results of run ${GITHUB_RUN_ID:-?}" final
  done
  exit 0
fi
npm --prefix e2e/app install --no-audit --no-fund
export APPIUM_HOME="$PWD/e2e/app/.appium"
e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8
STATUS=0
for B in fix launch; do
  rm -rf build/ios/Build/Products/Release-iphonesimulator
  mkdir -p build/ios/Build/Products/Release-iphonesimulator
  tar -xzf "app-$B.tgz" -C build/ios/Build/Products/Release-iphonesimulator
  echo "=== build $B on $SIM"
  e2e/app/ios-play.sh "$DEV-$B" "$SIM" "-" "5" 0 "$FLAGS" || STATUS=1
  pkill -f checkpoint.sh || true
  pkill -f appium || true
  sleep 8
done
exit $STATUS
