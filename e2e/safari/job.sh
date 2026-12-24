#!/bin/bash
# TEST ONLY (EQM4J). One simulated iPhone 17 Pro with iOS 27, Appium, and ios27.ts in Mobile Safari. Needs PART (ended or taps), LABEL, IOS (27-2 or 27-0), sites.tgz.
# If Safari can't be driven at all (exit 3), the newest Appium is tried, and then the other iOS 27.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT" sites
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; sw_vers; ls -d /Applications/Xcode*; xcrun simctl list runtimes; grep -o 'index-[A-Za-z0-9_-]*\.js' sites/old/index.html sites/new/index.html; } > "$OUT/RUN.txt"
sudo -n mdutil -a -i off > /dev/null 2>&1 # no Spotlight indexing beside the test
# What there is so far goes to the results branch every five minutes, in case the Mac is lost.
bash -c 'while sleep 300; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/app/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command>

one() { # one <ios> <a|b: which Appium>
  local ios=$1 set=$2 DIR DRV TYPE UDID AP CAPS ST X L
  X="/Applications/Xcode_${ios/-/.}.app"
  [ -d "$X" ] && sudo -n xcode-select -s "$X"
  echo "---- iOS $ios, Appium set $set, $(xcodebuild -version | tr '\n' ' ')" | tee -a "$OUT/device.txt"
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; t={x['name']:x['identifier'] for x in json.load(sys.stdin)['devicetypes']}; print(t.get('iPhone 17 Pro') or t.get('iPhone 17') or t['iPhone 17e'])")
  UDID=$(lim 180 xcrun simctl create "EQM4J $ios $set" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$ios") || return 3
  echo "$TYPE $UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 180 xcrun simctl boot "$UDID"
  lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
  # A new simulator keeps the Mac busy for some minutes; the test waits for that to end, ten minutes at most.
  for i in $(seq 40); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 12 ] && break; sleep 15; done
  echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
  if [ "$set" = a ]; then
    DIR=e2e/app; DRV=xcuitest@12.22.8
  else
    DIR=e2e/app4; DRV=xcuitest@13.13.1
    mkdir -p $DIR
    echo '{"name":"app4","private":true,"dependencies":{"appium":"4.1.0"}}' > $DIR/package.json
  fi
  if [ ! -x $DIR/node_modules/.bin/appium ]; then
    npm --prefix $DIR install --no-audit --no-fund > "$OUT/npm-$set.txt" 2>&1 || { tail -20 "$OUT/npm-$set.txt"; return 3; }
  fi
  [ -e e2e/safari/node_modules ] || ln -s ../app/node_modules e2e/safari/node_modules
  export APPIUM_HOME="$ROOT/$DIR/.appium"
  $DIR/node_modules/.bin/appium driver install $DRV >> "$OUT/npm-$set.txt" 2>&1
  $DIR/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
  AP=$!
  for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
  CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','browserName':'Safari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,
 'appium:webviewConnectTimeout':120000,'appium:webviewConnectRetries':20,'appium:nativeWebScreenshot':True,'appium:showSafariConsoleLog':True,'appium:waitForIdleTimeout':0,
}))" "$UDID")
  e2e/app/node_modules/.bin/tsx e2e/safari/ios27.ts --part "$PART" --browser safari --fps "${FPS:-6}" --old sites/old --new sites/new --out "$OUT" --minutes "${MINUTES:-140}" --caps "$CAPS"
  ST=$?
  kill $AP 2> /dev/null
  sleep 3
  mkdir -p "$OUT/crashes"
  find ~/Library/Logs/DiagnosticReports -newer "$OUT/RUN.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'WebDriverAgent*' \) -size -2000k -exec cp {} "$OUT/crashes/" \; 2> /dev/null
  echo "exit $ST at $(date -u +%T)" | tee -a "$OUT/device.txt"
  if [ $ST = 3 ]; then
    gzip -c "$OUT/appium.txt" > "$OUT/appium-$ios-$set.txt.gz"
    rm -f "$OUT/appium.txt"
    lim 60 xcrun simctl shutdown "$UDID"
  fi
  return $ST
}

OTHER=27-0
[ "$IOS" = 27-0 ] && OTHER=27-2
one "$IOS" a; S=$?
[ $S = 3 ] && { one "$IOS" b; S=$?; }
[ $S = 3 ] && { one "$OTHER" a; S=$?; }
kill $CKPID 2> /dev/null
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $S
