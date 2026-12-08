#!/bin/bash
# TEST ONLY (branch test/win-save-app-QdPZS). One iPhone job of .github/workflows/qa-win-save-app.yml: Appium and its
# driver, the app put in place, the win and loss run (e2e/app/winsave.ts).
#   saving-job.sh            runs it on $SIM
#   saving-job.sh summary    prints the run log's main lines
#   saving-job.sh publish    puts the results on the results branch ($OUT_BRANCH)
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
DEV=$(echo "$SIM" | tr 'A-Z' 'a-z' | tr -cs 'a-z0-9' '-' | sed 's/-$//')
FLAGS="fps=6 hint-look=false level-minutes=60 winsave"
if [ "${1:-}" = "summary" ]; then
  grep -hE "winsave: |winsave stopped|run stopped|done:|calibration" "out/$DEV/run-log.txt" | cut -c1-700
  exit 0
fi
if [ "${1:-}" = "publish" ]; then
  pkill -f checkpoint.sh || true
  sleep 10
  L="$DEV"
  [ -d "out/$L" ] || exit 0
  echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $L, branch commit ${GITHUB_SHA:-?}" > "out/$L/RUN.txt"
  git log -3 --format='%H %s' >> "out/$L/RUN.txt"
  cp build-trees.txt "out/$L/" 2> /dev/null || true
  [ -f "out/$L/ATTEMPT.txt" ] || echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "out/$L/ATTEMPT.txt"
  e2e/app/publish-out.sh "out/$L" "$L" "results of run ${GITHUB_RUN_ID:-?}" final
  exit 0
fi
npm --prefix e2e/app install --no-audit --no-fund
export APPIUM_HOME="$PWD/e2e/app/.appium"
e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8
mkdir -p build/ios/Build/Products/Release-iphonesimulator
tar -xzf app.tgz -C build/ios/Build/Products/Release-iphonesimulator
echo "=== $SIM"
e2e/app/ios-play.sh "$DEV" "$SIM" "-" "none" 0 "$FLAGS"
STATUS=$?
pkill -f checkpoint.sh || true
pkill -f appium || true
pkill -x yes || true
exit $STATUS
