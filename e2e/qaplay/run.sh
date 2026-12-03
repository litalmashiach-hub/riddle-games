#!/bin/bash
# TEST ONLY (branch test/qa-whole-branch-*), never for merging. The whole QA pass at one iPhone size, in one new
# simulator, with nothing attached to the app's page:
#   (this copy, branch test/qa-whole-branch-7b209dd: also a lost 3D context in play mode, see LOST_AT, with the
#    world's reflections counted and the level's brightness read around each loss; and part 2c and 5 below)
#   1. launch  - three cold launches, each timed from `simctl launch` to the map drawn (director: map-shown)
#   2. play    - every level from the map to a win, then Endless Jugs; the app sent to the background mid-level
#                (Settings opened, then the app opened again) and ended mid-level (unfinished moves must come back)
#   2b. rating2- the rating rule's second day: level 1 won again with the first win set to yesterday; iOS should be
#                asked (the app's own log says so, and the simulator shows Apple's card)
#   2c. relight- level 9's label taps as the labels relight after a move, by a real finger (the UI test
#                testRelightTaps): the label's own traveller or nobody must be picked (#185)
#   3. loadfail- one level's script file hidden inside the installed app, then put back before "Try again"
#   4. audit   - Apple's accessibility audit on seven screens (XCUITest, e2e/qaplay/A11yAudit)
#   5. relight-old - control: part 2c again with level 9's label code of before #185 put into the installed app
#                (apps/web/dist-app-old), to show that the check catches the old fault on iOS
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
DEFAULT_LOST='{"6":"back","18":"start","24":"gone"}'
LOST_AT="${LOST_AT:-$DEFAULT_LOST}"
PLAY_LEVELS="${PLAY_LEVELS:-[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35]}"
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
          lost-now|lost-back|lost-card|lost-retried|lost-start-after|lost-start-control|relight-start|relight-done|rating2-win|rating2-asked\?|rating2-done|rules|start|win|fail|bg-back|kill-back|kill-fallback|map-shown|loadfail-first|loadfail-try-again|loadfail-from-map-again|loadfail-reloaded|relaunch-in-level|director-error)
            shot "L$lv-${p%\?}" ;;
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
          rating2-asked\?)
            sleep 3; shot "L$lv-rating2-later" ;;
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

# ---- 1. cold launches --------------------------------------------------------------------------------------------
config '{"name":"'"$LABEL"'","mode":"launch"}'
for k in 1 2 3; do
  [ "$k" -gt 1 ] && { stop "before cold launch $k"; sleep 10; }
  launch "cold launch $k"
  echo "$k $LAUNCHED" >> "$OUT/launches.txt"
  follow 'map-shown' launch 300 || say "cold launch $k: no map-shown mark"
done
stop "end of the launch part"
publish launch

# ---- 2. play-through ---------------------------------------------------------------------------------------------
"$HERE/sampler.sh" "$OUT" "$UDID" "$BUNDLE" &
USEPID=$!
config '{"name":"'"$LABEL"'","mode":"play","fps":6,"levels":'"$PLAY_LEVELS"',"endless":2,"bgAt":[9,31],"killAt":[14],"lostAt":'"$LOST_AT"',"shotWait":5,"levelLimit":600}'
launch "play-through"
follow 'done' play 7200 || say "play-through did not finish"
shot "end-of-play"
kill "$USEPID" 2> /dev/null
stop "end of the play part"
ratinglog() { perl -e 'alarm 400; exec @ARGV' xcrun simctl spawn "$UDID" log show --style compact --last 4h --predicate "subsystem == \"$BUNDLE\" AND category == \"rating\"" > "$OUT/rating-log-$1.txt" 2>&1; say "rating log after $1: $(grep -c 'rating request' "$OUT/rating-log-$1.txt") request lines"; }
ratinglog play
publish play

# ---- 2b. the rating rule's second day ------------------------------------------------------------------------------
L1=$(python3 -c "import json,re; t=open('$APP/public/qaplay.js').read(); m=json.loads(re.search(r'window.__qaMoves = (.*);', t).group(1)); print(next(l['id'] for l in m['order'] if l['number']==1))")
config '{"name":"'"$LABEL"'","mode":"rating2","ratingLevelId":"'"$L1"'","shotWait":5}'
launch "rating, second day"
follow 'rating2-done' rating2 900 || say "rating part did not finish"
shot "rating2-end"
ratinglog rating2
stop "end of the rating part"
publish rating2

