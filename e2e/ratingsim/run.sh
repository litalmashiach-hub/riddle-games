#!/bin/bash
# TEST ONLY (branch test/rating-prompt-mac-test), never for merging. The App Store rating request in Apple's iPhone
# simulator, with nothing attached to the app's page, in one new simulator:
#   1. day1   - a fresh install; levels 1 to 5 won, the fifth too, all on the day of the first win: no request.
#   2. later  - the first win's day moved back one day (the stand-in for "the next day"); level 6 won: one request,
#               about two seconds after its win card came up, and Apple's rating card over it. None mid-riddle.
#   3. again  - the same day, level 7 won: no request (the next one waits 14 days and 5 more riddles).
# Screenshots at each step and a burst over each win card; the device log of the app's own lines and of StoreKit.
#   run.sh <label> <device names, '|'-separated, first found wins>
set -u
LABEL="$1"; NAME="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/e2e/ratingsim"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/shots"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
ms() { python3 -c 'import time; print(int(time.time()*1000))'; }
say() { echo "$(ms) $(date -u +%H:%M:%S) [run] $*" | tee -a "$OUT/events.txt"; }
publish() { [ -n "${PUBLISH:-}" ] && "$PUBLISH" "$LABEL" "$1"; true; }

[ -f "$APP/public/index.html" ] || { say "no $APP/public/index.html"; exit 1; }
grep -q ratingsim.js "$APP/public/index.html" || { say "the built app has no ratingsim.js in its page"; exit 1; }

TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; ts={t['name']:t['identifier'] for t in json.load(sys.stdin)['devicetypes']}; print(next((ts[n] for n in '$NAME'.split('|') if n in ts), ''))")
[ -z "$TYPE" ] && { say "no device type among $NAME"; exit 1; }
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')])[-1]['identifier'])")
UDID=$(xcrun simctl create "rating-$LABEL" "$TYPE" "$RT")
[ -z "$UDID" ] && { say "no simulator for $NAME"; exit 1; }
say "device $TYPE on $RT: $UDID (made new for this run); bundle $BUNDLE"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
say "booted"
sleep 20
xcrun simctl install "$UDID" "$APP"
INST=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" app)
say "installed at $INST"
config() { echo "window.__simConfig = $1;" > "$INST/public/ratingsim-config.js"; echo "$1" >> "$OUT/configs.txt"; say "config: $1"; }

# The device log: the app's own lines (RatingPlugin.swift writes "rating request handed to StoreKit") and anything
# StoreKit's side says about a review request.
xcrun simctl spawn "$UDID" log stream --style compact --level debug \
  --predicate "subsystem == \"$BUNDLE\" OR ((process CONTAINS[c] \"storekit\" OR process CONTAINS[c] \"appstore\" OR process == \"SpringBoard\" OR process == \"App\") AND (eventMessage CONTAINS[c] \"review\" OR eventMessage CONTAINS[c] \"rating\"))" \
  > "$OUT/device-log.txt" 2>&1 &
LOGPID=$!
sleep 3

BOX=""
marks() {
  [ -z "$BOX" ] && BOX=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)
  [ -n "$BOX" ] && python3 "$HERE/marks.py" "$BOX" "$BUNDLE" > "$OUT/marks.tmp" 2> "$OUT/marks-source.txt" && [ -s "$OUT/marks.tmp" ] && cp "$OUT/marks.tmp" "$OUT/marks.jsonl"
  [ -f "$OUT/marks.jsonl" ] || : > "$OUT/marks.jsonl"
}
nmarks() { wc -l < "$OUT/marks.jsonl" | tr -d ' '; }
markat() { sed -n "${1}p" "$OUT/marks.jsonl" | python3 -c "import json,sys; m=json.loads(sys.stdin.read() or '{}'); print(m.get('phase','?'), str(m.get('level','?')).replace(' ','_'), m.get('t',0))"; }
SEQ=0
PART=""
shot() {
  SEQ=$((SEQ + 1)); local f="$OUT/shots/$(printf %03d $SEQ)-$PART-$1.png"
  xcrun simctl io "$UDID" screenshot --type=png "$f" > /dev/null 2>&1 || true
  [ -f "$f" ] && echo "$(ms) $(basename "$f")" >> "$OUT/shots.txt"
}
launch() { xcrun simctl launch "$UDID" "$BUNDLE" >> "$OUT/events.txt" 2>&1; say "LAUNCH ($1)"; }
stop() { xcrun simctl terminate "$UDID" "$BUNDLE" >> "$OUT/events.txt" 2>&1; sleep 4; say "terminated ($1)"; }

