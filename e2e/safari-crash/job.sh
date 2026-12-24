#!/bin/bash
# TEST ONLY (8E69T). One simulated iPhone 17 Pro with iOS 27.2, Appium for the touches, and run.ts in Mobile Safari. Needs LABEL, TURN, sites.tgz.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT" sites
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
X=/Applications/Xcode_27.2.app
[ -d "$X" ] && sudo -n xcode-select -s "$X"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; sw_vers; xcodebuild -version; xcrun simctl list runtimes; sysctl -n hw.ncpu hw.memsize; grep -o 'index-[A-Za-z0-9_-]*\.js' sites/old/index.html sites/new/index.html; } > "$OUT/RUN.txt"
sudo -n mdutil -a -i off > /dev/null 2>&1 # no Spotlight indexing beside the test
# What there is so far goes to the results branch every five minutes, crash reports too, in case the Mac is lost.
bash -c 'while sleep 300; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/safari-crash/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command>
UDID=$(lim 180 xcrun simctl create "8E69T" com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro com.apple.CoreSimulator.SimRuntime.iOS-27-2) || { echo "no simulator" | tee -a "$OUT/device.txt"; exit 3; }
echo "$UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
lim 180 xcrun simctl boot "$UDID"
( npm --prefix e2e/app install --no-audit --no-fund && APPIUM_HOME="$ROOT/e2e/app/.appium" e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8 ) > "$OUT/npm.txt" 2>&1
lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
# A new simulator keeps the Mac busy for some minutes; the test waits for that to end, eight minutes at most.
for i in $(seq 32); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 12 ] && break; sleep 15; done
echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
APPIUM_HOME="$ROOT/e2e/app/.appium" e2e/app/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level error:info > /dev/null 2>&1 &
AP=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS',**({'browserName':'Safari','appium:webviewConnectTimeout':120000,'appium:webviewConnectRetries':20} if sys.argv[2] == 'yes' else {'appium:bundleId':'com.apple.mobilesafari'}),'appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID" "${ATTACH:-no}")
node e2e/safari-crash/run.ts --browser safari --sites sites --out "$OUT" --minutes "${MINUTES:-195}" --turn "${TURN:-0}" --attach "${ATTACH:-no}" --mixed "${MIXED:-no}" --visits "${VISITS:-10}" --groups "${GROUPS_ASKED:-music,quiet,old}" --caps "$CAPS"
ST=$?
echo "exit $ST at $(date -u +%T)" | tee -a "$OUT/device.txt"
kill $AP $CKPID 2> /dev/null
sleep 45
# Whatever crash report came last, of any program of the simulator's Safari.
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name 'WebDriverAgent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $ST
