#!/bin/bash
# TEST ONLY (branch test/safari-page-growth, test/safari-screen-holder, here test/safari-left-screens), never for merging. One run of the memory test for the WEBSITE, played
# in Mobile Safari in one new iPhone simulator. Made from run.sh (the app's run): the website build (with probe.js,
# the WebGL ledger and director.js put first into its page by prepare.ts) is served from this Mac by serve.py, and
# Safari is sent to it by `simctl openurl`. Nothing attaches to the page: the director plays the levels through the
# game's ?debug hook and posts its marks back to serve.py. sampler.sh measures the processes from outside; at each
# 'snap' mark and before and after the memory warning at the end, the page's processes get `heap` beside `vmmap`.
#   safari-run.sh <label> <device name[|fall-back]> <dist dir> <limit seconds> '<director config json>'
set -u
LABEL="$1"; NAME="$2"; DIST="$3"; LIMIT="$4"; CONFIG="$5"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/e2e/memtest"
OUT="$ROOT/out/$LABEL"
PORT=8123
BUNDLE=com.apple.mobilesafari
mkdir -p "$OUT/shots" "$OUT/vmmap" "$OUT/heap"
say() { echo "$(date +%s) $(date -u +%H:%M:%S) [run] $*" | tee -a "$OUT/events.txt"; }