# Follows the marks until `done` (or a limit), with a picture at each step, and a burst over each win card:
# one picture a second for nine seconds from the moment the win mark is seen.
LAST=0
follow() {
  local limit="$1" t0 n i p lv t k
  t0=$(date +%s)
  while :; do
    sleep 1
    marks; n=$(nmarks)
    if [ "$n" -gt "$LAST" ]; then
      for i in $(seq $((LAST + 1)) "$n"); do
        read -r p lv t <<< "$(markat "$i")"
        sed -n "${i}p" "$OUT/marks.jsonl" | cut -c1-400
        case "$p" in
          start|mid|mid-held|card-held|backdated) shot "L$lv-$p" ;;
          win)
            say "win card of level $lv up at $t (page clock); burst of pictures"
            for k in 1 2 3 4 5 6 7 8 9; do shot "L$lv-win-card-burst-$k"; sleep 1; done ;;
          rating-call) say "RATING CALL seen at the bridge, level $lv, at $t" ;;
          done|director-error|fail) shot "L$lv-$p" ;;
        esac
        if [ "$p" = "done" ] || [ "$p" = "director-error" ]; then LAST=$n; return 0; fi
      done
      LAST=$n
    fi
    [ $(($(date +%s) - t0)) -gt "$limit" ] && { say "limit of $limit s reached"; return 1; }
  done
}

part() {
  PART="$1"
  say "---- part $1"
  config "$2"
  launch "$1"
  follow 2400 || say "part $1 did not finish"
  sleep 2; shot "end"
  stop "end of part $1"
  publish "$1"
}

part day1 '{"name":"'"$LABEL"'","mode":"play","levels":[1,2,3,4,5],"backdate":0}'
part later '{"name":"'"$LABEL"'","mode":"play","levels":[6],"backdate":1}'
part again '{"name":"'"$LABEL"'","mode":"play","levels":[7],"backdate":0}'

kill "$LOGPID" 2> /dev/null || true
sleep 1
grep -n "rating request" "$OUT/device-log.txt" > "$OUT/rating-lines.txt" || echo "(no rating line in the device log)" > "$OUT/rating-lines.txt"
python3 - "$OUT/marks.jsonl" > "$OUT/summary.txt" << 'PY'
import json, sys
marks = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
for m in marks:
    if m.get('phase') in ('backdated', 'backdate-skipped', 'start', 'mid', 'win', 'rating-call', 'rating-answer', 'rating-error', 'card-held', 'done', 'fail', 'director-error'):
        print(m.get('t'), m.get('run'), 'L%s' % m.get('level'), m.get('phase'), json.dumps(m.get('progress')), json.dumps({k: m[k] for k in ('was', 'now', 'answer', 'error', 'why', 'card') if k in m}))
wins = [m for m in marks if m.get('phase') == 'win']
calls = [m for m in marks if m.get('phase') == 'rating-call']
print('wins: %d; rating calls: %d' % (len(wins), len(calls)))
for c in calls:
    before = [w for w in wins if w['t'] <= c['t']]
    w = before[-1] if before else None
    print('call at %s, level %s: %s ms after that level\'s win card' % (c['t'], c.get('level'), (c['t'] - w['t']) if w else '?'))
PY
cat "$OUT/summary.txt" "$OUT/rating-lines.txt"
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/configs.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
xcrun simctl shutdown "$UDID" 2> /dev/null; xcrun simctl delete "$UDID" 2> /dev/null
say "run over"
publish end
