#!/bin/bash
# TEST ONLY (branch test/ipad-largest-text-LNst4, never for merging). One job: a NEW simulator of the named kind,
# booted fresh, the app installed, logs of the simulator and of CoreSimulator kept, then probe.ts in $MODE.
#   hang-job.sh            runs the job ($LABEL, $SIM = names split by "|", $MODE)
#   hang-job.sh publish    puts its results on the results branch
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT"
if [ "${1:-}" = "publish" ]; then
  echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $LABEL, branch commit ${GITHUB_SHA:-?}" > "$OUT/RUN.txt"
  git log -3 --format='%H %s' >> "$OUT/RUN.txt"
  pkill -f "e2e/hang/checkpoint.sh" || true
  sleep 20
  gzip -kf "$OUT/unified.txt" "$OUT/host-coresim.txt" "$OUT/appium.txt" 2> /dev/null
  for f in "$OUT"/samples/*spindump*.txt; do [ -f "$f" ] && gzip -f "$f"; done
  exec e2e/hang/publish-out.sh "$OUT" "$LABEL" "results of run ${GITHUB_RUN_ID:-?}" final
fi
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
mkdir -p "$(dirname "$APP")"
tar -xzf app.tgz -C "$(dirname "$APP")"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; r.sort(key=lambda x:[int(n) for n in x['version'].split('.')]); print(r[-1]['identifier'])")
UDID=""
IFS='|' read -ra NAMES <<< "$SIM"
for N in "${NAMES[@]}"; do
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; t=[t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']=='$N']; print(t[0] if t else '')")
  [ -n "$TYPE" ] && UDID=$(xcrun simctl create "LNst4 $N" "$TYPE" "$RT") && { SIMNAME="$N"; break; }
done
[ -z "$UDID" ] && { echo "no simulator for $SIM" | tee "$OUT/device.txt"; exit 1; }
echo "new device $SIMNAME on $RT: $UDID" | tee "$OUT/device.txt"
xcrun simctl list devices | grep -c Booted | sed 's/^/devices booted before ours: /' | tee -a "$OUT/device.txt"
T0=$(date +%s)
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b > /dev/null
echo "booted in $(( $(date +%s) - T0 )) s" | tee -a "$OUT/device.txt"
xcrun simctl install "$UDID" "$APP"
xcrun simctl spawn "$UDID" log stream --style compact --predicate 'process == "App" OR process CONTAINS "WebContent" OR process == "SpringBoard" OR process == "backboardd" OR eventMessage CONTAINS[c] "contentsize" OR eventMessage CONTAINS[c] "content size"' > "$OUT/unified.txt" 2>&1 &
LOGPID=$!
log stream --style compact --predicate 'subsystem BEGINSWITH "com.apple.CoreSimulator" OR process == "simctl"' > "$OUT/host-coresim.txt" 2>&1 &
HOSTLOGPID=$!
e2e/hang/watch-usage.sh "$OUT" &
USEPID=$!
e2e/hang/checkpoint.sh "$OUT" "$LABEL" &
npm --prefix e2e/hang install --no-audit --no-fund > "$OUT/npm.txt" 2>&1
export APPIUM_HOME="$ROOT/e2e/hang/.appium"
e2e/hang/node_modules/.bin/appium driver install xcuitest@12.22.8 > "$OUT/appium-install.txt" 2>&1
e2e/hang/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
e2e/hang/node_modules/.bin/tsx e2e/hang/probe.ts --mode "$MODE" --udid "$UDID" --bundle "$BUNDLE" --out "$OUT"
STATUS=$?
kill $APPIUMPID $LOGPID $HOSTLOGPID $USEPID 2> /dev/null
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name '*simctl*' -o -name '*SpringBoard*' -o -name '*backboardd*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
exit $STATUS
