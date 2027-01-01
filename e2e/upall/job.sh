#!/bin/bash
# TEST ONLY (PBzn1, from the job.sh of NCWWf, 89joR and XirwB). Mobile Safari on simulated iPhones, no debugger linked, Appium for the touches.
# Needs IOS (27-2, 26-5 or 15-5), LANE and sites.tgz, and an installed workspace. What each lane plays stands in lanes.sh.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LANE"
mkdir -p "$OUT/crashes" sites tls
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
X="/Applications/Xcode_${IOS/-/.}.app"; [ "$IOS" != 27-2 ] && X=/Applications/Xcode_26.6.app
[ -d "$X" ] && sudo -n xcode-select -s "$X"
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command>
say() { echo "$*" | tee -a "$OUT/device.txt"; }
# What there is so far goes to the results branch every four minutes, in case the Mac is lost.
bash -c 'while sleep 240; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/upall/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LANE" > /dev/null 2>&1 &
CKPID=$!
if [ "$IOS" = 15-5 ]; then
  # Apple's own old system, by xcodes, without a sign-in.
  T=$(date +%s); for i in 1 2; do lim 1800 sudo -n xcodes runtimes install "iOS 15.5" 2>&1 | tail -n 5 >> "$OUT/runtime.txt"; xcrun simctl list runtimes | grep -q 'iOS 15.5' && break; done
  echo "iOS 15.5 took $(( $(date +%s) - T )) s" | tee -a "$OUT/runtime.txt"
fi
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; sw_vers; xcodebuild -version; xcrun simctl list runtimes; xcrun simctl list devicetypes | grep iPhone; sysctl -n hw.ncpu hw.memsize; cat sites/HASHES.txt; } > "$OUT/RUN.txt"
sudo -n mdutil -a -i off > /dev/null 2>&1 # no Spotlight indexing beside the test
A="$ROOT/e2e/upall"
( npm --prefix "$A" install --no-audit --no-fund && APPIUM_HOME="$A/.appium" "$A/node_modules/.bin/appium" driver install xcuitest@12.22.8 ) > "$OUT/npm.txt" 2>&1
e2e/upall/make-cert.sh tls
echo "127.0.0.1 play.all-levels.test" | sudo -n tee -a /etc/hosts > /dev/null
sudo -n dscacheutil -flushcache; sudo -n killall -HUP mDNSResponder
APPIUM_HOME="$A/.appium" "$A/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level error:info > /dev/null 2>&1 &
AP=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done

UDID=""; CAPS=""; PORT=8765; BAD=0
# boot <device> <system, such as 26-5>
boot() {
  local TYPE L ST i
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next(t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]))" "$1")
  UDID=$(lim 180 xcrun simctl create "PBzn1 $1 $2" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$2") || { say "no simulator for $1 with iOS $2"; BAD=3; return 3; }
  say "$1 iOS $2 $UDID $(date -u +%T)"
  lim 180 xcrun simctl boot "$UDID"
  lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
  # A new simulator keeps the Mac busy for some minutes; the test waits for that to end, twenty-five minutes at most.
  for i in $(seq 100); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 40 ] && break; sleep 15; done
  # Without this Safari shows a warning in place of the test's website. A busy Mac may need more than one try, so it comes after the wait.
  for i in 1 2 3 4; do lim 300 xcrun simctl keychain "$UDID" add-root-cert tls/ca.pem; ST=$?; say "certificate, try $i: $ST at $(date -u +%T)"; [ $ST = 0 ] && break; sleep 20; done
  say "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)"
  CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','appium:bundleId':'com.apple.mobilesafari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID")
}
off() { lim 120 xcrun simctl shutdown "$UDID"; }
# go <script> <name of the results> <site> <levels> <minutes> [more]
go() {
  local F=$1 N=$2 S=$3 LV=$4 M=$5 ST; shift 5
  "$A/node_modules/.bin/tsx" "e2e/upall/$F.ts" --browser safari --sites sites --site "$S" --out "$OUT" --prefix "$N" --port $PORT --levels "$LV" --minutes "$M" --key tls/key.pem --cert tls/cert.pem --caps "$CAPS" "$@"
  ST=$?; say "$F $N: exit $ST at $(date -u +%T)"; [ $ST = 0 ] || BAD=$ST
  PORT=$((PORT + 150)); lim 90 xcrun simctl terminate "$UDID" com.apple.mobilesafari > /dev/null 2>&1; sleep 5
}
. e2e/upall/lanes.sh
kill $AP $CKPID 2> /dev/null
sleep 20
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $BAD
