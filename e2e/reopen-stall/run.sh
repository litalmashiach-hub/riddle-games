#!/bin/bash
# TEST ONLY (task 4SCYD, never for merging). On one iPad simulator, with the launch version built for it:
#   A  the page process is ended on the map after a normal start, with no inspector attached: does the app come back,
#      with its stars and settings, and does a real touch then open a level?
#   B  the same with Appium's inspector attached, as in the earlier play: does the inspector's link recover?
#   C  the page process is ended the moment it appears at a cold start, before the page can load (3 tries)
#   N  the page goes to an outside address: Capacitor's handler keeps the page and hands the address to Safari
#   D  REOPENS (30) closes and reopens on the map with no inspector attached: memory of the app, its page process, WebKit's GPU
#      process and the simulator's renderer after each, and whether a page process ends by itself
#   run.sh <label> <device name> <runtime prefix>
#   PHASES (default "seed A B C D") picks the parts to run; REOPENS (default 30) is the number of reopens in D.
set -u
PHASES="${PHASES:-seed A B C D}"; REOPENS="${REOPENS:-30}"
has() { case " $PHASES " in *" $1 "*) return 0;; esac; return 1; }
LABEL="$1"; NAME="$2"; RTWANT="$3"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/e2e/reopen-stall"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/shots"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
export OUT BUNDLE
log() { echo "$(date -u +%H:%M:%S) $*" | tee -a "$OUT/run-log.txt"; }

# The device: an existing one of that name on a runtime starting with RTWANT, newest first.
UDID=$(xcrun simctl list devices available -j | RTWANT="$RTWANT" NAME="$NAME" python3 -c "
import json,sys,os,subprocess
want=os.environ['RTWANT']; name=os.environ['NAME']
rts={r['identifier']:r['version'] for r in json.loads(subprocess.check_output(['xcrun','simctl','list','runtimes','-j']))['runtimes'] if r['isAvailable'] and r['platform']=='iOS'}
d=json.load(sys.stdin)['devices']
for rt in sorted(d, key=lambda k: [int(n) for n in rts.get(k,'0').split('.')], reverse=True):
  if rt not in rts or not (rts[rt]==want or rts[rt].startswith(want+'.')): continue
  for x in d[rt]:
    if x['name']==name: print(x['udid']); sys.exit()")
[ -z "$UDID" ] && { log "no simulator named $NAME on iOS $RTWANT"; xcrun simctl list devices available | tee -a "$OUT/run-log.txt"; exit 1; }
export UDID
xcrun simctl list devices | grep "$UDID" | tee "$OUT/device.txt"
xcrun simctl list devices -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; print('runtime:', [k for k in d for x in d[k] if x['udid']=='$UDID'])" | tee -a "$OUT/device.txt"
sysctl -n machdep.cpu.brand_string hw.ncpu hw.memsize | tee -a "$OUT/device.txt"
T0=$(date +%s)
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
log "booted $NAME in $(( $(date +%s) - T0 )) s"
xcrun simctl install "$UDID" "$APP"

P() { python3 "$HERE/procs.py" "$UDID" "$@"; }
shot() { xcrun simctl io "$UDID" screenshot --type=jpeg "$OUT/shots/$1.jpg" > /dev/null 2>&1 || log "screenshot $1 failed"; }
now() { python3 -c 'import time; print(f"{time.time():.3f}")'; }
launch() { xcrun simctl launch "$UDID" "$BUNDLE" 2>&1 | tail -n 1; }
term() { xcrun simctl terminate "$UDID" "$BUNDLE" > /dev/null 2>&1 || true; }
# The page processes started after the app's own start (so not another app's).
appweb() { P appweb; }
look() { TAG="$1" LOOK_TIMEOUT="${3:-240000}" node "$HERE/look.mjs" ${2:-look} ${4:-} >> "$OUT/look-output.txt" 2>&1 || log "look $1 ended with an error (see $1.json)"; }

# Memory every 20 s, all through (no watchdog: nothing here stops the app on its own).
( while :; do echo "$(P mem)" >> "$OUT/memory.jsonl"; sleep 20; done ) &
MEMPID=$!

export APPIUM_HOME="$HERE/.appium"
"$HERE/node_modules/.bin/appium" --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$OUT/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done

log "first start: $(launch)"
sleep 30
log "app process $(P app); its page processes: $(appweb)"
ps -axo pid,ppid,etime,rss,command | grep -E "launchd_sim|App\.app/App|WebKit" | grep -v grep | cut -c1-300 > "$OUT/procs-at-start.txt"
has seed && look seed seed 240000

if has A; then
# A: a normal start on the map, then the page process ends with no inspector attached.
term; sleep 3
log "A: start: $(launch)"
sleep 45
APID=$(P app); W=$(appweb)
log "A: app process $APID; its page processes: $W"
shot A-1-map-before
KT=$(now)
[ -n "$W" ] && kill -9 $W && log "A: ended page process(es) $W"
NEWAT=""
for i in $(seq 1 120); do
  sleep 0.5
  N=$(appweb); for p in $N; do case " $W " in *" $p "*) ;; *) [ -z "$NEWAT" ] && NEWAT=$(python3 -c "print(round($(now)-$KT,1))") && log "A: a new page process $p started ${NEWAT} s after; app process now $(P app)";; esac; done
  T=$(python3 -c "print(int($(now)-$KT))")
  for s in 2 5 10 20 40; do [ "$T" -ge "$s" ] && [ ! -f "$OUT/shots/A-2-after-${s}s.jpg" ] && shot "A-2-after-${s}s"; done
  [ "$T" -ge 41 ] && [ -n "$NEWAT" ] && break
