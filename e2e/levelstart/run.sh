#!/bin/bash
# TEST ONLY (branch test/level-start-loss-run), never for merging. One run in one new iPhone simulator.
#   run.sh <label> <device name[|fall-back]> <limit seconds> <stop seconds> '<director config json>'
# The app is launched by `simctl launch` and plays by itself (director.js); nothing attaches to its page. When the
# director asks (a "stall-ask" mark, before a level in its stallAt list), WebKit's graphics process is stopped
# (SIGSTOP) for <stop seconds> and then let go on (SIGCONT): the level's 3D scene is made while that process does not
# answer, as on the swamped test Mac. WebKit's own log lines on WebGL and its graphics process are kept.
set -u
LABEL="$1"; NAME="$2"; LIMIT="$3"; STOP="$4"; CONFIG="$5"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/e2e/levelstart"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/shots"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
say() { echo "$(date +%s) $(date -u +%H:%M:%S) [run] $*" | tee -a "$OUT/events.txt"; }

[ -f "$APP/public/index.html" ] || { say "no $APP/public/index.html"; exit 1; }
grep -q levelstart.js "$APP/public/index.html" || { say "the built app has no levelstart.js in its page"; exit 1; }
echo "window.__levelstartConfig = $CONFIG;" > "$APP/public/levelstart-config.js"
echo "$CONFIG" > "$OUT/config.json"
say "run $LABEL, limit $LIMIT s, stop $STOP s, config $CONFIG"

TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; ts={t['name']:t['identifier'] for t in json.load(sys.stdin)['devicetypes']}; print(next((ts[n] for n in '$NAME'.split('|') if n in ts), ''))")
[ -z "$TYPE" ] && { say "no device type among $NAME"; exit 1; }
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')])[-1]['identifier'])")
UDID=$(xcrun simctl create "levelstart-$LABEL" "$TYPE" "$RT")
[ -z "$UDID" ] && { say "no simulator for $NAME"; exit 1; }
say "device $TYPE on $RT: $UDID"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
say "booted"
xcrun simctl install "$UDID" "$APP"
# WebKit's own lines about WebGL, its contexts and its graphics process, from the start.
xcrun simctl spawn "$UDID" log stream --style compact --level debug --predicate '(process == "App" OR process CONTAINS "WebContent" OR process CONTAINS "WebKit.GPU") AND (eventMessage CONTAINS[c] "webgl" OR eventMessage CONTAINS[c] "GraphicsContextGL" OR eventMessage CONTAINS[c] "context lost" OR eventMessage CONTAINS[c] "lost context" OR eventMessage CONTAINS[c] "contextlost" OR eventMessage CONTAINS[c] "GPUProcess" OR eventMessage CONTAINS[c] "GPU process" OR eventMessage CONTAINS[c] "unresponsive" OR eventMessage CONTAINS[c] "timed out" OR eventMessage CONTAINS[c] "timeout" OR eventMessage CONTAINS[c] "THREE")' > "$OUT/device-log-webgl.txt" 2>&1 &
LOGPID=$!
BOX=""
marks() {
  [ -z "$BOX" ] && BOX=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)
  [ -n "$BOX" ] && python3 "$HERE/marks.py" "$BOX" "$BUNDLE" > "$OUT/marks.tmp" 2> "$OUT/marks-source.txt" && [ -s "$OUT/marks.tmp" ] && cp "$OUT/marks.tmp" "$OUT/marks.jsonl"
  [ -f "$OUT/marks.jsonl" ] || : > "$OUT/marks.jsonl"
}
count() { grep -c "\"phase\": \"$1\"" "$OUT/marks.jsonl" 2> /dev/null || true; }
pids() { ps -axo pid=,command= | awk -v k="$1" '$0 ~ k && !/awk/ { print $1 }'; }
shot() { xcrun simctl io "$UDID" screenshot --type=jpeg "$OUT/shots/$(date +%s)-$1.jpg" > /dev/null 2>&1 || true; }
keep() { [ -n "${LEVELSTART_JOB:-}" ] && "$HERE/publish.sh" "$LEVELSTART_JOB" > /dev/null 2>&1; true; }

xcrun simctl launch "$UDID" "$BUNDLE" | tee -a "$OUT/events.txt"
say "app launched; nothing attaches to its page"