# ---- 2c. level 9's label taps as the labels relight, by a real finger ----------------------------------------------
relight() {
  local tag="$1"
  config '{"name":"'"$LABEL"'","mode":"relight","relightWant":3,"relightCap":40,"relightTapWait":30,"shotWait":2}'
  mkdir -p "$OUT/relight-$tag"
  TEST_RUNNER_AUDIT_OUT="$OUT/relight-$tag" TEST_RUNNER_AUDIT_ORIENTATION=left TEST_RUNNER_AUDIT_BUNDLE_ID="$BUNDLE" \
  xcodebuild test -project "$HERE/A11yAudit/A11yAudit.xcodeproj" -scheme A11yAudit \
    -destination "id=$UDID" -derivedDataPath "$ROOT/build/a11yaudit" \
    -only-testing:A11yAuditUITests/A11yAudit/testRelightTaps \
    -parallel-testing-enabled NO -disable-concurrent-destination-testing \
    -resultBundlePath "$OUT/relight-$tag/result.xcresult" > "$OUT/relight-$tag/xcodebuild.log" 2>&1 &
  local XP=$!
  follow 'relight-done' relight 1800 || say "relight ($tag) did not finish"
  ( sleep 120; kill "$XP" 2> /dev/null ) & local WD=$!
  wait "$XP"; say "relight ($tag): xcodebuild test exit code $?"
  kill "$WD" 2> /dev/null || true
  tail -n 60 "$OUT/relight-$tag/xcodebuild.log" > "$OUT/relight-$tag/xcodebuild-tail.txt"
  rm -rf "$OUT/relight-$tag/result.xcresult"
  for f in "$OUT/relight-$tag"/shots/*.png; do [ -f "$f" ] && sips -s format jpeg -s formatOptions 75 -Z 1400 "$f" --out "${f%.png}.jpg" > /dev/null && rm "$f"; done
  cp "$OUT/marks.jsonl" "$OUT/relight-$tag/marks-at-end.jsonl"
  stop "end of the relight part ($tag)"
}
relight fix
publish relight

# ---- 3. a level whose script file can't be read --------------------------------------------------------------------
for f in "$INST"/public/assets/level-"$(printf %02d "$FAIL_LEVEL")"-*.js; do mv "$f" "$f.hidden"; done
say "LOADFAIL: level $FAIL_LEVEL's file hidden: $(ls "$INST"/public/assets/ | grep "level-$(printf %02d "$FAIL_LEVEL")-")"
config '{"name":"'"$LABEL"'","mode":"loadfail","failLevel":'"$FAIL_LEVEL"',"shotWait":5}'
launch "load failure"
follow 'loadfail-done' loadfail 600 || say "load-failure part did not finish"
for f in "$INST"/public/assets/level-"$(printf %02d "$FAIL_LEVEL")"-*.js.hidden; do [ -f "$f" ] && mv "$f" "${f%.hidden}"; done
stop "end of the load-failure part"
publish loadfail

# ---- 4. Apple's accessibility audit --------------------------------------------------------------------------------
config '{"name":"'"$LABEL"'","mode":"audit"}'
mkdir -p "$OUT/audit"
TEST_RUNNER_AUDIT_OUT="$OUT/audit" TEST_RUNNER_AUDIT_ORIENTATION=left TEST_RUNNER_AUDIT_BUNDLE_ID="$BUNDLE" \
xcodebuild test -project "$HERE/A11yAudit/A11yAudit.xcodeproj" -scheme A11yAudit \
  -destination "id=$UDID" -derivedDataPath "$ROOT/build/a11yaudit" \
  -only-testing:A11yAuditUITests/A11yAudit/testAudit \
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

# ---- 5. control: the relight part with level 9's label code of before #185 ---------------------------------------------
if [ -d "$ROOT/apps/web/dist-app-old" ]; then
  cp -R "$ROOT/apps/web/dist-app-old/." "$INST/public/"
  say "RELIGHT-OLD: the app's page replaced by the build with level 9's old label code: $(ls "$INST"/public/assets/ | grep 'level-09-')"
  relight old
  publish relight-old
fi

# ---- the end -----------------------------------------------------------------------------------------------------
mkdir -p "$OUT/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$OUT/configs.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' -o -name 'JetsamEvent*' \) -exec cp {} "$OUT/crashes/" \; 2> /dev/null
ls "$OUT/crashes" > "$OUT/crashes.txt"
xcrun simctl shutdown "$UDID" 2> /dev/null; xcrun simctl delete "$UDID" 2> /dev/null
say "run over"
publish end
