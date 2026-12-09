#!/bin/bash
# TEST ONLY. measure.sh <device name> <out dir> <first-open rounds> <relaunch rounds>
# Times launch -> tappable level map for the rehearsal app (main + #204 + #206), on one simulator.
# Adapted from the start-time test (26 Nov 2026): same probe, same timing, one app instead of two.
#   first-open: the app is uninstalled and installed again before the launch (a new player's first start).
#   relaunch:   the app is quit and launched again (a cold start of an installed app; no process left).
set -u
NAME="$1"; OUT="$2"; FRESH="$3"; WARM="$4"
mkdir -p "$OUT"
APP=t/build/ios/Build/Products/Release-iphonesimulator/App.app
ID=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")
UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
for rt in sorted(d, reverse=True):
  for x in d[rt]:
    if x['name']=='$NAME': print(x['udid']); sys.exit()")
if [ -z "$UDID" ]; then
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print([t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']=='$NAME'][0])")
  RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS']; print(sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')])[-1]['identifier'])")
  echo "making $NAME ($TYPE) on $RT"
  UDID=$(xcrun simctl create "$NAME" "$TYPE" "$RT")
fi
[ -z "$UDID" ] && { echo "no simulator $NAME"; exit 1; }
xcrun simctl list devices | grep "$UDID" | tee "$OUT/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
sleep 30   # let the fresh system settle
ms() { python3 -c 'import time; print(int(time.time()*1000))'; }
one() { # one <kind> <round>
  local K="$1" R="$2" LOG="$OUT/console-$1-$2.txt"
  xcrun simctl terminate "$UDID" "$ID" > /dev/null 2>&1 || true
  sleep 3
  local T0; T0=$(ms)
  xcrun simctl launch --console-pty "$UDID" "$ID" > "$LOG" 2>&1 &
  local P=$!
  local GOT=""
  for i in $(seq 1 600); do
    GOT=$(grep -a 'STARTPROBE map' "$LOG" | head -n 1)
    [ -n "$GOT" ] && break
    sleep 0.2
  done
  kill $P 2> /dev/null; wait $P 2> /dev/null
  xcrun simctl io "$UDID" screenshot "$OUT/screen-$K-$R.png" > /dev/null 2>&1 || true
  xcrun simctl terminate "$UDID" "$ID" > /dev/null 2>&1 || true
  local HTML; HTML=$(grep -a 'STARTPROBE html' "$LOG" | head -n 1)
  python3 - "$K" "$R" "$T0" "$GOT" "$HTML" >> "$OUT/runs.jsonl" <<'PY'
import json,sys,re
k,r,t0,got,html=sys.argv[1:6]
def parse(s):
  m=re.search(r'STARTPROBE \w+ (\d+) (\d+)', s); return (int(m.group(1)), int(m.group(2))) if m else (None,None)
me,mp=parse(got); he,hp=parse(html); t0=int(t0)
print(json.dumps({'kind':k,'round':int(r),'launch_to_map_ms':(me-t0) if me else None,'launch_to_html_ms':(he-t0) if he else None,'page_to_map_ms':mp}))
PY
  tail -n 1 "$OUT/runs.jsonl"
}
for r in $(seq 1 "$FRESH"); do
  xcrun simctl uninstall "$UDID" "$ID" > /dev/null 2>&1 || true
  xcrun simctl install "$UDID" "$APP"
  one first-open "$r"
done
for r in $(seq 1 "$WARM"); do
  one relaunch "$r"
done
python3 - "$OUT/runs.jsonl" <<'PY' | tee "$OUT/summary.txt"
import json,sys,statistics as st
rows=[json.loads(l) for l in open(sys.argv[1])]
for kind in ('first-open','relaunch'):
  v=sorted(x['launch_to_map_ms'] for x in rows if x['kind']==kind and x['launch_to_map_ms'])
  p=sorted(x['page_to_map_ms'] for x in rows if x['kind']==kind and x['page_to_map_ms'])
  miss=sum(1 for x in rows if x['kind']==kind and not x['launch_to_map_ms'])
  if v: print(f"{kind:10} launch->map ms: each {v} median {st.median(v):.0f} | page->map ms each {p} | missing {miss}")
  else: print(f"{kind:10} no result, missing {miss}")
PY
