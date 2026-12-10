#!/bin/bash
# run.sh <label> <app> <udid> <tag> [text size]: TEST ONLY. Fresh install in a booted simulator, launch, 70 s of the
# probe's log lines (map, then level 1 opened at 20 s, "Let's go!" at 30 s), small screenshots at 16, 28 and 64 s,
# and any new crash report of the app.
set -uo pipefail
L="$1"; APP="$2"; UDID="$3"; TAG="$4"; TEXT="${5:-}"
R="$HOME/Library/Logs/DiagnosticReports"
BUNDLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
RES="$RUNNER_TEMP/res-$L-$TAG-${TEXT:-default}.txt"
exec > >(tee "$RES") 2>&1
echo "################ $L on $TAG ($UDID) text ${TEXT:-default}, $(date -u +%T)"
if [ -n "$TEXT" ]; then xcrun simctl ui "$UDID" content_size "$TEXT"; sleep 5; fi
mkdir -p "$R"; ls "$R" > "$RUNNER_TEMP/before.txt"
xcrun simctl uninstall "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
xcrun simctl install "$UDID" "$APP" || echo "install failed"
T0="$(date '+%Y-%m-%d %H:%M:%S')"
xcrun simctl spawn "$UDID" log stream --style compact --predicate 'eventMessage CONTAINS "U5W19"' > "$RUNNER_TEMP/probe.txt" 2>&1 &
LS=$!
sleep 2
xcrun simctl launch "$UDID" "$BUNDLE" || echo "RESULT $L $TAG: launch failed"
for s in $(seq 1 120); do sleep 1; xcrun simctl spawn "$UDID" launchctl list | grep -q "$BUNDLE" && break; done
echo "running ${s} s after the launch command"
shot() {
  xcrun simctl io "$UDID" screenshot "$RUNNER_TEMP/s.png" >/dev/null 2>&1 || return
  sips -s format jpeg -s formatOptions 45 -Z 900 "$RUNNER_TEMP/s.png" --out "$RUNNER_TEMP/s.jpg" >/dev/null
  echo "-----BEGIN PREVIEW $L-$TAG-${TEXT:-default}-$1-----"; base64 -i "$RUNNER_TEMP/s.jpg" | fold -w 120; echo "-----END PREVIEW-----"
  rm -f "$RUNNER_TEMP/s.png"
}
W="${RUN_SECONDS:-60}"
sleep 16; shot map
sleep 14; shot rules
sleep $((W - 30)); shot level
sleep 4
RUN="$(xcrun simctl spawn "$UDID" launchctl list | grep -c "$BUNDLE")"
echo "RESULT $L $TAG ${TEXT:-default}: still running after ${W} s: $RUN"
kill $LS 2>/dev/null
grep 'U5W19' "$RUNNER_TEMP/probe.txt" | sed -E "s/^.*U5W19/RESULT $L $TAG ${TEXT:-default}: U5W19/" | cut -c1-900
NEW="$(ls "$R" | grep -vxF -f "$RUNNER_TEMP/before.txt" | grep -E '^App[-_.]' || true)"
[ -z "$NEW" ] && echo "RESULT $L $TAG: no new crash report"
for f in $NEW; do echo "RESULT $L $TAG: crash report $f"; head -c 6000 "$R/$f"; echo; done
xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1
xcrun simctl uninstall "$UDID" "$BUNDLE" || true
if [ -n "$TEXT" ]; then xcrun simctl ui "$UDID" content_size large; fi
echo "end $(date -u +%T)"
sleep 1
bash "$(dirname "$0")/save.sh" "$RES" "${SAVE_JOB:-job}" < /dev/null > /dev/null 2>&1
