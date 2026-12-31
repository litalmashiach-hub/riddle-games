#!/bin/bash
# TEST ONLY (WCafr, 6H8Bk). One simulated iPhone after the other, Appium for the touches, and run.ts in Mobile Safari with no debugger linked.
# Needs IOS (such as 27-2 or 26-5), LANE, LEVELS and sites.tgz, and an installed workspace. Phones are at the end.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
LABEL="$LANE-ios-$IOS"; OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/crashes" sites tls
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
X="/Applications/Xcode_${IOS/-/.}.app"; [ "$IOS" = 26-5 ] && [ -d /Applications/Xcode_26.6.app ] && X=/Applications/Xcode_26.6.app
[ -d "$X" ] && sudo -n xcode-select -s "$X"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; sw_vers; xcodebuild -version; xcrun simctl list runtimes; xcrun simctl list devicetypes | grep iPhone; sysctl -n hw.ncpu hw.memsize; cat sites/HASHES.txt; } > "$OUT/RUN.txt"
sudo -n mdutil -a -i off > /dev/null 2>&1 # no Spotlight indexing beside the test
# What there is so far goes to the results branch every four minutes, in case the Mac is lost.
bash -c 'while sleep 240; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/upall/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command>
A="$ROOT/e2e/upall"
( npm --prefix "$A" install --no-audit --no-fund && APPIUM_HOME="$A/.appium" "$A/node_modules/.bin/appium" driver install xcuitest@12.22.8 ) > "$OUT/npm.txt" 2>&1
e2e/upall/make-cert.sh tls
echo "127.0.0.1 play.all-levels.test" | sudo -n tee -a /etc/hosts > /dev/null
sudo -n dscacheutil -flushcache; sudo -n killall -HUP mDNSResponder
APPIUM_HOME="$A/.appium" "$A/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level error:info > /dev/null 2>&1 &
AP=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done

# phone <short name> <device> <first port> <site> <levels> <minutes> [<more of the address>]
phone() {
  local TYPE UDID L CAPS ST
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next(t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]))" "$2")
  UDID=$(lim 180 xcrun simctl create "6H8Bk-$1" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$IOS") || { echo "no simulator for $2 with iOS $IOS" | tee -a "$OUT/device.txt"; return 3; }
  echo "$2 iOS $IOS $UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 180 xcrun simctl boot "$UDID"
  lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
  # A new simulator keeps the Mac busy for some minutes; the test waits for that to end, twenty minutes at most.
  for i in $(seq 80); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 40 ] && break; sleep 15; done
  # Without this Safari shows a warning in place of the test's website. A busy Mac may need more than one try.
  for i in 1 2 3 4; do lim 300 xcrun simctl keychain "$UDID" add-root-cert tls/ca.pem; ST=$?; echo "certificate, try $i: $ST at $(date -u +%T)" | tee -a "$OUT/device.txt"; [ $ST = 0 ] && break; sleep 20; done
  echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
  CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','appium:bundleId':'com.apple.mobilesafari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID")
  "$A/node_modules/.bin/tsx" e2e/upall/run.ts --browser safari --sites sites --out "$OUT" --prefix "$1" --port "$3" --site "$4" --levels "$5" --minutes "$6" --query "${7:-}" --key tls/key.pem --cert tls/cert.pem --caps "$CAPS"
  ST=$?
  echo "$1: exit $ST at $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 120 xcrun simctl shutdown "$UDID"
  return $ST
}
ST=0
[ -n "${LEVELS:-}" ] && { phone se 'iPhone SE (3rd generation)' 8765 new "$LEVELS" 170 || ST=$?; }
# A few heavy levels with HD on, which the address asks for as the switch would.
[ -n "${HD_LEVELS:-}" ] && { phone hd 'iPhone SE (3rd generation)' 8865 new "$HD_LEVELS" 45 '&quality=high' || ST=$?; }
[ -n "${I17_LEVELS:-}" ] && { phone i17 'iPhone 17' 8965 new "$I17_LEVELS" 60 || ST=$?; }
kill $AP $CKPID 2> /dev/null
sleep 20
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $ST
