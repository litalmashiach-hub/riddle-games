#!/bin/bash
# TEST ONLY (G5L9g). One simulated device, Appium for the touches, and run.ts in Mobile Safari with no debugger linked.
# Needs LABEL, DEVICE, IOS (such as 27-2 or 26-5) and site.tgz.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/crashes" site tls
tar -xzf site.tgz -C site
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
X="/Applications/Xcode_${IOS/-/.}.app"
[ -d "$X" ] && sudo -n xcode-select -s "$X"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; sw_vers; xcodebuild -version; xcrun simctl list runtimes; sysctl -n hw.ncpu hw.memsize; grep -o 'index-[A-Za-z0-9_-]*\.js' site/index.html; } > "$OUT/RUN.txt"
sudo -n mdutil -a -i off > /dev/null 2>&1 # no Spotlight indexing beside the test
# What there is so far goes to the results branch every five minutes, in case the Mac is lost.
bash -c 'while sleep 300; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/app/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command>
TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next(t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]))" "$DEVICE")
UDID=$(lim 180 xcrun simctl create "G5L9g" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$IOS") || { echo "no simulator" | tee -a "$OUT/device.txt"; exit 3; }
echo "$DEVICE iOS $IOS $UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
lim 180 xcrun simctl boot "$UDID"
( npm --prefix e2e/app install --no-audit --no-fund && APPIUM_HOME="$ROOT/e2e/app/.appium" e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8 ) > "$OUT/npm.txt" 2>&1
lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
# Two addresses of this Mac's own, with a certificate made here and trusted by this simulator alone.
e2e/framed/make-cert.sh tls && lim 120 xcrun simctl keychain "$UDID" add-root-cert tls/ca.pem
echo "certificate trusted: $?" | tee -a "$OUT/device.txt"
echo "127.0.0.1 play.outer-page.test one.inner-files.test" | sudo -n tee -a /etc/hosts > /dev/null
echo "addresses: $?" | tee -a "$OUT/device.txt"
sudo -n dscacheutil -flushcache; sudo -n killall -HUP mDNSResponder
# A new simulator keeps the Mac busy for some minutes; the test waits for that to end, twenty minutes at most.
for i in $(seq 80); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 40 ] && break; sleep 15; done
echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
[ -e e2e/framed/node_modules ] || ln -s ../app/node_modules e2e/framed/node_modules
APPIUM_HOME="$ROOT/e2e/app/.appium" e2e/app/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level error:info > /dev/null 2>&1 &
AP=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','appium:bundleId':'com.apple.mobilesafari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID")
e2e/app/node_modules/.bin/tsx e2e/framed/run.ts --browser safari --site site --out "$OUT" --key tls/key.pem --cert tls/cert.pem --minutes "${MINUTES:-175}" --sitting "${SITTING:-50}" ${ONLY:+--only "$ONLY"} --caps "$CAPS"
ST=$?
echo "exit $ST at $(date -u +%T)" | tee -a "$OUT/device.txt"
kill $AP $CKPID 2> /dev/null
sleep 40
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $ST
