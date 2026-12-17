#!/bin/bash
# TEST ONLY. Boots one simulator, installs the built app, starts Appium and plays the levels.
#   ios-play.sh <label> <device name> <orientation PORTRAIT|LANDSCAPE|-> <levels a-b> <extras 0|1>
set -u
LABEL="$1"; NAME="$2"; ORIENT="$3"; LEVELS="$4"; EXTRAS="$5"; FLAGS="${6:-}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')

# The device: the first of the names (split by "|") that exists, else made from its type on the newest iOS runtime.
# TEST ONLY (XLqaG): with SIM_RUNTIME set (such as "27" or "18.6"), only iOS runtimes whose version starts with it count,
# so a device of that name on an older runtime is never taken by mistake.
RTWANT="${SIM_RUNTIME:-}"; [ "$RTWANT" = "-" ] && RTWANT=""
# TEST ONLY (NfvbT): SIM_PLATFORM=xrOS takes visionOS runtimes in place of iOS ones (Apple Vision Pro, Designed for iPad).
export PLATS="iOS"; case "${SIM_PLATFORM:-}" in xrOS|visionOS) PLATS="xrOS visionOS";; esac
{ echo "runtimes here:"; xcrun simctl list runtimes; echo "iPhone types:"; xcrun simctl list devicetypes | grep -i iphone; } 2>&1 | tee "$OUT/runtimes.txt"
UDID=""
IFS='|' read -ra NAMES <<< "$NAME"
for N in "${NAMES[@]}"; do
  UDID=$(xcrun simctl list devices available -j | RTWANT="$RTWANT" python3 -c "
import json,sys,os,subprocess
want=os.environ.get('RTWANT','')
rts={r['identifier']:r['version'] for r in json.loads(subprocess.check_output(['xcrun','simctl','list','runtimes','-j']))['runtimes'] if r['isAvailable'] and r['platform'] in os.environ['PLATS'].split()}
d=json.load(sys.stdin)['devices']
for rt in sorted(d, key=lambda k: [int(n) for n in rts.get(k,'0').split('.')], reverse=True):
  if rt not in rts or (want and not (rts[rt]==want or rts[rt].startswith(want+'.'))): continue
  for x in d[rt]:
    if x['name']=='$N': print(x['udid']); sys.exit()")
  if [ -z "$UDID" ]; then
    TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; t=[t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']=='$N']; print(t[0] if t else '')")
    if [ -n "$TYPE" ]; then
      for RT in $(xcrun simctl list runtimes -j | RTWANT="$RTWANT" python3 -c "import json,sys,os; w=os.environ.get('RTWANT',''); r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform'] in os.environ['PLATS'].split() and (not w or x['version']==w or x['version'].startswith(w+'.'))]; print(' '.join(x['identifier'] for x in sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')], reverse=True)))"); do
        echo "making $N ($TYPE) on $RT"
        UDID=$(xcrun simctl create "$N" "$TYPE" "$RT") && break
      done
    fi
  fi
  [ -n "$UDID" ] && { NAME="$N"; break; }
done
[ -z "$UDID" ] && { echo "no simulator for $NAME"; exit 1; }
echo "device $NAME: $UDID (runtime wanted: ${RTWANT:-newest})" | tee "$OUT/device.txt"
xcrun simctl list devices -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; print('runtime:', [k for k in d for x in d[k] if x['udid']=='$UDID'])" | tee -a "$OUT/device.txt"
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/device.txt"
T0=$(date +%s)
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
echo "booted in $(( $(date +%s) - T0 )) s" | tee -a "$OUT/device.txt"
# TEST ONLY (test/xcode27-5jgt1): the text size is set before the app starts (setting it live stalls a hosted Mac).
if [ -n "${TEXT_SIZE:-}" ]; then xcrun simctl ui "$UDID" content_size "$TEXT_SIZE"; echo "text size $TEXT_SIZE: $(xcrun simctl ui "$UDID" content_size)" | tee -a "$OUT/device.txt"; sleep 5; fi
xcrun simctl help 2>&1 | head -n 60 > "$OUT/simctl-help.txt"
xcrun simctl install "$UDID" "$APP"; echo "install exit $?" | tee -a "$OUT/device.txt"
xcrun simctl listapps "$UDID" 2> /dev/null | grep -A12 "\"$BUNDLE\"" | head -n 14 >> "$OUT/device.txt"
if [ "$PLATS" != "iOS" ]; then "$ROOT/e2e/app/vision-probe.sh" "$OUT" "$UDID" "$BUNDLE" before || true; fi
xcrun simctl spawn "$UDID" log stream --style compact --predicate 'process == "App" OR process CONTAINS "WebContent" OR process CONTAINS "GPU"' > "$OUT/unified.txt" 2>&1 &
LOGPID=$!
"$ROOT/e2e/app/watch-usage.sh" "$OUT" "$UDID" "$BUNDLE" &
USEPID=$!
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
"$ROOT/e2e/app/checkpoint.sh" "$OUT" "$LABEL" &
CKPID=$!

export APPIUM_HOME="$ROOT/e2e/app/.appium"
"$ROOT/e2e/app/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done

CAPS=$(python3 -c "
import json
print(json.dumps({
 'platformName':'iOS','appium:automationName':'XCUITest','appium:udid':'$UDID','appium:bundleId':'$BUNDLE',
 'appium:noReset':True,'appium:newCommandTimeout':3600,'appium:wdaLaunchTimeout':1800000,'appium:wdaConnectionTimeout':1800000,
 'appium:webviewConnectTimeout':120000,'appium:includeSafariInWebviews':False,'appium:autoWebview':False,
 'appium:nativeWebScreenshot':True,'appium:showXcodeLog':False,'appium:waitForIdleTimeout':0,'appium:skipLogCapture':True,
 'appium:webviewConnectRetries':20,'appium:additionalWebviewBundleIds':['*'],'appium:forceAppLaunch':True,'appium:wdaStartupRetries':4,'appium:wdaStartupRetryInterval':20000
}))")
# TEST ONLY (De9v7): on iOS 16.4 simulators the first WebDriverAgent launch exits 65 and the second may too, and the run's
# session request gave up after 20 min while Appium was still retrying. A throwaway session first (curl waits up to
# 45 min), so WebDriverAgent is built and has started once before the run's own session.
T0=$(date +%s)
WARM=""
# TEST ONLY (NfvbT): on visionOS Appium's own start of WebDriverAgent gave nothing in 10 min (first run); go to the
# start by hand at once.
[ "$PLATS" = "iOS" ] && WARM=$(curl -s -m 2700 -H 'Content-Type: application/json' -d "{\"capabilities\":{\"alwaysMatch\":$CAPS}}" http://127.0.0.1:4723/session)
WSID=$(echo "$WARM" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('value',{}).get('sessionId',''))" 2> /dev/null)
echo "warm-up session: '${WSID:-none}' after $(( $(date +%s) - T0 )) s; $(echo "$WARM" | head -c 300)" | tee -a "$OUT/device.txt"
[ -n "$WSID" ] && curl -s -m 120 -X DELETE "http://127.0.0.1:4723/session/$WSID" > /dev/null
if [ -z "$WSID" ] && [ "$PLATS" != "iOS" ]; then
  # TEST ONLY (NfvbT): Appium's own start of WebDriverAgent failed on visionOS; start it by hand as a Designed for iPad
  # test runner, then give Appium its address.
  if "$ROOT/e2e/app/vision-probe.sh" "$OUT" "$UDID" "$BUNDLE" wda; then
    CAPS=$(echo "$CAPS" | python3 -c "import json,sys; c=json.load(sys.stdin); c['appium:webDriverAgentUrl']='http://127.0.0.1:8100'; print(json.dumps(c))")
    T0=$(date +%s)
    WARM=$(curl -s -m 1800 -H 'Content-Type: application/json' -d "{\"capabilities\":{\"alwaysMatch\":$CAPS}}" http://127.0.0.1:4723/session)
    WSID=$(echo "$WARM" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('value',{}).get('sessionId',''))" 2> /dev/null)
    echo "session with WebDriverAgent started by hand: '${WSID:-none}' after $(( $(date +%s) - T0 )) s; $(echo "$WARM" | head -c 600)" | tee -a "$OUT/device.txt"
    [ -n "$WSID" ] && curl -s -m 120 -X DELETE "http://127.0.0.1:4723/session/$WSID" > /dev/null
  fi
  if [ -z "$WSID" ]; then
    echo "no test-tool session on visionOS: the levels are not played by taps" | tee -a "$OUT/device.txt" "$OUT/run-log.txt"
    SKIPRUN=1
  fi
fi
ARGS=(--backend appium --device "$LABEL" --levels "$LEVELS" --out "$OUT" --caps "$CAPS" --bundle-id "$BUNDLE" --level-minutes 30 --udid "$UDID")
[ "$ORIENT" != "-" ] && ARGS+=(--orientation "$ORIENT")
[ "$EXTRAS" = "1" ] && ARGS+=(--extras)
if [ "$PLATS" != "iOS" ]; then
  # TEST ONLY (NfvbT): the Mac's pointer in Simulator's window is the Vision Pro simulator's look and pinch.
  xcrun swiftc -O -o /tmp/vclick "$ROOT/e2e/app/vclick.swift" > "$OUT/vclick-build.txt" 2>&1 && ARGS+=(--pointer /tmp/vclick)
  { /tmp/vclick trusted; /tmp/vclick screen; /tmp/vclick windows; } >> "$OUT/vclick-build.txt" 2>&1
fi
for F in $FLAGS; do case "$F" in *=*) ARGS+=("--${F%%=*}" "${F#*=}");; *) ARGS+=("--$F");; esac; done
if [ -z "${SKIPRUN:-}" ]; then
  "$ROOT/e2e/app/node_modules/.bin/tsx" "$ROOT/e2e/app/run.ts" "${ARGS[@]}"
  STATUS=$?
else
  STATUS=3
fi
if [ "$PLATS" != "iOS" ]; then "$ROOT/e2e/app/vision-probe.sh" "$OUT" "$UDID" "$BUNDLE" after || true; fi
kill $APPIUMPID $LOGPID $USEPID $CKPID 2> /dev/null
# Crash reports of the app or WebKit, if any.
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
# TEST ONLY (NfvbT): the first visionOS run's results never reached the results branch; keep every file small.
for F in "$OUT/unified.txt" "$OUT/appium.txt" "$OUT"/vision-wda-try*.txt; do
  [ -f "$F" ] && [ "$(stat -f %z "$F")" -gt 20000000 ] && { tail -c 20000000 "$F" > "$F.cut"; mv "$F.cut" "$F"; }
done
gzip -f "$OUT/unified.txt" "$OUT/appium.txt" 2> /dev/null
exit $STATUS