T0=$(date +%s); STALLS=0; LASTSHOT=0; LASTN=0; STALE=$T0; ENDED=""
while :; do
  sleep 2
  NOW=$(date +%s)
  marks
  N=$(wc -l < "$OUT/marks.jsonl" | tr -d ' ')
  if [ "$N" != "$LASTN" ]; then
    LASTN=$N; STALE=$NOW
    LAST=$(tail -n 1 "$OUT/marks.jsonl")
    echo "$LAST" | cut -c1-300
    PH=$(echo "$LAST" | python3 -c "import json,sys; print(json.loads(sys.stdin.read())['phase'])" 2> /dev/null)
    case "$PH" in open|start|win|fail) shot "$PH";; esac
  fi
  if [ $((NOW - LASTSHOT)) -ge 30 ]; then LASTSHOT=$NOW; shot loop; fi
  S=$(count stall-ask)
  if [ "${S:-0}" -gt "$STALLS" ]; then
    STALLS=$S
    ASK=$(grep '"phase": "stall-ask"' "$OUT/marks.jsonl" | tail -n 1)
    FAULT=$(echo "$ASK" | python3 -c "import json,sys; print(json.loads(sys.stdin.read()).get('fault', 'stop'))")
    if [ "$FAULT" = kill ]; then
      # Killed `after` seconds after the director opens the level: the graphics process goes away as the level's
      # scene, or the stage's context itself, is made. WebKit starts a new one by itself.
      echo "$ASK" | python3 -c "import json,sys,time; m=json.loads(sys.stdin.read()); time.sleep(max(0, m['t']/1000 + m.get('lead', 25) + m.get('after', 0) - time.time()))"
      GPU=$(pids 'com\.apple\.WebKit\.GPU' | tr '\n' ' ')
      for p in $GPU; do kill -KILL "$p" 2> /dev/null; done
      say "KILL-$S: graphics process(es) $GPU killed, $(echo "$ASK" | python3 -c "import json,sys; m=json.loads(sys.stdin.read()); print(m.get('after'), 's after level', m.get('level'), 'opened')"); load $(sysctl -n vm.loadavg)"
      for i in 1 2 3 4 5; do sleep 3; shot "kill-$S"; done
      say "KILL-$S: graphics process(es) now $(pids 'com\.apple\.WebKit\.GPU' | tr '\n' ' ')"
      marks; keep
      continue
    fi
    # Stopped one second before the director opens the level, so the map before it is drawn as usual.
    AT=$(echo "$ASK" | python3 -c "import json,sys; m=json.loads(sys.stdin.read()); print(int(m['t']/1000 + m.get('lead', 25) - 1))")
    while [ "$(date +%s)" -lt "${AT:-0}" ]; do sleep 0.5; done
    GPU=$(pids 'com\.apple\.WebKit\.GPU' | tr '\n' ' ')
    say "STALL-$S: graphics process(es) $GPU stopped for $STOP s; load $(sysctl -n vm.loadavg)"
    for p in $GPU; do kill -STOP "$p" 2> /dev/null; done
    END=$(( $(date +%s) + STOP ))
    while [ "$(date +%s)" -lt "$END" ]; do sleep 5; shot "stall-$S"; marks; done
    for p in $GPU; do kill -CONT "$p" 2> /dev/null; done
    say "STALL-$S over: let go on; graphics process(es) now $(pids 'com\.apple\.WebKit\.GPU' | tr '\n' ' ')(before: $GPU)"
    keep
  fi
  if [ "$(count done)" != 0 ]; then ENDED="done"; break; fi
  if [ $((NOW - T0)) -gt "$LIMIT" ]; then ENDED="limit"; break; fi
  if [ $((NOW - STALE)) -gt 900 ]; then ENDED="no new mark for 15 minutes"; break; fi
done
say "levels over: $ENDED (stalls $STALLS, marks $LASTN)"
cat "$OUT/marks-source.txt" 2> /dev/null | tee -a "$OUT/events.txt"
sleep 10; marks; shot end
kill "$LOGPID" 2> /dev/null
xcrun simctl terminate "$UDID" "$BUNDLE" 2> /dev/null
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/config.json" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
for f in "$OUT"/shots/*.jpg; do [ -f "$f" ] && sips -Z 700 -s formatOptions 55 "$f" > /dev/null 2>&1; done
xcrun simctl shutdown "$UDID" 2> /dev/null; xcrun simctl delete "$UDID" 2> /dev/null
python3 "$HERE/table.py" "$OUT/marks.jsonl" > "$OUT/table.md" 2>&1 || true
cat "$OUT/table.md"
say "run over"
