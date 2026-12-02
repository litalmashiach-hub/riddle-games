#!/bin/bash
# TEST ONLY (branch test/memory-no-inspector), never for merging. One run of the memory test in one new simulator.
#   run.sh <label> <device name[|fall-back]> <none|inspector> <limit seconds> '<director config json>'
# "none": the app is launched by `simctl launch` and plays by itself (director.js); nothing attaches to its page.
# "inspector": the same app and director, but launched by an Appium session that attaches WebKit's Web Inspector to
# the page and reads it twice a second (attach.ts). In both, sampler.sh measures the processes from outside.
# When the director holds on the map (after the levels named in holdAfter, and at the end), the simulator is sent a
# memory warning: WebKit's own low-memory notification, then UIKit's simulated memory warning.
set -u
LABEL="$1"; NAME="$2"; MODE="$3"; LIMIT="$4"; CONFIG="$5"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/e2e/memtest"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/shots" "$OUT/vmmap"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
say() { echo "$(date +%s) $(date -u +%H:%M:%S) [run] $*" | tee -a "$OUT/events.txt"; }

[ -f "$APP/public/index.html" ] || { say "no $APP/public/index.html"; ls "$APP" | head -n 30; exit 1; }
grep -q memtest.js "$APP/public/index.html" || { say "the built app has no memtest.js in its page"; exit 1; }
echo "window.__memtestConfig = $CONFIG;" > "$APP/public/memtest-config.js"
echo "$CONFIG" > "$OUT/config.json"
say "run $LABEL, mode $MODE, limit $LIMIT s, config $CONFIG"

TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; ts={t['name']:t['identifier'] for t in json.load(sys.stdin)['devicetypes']}; print(next((ts[n] for n in '$NAME'.split('|') if n in ts), ''))")
[ -z "$TYPE" ] && { say "no device type among $NAME"; exit 1; }
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')])[-1]['identifier'])")
UDID=$(xcrun simctl create "memtest-$LABEL" "$TYPE" "$RT")
[ -z "$UDID" ] && { say "no simulator for $NAME"; exit 1; }
say "device $TYPE on $RT: $UDID (made new for this run)"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
say "booted"
xcrun simctl install "$UDID" "$APP"
BOX=""
marks() {
  [ -z "$BOX" ] && BOX=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)
  [ -n "$BOX" ] && python3 "$HERE/marks.py" "$BOX" "$BUNDLE" > "$OUT/marks.tmp" 2> "$OUT/marks-source.txt" && [ -s "$OUT/marks.tmp" ] && cp "$OUT/marks.tmp" "$OUT/marks.jsonl"
  [ -f "$OUT/marks.jsonl" ] || : > "$OUT/marks.jsonl"
}
count() { grep -c "\"phase\": \"$1\"" "$OUT/marks.jsonl" 2> /dev/null || true; }
pids() { ps -axo pid=,command= | awk -v k="$1" '$0 ~ k && !/awk/ { print $1 }'; }
vm() {
  for kind in WebContent GPU; do
    for pid in $(pids "com.apple.WebKit.$kind"); do
      vmmap -summary "$pid" > "$OUT/vmmap/$(date +%s)-$1-$kind-$pid.txt" 2>&1 || true
    done
  done
}
shot() { xcrun simctl io "$UDID" screenshot --type=jpeg "$OUT/shots/$(date +%s)-$1.jpg" > /dev/null 2>&1 || true; }
warn() {
  say "WARN-BEFORE $1"; vm "before-$1"; shot "before-$1"
  xcrun simctl spawn "$UDID" notifyutil -p org.WebKit.lowMemory 2>&1 | tee -a "$OUT/events.txt"
  say "WARN-WEBKIT $1 (notifyutil -p org.WebKit.lowMemory sent)"
  sleep 40
  xcrun simctl spawn "$UDID" notifyutil -p UISimulatedMemoryWarningNotification 2>&1 | tee -a "$OUT/events.txt"
  say "WARN-UIKIT $1 (notifyutil -p UISimulatedMemoryWarningNotification sent)"
  sleep 40
  vm "after-$1"; say "WARN-AFTER $1"
}

"$HERE/sampler.sh" "$OUT" "$UDID" "$BUNDLE" &
USEPID=$!
sudo -n renice -n -20 -p "$USEPID" > /dev/null 2>&1 && say "sampler at top priority" || say "sampler priority unchanged"

