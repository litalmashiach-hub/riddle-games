#!/bin/bash
# TEST ONLY. shoot.sh <simulator name> <label>
# Boots one simulator, installs the built app, runs the UI test that launches it, and while the app's screenshot
# director holds each scene, takes pictures from the Mac with simctl at the simulator's full pixel size.
set -uo pipefail
SIM_NAME="$1"; LABEL="$2"
ROOT="$GITHUB_WORKSPACE"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/frames"
now() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }

UDID="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
name = sys.argv[1]
runtimes = json.load(sys.stdin)["devices"]
for runtime in sorted(runtimes, reverse=True):
    if "iOS" not in runtime: continue
    for d in runtimes[runtime]:
        if d["name"] == name:
            print(runtime, d["udid"]); sys.exit(0)
' "$SIM_NAME" | awk '{print $2}')"
if [ -z "$UDID" ]; then echo "No simulator named $SIM_NAME"; exit 1; fi
echo "Simulator: $SIM_NAME $UDID" | tee "$OUT/device.txt"
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/device.txt"
xcrun simctl list devices | awk -v u="$UDID" '/^-- /{r=$0} index($0,u){print "system: " r}' | tee -a "$OUT/device.txt"

APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
xcrun simctl boot "$UDID" 2>&1 | grep -v "current state: Booted" || true
xcrun simctl bootstatus "$UDID" > /dev/null
xcrun simctl install "$UDID" "$APP"
# What the simulator itself says about its screen.
xcrun simctl io "$UDID" enumerate 2>/dev/null | head -n 40 | tee -a "$OUT/device.txt" || true

# "lit:a,b;plain:a" becomes "lit-a,lit-b,plain-a", the scene names in the order the director brings them up.
NAMES="$(python3 -c 'import sys; print(",".join(p.split(":")[0]+"-"+s for p in sys.argv[1].split(";") for s in p.split(":")[1].split(",")))' "$VITE_SHOOT_PLAN")"
echo "scenes: $NAMES" | tee -a "$OUT/device.txt"
# Up to three tries: once the simulator didn't turn sideways in time, and the test ended before the first scene.
for TRY in 1 2 3; do
rm -rf "$OUT/result.xcresult" "$OUT/xc" "$OUT/test-log.txt"
TEST_RUNNER_SHOOT_OUT="$OUT" TEST_RUNNER_SHOOT_BUNDLE_ID="$BUNDLE_ID" TEST_RUNNER_SHOOT_ONLY="$NAMES" TEST_RUNNER_SHOOT_NO_HOST="${SHOOT_NO_HOST:-0}" \
xcodebuild test -project "$ROOT/apps/mobile/ios/StoreShots/StoreShots.xcodeproj" -scheme StoreShots \
  -destination "id=$UDID" -derivedDataPath "$ROOT/build/storeshots" \
  -parallel-testing-enabled NO -disable-concurrent-destination-testing \
  -resultBundlePath "$OUT/result.xcresult" > "$OUT/xcodebuild.log" 2>&1 &
XP=$!

# The Mac's pictures: when the UI test names a scene, two pictures with simctl, then say so.
while kill -0 "$XP" 2> /dev/null; do
  CUR="$(cat "$OUT/current" 2> /dev/null || true)"
  if [ -n "$CUR" ] && [ "$CUR" != "done" ] && [ ! -f "$OUT/host-done-$CUR" ]; then
    mkdir -p "$OUT/frames/$CUR"
    for N in 00 01; do
      xcrun simctl io "$UDID" screenshot --type=png --mask=ignored "$OUT/frames/$CUR/$N.png" > /dev/null 2>&1 && echo "$(now) $CUR $N.png" >> "$OUT/frames.txt"
    done
    touch "$OUT/host-done-$CUR"
  fi
  sleep 0.5
done
wait "$XP"; echo "xcodebuild test exit code: $?"
cat "$OUT/test-log.txt" 2> /dev/null
if grep -q "done marker: true" "$OUT/test-log.txt" 2> /dev/null; then break; fi
echo "Try $TRY didn't reach the end." | tee -a "$OUT/device.txt"
done
grep -E "Test Case|Executed|\*\* TEST|error:" "$OUT/xcodebuild.log" | head -n 20
tail -n 80 "$OUT/xcodebuild.log" > "$OUT/xcodebuild-tail.txt"
xcrun simctl shutdown "$UDID" || true
grep -q "done marker: true" "$OUT/test-log.txt" || { echo "Not every scene was taken"; exit 1; }
