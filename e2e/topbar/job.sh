#!/bin/bash
# TEST ONLY (branch test/ipad-topbar-largest-9uKun, never for merging). One job: a NEW simulator of the named iPad,
# booted fresh, the app of one game commit installed, then probe.ts (standard text, then the largest).
#   job.sh            runs the job ($LABEL, $SIM = names split by "|", $SHA = the short game commit)
#   job.sh publish    puts its results on the results branch
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT"
if [ "${1:-}" = "publish" ]; then
  echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $LABEL, game commit $SHA, tools commit ${GITHUB_SHA:-?}" > "$OUT/RUN.txt"
  pkill -f "e2e/topbar/checkpoint.sh" || true
  sleep 20
  gzip -kf "$OUT/unified.txt" "$OUT/appium.txt" 2> /dev/null
  exec e2e/topbar/publish-out.sh "$OUT" "$LABEL" "results of run ${GITHUB_RUN_ID:-?}" final
fi
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
mkdir -p "$(dirname "$APP")"
tar -xzf app.tgz -C "$(dirname "$APP")"
BUNDLE=$(cat bundle.txt)
cp built-from.txt "$OUT/" 2> /dev/null
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; r.sort(key=lambda x:[int(n) for n in x['version'].split('.')]); print(r[-1]['identifier'])")
UDID=""
IFS='|' read -ra NAMES <<< "$SIM"
for N in "${NAMES[@]}"; do
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; t=[t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']=='$N']; print(t[0] if t else '')")
  [ -n "$TYPE" ] && UDID=$(xcrun simctl create "9uKun $N" "$TYPE" "$RT") && { SIMNAME="$N"; break; }
done
[ -z "$UDID" ] && { echo "no simulator for $SIM" | tee "$OUT/device.txt"; exit 1; }
echo "new device $SIMNAME on $RT: $UDID; app $BUNDLE" | tee "$OUT/device.txt"
T0=$(date +%s)
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b > /dev/null
echo "booted in $(( $(date +%s) - T0 )) s" | tee -a "$OUT/device.txt"
xcrun simctl install "$UDID" "$APP"
xcrun simctl spawn "$UDID" log stream --style compact --predicate 'process == "App" OR process CONTAINS "WebContent"' > "$OUT/unified.txt" 2>&1 &
LOGPID=$!
e2e/topbar/watch-usage.sh "$OUT" &
USEPID=$!
e2e/topbar/checkpoint.sh "$OUT" "$LABEL" &
npm --prefix e2e/topbar install --no-audit --no-fund > "$OUT/npm.txt" 2>&1
export APPIUM_HOME="$ROOT/e2e/topbar/.appium"
e2e/topbar/node_modules/.bin/appium driver install xcuitest@12.22.8 > "$OUT/appium-install.txt" 2>&1
e2e/topbar/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
e2e/topbar/node_modules/.bin/tsx e2e/topbar/probe.ts --udid "$UDID" --bundle "$BUNDLE" --out "$OUT" --plays "e2e/topbar/plays-$SHA.json"
STATUS=$?
kill $APPIUMPID $LOGPID $USEPID 2> /dev/null
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
exit $STATUS