APPIUMPID=""; ATTACHPID=""
if [ "$MODE" = inspector ]; then
  export APPIUM_HOME="$HERE/.appium"
  "$HERE/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:info > /dev/null 2>&1 &
  APPIUMPID=$!
  for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
  CAPS=$(python3 -c "
import json
print(json.dumps({
 'platformName':'iOS','appium:automationName':'XCUITest','appium:udid':'$UDID','appium:bundleId':'$BUNDLE',
 'appium:noReset':True,'appium:newCommandTimeout':7200,'appium:wdaLaunchTimeout':1800000,'appium:wdaConnectionTimeout':1800000,
 'appium:webviewConnectTimeout':120000,'appium:includeSafariInWebviews':False,'appium:autoWebview':False,
 'appium:showXcodeLog':False,'appium:waitForIdleTimeout':0,'appium:skipLogCapture':True,
 'appium:webviewConnectRetries':20,'appium:additionalWebviewBundleIds':['*'],'appium:forceAppLaunch':True,'appium:shouldTerminateApp':False
}))")
  "$HERE/node_modules/.bin/tsx" "$HERE/attach.ts" "$OUT" "$CAPS" > "$OUT/attach-stdout.txt" 2>&1 &
  ATTACHPID=$!
  say "Appium started; its session launches the app and attaches the inspector"
else
  xcrun simctl launch "$UDID" "$BUNDLE" | tee -a "$OUT/events.txt"
  say "app launched by simctl; nothing attaches to its page"
fi

T0=$(date +%s); HOLDS=0; RELAUNCH=0; LASTSHOT=0; LASTVM=$T0; LASTN=0; STALE=$T0; ENDED=""
while :; do
  sleep 5
  NOW=$(date +%s)
  marks
  N=$(wc -l < "$OUT/marks.jsonl" | tr -d ' ')
  if [ "$N" != "$LASTN" ]; then LASTN=$N; STALE=$NOW; tail -n 1 "$OUT/marks.jsonl" | cut -c1-260; fi
  if [ $((NOW - LASTSHOT)) -ge 120 ]; then LASTSHOT=$NOW; shot loop; fi
  if [ $((NOW - LASTVM)) -ge 600 ]; then LASTVM=$NOW; vm loop; fi
  H=$(count hold)
  if [ "${H:-0}" -gt "$HOLDS" ]; then HOLDS=$H; sleep 20; warn "hold-$H"; fi
  if [ "$(count done)" != 0 ]; then ENDED="done"; break; fi
  if [ $((NOW - T0)) -gt "$LIMIT" ]; then ENDED="limit"; break; fi
  if [ -z "$(pids 'App\\.app/App( |$)')" ] && [ $((NOW - T0)) -gt 60 ] && [ "$LASTN" != 0 ]; then
    RELAUNCH=$((RELAUNCH + 1))
    say "the app is not running (stopped by the watchdog, or gone): launch $RELAUNCH"
    [ "$RELAUNCH" -gt 25 ] && { ENDED="too many relaunches"; break; }
    cp ~/Library/Logs/DiagnosticReports/*WebKit* ~/Library/Logs/DiagnosticReports/App* "$OUT/" 2> /dev/null || true
    xcrun simctl launch "$UDID" "$BUNDLE" >> "$OUT/events.txt" 2>&1
    sleep 10
  fi
  # No new mark for 25 minutes: the page is stuck or the door is shut; say so and go on to the end steps.
  QUIET=1500; [ "$LASTN" = 0 ] && QUIET=2700
  if [ $((NOW - STALE)) -gt "$QUIET" ]; then ENDED="no new mark for $((QUIET / 60)) minutes"; break; fi
done
say "levels over: $ENDED (holds $HOLDS, relaunches $RELAUNCH, marks $LASTN)"
cat "$OUT/marks-source.txt" 2> /dev/null | tee -a "$OUT/events.txt"

# The end, with the app left on the map: one minute as it is; in the inspector run the inspector is then taken
# away; three minutes of rest in both runs; then the memory warning; then one more minute.
sleep 60; say "END-REST-1 (one minute on the map)"
if [ -n "$ATTACHPID" ]; then
  kill -TERM "$ATTACHPID" 2> /dev/null; for i in $(seq 1 30); do kill -0 "$ATTACHPID" 2> /dev/null || break; sleep 2; done
  kill "$APPIUMPID" 2> /dev/null; pkill -f WebDriverAgentRunner 2> /dev/null
  say "DETACHED (Appium session ended, Appium and its helper stopped)"
else
  say "DETACHED-PLACEHOLDER (nothing was attached; same point in time as the inspector run's detach)"
fi
sleep 180; say "END-REST-2 (three minutes later)"
warn end
sleep 60; say "END-REST-3 (one minute after the warnings)"
marks; shot end
say "app processes: $(pids 'App\\.app/App( |$)' | wc -l | tr -d ' ')"
xcrun simctl terminate "$UDID" "$BUNDLE" 2> /dev/null
sleep 15; say "APP-STOPPED (15 s ago)"
kill "$USEPID" 2> /dev/null
[ -n "$APPIUMPID" ] && kill "$APPIUMPID" 2> /dev/null

mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/config.json" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
xcrun simctl spawn "$UDID" log show --last 4h --style compact --predicate '(process == "App" OR process CONTAINS "WebContent" OR process CONTAINS "WebKit.GPU") AND (eventMessage CONTAINS[c] "memory pressure" OR eventMessage CONTAINS[c] "memory warning" OR eventMessage CONTAINS[c] "lowMemory" OR eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS[c] "crash")' 2>&1 | tail -n 400 > "$OUT/device-log-memory.txt" || true
for f in "$OUT"/shots/*.jpg; do [ -f "$f" ] && sips -Z 700 -s formatOptions 55 "$f" > /dev/null 2>&1; done
gzip -f "$OUT/appium.txt" 2> /dev/null
xcrun simctl shutdown "$UDID" 2> /dev/null; xcrun simctl delete "$UDID" 2> /dev/null
say "run over"
