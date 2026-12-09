#!/bin/bash
# TEST ONLY (branch test/late-click-order-Ro4oD, never for merging). The draft "late clicks by the order of presses"
# on a hosted Mac, level 14 only, with the trial "late-patterns" (e2e/app/run.ts):
#   late-order-job.sh old              an iPhone on an iOS before 18.2 (a click carries no number of its touch there)
#   late-order-job.sh new              an iPhone on the newest iOS the Mac has (a click carries its touch's number)
#   late-order-job.sh summary <which>  prints the run log's main lines
#   late-order-job.sh publish <which>  puts the results on the results branch, in that job's folder
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
WHICH="${2:-${1:-}}"
case "$WHICH" in
  old) L="iphone-old-ios-late-order" ;;
  new) L="iphone-new-ios-late-order" ;;
  *) echo "which: old or new"; exit 2 ;;
esac
FLAGS="fps=6 hint-look=false late-patterns"

if [ "${1:-}" = "summary" ]; then
  echo "== $L"
  grep -hE "late pattern|late patterns|won by|not won|ERROR|fault|run stopped" "out/$L/run-log.txt" 2> /dev/null | cut -c1-1500
  cat out/old-ios.txt 2> /dev/null | tr '\r' '\n' | grep -vE "Downloading|^$" | tail -n 15
  exit 0
fi
if [ "${1:-}" = "publish" ]; then
  pkill -f checkpoint.sh || true
  sleep 25
  mkdir -p "out/$L"
  echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $L, branch commit ${GITHUB_SHA:-?}" > "out/$L/RUN.txt"
  git log -3 --format='%H %s' >> "out/$L/RUN.txt"
  [ -f out/old-ios.txt ] && tr '\r' '\n' < out/old-ios.txt | grep -v "Downloading" > "out/$L/old-ios.txt"
  [ -f "out/$L/ATTEMPT.txt" ] || echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "out/$L/ATTEMPT.txt"
  e2e/app/publish-out.sh "out/$L" "$L" "results of run ${GITHUB_RUN_ID:-?}" final || true
  exit 0
fi

mkdir -p build/ios/Build/Products/Release-iphonesimulator out
tar -xzf app.tgz -C build/ios/Build/Products/Release-iphonesimulator
npm --prefix e2e/app install --no-audit --no-fund
export APPIUM_HOME="$PWD/e2e/app/.appium"
e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8

if [ "$WHICH" = "new" ]; then
  xcrun simctl list runtimes
  e2e/app/ios-play.sh "$L" "iPhone 17 Pro|iPhone 16 Pro|iPhone 16|iPhone 15 Pro" LANDSCAPE "14" 0 "$FLAGS"
  echo "the run ended with status $?"
  exit 0
fi

# An iOS before 18.2: fetched, as it is not on the Mac.
{
  date -u
  xcodebuild -version
  for V in 17.5 18.1 18.0 17.4; do
    echo "asking for the iOS $V simulator"
    ( xcodebuild -downloadPlatform iOS -buildVersion "$V" 2>&1 | tail -n 5 ) &
    DL=$!
    for i in $(seq 1 150); do kill -0 $DL 2> /dev/null || break; sleep 10; done
    if kill -0 $DL 2> /dev/null; then echo "the download of iOS $V took over 25 min: stopped"; kill $DL; pkill -f downloadPlatform || true; fi
    RT=$(xcrun simctl list runtimes -j | python3 -c "
import json,sys
r=[x for x in json.load(sys.stdin)['runtimes'] if x.get('isAvailable') and x.get('platform')=='iOS' and x['version'].startswith('$V')]
print(r[0]['identifier'] if r else '')")
    [ -n "$RT" ] && break
  done
  xcrun simctl list runtimes
  echo "runtime: ${RT:-none}"
  date -u
} > out/old-ios.txt 2>&1
tr '\r' '\n' < out/old-ios.txt | grep -v "Downloading"
RT=$(sed -n 's/^runtime: //p' out/old-ios.txt | tail -1)
if [ -z "$RT" ] || [ "$RT" = "none" ]; then
  echo "no iOS before 18.2 could be fetched: not run" | tee -a out/old-ios.txt
  mkdir -p "out/$L"
  exit 0
fi
NAME="Late order old iPhone"
for TYPE in iPhone-15 iPhone-15-Pro iPhone-15-Pro-Max iPhone-14; do
  UDID=$(xcrun simctl create "$NAME" "com.apple.CoreSimulator.SimDeviceType.$TYPE" "$RT" 2>> out/old-ios.txt) && break
done
echo "device $NAME ($TYPE) on $RT: ${UDID:-none}" | tee -a out/old-ios.txt
[ -z "${UDID:-}" ] && exit 0
e2e/app/ios-play.sh "$L" "$NAME" LANDSCAPE "14" 0 "$FLAGS"
echo "the run ended with status $?"
exit 0
