#!/bin/bash
# TEST ONLY (branch test/ios-touch-clock-1pfFc, never for merging). On a hosted Mac, after the app was built:
# boots one iPhone simulator, then runs the touch-clock probe in Mobile Safari and in the app. Readings go to the
# log (lines "TC|") and to out/.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out"
mkdir -p "$OUT"
HERE="$ROOT/e2e/ios-touch-clock"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')

# The newest iOS runtime, and an iPhone on it (a Pro if there is one).
read -r RT UDID NAME <<< "$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
rts=sorted([k for k in d if 'iOS' in k], key=lambda k:[int(x) for x in k.split('iOS-')[1].split('-')], reverse=True)
for rt in rts:
  ph=[x for x in d[rt] if x['name'].startswith('iPhone')]
  pro=[x for x in ph if ' Pro' in x['name'] and 'Max' not in x['name']]
  pick=(pro or ph)
  if pick:
    print(rt, pick[-1]['udid'], pick[-1]['name'].replace(' ','_')); break")"
echo "device: $NAME ($UDID) on $RT" | tee "$OUT/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
xcrun simctl install "$UDID" "$APP"
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/device.txt"

npm --prefix "$HERE" install --no-audit --no-fund > "$OUT/npm.txt" 2>&1 || { tail -20 "$OUT/npm.txt"; exit 1; }
export APPIUM_HOME="$HERE/.appium"
"$HERE/node_modules/.bin/appium" driver install xcuitest@12.22.8 > "$OUT/driver.txt" 2>&1 || tail -20 "$OUT/driver.txt"
"$HERE/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done

# Mobile Safari: the probe page served by this Mac (the simulator shares its network).
python3 -m http.server 8765 --bind 127.0.0.1 --directory "$ROOT/probe-web" > "$OUT/http.txt" 2>&1 &
HTTPPID=$!
sleep 2
echo "== Mobile Safari"
timeout 2400 "$HERE/node_modules/.bin/tsx" "$HERE/run.ts" --target safari --url "http://127.0.0.1:8765/" --udid "$UDID" --out "$OUT/safari"
echo "safari part ended with status $?"
xcrun simctl terminate "$UDID" com.apple.mobilesafari || true

echo "== The app (Release build of this branch's game)"
timeout 3000 "$HERE/node_modules/.bin/tsx" "$HERE/run.ts" --target app --bundle-id "$BUNDLE" --udid "$UDID" --out "$OUT/app"
echo "app part ended with status $?"

kill $APPIUMPID $HTTPPID 2> /dev/null
gzip -f "$OUT/appium.txt" 2> /dev/null
exit 0
