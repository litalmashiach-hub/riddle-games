#!/bin/bash
# TEST ONLY (branches test/qa-whole-branch-* and test/qa-ipad-*), never for merging. The whole QA pass at one
# device size, in one new simulator, with nothing attached to the app's page:
#   1. launch  - three cold launches, each timed from `simctl launch` to the map drawn (director: map-shown)
#   1b. review - a reviewer's path by real taps (XCUITest, A11yAudit/UITests/ReviewPath.swift), ending with Reset
#   2. play    - every level from the map to a win, then Endless Jugs; the app sent to the background mid-level
#                (Settings opened, then the app opened again) and ended mid-level (unfinished moves must come back)
#   3. loadfail- one level's script file hidden inside the installed app, then put back before "Try again"
#   4. audit   - Apple's accessibility audit on seven screens (XCUITest, e2e/qaplay/A11yAudit)
#   5. rating  - a fresh install: levels 1-5 on the first day (no rating request), then the first win's day moved
#                back one day and level 6 (one request), then level 7 (none). The play-through (2.) is all on the
#                day of the first win, so it must make no request at all.
#   run.sh <label> <device names, '|'-separated, first found wins>
set -u
LABEL="$1"; NAME="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/e2e/qaplay"
OUT="$ROOT/out/$LABEL"
mkdir -p "$OUT/shots"
APP="$ROOT/build/ios/Build/Products/Release-iphonesimulator/App.app"
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' "$ROOT/apps/mobile/ios/AppIdentity.xcconfig" | tr -d ' ')
FAIL_LEVEL="${FAIL_LEVEL:-20}"
PLAY_LEVELS="${PLAY_LEVELS:-[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35]}"
# Which parts run: all, unless e2e/qaplay/parts.txt names some (a comma-separated list).
PARTS=",${PARTS:-$(cat "$HERE/parts.txt" 2> /dev/null || echo tryagain,repeat11)},"
want() { case "$PARTS" in *",$1,"*) return 0 ;; esac; say "part $1 skipped (parts: $PARTS)"; return 1; }
ms() { python3 -c 'import time; print(int(time.time()*1000))'; }
say() { echo "$(ms) $(date -u +%H:%M:%S) [run] $*" | tee -a "$OUT/events.txt"; }
publish() { [ -n "${PUBLISH:-}" ] && "$PUBLISH" "$LABEL" "$1"; true; }

[ -f "$APP/public/index.html" ] || { say "no $APP/public/index.html"; exit 1; }
grep -q qaplay.js "$APP/public/index.html" || { say "the built app has no qaplay.js in its page"; exit 1; }

TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; ts={t['name']:t['identifier'] for t in json.load(sys.stdin)['devicetypes']}; print(next((ts[n] for n in '$NAME'.split('|') if n in ts), ''))")
[ -z "$TYPE" ] && { say "no device type among $NAME"; xcrun simctl list devicetypes | tee -a "$OUT/events.txt"; exit 1; }
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')])[-1]['identifier'])")
UDID=$(xcrun simctl create "qa-$LABEL" "$TYPE" "$RT")
[ -z "$UDID" ] && { say "no simulator for $NAME"; exit 1; }
say "device $TYPE on $RT: $UDID (made new for this run)"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
say "booted"
sleep 20
xcrun simctl install "$UDID" "$APP"
INST=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" app)
BOX=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)
say "installed at $INST"
# The Mac's and the simulator's memory, through every part (the large iPad's Mac was lost twice without it).
"$HERE/sampler.sh" "$OUT" "$UDID" "$BUNDLE" &
USEPID=$!
# The device log: the app's own lines (RatingPlugin.swift writes "rating request handed to StoreKit") and what
# StoreKit's side says about a review request (after test/qa-rating-ipad-6c2ee58).
xcrun simctl spawn "$UDID" log stream --style compact --level debug \
  --predicate "subsystem == \"$BUNDLE\" OR ((process CONTAINS[c] \"storekit\" OR process CONTAINS[c] \"appstore\" OR process == \"SpringBoard\" OR process == \"App\") AND (eventMessage CONTAINS[c] \"review\" OR eventMessage CONTAINS[c] \"rating\"))" \
  > "$OUT/device-log.txt" 2>&1 &
LOGPID=$!
# The director's answer that the shell has done an ask (tryagain), with the time in ms, read by the page.
ack() { echo "{\"done\":\"$1\",\"after\":$(ms)}" > "$INST/public/qaplay-ack.json"; say "ack: $1"; }
config() { echo "window.__qaConfig = $1;" > "$INST/public/qaplay-config.js"; echo "$1" >> "$OUT/configs.txt"; say "config: $1"; }

