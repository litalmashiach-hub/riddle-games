#!/bin/bash
# TEST ONLY. One simulator iPhone, Appium, and the visits (run.ts) in Mobile Safari. Needs LABEL, SIM, sites.tgz.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT" sites
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; xcodebuild -version; sw_vers; } > "$OUT/RUN.txt"
UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
for rt in sorted([k for k in d if 'iOS' in k], key=lambda k:[int(x) for x in k.split('iOS-')[1].split('-')], reverse=True):
  for x in d[rt]:
    if x['name']==sys.argv[1]: print(x['udid']); sys.exit()" "$SIM")
if [ -z "$UDID" ]; then
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; t=[t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]]; print(t[0] if t else '')" "$SIM")
  for RT in $(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(' '.join(x['identifier'] for x in sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')], reverse=True)))"); do
    UDID=$(xcrun simctl create "$SIM" "$TYPE" "$RT") && break
  done
fi
[ -z "$UDID" ] && { echo "no simulator for $SIM"; exit 1; }
echo "device $SIM: $UDID" | tee "$OUT/device.txt"
xcrun simctl list devices -j | python3 -c "
import json,sys
for rt,ds in json.load(sys.stdin)['devices'].items():
  for x in ds:
    if x['udid']==sys.argv[1]: print(x['name'], rt)" "$UDID" | tee -a "$OUT/device.txt"
T0=$(date +%s)
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
echo "booted in $(( $(date +%s) - T0 )) s" | tee -a "$OUT/device.txt"

npm --prefix e2e/app install --no-audit --no-fund > "$OUT/npm.txt" 2>&1 || { tail -20 "$OUT/npm.txt"; exit 1; }
[ -e e2e/safari/node_modules ] || ln -s ../app/node_modules e2e/safari/node_modules
export APPIUM_HOME="$ROOT/e2e/app/.appium"
e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8
e2e/app/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
# What there is so far goes to the results branch every six minutes, in case the Mac is lost.
bash -c 'while sleep 360; do e2e/app/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
CKPID=$!
CAPS=$(python3 -c "
import json,sys
print(json.dumps({'platformName':'iOS','browserName':'Safari','appium:automationName':'XCUITest','appium:udid':sys.argv[1],
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1800000,'appium:wdaConnectionTimeout':1800000,
 'appium:webviewConnectTimeout':120000,'appium:webviewConnectRetries':20,'appium:nativeWebScreenshot':True,'appium:waitForIdleTimeout':0,
 'appium:safariInitialUrl':'http://127.0.0.1:4190/blank.html'}))" "$UDID")
e2e/app/node_modules/.bin/tsx e2e/safari/run.ts --browser safari --fps "${FPS:-6}" --old sites/old --new sites/new --out "$OUT" --caps "$CAPS"
STATUS=$?
kill $APPIUMPID $CKPID 2> /dev/null
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $STATUS