done
[ -z "$NEWAT" ] && log "A: NO new page process within 60 s"
log "A: app process $(P app) (was $APID)"
look A-look look 240000 --tap
shot A-3-after-look
fi

if has B; then
# B: the same with Appium's inspector attached to the page.
export KILL_CMD="bash $HERE/kill-page.sh $UDID"
look B-attached attached
shot B-after
sleep 20
look B-look look 240000 --tap
fi

# C: the page process ended as soon as it appears at a cold start, before the page can load. The helper watches
# the simulator's processes every 20 ms and ends the first new page process on sight.
if has C; then
for TRY in 1 2 3; do
  term; sleep 3
  BEFORE="$(P web)"
  L=$(now)
  launch > "$OUT/C$TRY-launch.txt" 2>&1 &
  LPID=$!
  K=$(P killnew "$BEFORE")
  wait "$LPID"
  log "C$TRY: start request answered: $(tail -n 1 "$OUT/C$TRY-launch.txt"); page process ended on sight: $K (s after the watch began); before the start: ${BEFORE:-none}"
  for s in 2 5 10 30 60; do
    while [ "$(python3 -c "print(int($(now)-$L))")" -lt "$s" ]; do sleep 0.5; done
    shot "C$TRY-after-${s}s"
    [ "$s" = 10 ] && log "C$TRY: at 10 s, page processes: $(P web); app process $(P app)"
  done
  log "C$TRY: at 60 s, page processes: $(P web); app process $(P app)"
  look "C$TRY-look" look 120000
done
fi

# N: an outside address from the page, after a normal start (Capacitor's navigation handler must still get it).
if has N; then
  term; sleep 3
  log "N: start: $(launch)"
  sleep 30
  look N-outside outside 240000
  shot N-after
fi

# D: closes and reopens on the map, no inspector attached.
if has D; then
for i in $(seq 1 "$REOPENS"); do
  term; sleep 2
  L=$(now); launch > /dev/null
  sleep 8; S1=$(appweb)
  sleep 12; S2=$(appweb); A=$(P app)
  GONE=""; for p in $S1; do case " $S2 " in *" $p "*) ;; *) GONE="$GONE $p";; esac; done
  echo "{\"i\": $i, \"app\": \"$A\", \"web8s\": \"$S1\", \"web20s\": \"$S2\", \"gone\": \"$GONE\", \"mem\": $(P mem)}" >> "$OUT/reopens.jsonl"
  log "D$i: app $A, page processes at 8 s: $S1, at 20 s: $S2${GONE:+, ENDED:$GONE}"
  [ $((i % 10)) -eq 0 ] && shot "D-$i"
done
fi
sleep 10
look final look 240000 --tap
shot final

kill $APPIUMPID $MEMPID 2> /dev/null
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/device.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'Sim*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
gzip -f "$OUT/appium.txt" 2> /dev/null
log "done"
