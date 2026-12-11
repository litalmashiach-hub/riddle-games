#!/bin/bash
# TEST ONLY (branches test/smart-invert-JBSTL and test/smart-invert-fix-JBSTL), never for merging. On one iPhone simulator: screenshots of the map,
# About and settings, and four 3D levels with Smart Invert off, then on (set in the simulator's accessibility
# preferences, then a reboot), each with the ways to keep the 3D view true that the test build can switch on.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/out/smart-invert"; mkdir -p "$OUT/shots"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
WANT="${SIM:-iPhone 17 Pro}"
UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
best=''
for rt in sorted(d, reverse=True):
  for x in d[rt]:
    if x['name']=='$WANT': print(x['udid']); sys.exit()
    if not best and x['name'].startswith('iPhone') and 'iOS' in rt: best=x['udid']
print(best)")
[ -z "$UDID" ] && { echo "no iPhone simulator"; exit 1; }
xcrun simctl list devices | grep "$UDID" | tee "$OUT/device.txt"

boot() { xcrun simctl boot "$UDID" 2>/dev/null || true; xcrun simctl bootstatus "$UDID" -b > /dev/null; sleep 10; }
shot() { xcrun simctl io "$UDID" screenshot --type=png "$OUT/shots/$1.png" > /dev/null 2>&1 || echo "screenshot $1 failed"; }
probe_file() { echo "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)/Documents/probe.txt"; }

# One screen: start the app afresh on it, wait for the scene, screenshot, keep what the page said.
screen() {
  local mode="$1" variant="$2" name="$3" hash="$4" wait="$5"
  xcrun simctl terminate "$UDID" "$BUNDLE" > /dev/null 2>&1
  rm -f "$(probe_file)"
  xcrun simctl launch "$UDID" "$BUNDLE" -probeHash "$hash" -probeVariant "$variant" -probeGo 1 > /dev/null
  sleep "$wait"
  shot "$mode-$name-$variant"
  echo "== $mode $name $variant" >> "$OUT/probe.txt"
  cat "$(probe_file)" >> "$OUT/probe.txt" 2>/dev/null || echo "(no probe file)" >> "$OUT/probe.txt"
  tail -n 2 "$OUT/probe.txt"
}

settings_shot() {
  xcrun simctl terminate "$UDID" com.apple.Preferences > /dev/null 2>&1
  xcrun simctl launch "$UDID" com.apple.Preferences > /dev/null; sleep 6; shot "$1-settings-app"
  xcrun simctl terminate "$UDID" com.apple.Preferences > /dev/null 2>&1
}

SCREENS=(
  "map|#/|25"
  "about|#/about|20"
  "level01|#/level/wolf-two-sheep|45"
  "level12|#/level/twelve-coins|45"
  "level17|#/level/moonbeam-mirrors|45"
  "level31|#/level/last-acorn|45"
)
round() {
  local mode="$1"; shift
  for v in "$@"; do
    for s in "${SCREENS[@]}"; do IFS='|' read -r n h w <<< "$s"; screen "$mode" "$v" "$n" "$h" "$w"; done
  done
}

boot
xcrun simctl ui "$UDID" appearance > "$OUT/appearance.txt" 2>&1
xcrun simctl install "$UDID" "$APP"
xcrun simctl spawn "$UDID" defaults read com.apple.Accessibility > "$OUT/ax-before.txt" 2>&1
settings_shot off
round off none

# Smart Invert on. First as the Settings app does it, through the system's accessibility library, from the test
# build itself; then, if UIKit still says off, by touches in the Settings app (Appium).
on_now() { grep -q "uikitInvert=true" "$OUT/probe.txt"; }
check() { screen on none "check-$1" "#/" 20; }
xcrun simctl terminate "$UDID" "$BUNDLE" > /dev/null 2>&1
rm -f "$(probe_file)"
xcrun simctl launch "$UDID" "$BUNDLE" -probeSetInvert 1 > /dev/null; sleep 20
echo "== set by library" >> "$OUT/probe.txt"; cat "$(probe_file)" >> "$OUT/probe.txt" 2>/dev/null
check library
if ! on_now; then xcrun simctl shutdown "$UDID"; boot; check library-reboot; fi
if ! on_now; then
  npm --prefix "$ROOT/e2e/app" install --no-audit --no-fund > "$OUT/npm.txt" 2>&1
  export APPIUM_HOME="$ROOT/e2e/app/.appium"
  "$ROOT/e2e/app/node_modules/.bin/appium" driver install xcuitest@12.22.8 > "$OUT/driver.txt" 2>&1
  "$ROOT/e2e/app/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log "$OUT/appium.txt" > /dev/null 2>&1 &
  APPIUMPID=$!
  for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
  node "$ROOT/e2e/app/smart-invert-settings.mjs" "$UDID" "$OUT"
  kill $APPIUMPID 2>/dev/null
  gzip -f "$OUT/appium.txt" 2>/dev/null
  check settings
fi
xcrun simctl spawn "$UDID" defaults read com.apple.Accessibility > "$OUT/ax-after.txt" 2>&1
on_now && echo "SMART INVERT IS ON" || echo "SMART INVERT STILL OFF"
settings_shot on
if on_now; then round on none nofix; else echo "skipped the on round: Smart Invert never came on"; fi

echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
find ~/Library/Logs/DiagnosticReports -name 'App*' -newer "$OUT/device.txt" -exec cp {} "$OUT/" \; 2>/dev/null
ls "$OUT/shots" | wc -l
