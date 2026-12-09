#!/bin/bash
# run.sh <label> <app> <runtime match>: install and launch the app in an iPhone simulator of that runtime, stream the
# age check's log lines and any fault of the app, and after 50 s screenshot it and say whether it still runs.
set -uxo pipefail
L="$1"; APP="$2"; RT="$3"; O="$GITHUB_WORKSPACE/out"
BUNDLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
UDID="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
want = sys.argv[1]
rts = json.load(sys.stdin)["devices"]
for rt in sorted(rts, reverse=True):
    if want not in rt: continue
    for d in rts[rt]:
        if d["name"].startswith("iPhone"):
            print(d["udid"]); sys.exit(0)
' "$RT")"
if [ -z "$UDID" ]; then echo "no iPhone simulator for $RT" | tee "$O/run-$L-$RT.txt"; exit 0; fi
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID"
xcrun simctl install "$UDID" "$APP"
xcrun simctl spawn "$UDID" log stream --level debug --style compact \
  --predicate 'eventMessage CONTAINS[c] "age check" OR eventMessage CONTAINS[c] "AgeRange" OR eventMessage CONTAINS[c] "DeclaredAgeRange" OR (process == "App" AND messageType == fault)' \
  > "$O/stream-$L-$RT.txt" 2>&1 &
LP=$!
sleep 3
xcrun simctl launch "$UDID" "$BUNDLE"
sleep 50
xcrun simctl io "$UDID" screenshot "$O/$L-$RT.png"
kill $LP || true
{ echo "label: $L  runtime: $RT  device: $UDID"
  echo "still running: $(xcrun simctl spawn "$UDID" launchctl list | grep -c "$BUNDLE")"
  ls "$HOME/Library/Logs/DiagnosticReports" 2>/dev/null | grep -i '^App' || echo "no crash report"; } | tee "$O/run-$L-$RT.txt"
xcrun simctl uninstall "$UDID" "$BUNDLE" || true
xcrun simctl shutdown "$UDID"
