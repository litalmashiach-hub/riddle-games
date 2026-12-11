#!/bin/bash
# TEST ONLY, never for merging. time.sh <simulator name> <out dir> <first-open rounds> <relaunch rounds>
# Times both versions' timing builds on ONE simulator, turn about (the order flips every round):
#   first-open  the app is removed and installed again, then launched: a new player's first start;
#   relaunch    the app was quit (terminated), then launched again: a later cold start;
#   resume      right after a relaunch has reached level 1's card, the Settings app is opened for 3 s and the game
#               launched again: a warm return from the background.
# Time runs from the moment before `simctl launch` (the Mac's clock, which the simulator shares) to the probe's lines.
set -u
NAME="$1"; OUT="$2"; FRESH="$3"; WARM="$4"
mkdir -p "$OUT"; : > "$OUT/runs.jsonl"
# (macOS's own bash 3.2 has no associative arrays: two small functions instead)
app_of() { echo "$OUT/$1-timed/Build/Products/Release-iphonesimulator/App.app"; }
bid_of() { /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$(app_of "$1")/Info.plist"; }
echo "launch: $(bid_of launch), update: $(bid_of update)"
UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
import re
def ver(rt): m = re.search(r'iOS-(\d+)-(\d+)', rt); return [int(m.group(1)), int(m.group(2)), -len(rt)] if m else [0]
for rt in sorted(d, key=ver, reverse=True):
  for x in d[rt]:
    if x['name']=='$NAME': print(x['udid']); sys.exit()")
[ -z "$UDID" ] && { echo "no simulator named $NAME"; xcrun simctl list devices available; exit 1; }
xcrun simctl list devices | grep "$UDID" | tee "$OUT/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null
sleep 60   # let the fresh system settle
ms() { python3 -c 'import time; print(int(time.time()*1000))'; }
wait_for() { # wait_for <log> <word> <seconds>: first line "STARTPROBE <word> ..." in the log
  local n=$(( $3 * 10 )) got=""
  for i in $(seq 1 $n); do got=$(grep -a "STARTPROBE $2 " "$1" | tail -n 1); [ -n "$got" ] && break; sleep 0.1; done
  echo "$got"
}
record() { # record <label> <kind> <round> <t0> <log> [resume t1]
  python3 - "$@" >> "$OUT/runs.jsonl" <<'PY'
import json, sys, re
l, k, r, t0, log = sys.argv[1:6]; t1 = int(sys.argv[6]) if len(sys.argv) > 6 else None
t0 = int(t0); rows = {}
for line in open(log, errors='replace'):
  m = re.search(r'STARTPROBE (\w+) (\d+) (\d+)(?: (\S+))?', line)
  if m and m.group(1) not in rows: rows[m.group(1)] = (int(m.group(2)), int(m.group(3)), m.group(4))
def at(w): return rows[w][0] - t0 if w in rows else None
out = {'app': l, 'kind': k, 'round': int(r)}
if t1 is None:
  out.update(html=at('html'), content=at('content'), tap=at('tap'), cover=at('cover'),
             page_to_tap=rows['tap'][1] if 'tap' in rows else None, label=rows['tap'][2] if 'tap' in rows else None)
  # The player can tap once the page is ready AND the app's launch cover has faded (0.3 s after its wait ends).
  if out['tap'] is not None:
    out['ready'] = max(out['tap'], out['cover'] + 300) if out['cover'] is not None else out['tap']
else:
  res = [int(m.group(1)) for m in re.finditer(r'STARTPROBE resume (\d+)', open(log, errors='replace').read())]
  res = [x for x in res if x >= t1]
  out.update(resume=(res[0] - t1) if res else None)
print(json.dumps(out))
PY
  tail -n 1 "$OUT/runs.jsonl"
}
one() { # one <label> <kind> <round> [resume]: launch with the console attached, wait for level 1's card
  local L="$1" K="$2" R="$3" LOG="$OUT/console-$1-$2-$3.txt" B; B=$(bid_of "$1")
  xcrun simctl terminate "$UDID" "$B" > /dev/null 2>&1 || true
  sleep 3
  local T0; T0=$(ms)
  xcrun simctl launch --console-pty "$UDID" "$B" > "$LOG" 2>&1 &
  local P=$!
  wait_for "$LOG" tap 90 > /dev/null
  sleep 1   # let the cover's fade end
  record "$L" "$K" "$R" "$T0" "$LOG"
  if [ "${4:-}" = resume ]; then
    xcrun simctl launch "$UDID" com.apple.Preferences > /dev/null 2>&1
    sleep 3
    local T1; T1=$(ms)
    xcrun simctl launch "$UDID" "$B" > /dev/null 2>&1
    for i in $(seq 1 300); do grep -aq "STARTPROBE resume" "$LOG" && break; sleep 0.1; done
    sleep 0.5
    record "$L" resume "$R" "$T0" "$LOG" "$T1"
  fi
  kill $P 2> /dev/null; wait $P 2> /dev/null
  xcrun simctl terminate "$UDID" "$B" > /dev/null 2>&1 || true
}
order() { [ $(( $1 % 2 )) = 1 ] && echo "launch update" || echo "update launch"; }
# One untimed start of each, so neither is the simulator's very first.
for L in launch update; do xcrun simctl install "$UDID" "$(app_of "$L")"; one "$L" warmup 0; done
for r in $(seq 1 "$FRESH"); do
  for L in $(order "$r"); do
    xcrun simctl uninstall "$UDID" "$(bid_of "$L")" > /dev/null 2>&1 || true
    xcrun simctl install "$UDID" "$(app_of "$L")"
    one "$L" first-open "$r"
  done
done
for r in $(seq 1 "$WARM"); do
  for L in $(order "$r"); do one "$L" relaunch "$r" resume; done
done
xcrun simctl launch "$UDID" "$(bid_of update)" > /dev/null 2>&1; sleep 15
xcrun simctl io "$UDID" screenshot "$OUT/last-screen.png" > /dev/null 2>&1 || true
python3 "$(dirname "$0")/summary.py" "$OUT/runs.jsonl"