grep -q memtest.js "$DIST/index.html" || { say "the website build has no memtest.js in its page"; exit 1; }
echo "window.__memtestConfig = $CONFIG;" > "$DIST/memtest-config.js"
echo "$CONFIG" > "$OUT/config.json"
say "run $LABEL, Safari, dist $DIST, limit $LIMIT s, config $CONFIG"
grep -c "letGo\|effect=null\|\.effect = null" "$DIST"/assets/*.js > "$OUT/bundle-effect-null.txt" 2>&1 || true

python3 "$HERE/serve.py" "$DIST" "$PORT" "$OUT/marks.jsonl" 2> "$OUT/serve-errors.txt" &
SERVEPID=$!
for i in $(seq 1 20); do curl -sf "http://127.0.0.1:$PORT/" > /dev/null && break; sleep 1; done
say "serving the website at http://127.0.0.1:$PORT/ ($(curl -s "http://127.0.0.1:$PORT/" | grep -c memtest) memtest lines in its page)"

TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; ts={t['name']:t['identifier'] for t in json.load(sys.stdin)['devicetypes']}; print(next((ts[n] for n in '$NAME'.split('|') if n in ts), ''))")
[ -z "$TYPE" ] && { say "no device type among $NAME"; exit 1; }
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')])[-1]['identifier'])")
UDID=$(xcrun simctl create "memtest-$LABEL" "$TYPE" "$RT")
[ -z "$UDID" ] && { say "no simulator for $NAME"; exit 1; }
say "device $TYPE on $RT: $UDID (made new for this run)"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
say "booted"
sleep 20

: > "$OUT/marks.jsonl"
count() { grep -c "\"phase\": \"$1\"" "$OUT/marks.jsonl" 2> /dev/null || true; }
pids() { ps -axo pid=,command= | awk -v k="$1" '$0 ~ k && !/awk/ { print $1 }'; }
vm() {
  for kind in WebContent GPU; do
    for pid in $(pids "com.apple.WebKit.$kind"); do
      vmmap -summary "$pid" > "$OUT/vmmap/$(date +%s)-$1-$kind-$pid.txt" 2>&1 || true
    done
  done
}
capped() {
  local secs="$1" out="$2"; shift 2
  local t0; t0=$(date +%s)
  ( "$@" > "$out" 2>&1; echo "exit $?" > "$out.status" ) &
  local bg=$!
  while kill -0 "$bg" 2> /dev/null; do
    if [ $(( $(date +%s) - t0 )) -gt "$secs" ]; then
      pkill -TERM -P "$bg" 2> /dev/null; sleep 3; kill "$bg" 2> /dev/null
      echo "stopped after $secs s" > "$out.status"; break
    fi
    sleep 2
  done
  wait "$bg" 2> /dev/null
  echo "$(cat "$out.status" 2> /dev/null), $(( $(date +%s) - t0 )) s, $(wc -c < "$out" | tr -d ' ') bytes"
  rm -f "$out.status"
}
keep() { [ -n "${MEMTEST_JOB:-}" ] && "$HERE/publish.sh" "$MEMTEST_JOB" > /dev/null 2>&1; true; }
# snap <label>: vmmap of WebKit's processes; heap of every web content process (Safari may keep more than one:
# the page's own and a spare; the page's is the one whose listing holds the game's divs).
snap() {
  vm "$1"
  for pid in $(pids "com.apple.WebKit.WebContent"); do
    local base; base="$OUT/heap/$(date +%s)-$1-WebContent-$pid"
    say "SNAP $1 heap $pid: $(capped 900 "$base-heap.txt" heap -sortBySize -showSizes "$pid")"
    if ! grep -q CLASS_NAME "$base-heap.txt" 2> /dev/null; then
      mv "$base-heap.txt" "$base-heap-first-try.txt" 2> /dev/null
      say "SNAP $1 heap -s $pid: $(capped 900 "$base-heap.txt" heap -s "$pid")"
    fi
    gzip -f "$base-heap"*.txt 2> /dev/null
  done
}
shot() { xcrun simctl io "$UDID" screenshot --type=jpeg "$OUT/shots/$(date +%s)-$1.jpg" > /dev/null 2>&1 || true; }
warn() {
  say "WARN-BEFORE $1"; snap "before-$1"; shot "before-$1"
  xcrun simctl spawn "$UDID" notifyutil -p org.WebKit.lowMemory 2>&1 | tee -a "$OUT/events.txt"
  say "WARN-WEBKIT $1 (notifyutil -p org.WebKit.lowMemory sent)"
  sleep 40
  xcrun simctl spawn "$UDID" notifyutil -p UISimulatedMemoryWarningNotification 2>&1 | tee -a "$OUT/events.txt"
  say "WARN-UIKIT $1 (notifyutil -p UISimulatedMemoryWarningNotification sent)"
  sleep 40
  snap "after-$1"; say "WARN-AFTER $1"; keep
}
# test/safari-screen-holder: what holds the screens the page keeps. trace: Apple's leaks tool walks back from a few
# of the page's divs to whatever references them (most divs at the end belong to kept screens). inspect: the
# simulator's Web Inspector socket, through wir.py, takes the page's JavaScript heap snapshot, and jsc-paths.js
# names the script objects that hold the element wrappers. Both come after the memory warning, at the very end.
trace() {
  mkdir -p "$OUT/trace"
  for pid in $(pids "com.apple.WebKit.WebContent"); do
    local base="$OUT/trace/$pid"
    say "TRACE addresses $pid: $(capped 600 "$base-divs.txt" heap -addresses='WebCore::HTMLDivElement$' "$pid")"
    if ! grep -q 'HTMLDivElement' "$base-divs.txt" 2> /dev/null; then
      say "TRACE addresses again $pid: $(capped 600 "$base-divs.txt" heap -addresses 'WebCore::HTMLDivElement$' "$pid")"
    fi
    local addrs n k=0
    addrs=$(grep 'HTMLDivElement' "$base-divs.txt" | grep -Eo '0x[0-9a-f]{6,}' | sort -u)
    n=$(echo "$addrs" | grep -c . || true)
    say "TRACE $pid: $n divs listed"
    if [ "${n:-0}" -ge 100 ]; then
      for frac in 10 35 60 85; do
        local a; a=$(echo "$addrs" | sed -n "$(( n * frac / 100 + 1 ))p")
        k=$((k + 1))
        say "TRACE tree $pid $a: $(capped 900 "$base-tree-$k.txt" leaks --traceTree="$a" "$pid")"
      done
    fi
    gzip -f "$base"*.txt 2> /dev/null
  done
  keep
}
inspect() {
  local sock
  sock=$(lsof -aUc launchd_sim 2> /dev/null | grep -Eo '/[^ ]*webinspectord_sim\.socket' | head -n 1)
  [ -z "$sock" ] && sock=$(find /private/tmp -name 'com.apple.webinspectord_sim.socket' 2> /dev/null | head -n 1)
  say "INSPECT socket: ${sock:-none}"
  [ -z "$sock" ] && return 0
  say "INSPECT: $(capped 1500 "$OUT/wir-run.txt" python3 "$HERE/wir.py" "$sock" "127.0.0.1:$PORT" "$OUT")"
  if [ -f "$OUT/jsc-heap.json" ]; then
    say "INSPECT paths: $(capped 900 "$OUT/jsc-paths.txt" node "$HERE/jsc-paths.js" "$OUT/jsc-heap.json" 16)"
    gzip -f "$OUT/jsc-heap.json"
  fi
  keep
}
open_page() { xcrun simctl openurl "$UDID" "http://127.0.0.1:$PORT/?debug" 2>&1 | tee -a "$OUT/events.txt"; say "Safari sent to the page ($1)"; }

"$HERE/sampler.sh" "$OUT" "$UDID" "$BUNDLE" &
USEPID=$!
sudo -n renice -n -20 -p "$USEPID" > /dev/null 2>&1 && say "sampler at top priority" || say "sampler priority unchanged"
open_page first
sleep 20; shot opened

T0=$(date +%s); SNAPS=0; HOLDS=0; REOPEN=0; LASTSHOT=0; LASTVM=$T0; LASTN=0; STALE=$T0; ENDED=""
while :; do
  sleep 5
  NOW=$(date +%s)
  N=$(wc -l < "$OUT/marks.jsonl" | tr -d ' ')
  if [ "$N" != "$LASTN" ]; then LASTN=$N; STALE=$NOW; tail -n 1 "$OUT/marks.jsonl" | cut -c1-260; fi
  if [ $((NOW - LASTSHOT)) -ge 120 ]; then LASTSHOT=$NOW; shot loop; fi
  if [ $((NOW - LASTVM)) -ge 600 ]; then LASTVM=$NOW; vm loop; fi
  S=$(count snap)
  if [ "${S:-0}" -gt "$SNAPS" ]; then SNAPS=$S; sleep 15; say "SNAP-START snap-$S"; snap "snap-$S"; say "SNAP-DONE snap-$S"; keep; fi
  H=$(count hold)
  if [ "${H:-0}" -gt "$HOLDS" ]; then HOLDS=$H; sleep 20; warn "hold-$H"; fi
  if [ "$(count done)" != 0 ]; then ENDED="done"; break; fi
  if [ $((NOW - T0)) -gt "$LIMIT" ]; then ENDED="limit"; break; fi
  # The page never posted: Safari may have shown a first-run sheet. Send it to the page once more, then give up.
  if [ "$LASTN" = 0 ] && [ $((NOW - T0)) -gt 150 ] && [ "$REOPEN" = 0 ]; then REOPEN=1; shot no-marks; open_page "again, no marks after 150 s"; fi
  QUIET=1500; [ "$LASTN" = 0 ] && QUIET=600
  if [ $((NOW - STALE)) -gt "$QUIET" ]; then ENDED="no new mark for $((QUIET / 60)) minutes"; break; fi
done
say "levels over: $ENDED (holds $HOLDS, reopen $REOPEN, marks $LASTN, relaunched marks $(count relaunched))"

sleep 60; say "END-REST-1 (one minute on the map)"
sleep 180; say "END-REST-2 (three minutes later)"
warn end
sleep 60; say "END-REST-3 (one minute after the warnings)"
[ "${TRACE:-1}" = 1 ] && trace
inspect
shot end
xcrun simctl terminate "$UDID" "$BUNDLE" 2> /dev/null
sleep 15; say "SAFARI-STOPPED (15 s ago)"
kill "$USEPID" "$SERVEPID" 2> /dev/null

mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/config.json" \( -name 'MobileSafari*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" | tee "$OUT/crashes.txt"
xcrun simctl spawn "$UDID" log show --last 4h --style compact --predicate '(process == "MobileSafari" OR process CONTAINS "WebContent" OR process CONTAINS "WebKit.GPU") AND (eventMessage CONTAINS[c] "memory pressure" OR eventMessage CONTAINS[c] "memory warning" OR eventMessage CONTAINS[c] "lowMemory" OR eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS[c] "crash" OR eventMessage CONTAINS[c] "web process" OR eventMessage CONTAINS[c] "reload")' 2>&1 | tail -n 600 > "$OUT/device-log-memory.txt" || true
for f in "$OUT"/shots/*.jpg; do [ -f "$f" ] && sips -Z 700 -s formatOptions 55 "$f" > /dev/null 2>&1; done
xcrun simctl shutdown "$UDID" 2> /dev/null; xcrun simctl delete "$UDID" 2> /dev/null
say "run over"
