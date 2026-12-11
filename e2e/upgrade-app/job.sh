#!/bin/bash
# TEST ONLY (branch test/upgrade-app-U1YUm). The update in place, in an iPhone simulator: install the launch app (1.0),
# play on it, end it, install the first update over it (same bundle id, so its data stays), start it and read what
# survived; then start it once more. Needs old.tgz and new.tgz (build.sh) beside the repository root.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out"; mkdir -p "$OUT"; export OUT
D="$ROOT/e2e/upgrade-app"
npm --prefix "$D" install --no-audit --no-fund > "$OUT/npm.txt" 2>&1
export APPIUM_HOME="$D/.appium"
"$D/node_modules/.bin/appium" driver install xcuitest@12.22.8 > "$OUT/driver.txt" 2>&1
mkdir -p old new
tar -xzf old.tgz -C old; tar -xzf new.tgz -C new
BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' old/App.app/Info.plist)
for v in old new; do echo "$v: $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' $v/App.app/Info.plist) $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' $v/App.app/Info.plist) ($(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' $v/App.app/Info.plist))"; done | tee "$OUT/apps.txt"
UDID=""
for N in "$SIM" "iPhone 17" "iPhone 16" "iPhone 16e"; do
  UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
for rt in sorted(d, reverse=True):
  for x in d[rt]:
    if x['name']=='$N': print(x['udid']); sys.exit()")
  [ -n "$UDID" ] && { SIMNAME="$N"; break; }
done
[ -z "$UDID" ] && { echo "no simulator"; xcrun simctl list devices available; exit 1; }
echo "device $SIMNAME $UDID" | tee "$OUT/device.txt"
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
"$D/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
export CAPS=$(python3 -c "
import json
print(json.dumps({
 'platformName':'iOS','appium:automationName':'XCUITest','appium:udid':'$UDID','appium:bundleId':'$BUNDLE',
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1800000,'appium:wdaConnectionTimeout':1800000,
 'appium:webviewConnectTimeout':120000,'appium:includeSafariInWebviews':False,'appium:autoWebview':False,
 'appium:showXcodeLog':False,'appium:waitForIdleTimeout':0,'appium:skipLogCapture':True,
 'appium:webviewConnectRetries':20,'appium:additionalWebviewBundleIds':['*'],'appium:forceAppLaunch':True
}))")
container() { echo "== $1: data container $(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>&1)"; ls -la "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)/Library" 2>&1 | head -20; find "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)/Library" -path '*LocalStorage*' -o -path '*Preferences*' 2> /dev/null | head -20; }
STATUS=0
xcrun simctl install "$UDID" old/App.app
container "1.0 installed" | tee -a "$OUT/containers.txt"
node "$D/play.mjs" old || STATUS=1
xcrun simctl terminate "$UDID" "$BUNDLE" || true
sleep 5
container "1.0 played, ended" | tee -a "$OUT/containers.txt"
plutil -p "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)/Library/Preferences/$BUNDLE.plist" > "$OUT/userdefaults-before-update.txt" 2>&1
# The update in place: the same bundle id installed over the running install, as the App Store does.
xcrun simctl install "$UDID" new/App.app
container "update installed" | tee -a "$OUT/containers.txt"
node "$D/play.mjs" new || STATUS=1
xcrun simctl terminate "$UDID" "$BUNDLE" || true
sleep 5
node "$D/play.mjs" again || STATUS=1
xcrun simctl terminate "$UDID" "$BUNDLE" || true
plutil -p "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)/Library/Preferences/$BUNDLE.plist" > "$OUT/userdefaults-after-update.txt" 2>&1
kill $APPIUMPID 2> /dev/null
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
exit $STATUS
