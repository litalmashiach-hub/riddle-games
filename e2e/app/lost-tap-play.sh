#!/bin/bash
# TEST ONLY (task FJMjf). One Mac, one simulated device: the launch version's trials, then the mended build's.
#   lost-tap-play.sh <mini|iphone>             plays (app-as-it-is.tgz and app-mended.tgz lie in the repository's folder)
#   lost-tap-play.sh <mini|iphone> publish     puts the results on the results branch, at the job's end
# Plans: "a:3+b:2/c:4" is a and b in turn, then c. The ordinary returns come first and again at the end, when the Mac is calmer.
set -u
KIND="$1"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT" || exit 1
E="$ROOT/e2e/app"
case "$KIND" in
  mini) NAME='iPad mini (A17 Pro)'; ORIENT=LANDSCAPE;;
  iphone) NAME='iPhone SE (3rd generation)'; ORIENT=-;; # the app holds itself sideways there
  *) echo "mini or iphone"; exit 1;;
esac
LABEL="lost-tap-$KIND${LABEL_MORE:-}"; OUT="$ROOT/out/$LABEL"; mkdir -p "$OUT"
PLAN_AS="${PLAN_AS:-back:15+other:15/away-ended:10/helper:12/page-before:12+page-comes:16+page-gone:14/back:15+other:15/loading:10}"
PLAN_MENDED="${PLAN_MENDED:-helper:12/page-before:12+page-comes:16+page-gone:14/away-ended:8/loading:6/back:3+other:3}"
judge() {
  local b d=()
  for b in as-it-is mended; do [ -s "$OUT/$KIND-$b/trials.jsonl" ] && d+=("$OUT/$KIND-$b"); done
  if [ ${#d[@]} -gt 0 ]; then python3 "$E/lost-tap-count.py" "${d[@]}" > "$OUT/RESULT.md" 2>&1; else echo "no trials" > "$OUT/RESULT.md"; fi
}

if [ "${2:-}" = publish ]; then
  { echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; git log -3 --format='%H %s'; } > "$OUT/RUN.txt"
  [ -f "$OUT/ATTEMPT.txt" ] || echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
  pkill -f checkpoint.sh
  judge; cat "$OUT/RESULT.md"
  sleep 25 # a checkpoint may still be on its way
  exec "$E/publish-out.sh" "$OUT" "$LABEL" "results of run ${GITHUB_RUN_ID:-?}" final
fi

for b in as-it-is mended; do mkdir -p "build/$b"; tar -xzf "app-$b.tgz" -C "build/$b" || exit 1; done
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' apps/mobile/ios/AppIdentity.xcconfig | tr -d ' ')
npm --prefix e2e/app install --no-audit --no-fund
export APPIUM_HOME="$E/.appium"
"$E/node_modules/.bin/appium" driver install xcuitest@12.22.8

# The device on the wanted iOS (SIM_RUNTIME), made from its type if there is none.
xcrun simctl list runtimes > "$OUT/runtimes.txt"
UDID=$(NAME="$NAME" python3 "$E/lost-tap-device.py" 2> "$OUT/device-errors.txt") \
  || UDID=$(SIM_RUNTIME=27 NAME="$NAME" python3 "$E/lost-tap-device.py" 2>> "$OUT/device-errors.txt") \
  || { cat "$OUT/device-errors.txt"; exit 1; }
[ -n "$UDID" ] || { echo "no simulator for $NAME"; exit 1; }
echo "device $NAME, $UDID, iOS ${SIM_RUNTIME:-27}" | tee "$OUT/device.txt"
xcrun simctl list devices | grep -B99 "$UDID" | grep -e "^--" -e "$UDID" | tail -n 2 | tee -a "$OUT/device.txt" # the iOS it really has
T0=$(date +%s); xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b > /dev/null
echo "booted in $(( $(date +%s) - T0 )) s" | tee -a "$OUT/device.txt"
xcrun simctl install "$UDID" build/as-it-is/App.app || exit 1
xcrun simctl spawn "$UDID" log stream --style compact --predicate 'process == "App" OR process CONTAINS "WebContent" OR process CONTAINS "GPU"' > "$OUT/unified.txt" 2>&1 & LOGPID=$!
"$E/watch-usage.sh" "$OUT" "$UDID" "$BUNDLE" & USEPID=$!
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
"$E/checkpoint.sh" "$OUT" "$LABEL" & CKPID=$!
( while :; do "$E/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1; sleep 3; done ) & APPIUMPID=$!
for _ in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
CAPS=$(UDID="$UDID" BUNDLE="$BUNDLE" python3 -c "
import json, os
print(json.dumps({'platformName': 'iOS', 'appium:automationName': 'XCUITest', 'appium:udid': os.environ['UDID'], 'appium:bundleId': os.environ['BUNDLE'],
 'appium:noReset': True, 'appium:newCommandTimeout': 3600, 'appium:wdaLaunchTimeout': 1800000, 'appium:wdaConnectionTimeout': 1800000,
 'appium:webviewConnectTimeout': 120000, 'appium:includeSafariInWebviews': False, 'appium:autoWebview': False,
 'appium:nativeWebScreenshot': True, 'appium:showXcodeLog': False, 'appium:waitForIdleTimeout': 0, 'appium:skipLogCapture': True,
 'appium:webviewConnectRetries': 20, 'appium:additionalWebviewBundleIds': ['*'], 'appium:forceAppLaunch': True, 'appium:shouldTerminateApp': False}))")

# Frames are capped to spare the Mac. The mend counts a frame as 100 ms at most, so its build gets 10 a second, for its true half second.
play() { # <build> <plan> <minutes at most> <minutes to let the Mac settle> <frames a second>
  local more=(); [ "$ORIENT" = - ] || more=(--orientation "$ORIENT")
  "$E/node_modules/.bin/tsx" "$E/lost-tap.ts" --world simulator --build "$1" --label "$KIND-$1" --out "$OUT/$KIND-$1" --plan "$2" --minutes "$3" --settle-minutes "$4" \
    --fps "$5" --udid "$UDID" --bundle-id "$BUNDLE" --caps "$CAPS" ${more[@]+"${more[@]}"}
}
A=0; M=0; SETTLE=12
as_it_is() { play as-it-is "$PLAN_AS" 185 $SETTLE 6; A=$?; judge; }
mended() {
  [ "$PLAN_MENDED" != none ] || return
  xcrun simctl terminate "$UDID" "$BUNDLE"; sleep 3
  xcrun simctl install "$UDID" build/mended/App.app
  play mended "$PLAN_MENDED" 95 $SETTLE 10; M=$?; judge
}
if [ "${FIRST:-}" = mended ]; then
  mended; SETTLE=0
  xcrun simctl terminate "$UDID" "$BUNDLE"; sleep 3; xcrun simctl install "$UDID" build/as-it-is/App.app; as_it_is
else as_it_is; SETTLE=0; mended; fi
kill $APPIUMPID $LOGPID $USEPID $CKPID 2> /dev/null; pkill -f node_modules/.bin/appium
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
gzip -f "$OUT/unified.txt" "$OUT/appium.txt" 2> /dev/null
echo "launch version: exit $A, mended build: exit $M"; exit $(( A || M ))