marks() {
  [ -z "$BOX" ] && BOX=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2> /dev/null)
  [ -n "$BOX" ] && python3 "$HERE/marks.py" "$BOX" "$BUNDLE" > "$OUT/marks.tmp" 2> "$OUT/marks-source.txt" && [ -s "$OUT/marks.tmp" ] && cp "$OUT/marks.tmp" "$OUT/marks.jsonl"
  [ -f "$OUT/marks.jsonl" ] || : > "$OUT/marks.jsonl"
}
nmarks() { wc -l < "$OUT/marks.jsonl" | tr -d ' '; }
# The phase and level of mark number $1 (1-based), as "phase level".
markat() { sed -n "${1}p" "$OUT/marks.jsonl" | python3 -c "import json,sys; m=json.loads(sys.stdin.read() or '{}'); print(m.get('phase','?'), str(m.get('level','?')).replace(' ','_'), m.get('mode','?'))"; }
SEQ=0
shot() {
  SEQ=$((SEQ + 1)); local f="$OUT/shots/$(printf %03d $SEQ)-$1.jpg"
  xcrun simctl io "$UDID" screenshot --type=jpeg "$f" > /dev/null 2>&1 || true
  [ -f "$f" ] && ( sips -Z 1000 -s formatOptions 70 "$f" > /dev/null 2>&1 & )
}
pids() { ps -axo pid=,command= | awk -v k="$1" '$0 ~ k && !/awk/ { print $1 }'; }
alive() { [ -n "$(pids 'App\\.app/App( |$)')" ]; }
launch() { local t; t=$(ms); xcrun simctl launch "$UDID" "$BUNDLE" >> "$OUT/events.txt" 2>&1; say "LAUNCH at $t ($1)"; LAUNCHED=$t; }
stop() { xcrun simctl terminate "$UDID" "$BUNDLE" >> "$OUT/events.txt" 2>&1; sleep 4; say "terminated ($1)"; }

