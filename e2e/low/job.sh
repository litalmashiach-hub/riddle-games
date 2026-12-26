#!/bin/bash
# TEST ONLY (8Rhki). One simulated iPhone after another, Appium for the touches, and run.ts in Mobile Safari with no debugger linked.
# Needs LABEL, IOS (such as 27-2 or 26-5), DEVICES ("name=levels;name=levels") and site.tgz.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT"
OUT="$ROOT/out/$LABEL"; mkdir -p "$OUT" site; tar -xzf site.tgz -C site
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
X="/Applications/Xcode_${IOS/-/.}.app"; [ -d "$X" ] && sudo -n xcode-select -s "$X"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; sw_vers; xcodebuild -version; xcrun simctl list runtimes; sysctl -n hw.ncpu hw.memsize; grep -o 'index-[A-Za-z0-9_-]*\.js' site/index.html; } > "$OUT/RUN.txt"
xcrun simctl list runtimes -j | python3 -c "import json,sys; [print(r['name'], '|', ', '.join(d['name'] for d in r.get('supportedDeviceTypes',[]) if 'iPhone' in d['name'])) for r in json.load(sys.stdin)['runtimes'] if 'iOS' in r['name']]" >> "$OUT/RUN.txt"
sudo -n mdutil -a -i off > /dev/null 2>&1
bash -c 'while sleep 240; do { date -u +%T; uptime; } >> "$0/load.txt"; e2e/app/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; }
( npm --prefix e2e/app install --no-audit --no-fund && APPIUM_HOME="$ROOT/e2e/app/.appium" e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8 ) > "$OUT/npm.txt" 2>&1
[ -e e2e/low/node_modules ] || ln -s ../app/node_modules e2e/low/node_modules
APPIUM_HOME="$ROOT/e2e/app/.appium" e2e/app/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level error:info > /dev/null 2>&1 &
AP=$!
IFS=';' read -ra ALL <<< "$DEVICES"
PORT=8765
for one in "${ALL[@]}"; do
  DEVICE="${one%%=*}"; LEVELS="${one##*=}"; D="$OUT/$(echo "$DEVICE" | tr -cs 'A-Za-z0-9' '-' | sed 's/-*$//')"; mkdir -p "$D"
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next((t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]),''))" "$DEVICE")
  UDID=$(lim 180 xcrun simctl create "low-8Rhki" "$TYPE" "com.apple.CoreSimulator.SimRuntime.iOS-$IOS" 2>> "$OUT/device.txt") || { echo "NO SIMULATOR for $DEVICE, iOS $IOS" | tee -a "$OUT/device.txt"; continue; }
  echo "$DEVICE iOS $IOS $UDID $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 180 xcrun simctl boot "$UDID"; lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
  for i in $(seq 60); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 40 ] && break; sleep 15; done
  echo "booted, load $(sysctl -n vm.loadavg), $(date -u +%T)" | tee -a "$OUT/device.txt"
  for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
  CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','appium:bundleId':'com.apple.mobilesafari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1200000,'appium:wdaConnectionTimeout':1200000,'appium:simulatorStartupTimeout':600000,'appium:waitForIdleTimeout':0}))" "$UDID")
  e2e/app/node_modules/.bin/tsx e2e/low/run.ts --browser safari --site site --out "$D" --port $PORT --minutes "${MINUTES:-50}" --levels "$LEVELS" --caps "$CAPS"
  echo "exit $? at $(date -u +%T)" | tee -a "$OUT/device.txt"
  lim 120 xcrun simctl shutdown "$UDID"; PORT=$((PORT + 1))
done
kill $AP $CKPID 2> /dev/null
gzip -f "$OUT/appium.txt" 2> /dev/null
exit 0
