#!/bin/bash
# TEST ONLY (task AG1EP). audit.sh <simulator name> <label> <content size> <reduce motion 0|1> <side> <bold 0|1> <contrast 0|1> <shapes 0|1>
# Boots one simulator, sets the system text size (and Reduce Motion, if the simulator takes it), installs the built
# app, and runs the UI test that audits each screen. Output in $GITHUB_WORKSPACE/out/<label>.
set -uo pipefail
SIM_NAME="$1"; LABEL="$2"; SIZE="$3"; RM="$4"; SIDE="${5:-left}"; BOLD="${6:-0}"; CONTRAST="${7:-0}"; SHAPES="${8:-0}"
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
echo "Simulator: $SIM_NAME $UDID, content size $SIZE, reduce motion $RM, held $SIDE" | tee "$OUT/device.txt"
xcrun simctl shutdown "$UDID" 2>/dev/null || true
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" > /dev/null
if [ "$RM" = 1 ]; then V=true; else V=false; fi
xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility ReduceMotionEnabled -bool $V 2>&1 | tee -a "$OUT/device.txt"
b() { if [ "$1" = 1 ]; then echo true; else echo false; fi; }
# Bold Text, Increase Contrast, Button Shapes: written before the reboot, so every process reads them at start.
xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility EnhancedTextLegibilityEnabled -bool "$(b "$BOLD")" 2>&1 | tee -a "$OUT/device.txt"
xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility DarkenSystemColors -bool "$(b "$CONTRAST")" 2>&1 | tee -a "$OUT/device.txt"
xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility ButtonShapesEnabled -bool "$(b "$SHAPES")" 2>&1 | tee -a "$OUT/device.txt"
# Reboot so the setting is read at start.
xcrun simctl shutdown "$UDID"; xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" > /dev/null
xcrun simctl ui "$UDID" content_size "$SIZE" 2>&1 | tee -a "$OUT/device.txt"
if [ "$CONTRAST" = 1 ]; then IC=enabled; else IC=disabled; fi
xcrun simctl ui "$UDID" increase_contrast "$IC" 2>&1 | tee -a "$OUT/device.txt"
echo "increase_contrast now: $(xcrun simctl ui "$UDID" increase_contrast 2>&1)" | tee -a "$OUT/device.txt"
for k in EnhancedTextLegibilityEnabled DarkenSystemColors ButtonShapesEnabled; do
  echo "$k now: $(xcrun simctl spawn "$UDID" defaults read com.apple.Accessibility "$k" 2>&1)" | tee -a "$OUT/device.txt"
done
echo "content_size now: $(xcrun simctl ui "$UDID" content_size 2>&1)" | tee -a "$OUT/device.txt"
echo "ReduceMotionEnabled now: $(xcrun simctl spawn "$UDID" defaults read com.apple.Accessibility ReduceMotionEnabled 2>&1)" | tee -a "$OUT/device.txt"
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/device.txt"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"
TEST_RUNNER_AUDIT_OUT="$OUT" TEST_RUNNER_AUDIT_ORIENTATION="$SIDE" TEST_RUNNER_AUDIT_BUNDLE_ID="$BUNDLE_ID" \
xcodebuild test -project "$ROOT/apps/mobile/ios/A11yAudit/A11yAudit.xcodeproj" -scheme A11yAudit \
  -destination "id=$UDID" -derivedDataPath "$ROOT/build/a11yaudit" \
  -parallel-testing-enabled NO -disable-concurrent-destination-testing \
  -resultBundlePath "$OUT/result.xcresult" > "$OUT/xcodebuild.log" 2>&1 &
XP=$!
# A watchdog: stop the test after LIMIT seconds, so the results so far are still committed.
LIMIT="${AUDIT_LIMIT:-2400}"
( sleep "$LIMIT"; if kill -0 "$XP" 2>/dev/null; then echo "WATCHDOG: stopped after $LIMIT s" | tee -a "$OUT/device.txt"; kill "$XP"; sleep 5; pkill -f xcodebuild; fi ) &
WD=$!
wait "$XP"; echo "xcodebuild test exit code: $?" | tee -a "$OUT/device.txt"
kill "$WD" 2>/dev/null || true
cat "$OUT/test-log.txt" 2> /dev/null
echo "=== issues"; cat "$OUT/issues.tsv" 2> /dev/null
grep -E "Test Case|Executed|\*\* TEST|error:" "$OUT/xcodebuild.log" | head -n 20
tail -n 120 "$OUT/xcodebuild.log" > "$OUT/xcodebuild-tail.txt"
xcrun simctl shutdown "$UDID" || true
