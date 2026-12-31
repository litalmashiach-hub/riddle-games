#!/bin/bash
# TEST ONLY (XirwB, from WCafr's job.sh). Safari on simulated iPhones with an old iOS: look.ts opens every level of a website and takes pictures,
# run.ts wins levels by touch through Appium. No debugger is linked to Safari. Needs LANE and sites.tgz, and an installed workspace.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
LABEL="$LANE"; OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/crashes" sites tls
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
[ -d /Applications/Xcode_26.6.app ] && sudo -n xcode-select -s /Applications/Xcode_26.6.app
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command>
# What there is so far goes to the results branch every four minutes, in case the Mac is lost.
bash -c 'while sleep 240; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/upall/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
# Apple's own old system, by xcodes, without a sign-in.
T=$(date +%s); for i in 1 2; do lim 1800 sudo -n xcodes runtimes install "iOS 15.5" 2>&1 | tail -n 5 >> "$OUT/runtime.txt"; xcrun simctl list runtimes | grep -q 'iOS 15.5' && break; done
echo "iOS 15.5 took $(( $(date +%s) - T )) s" | tee -a "$OUT/runtime.txt"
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

UDID=""; CAPS=""; PORT=8765
# boot <device> <system, such as 15-5>
boot() {
  local TYPE L
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next(t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]))" "$1")
  UDID=$(lim 180 xcrun simctl create "XirwB $1 $2" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$2") || { echo "no simulator for $1 with iOS $2" | tee -a "$OUT/device.txt"; return 3; }
  echo "$1 iOS $2 $UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 180 xcrun simctl boot "$UDID"
  lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
  lim 120 xcrun simctl keychain "$UDID" add-root-cert tls/ca.pem
  echo "certificate trusted: $?" | tee -a "$OUT/device.txt"
  # A new simulator keeps the Mac busy for some minutes; the test waits for that to end, fifteen minutes at most.
  for i in $(seq 60); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 40 ] && break; sleep 15; done
  echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
  CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','appium:bundleId':'com.apple.mobilesafari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID")
}
off() { lim 120 xcrun simctl shutdown "$UDID"; }
fresh() { lim 90 xcrun simctl terminate "$UDID" com.apple.mobilesafari > /dev/null 2>&1; sleep 5; }
# look <name of the results> <site> <levels> <minutes> [more]: every level opened, no touch
look() { local N=$1 S=$2 LV=$3 M=$4; shift 4; "$A/node_modules/.bin/tsx" e2e/upall/look.ts --browser safari --sites sites --site "$S" --out "$OUT" --prefix "$N" --port $PORT --levels "$LV" --minutes "$M" --key tls/key.pem --cert tls/cert.pem --caps "$CAPS" "$@"; echo "look $N: exit $? at $(date -u +%T)" | tee -a "$OUT/device.txt"; PORT=$((PORT + 60)); fresh; }
# win <name of the results> <site> <levels> <minutes>: by touch
win() { "$A/node_modules/.bin/tsx" e2e/upall/run.ts --browser safari --sites sites --site "$2" --out "$OUT" --prefix "$1" --port $PORT --levels "$3" --minutes "$4" --key tls/key.pem --cert tls/cert.pem --caps "$CAPS"; echo "win $1: exit $? at $(date -u +%T)" | tee -a "$OUT/device.txt"; PORT=$((PORT + 60)); fresh; }
UPTO30=1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,20,21,22,23,24,25,26,27,29,30

if [ "$LANE" = a ]; then
  # The version that waits (9540113) and today's website (b640272).
  if boot 'iPhone SE (3rd generation)' 15-5; then
    look launch launch "19,28,$UPTO30,31,32,33,34,35" 75
    look live live "19,28,$UPTO30" 65
    off
  fi
else
  # The first update with all its saved repairs and this one; the wins by touch; the older, smaller phone; and iOS 26.5 for the same look.
  if boot 'iPhone SE (3rd generation)' 15-5; then
    look patched patched "19,28,$UPTO30,31,32,33,34,35" 75
    win patched patched 19,28 40
    look alone alone 19,28 10 --first no
    look base base 19,28 10 --first no
    off
  fi
  if boot 'iPhone SE (1st generation)' 15-5; then
    look small patched 19,28,1 10
    win small patched 19 25
    off
  fi
  if boot 'iPhone SE (3rd generation)' 26-5; then
    look now-base base 19,28 10 --compare yes
    look now-alone alone 19,28 10 --first no
    off
  fi
fi
kill $AP $CKPID 2> /dev/null
sleep 20
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit 0
