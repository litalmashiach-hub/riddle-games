#!/bin/bash
# TEST ONLY (GuCYk, from XirwB's job.sh). Safari on simulated iPhones: screens.ts opens the screens of a website and takes pictures. No debugger is linked to Safari. Needs LANE and sites.tgz, and an installed workspace.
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
T=$(date +%s); [[ "$LANE" = [ad] ]] && for i in 1 2; do lim 1800 sudo -n xcodes runtimes install "iOS 15.5" 2>&1 | tail -n 5 >> "$OUT/runtime.txt"; xcrun simctl list runtimes | grep -q 'iOS 15.5' && break; done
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
  UDID=$(lim 180 xcrun simctl create "GuCYk $1 $2" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$2") || { echo "no simulator for $1 with iOS $2" | tee -a "$OUT/device.txt"; return 3; }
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
# screens <name of the results> <site> <which screens> [levels]: opened and pressed by the test script, no finger
screens() { "$A/node_modules/.bin/tsx" e2e/upall/screens.ts --browser safari --sites sites --site "$2" --out "$OUT" --prefix "$1" --port $PORT --do "$3" --levels "${4:-}" --key tls/key.pem --cert tls/cert.pem --caps "$CAPS"; echo "screens $1: exit $? at $(date -u +%T)" | tee -a "$OUT/device.txt"; PORT=$((PORT + 60)); fresh; }
ALL35=$(seq -s, 1 35); ALL35=${ALL35%,}
for v in base new all; do e2e/upall/put-gallery.sh "sites/$v" | tee -a "$OUT/RUN.txt"; done

SYS=15-5; case "$LANE" in b|c) SYS=26-5;; esac
if boot 'iPhone SE (3rd generation)' $SYS; then
  if [ "$LANE" = d ]; then
    # The mended site held sideways on iOS 15.5: in lane a the simulator refused to be turned a second time.
    screens new-side new sideways
    off
    # An older, lower phone: its page is under 500 points high upright, so it gets the sideways map and buttons without being turned.
    boot 'iPhone SE (1st generation)' 15-5 && screens new-se1 new map,about,rules && screens base-se1 base map,about,rules
  elif [ "$LANE" = c ]; then
    # Once more on iOS 26.5: in lane b Safari's own tip lay over the first site's pictures. It comes on the first pages only.
    screens warm new gallery,map,about
    screens base base gallery,map,about,rules,won,lost
    screens new new gallery,map,about,rules,won,lost
  else
    screens base base gallery,map,about,rules,won,lost,cannot
    screens new new gallery,map,about,rules,won,lost,cannot
    screens all all map,rules,endless,levels "$ALL35"
    screens base-side base sideways
    screens new-side new sideways
  fi
  off
fi
kill $AP $CKPID 2> /dev/null
sleep 20
find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit 0
