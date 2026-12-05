#!/bin/bash
# TEST ONLY (branch test/qa-late-click-6feFs, never for merging). QA's look at pull request 201 on a hosted Mac:
#   late-click-job.sh            part 1: the largest iPad on the newest iOS, levels 1, 5, 14 and 18 by real touches;
#                                part 2, if an older iOS can be fetched: an iPhone on iOS before 18.2 (where a click
#                                is said to carry no pointer number), levels 14 and 1.
#   late-click-job.sh summary    prints the run logs' main lines
#   late-click-job.sh publish    puts the results on the results branch
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
L1="ipad-pro-13-late-click"
L2="iphone-old-ios-late-click"
if [ "${1:-}" = "summary" ]; then
  for L in "$L1" "$L2"; do
    echo "== $L"
    grep -hE "won by|not won|ERROR|fault|quick taps|scene clicks|let through|done:|calibration|run stopped" "out/$L/run-log.txt" 2> /dev/null | cut -c1-900
  done
  cat out/old-ios.txt 2> /dev/null
  exit 0
fi
if [ "${1:-}" = "publish" ]; then
  pkill -f checkpoint.sh || true
  sleep 25
  for L in "$L1" "$L2"; do
    [ -d "out/$L" ] || continue
    echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $L, branch commit ${GITHUB_SHA:-?}" > "out/$L/RUN.txt"
    git log -3 --format='%H %s' >> "out/$L/RUN.txt"
    [ -f out/old-ios.txt ] && cp out/old-ios.txt "out/$L/old-ios.txt"
    [ -f "out/$L/ATTEMPT.txt" ] || echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "out/$L/ATTEMPT.txt"
    e2e/app/publish-out.sh "out/$L" "$L" "results of run ${GITHUB_RUN_ID:-?}" final || true
  done
  exit 0
fi
mkdir -p build/ios/Build/Products/Release-iphonesimulator out
tar -xzf app.tgz -C build/ios/Build/Products/Release-iphonesimulator
npm --prefix e2e/app install --no-audit --no-fund
export APPIUM_HOME="$PWD/e2e/app/.appium"
e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8

echo "== part 1: the largest iPad, newest iOS"
e2e/app/ios-play.sh "$L1" "iPad Pro 13-inch (M5)|iPad Pro 13-inch (M4)" LANDSCAPE "1,5,14,18" 0 "fps=6 hint-look=false quick-taps"
echo "part 1 ended with status $?"
pkill -f checkpoint.sh || true
e2e/app/publish-out.sh "out/$L1" "$L1" "part 1 of run ${GITHUB_RUN_ID:-?}" || true
xcrun simctl shutdown all || true

echo "== part 2: an iPhone on an iOS before 18.2"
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
cat out/old-ios.txt
RT=$(sed -n 's/^runtime: //p' out/old-ios.txt | tail -1)
if [ -z "$RT" ] || [ "$RT" = "none" ]; then
  echo "no older iOS simulator could be fetched: part 2 not run" | tee -a out/old-ios.txt
  exit 0
fi
NAME="QA old iPhone"
for TYPE in iPhone-15-Pro-Max iPhone-15 iPhone-14 iPhone-16; do
  UDID=$(xcrun simctl create "$NAME" "com.apple.CoreSimulator.SimDeviceType.$TYPE" "$RT" 2>> out/old-ios.txt) && break
done
echo "device $NAME ($TYPE) on $RT: ${UDID:-none}" | tee -a out/old-ios.txt
[ -z "${UDID:-}" ] && exit 0
e2e/app/ios-play.sh "$L2" "$NAME" LANDSCAPE "14,1" 0 "fps=6 hint-look=false quick-taps"
echo "part 2 ended with status $?"
exit 0
