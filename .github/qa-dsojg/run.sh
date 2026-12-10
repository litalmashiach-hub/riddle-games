#!/bin/bash
# TEST ONLY (QA of #241). From test/ios185-crash-SGbns, saving its picture and crash reports into $QA_OUT too.
# run.sh <label> <app> <udid> <tag>: install the app in a booted simulator, launch it with its console attached,
# and 40 s after it runs say whether it still runs; print its console, its errors from the system log, a small
# screenshot, and every new crash report of the app, read by ips.py.
set -uo pipefail
L="$1"; APP="$2"; UDID="$3"; TAG="$4"; Q="$(dirname "$0")"
R="$HOME/Library/Logs/DiagnosticReports"
BUNDLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
echo "################ $L on $TAG ($UDID)"
mkdir -p "$R"; ls "$R" > "$RUNNER_TEMP/before.txt"
xcrun simctl install "$UDID" "$APP" || echo "install failed"
T0="$(date '+%Y-%m-%d %H:%M:%S')"
xcrun simctl launch --console-pty "$UDID" "$BUNDLE" > "$RUNNER_TEMP/console.txt" 2>&1 &
LP=$!
# A first launch on a busy hosted Mac can take minutes: wait until the app runs (or the launch ends), then 40 s more.
# (simctl's console output reaches the file only when the app ends, so the system's list of jobs says when it runs.)
for s in $(seq 1 240); do sleep 1; xcrun simctl spawn "$UDID" launchctl list | grep -q "$BUNDLE" && break; kill -0 $LP 2>/dev/null || break; done
echo "running or ended ${s} s after the launch command (started $T0)"
for s in $(seq 1 40); do sleep 1; kill -0 $LP 2>/dev/null || { echo "launch command ended ${s} s later"; break; }; done
RUN="$(xcrun simctl spawn "$UDID" launchctl list | grep -c "$BUNDLE")"
echo "RESULT $L $TAG: still running 40 s after it started: $RUN"
xcrun simctl io "$UDID" screenshot "$RUNNER_TEMP/s.png" >/dev/null 2>&1
kill $LP 2>/dev/null
echo "== console (stdout and stderr of the app), last 80 lines"
tail -n 80 "$RUNNER_TEMP/console.txt" | cut -c1-400
echo "== the launch cover's own log lines (test builds only), with the launch command's start time $T0"
xcrun simctl spawn "$UDID" log show --start "$T0" --style compact --predicate 'eventMessage CONTAINS "QA:"' 2>&1 \
  | grep 'QA:' | sed "s/^/RESULT $L $TAG: /" | cut -c1-300
echo "== system log since launch: the app's errors and faults, and what the system said about it"
xcrun simctl spawn "$UDID" log show --start "$T0" --style compact --info \
  --predicate '(process == "App" AND (messageType == error OR messageType == fault)) OR (eventMessage CONTAINS[c] "riddlegames" AND (process == "runningboardd" OR process == "SpringBoard" OR process == "launchd_sim" OR process == "ReportCrash" OR process == "osanalyticshelper"))' \
  2>&1 | grep -v 'getpwuid_r' | tail -n 120 | cut -c1-500
NEW="$(ls "$R" | grep -vxF -f "$RUNNER_TEMP/before.txt" | grep -E '^App[-_.]' || true)"
if [ -z "$NEW" ]; then echo "RESULT $L $TAG: no new crash report"; fi
for f in $NEW; do
  echo "RESULT $L $TAG: crash report $f"
  python3 "$Q/ips.py" "$R/$f"
  [ -n "${QA_OUT:-}" ] && cp "$R/$f" "$QA_OUT/crash-$L-$TAG-$f"
done
if [ -f "$RUNNER_TEMP/s.png" ]; then
  sips -s format jpeg -s formatOptions 40 -Z 640 "$RUNNER_TEMP/s.png" --out "$RUNNER_TEMP/s.jpg" >/dev/null
  [ -n "${QA_OUT:-}" ] && sips -s format jpeg -s formatOptions 70 -Z 1400 "$RUNNER_TEMP/s.png" --out "$QA_OUT/$L-$TAG.jpg" >/dev/null
  echo "-----BEGIN PREVIEW $L-$TAG-----"; base64 -i "$RUNNER_TEMP/s.jpg" | fold -w 120; echo "-----END PREVIEW-----"
  rm -f "$RUNNER_TEMP/s.png"
fi
xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1
xcrun simctl uninstall "$UDID" "$BUNDLE" || true