# Follows the director's marks until one whose phase matches $1 (regex) in mode $2, or $3 seconds pass; takes a
# picture at each mark that shows something, and does the shell's part at bg-ready, kill-ready and loadfail-restore.
LAST=0
follow() {
  local want="$1" mode="$2" limit="$3" t0 stale relaunch=0 n i p lv md
  t0=$(date +%s); stale=$t0
  while :; do
    sleep 2
    marks; n=$(nmarks)
    if [ "$n" -gt "$LAST" ]; then
      stale=$(date +%s)
      for i in $(seq $((LAST + 1)) "$n"); do
        read -r p lv md <<< "$(markat "$i")"
        sed -n "${i}p" "$OUT/marks.jsonl" | cut -c1-300
        case "$p" in
          rules|start|win|fail|bg-back|kill-back|kill-fallback|map-shown|loadfail-first|loadfail-try-again|loadfail-from-map-again|loadfail-reloaded|relaunch-in-level|director-error|cant-be-shown|backdated)
            shot "L$lv-$p" ;;
          rating-call)
            say "RATING CALL seen at the bridge, level $lv"
            for k in 1 2 3 4; do sleep 1; shot "L$lv-rating-$k"; done ;;
          bg-ready)
            sleep 2; shot "L$lv-bg-before"
            xcrun simctl launch "$UDID" com.apple.Preferences >> "$OUT/events.txt" 2>&1
            say "BACKGROUND: Settings opened over the app (level $lv)"; sleep 25; shot "L$lv-bg-away"
            xcrun simctl launch "$UDID" "$BUNDLE" >> "$OUT/events.txt" 2>&1
            say "FOREGROUND: the app opened again (level $lv); app processes: $(pids 'App\\.app/App( |$)' | tr '\n' ' ')" ;;
          kill-ready)
            sleep 2; shot "L$lv-kill-before"
            say "app processes before the end: $(pids 'App\\.app/App( |$)' | tr '\n' ' ')"
            stop "mid-level $lv, as iOS ends an app in the background"
            launch "after the end mid-level $lv" ;;
          win-shot-please)
            for k in 1 2 3; do SEQ=$((SEQ + 1)); f="$OUT/shots/$(printf %03d $SEQ)-L$lv-held-win-$k-$(ms).jpg"; xcrun simctl io "$UDID" screenshot --type=jpeg "$f" > /dev/null 2>&1; sips -Z 1000 -s formatOptions 70 "$f" > /dev/null 2>&1; say "held win picture $k of level $lv: $(basename "$f")"; sleep 1; done
            ack "win-shot-please $lv" ;;
          hide-please)
            for f in "$INST"/public/assets/level-"$(printf %02d "$lv")"-*.js; do mv "$f" "$f.hidden"; done
            say "TRYAGAIN: level $lv's file hidden: $(ls "$INST"/public/assets/ | grep "level-$(printf %02d "$lv")-")"
            ack "hide-please $lv" ;;
          restore-please)
            for f in "$INST"/public/assets/level-"$(printf %02d "$lv")"-*.js.hidden; do mv "$f" "${f%.hidden}"; done
            say "TRYAGAIN: level $lv's file put back: $(ls "$INST"/public/assets/ | grep "level-$(printf %02d "$lv")-")"
            ack "restore-please $lv" ;;
          C-kill-please)
            sleep 2; shot "L$lv-C-before-end"
            stop "mid-level $lv, three moves in, as iOS ends an app in the background"
            for f in "$INST"/public/assets/level-"$(printf %02d "$lv")"-*.js; do mv "$f" "$f.hidden"; done
            say "TRYAGAIN: level $lv's file hidden: $(ls "$INST"/public/assets/ | grep "level-$(printf %02d "$lv")-")"
            launch "after the end mid-level $lv, its file away" ;;
          A-first|A-try-again|B-first|B-from-map-again|C-first|C-after-press|C-no-reload|C-try-again|tryagain-boot)
            shot "L$lv-$p" ;;
          loadfail-restore-please)
            for f in "$INST"/public/assets/level-"$(printf %02d "$FAIL_LEVEL")"-*.js.hidden; do mv "$f" "${f%.hidden}"; done
            say "LOADFAIL: level $FAIL_LEVEL's file put back: $(ls "$INST"/public/assets/ | grep "level-$(printf %02d "$FAIL_LEVEL")-")" ;;
        esac
        if [ "$md" = "$mode" ] && echo "$p" | grep -Eq "^($want)$"; then LAST=$n; return 0; fi
      done
      LAST=$n
    fi
    if ! alive && [ $(($(date +%s) - t0)) -gt 30 ]; then
      relaunch=$((relaunch + 1))
      say "the app is not running (watchdog, or gone): launch again ($relaunch)"
      cp ~/Library/Logs/DiagnosticReports/*WebKit* ~/Library/Logs/DiagnosticReports/App* "$OUT/" 2> /dev/null || true
      [ "$relaunch" -gt 8 ] && { say "too many relaunches"; return 1; }
      launch "relaunch after the app was gone"; sleep 10
    fi
    [ $(($(date +%s) - t0)) -gt "$limit" ] && { say "limit of $limit s reached waiting for $want"; return 1; }
    [ $(($(date +%s) - stale)) -gt 1200 ] && { say "no new mark for 20 minutes waiting for $want"; return 1; }
  done
}

# ---- tryagain (as test/qa-whole-branch-tryagain-2801fa9, task 6DWYx): a level's file away, then back ------------
if want tryagain; then
config '{"name":"'"$LABEL"'","mode":"tryagain","levels":'"${TRY_LEVELS:-[20,22,23]}"',"seedStarsBelow":23,"shotWait":5,"levelLimit":900}'
launch "try again"
follow 'tryagain-done|C-kill-not-done' tryagain 3600 || say "the tryagain part did not finish"
shot "end-of-tryagain"
for f in "$INST"/public/assets/*.js.hidden; do [ -f "$f" ] && mv "$f" "${f%.hidden}"; done
stop "end of the tryagain part"
publish tryagain
fi

# ---- repeat11 (task 8XJKP): level 11 won REPEAT times from the map, the screen taken every ~2 s throughout -------
if want repeat11; then
mkdir -p "$OUT/burst"
# Each burst picture is named <ms before the capture>-<ms after it>: on a busy Mac a capture can take seconds.
( while :; do a=$(ms); f="$OUT/burst/tmp.jpg"; xcrun simctl io "$UDID" screenshot --type=jpeg "$f" > /dev/null 2>&1 && mv "$f" "$OUT/burst/$a-$(ms).jpg" && sips -Z 1000 -s formatOptions 60 "$OUT/burst/$a-"*.jpg > /dev/null 2>&1; sleep 1; done ) &
BURSTPID=$!
( while sleep 300; do publish repeat11-so-far; done ) &
PUBPID=$!
config '{"name":"'"$LABEL"'","mode":"play","part":"repeat11","fps":6,"levels":[11],"repeat":'"${REPEAT:-10}"',"holdWin":1,"seedStarsBelow":23,"endless":0,"shotWait":10,"levelLimit":600}'
launch "level 11 again and again"
follow 'done' play 5400 || say "the repeat11 part did not finish"
kill "$BURSTPID" "$PUBPID" 2> /dev/null
shot "end-of-repeat11"
stop "end of the repeat11 part"
publish repeat11
fi

# ---- 1. cold launches --------------------------------------------------------------------------------------------
if want launch; then
config '{"name":"'"$LABEL"'","mode":"launch"}'
for k in 1 2 3; do
  [ "$k" -gt 1 ] && { stop "before cold launch $k"; sleep 10; }
  launch "cold launch $k"
  echo "$k $LAUNCHED" >> "$OUT/launches.txt"
  follow 'map-shown' launch 300 || say "cold launch $k: no map-shown mark"
done
stop "end of the launch part"
publish launch
fi

# ---- 1b. a reviewer's path, by real taps --------------------------------------------------------------------------
if want review; then
config '{"name":"'"$LABEL"'","mode":"review","fps":10}'
( while sleep 240; do publish review-so-far; done ) &
PUBPID=$!
mkdir -p "$OUT/review"
TEST_RUNNER_REVIEW_OUT="$OUT/review" TEST_RUNNER_REVIEW_BUNDLE_ID="$BUNDLE" \
xcodebuild test -project "$HERE/A11yAudit/A11yAudit.xcodeproj" -scheme A11yAudit -derivedDataPath "$ROOT/build/a11yaudit" \
  -destination "id=$UDID" -only-testing:A11yAuditUITests/ReviewPath \
  -parallel-testing-enabled NO -disable-concurrent-destination-testing \
  -resultBundlePath "$OUT/review/result.xcresult" > "$OUT/review/xcodebuild.log" 2>&1 &
XP=$!
( sleep 3000; if kill -0 "$XP" 2> /dev/null; then echo "WATCHDOG: review stopped after 3000 s" | tee -a "$OUT/events.txt"; kill "$XP"; sleep 5; pkill -f xcodebuild; fi ) &
WD=$!
wait "$XP"; say "review: xcodebuild test exit code $?"
kill "$WD" 2> /dev/null || true
tail -n 80 "$OUT/review/xcodebuild.log" > "$OUT/review/xcodebuild-tail.txt"
rm -rf "$OUT/review/result.xcresult"
for f in "$OUT"/review/shots/*.png; do [ -f "$f" ] && sips -s format jpeg -s formatOptions 75 -Z 1400 "$f" --out "${f%.png}.jpg" > /dev/null && rm "$f"; done
kill "$PUBPID" 2> /dev/null || true
stop "end of the review part"
publish review
fi

# ---- 2. play-through ---------------------------------------------------------------------------------------------
if want play; then
config '{"name":"'"$LABEL"'","mode":"play","part":"play","fps":6,"levels":'"$PLAY_LEVELS"',"endless":2,"bgAt":[9,31],"killAt":[14],"shotWait":5,"levelLimit":600}'
launch "play-through"
follow 'done' play 7200 || say "play-through did not finish"
shot "end-of-play"
stop "end of the play part"
publish play
fi

# ---- 3. a level whose script file can't be read --------------------------------------------------------------------
if want loadfail; then
for f in "$INST"/public/assets/level-"$(printf %02d "$FAIL_LEVEL")"-*.js; do mv "$f" "$f.hidden"; done
say "LOADFAIL: level $FAIL_LEVEL's file hidden: $(ls "$INST"/public/assets/ | grep "level-$(printf %02d "$FAIL_LEVEL")-")"
config '{"name":"'"$LABEL"'","mode":"loadfail","failLevel":'"$FAIL_LEVEL"',"shotWait":5}'
launch "load failure"
follow 'loadfail-done' loadfail 600 || say "load-failure part did not finish"
for f in "$INST"/public/assets/level-"$(printf %02d "$FAIL_LEVEL")"-*.js.hidden; do [ -f "$f" ] && mv "$f" "${f%.hidden}"; done
stop "end of the load-failure part"
publish loadfail
fi

# ---- 4. Apple's accessibility audit --------------------------------------------------------------------------------
if want audit; then
config '{"name":"'"$LABEL"'","mode":"audit"}'
mkdir -p "$OUT/audit"
TEST_RUNNER_AUDIT_OUT="$OUT/audit" TEST_RUNNER_AUDIT_ORIENTATION=left TEST_RUNNER_AUDIT_BUNDLE_ID="$BUNDLE" \
xcodebuild test -project "$HERE/A11yAudit/A11yAudit.xcodeproj" -scheme A11yAudit -derivedDataPath "$ROOT/build/a11yaudit" \
  -destination "id=$UDID" -only-testing:A11yAuditUITests/A11yAudit \
  -parallel-testing-enabled NO -disable-concurrent-destination-testing \
  -resultBundlePath "$OUT/audit/result.xcresult" > "$OUT/audit/xcodebuild.log" 2>&1 &
XP=$!
( sleep 1800; if kill -0 "$XP" 2> /dev/null; then echo "WATCHDOG: audit stopped after 1800 s" | tee -a "$OUT/events.txt"; kill "$XP"; sleep 5; pkill -f xcodebuild; fi ) &
WD=$!
wait "$XP"; say "audit: xcodebuild test exit code $?"
kill "$WD" 2> /dev/null || true
tail -n 80 "$OUT/audit/xcodebuild.log" > "$OUT/audit/xcodebuild-tail.txt"
rm -rf "$OUT/audit/result.xcresult"
for f in "$OUT"/audit/shots/*.png; do [ -f "$f" ] && sips -s format jpeg -s formatOptions 75 -Z 1400 "$f" --out "${f%.png}.jpg" > /dev/null && rm "$f"; done
marks
publish audit
fi

# ---- 5. the rating request, on a fresh install ---------------------------------------------------------------------
if want rating; then
stop "before the rating part"
cp "$OUT/marks.jsonl" "$OUT/marks-main.jsonl"
xcrun simctl uninstall "$UDID" "$BUNDLE"
xcrun simctl install "$UDID" "$APP"
INST=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" app)
BOX=""; LAST=0; rm -f "$OUT/marks.jsonl"
say "installed again (fresh) at $INST"
rating_part() {
  config "$2"
  launch "rating part $1"
  follow 'done' play 3000 || say "rating part $1 did not finish"
  shot "rating-$1-end"
  stop "end of rating part $1"
}
rating_part day1 '{"name":"'"$LABEL"'","mode":"play","part":"rating-day1","fps":6,"levels":[1,2,3,4,5],"endless":0,"shotWait":9,"levelLimit":600}'
rating_part later '{"name":"'"$LABEL"'","mode":"play","part":"rating-later","fps":6,"levels":[6],"endless":0,"shotWait":9,"levelLimit":600,"backdate":1}'
rating_part again '{"name":"'"$LABEL"'","mode":"play","part":"rating-again","fps":6,"levels":[7],"endless":0,"shotWait":9,"levelLimit":600}'
marks
mv "$OUT/marks.jsonl" "$OUT/rating-marks.jsonl"; mv "$OUT/marks-main.jsonl" "$OUT/marks.jsonl"
kill "$LOGPID" 2> /dev/null || true
grep -n "rating request" "$OUT/device-log.txt" > "$OUT/rating-lines.txt" || echo "(no rating line in the device log)" > "$OUT/rating-lines.txt"
python3 - "$OUT/marks.jsonl" "$OUT/rating-marks.jsonl" > "$OUT/rating-summary.txt" << 'PY'
import json, sys
for f in sys.argv[1:]:
    marks = [json.loads(l) for l in open(f) if l.strip()]
    print('==', f.split('/')[-1], len(marks), 'marks')
    wins = [m for m in marks if m.get('phase') == 'win']
    calls = [m for m in marks if m.get('phase') == 'rating-call']
    for m in marks:
        if m.get('phase') in ('backdated', 'backdate-skipped', 'rating-call', 'rating-answer', 'rating-error', 'no-bridge') or (m.get('phase') == 'win' and 'rating' in f):
            print(m.get('t'), m.get('mode'), 'L%s' % m.get('level'), m.get('phase'), json.dumps({k: m[k] for k in ('was', 'now', 'answer', 'error', 'why', 'card', 'progress') if k in m}))
    print('wins: %d; rating calls: %d' % (len(wins), len(calls)))
    for c in calls:
        before = [w for w in wins if w['t'] <= c['t']]
        w = before[-1] if before else None
        print('call at %s, level %s: %s ms after that level\'s win card' % (c['t'], c.get('level'), (c['t'] - w['t']) if w else '?'))
PY
cat "$OUT/rating-summary.txt" "$OUT/rating-lines.txt"
publish rating
fi

# ---- the end -----------------------------------------------------------------------------------------------------
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/configs.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
xcrun simctl shutdown "$UDID" 2> /dev/null; xcrun simctl delete "$UDID" 2> /dev/null
kill "$USEPID" 2> /dev/null
say "run over"
publish end
