#!/bin/bash
# TEST ONLY. run.sh <simulator name> <label> <reduce motion 0|1>
# Boots one simulator, sets Reduce Motion before the app launches, installs the built app, and runs the focus probe.
# Output in $GITHUB_WORKSPACE/out/<label>.
set -uo pipefail
SIM_NAME="$1"; LABEL="$2"; RM="$3"
ROOT="$GITHUB_WORKSPACE"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT"
UDID="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
name = sys.argv[1]
runtimes = json.load(sys.stdin)["devices"]
for runtime in sorted(runtimes, reverse=True):
    if "iOS" not in runtime: continue
    for d in runtimes[runtime]:
        if d["name"] == name:
            print(d["udid"]); sys.exit(0)
' "$SIM_NAME")"
if [ -z "$UDID" ]; then echo "No simulator named $SIM_NAME"; exit 1; fi
echo "Simulator: $SIM_NAME $UDID, reduce motion $RM" | tee "$OUT/device.txt"
xcrun simctl shutdown "$UDID" 2>/dev/null || true
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" > /dev/null
if [ "$RM" = 1 ]; then V=true; else V=false; fi
xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility ReduceMotionEnabled -bool $V 2>&1 | tee -a "$OUT/device.txt"
xcrun simctl shutdown "$UDID"; xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" > /dev/null
echo "ReduceMotionEnabled now: $(xcrun simctl spawn "$UDID" defaults read com.apple.Accessibility ReduceMotionEnabled 2>&1)" | tee -a "$OUT/device.txt"
xcrun simctl list runtimes | grep iOS | tee -a "$OUT/device.txt"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"
TEST_RUNNER_PROBE_OUT="$OUT" TEST_RUNNER_PROBE_PASS="$LABEL" TEST_RUNNER_PROBE_BUNDLE_ID="$BUNDLE_ID" \
xcodebuild test -project "$ROOT/apps/mobile/ios/FocusProbe/FocusProbe.xcodeproj" -scheme FocusProbe \
  -destination "id=$UDID" -derivedDataPath "$ROOT/build/focusprobe" \
  -parallel-testing-enabled NO -disable-concurrent-destination-testing \
  -resultBundlePath "$OUT/result.xcresult" > "$OUT/xcodebuild.log" 2>&1 &
XP=$!
LIMIT="${PROBE_LIMIT:-1800}"
( sleep "$LIMIT"; if kill -0 "$XP" 2>/dev/null; then echo "WATCHDOG: stopped after $LIMIT s" | tee -a "$OUT/device.txt"; kill "$XP"; sleep 5; pkill -f xcodebuild; fi ) &
WD=$!
wait "$XP"; echo "xcodebuild test exit code: $?" | tee -a "$OUT/device.txt"
kill "$WD" 2>/dev/null || true
cat "$OUT/test-log.txt" 2> /dev/null
grep -E "Test Case|Executed|\*\* TEST|error:" "$OUT/xcodebuild.log" | head -n 20
tail -n 120 "$OUT/xcodebuild.log" > "$OUT/xcodebuild-tail.txt"
xcrun simctl shutdown "$UDID" || true
