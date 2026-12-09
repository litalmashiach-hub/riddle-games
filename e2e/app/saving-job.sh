#!/bin/bash
# TEST ONLY (branch test/saving-app-GN42P). One iPhone job of .github/workflows/qa-saving-app.yml: Appium and its
# driver, the app put in place, levels 5 and 7 won by taps, then the start-up and saving run (e2e/app/saving.ts).
#   saving-job.sh            runs it on $SIM
#   saving-job.sh summary    prints the run log's main lines
#   saving-job.sh publish    puts the results on the results branch ($OUT_BRANCH)
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
DEV=$(echo "$SIM" | tr 'A-Z' 'a-z' | tr -cs 'a-z0-9' '-' | sed 's/-$//')
FLAGS="fps=6 hint-look=false level-minutes=60 saving"
if [ "${1:-}" = "summary" ]; then
  grep -hE "saving: (start:|FAULT|done|setup:|newer kept:|before older web:|final:|merged:|late read:|hung read:|level 1 won)|won by|not won|run stopped|done:|calibration|saving stopped" "out/$DEV/run-log.txt" | cut -c1-700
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
e2e/app/ios-play.sh "$DEV" "$SIM" "-" "5,7" 0 "$FLAGS"
STATUS=$?
pkill -f checkpoint.sh || true
pkill -f appium || true
pkill -x yes || true
exit $STATUS
