#!/bin/bash
# TEST ONLY (MuEH4, from KagGf's, from 89joR's job.sh). One simulated iPhone after the other, Appium for the touches, and newcomer.ts in Mobile Safari with no debugger linked.
# Needs IOS (such as 27-2 or 26-5), LANE, SHORT, DEVICE, ORDER and sites.tgz, and an installed workspace. Phones are at the end.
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

# phone <short name> <device>
phone() {
  local TYPE UDID L CAPS ST
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next(t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]))" "$2")
  UDID=$(lim 180 xcrun simctl create "MuEH4-$1" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$IOS") || { echo "no simulator for $2 with iOS $IOS" | tee -a "$OUT/device.txt"; return 3; }
  echo "$2 iOS $IOS $UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 180 xcrun simctl boot "$UDID"
  lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
  lim 120 xcrun simctl keychain "$UDID" add-root-cert tls/ca.pem
  echo "certificate trusted: $?" | tee -a "$OUT/device.txt"
  # A new simulator keeps the Mac busy for some minutes; the test waits for that to end, twenty minutes at most.
  for i in $(seq 80); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 40 ] && break; sleep 15; done
  echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
  CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','appium:bundleId':'com.apple.mobilesafari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID")
  # What WebKit itself says of each tap: a tap that it doesn't turn into a click may leave its reason here.
  # Something ends the stream while the test starts (seen in both lanes of the first run), so it is started again each time.
  bash -c 'while :; do echo "=== stream starts $(date -u +%T)"; xcrun simctl spawn "$0" log stream --style compact --level debug --predicate "subsystem == \"com.apple.WebKit\" AND (category == \"ViewGestures\" OR category == \"ContentObservation\" OR category == \"PointerEvents\")"; sleep 1; done' "$UDID" > "$OUT/webkit-$1.log" 2>&1 &
  local LOG=$! N=$1
  # The first update as it is and with the mend, on the same phone in the same run, in the lane's own order. Safari starts anew for each. A play that
  # breaks off before both levels were lost five times (in the first run Safari's page stopped answering on the map) is played once more.
  local PORT=8765 V T MORE; ST=0
  # MuEH4: 'moving' has the black-scene patch and the still-water patch, 'still' only the first. On 'moving' both levels are lost six times, watched, turned
  # by finger and searched; then both sites are played without this test's limit on frames, for the drawings a second and the films.
  for V in $ORDER; do
    MORE="--plain 15,24"; [ "$V" = moving ] && MORE="--levels 24,15 --loss-max 80 --watch-loss 6 --only-loss yes --lab water --cams e2e/upall/cams.json --seed $SEED --plain 15,24 --context yes"
    for T in "" -again; do
      "$A/node_modules/.bin/tsx" e2e/upall/newcomer.ts --browser safari --sites sites --site "$V" --out "$OUT" --prefix "$N-$V$T" --port "$PORT" --minutes 50 --key tls/key.pem --cert tls/cert.pem --caps "$CAPS" --plan open $MORE
      PORT=$((PORT + 50))
      lim 90 xcrun simctl terminate "$UDID" com.apple.mobilesafari; sleep 10
      grep -q 'PLAIN L24 page errors' "$OUT/$N-$V$T-run-log.txt" && { [ "$V" = still ] || [ "$(grep -c 'loss: watch 6:' "$OUT/$N-$V$T-run-log.txt")" -ge 2 ]; } && continue 2
      echo "$N $V$T: broke off, $(date -u +%T)" | tee -a "$OUT/device.txt"
    done
    ST=1
  done
  kill $LOG 2> /dev/null
  echo "$N: exit $ST at $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 120 xcrun simctl shutdown "$UDID"
  return $ST
}
phone "$SHORT" "$DEVICE"
ST=$?
kill $AP $CKPID 2> /dev/null
sleep 20
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $ST
