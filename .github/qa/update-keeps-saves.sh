#!/usr/bin/env bash
# TEST ONLY, never for merging. A player's launch install updated to the first update, in the iPhone simulator:
# 1.0 is installed and played (settings changed, level 1 won, level 2 left half done) through the game's own buttons,
# then 1.1 is installed OVER it (no uninstall), as the App Store does, and opened. Both stores are read at each step.
# Three trials, each from a fresh install of 1.0 (task SkFQX):
#   normal       play, close >= 1.5 s after the last save, update, go on in 1.1 (the KeVhs test)
#   fastmove     play, then one more move and the app ended within a second of it, update
#   fastsetting  play, then Music turned off and the app ended within a second of it, update
#   lagged       play 1.0 calmly, then set the web view's storage one save behind the app's copy (stars, settings
#                and level each), as when iOS ends the app within ~255 ms of a save, update, check the copy's values win
#   control      the same "lagged" trial with the first update before #313 (A11OLD), which should lose them
# Usage: update-keeps-saves.sh <1.0 App.app> <1.1 App.app> <out dir> <device name prefix> [<1.1 before #313 App.app>]
# TRIALS (env) picks trials, default "normal fastmove fastsetting".
set -uo pipefail
A10="$1"; A11="$2"; OUT="$3"; WANT="$4"; A11OLD="${5:-}"; TRIALS="${TRIALS:-normal fastmove fastsetting}"
QA="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
log() { echo "== $*" | tee -a "$OUT/log.txt"; }
now_ms() { perl -MTime::HiRes=time -e 'printf "%d\n", time*1000'; }
S="xcrun simctl"
BID=$(plutil -extract CFBundleIdentifier raw "$A10/Info.plist")
BID11=$(plutil -extract CFBundleIdentifier raw "$A11/Info.plist")
log "1.0: $BID $(plutil -extract CFBundleShortVersionString raw "$A10/Info.plist") ($(plutil -extract CFBundleVersion raw "$A10/Info.plist"))"
log "1.1: $BID11 $(plutil -extract CFBundleShortVersionString raw "$A11/Info.plist") ($(plutil -extract CFBundleVersion raw "$A11/Info.plist"))"
[ "$BID" = "$BID11" ] || log "BUNDLE ID DIFFERS: an update would be a new app"

UDID=$(xcrun simctl list devices available -j | WANT="$WANT" python3 -c '
import json,os,sys
d=json.load(sys.stdin)["devices"]
rts=sorted([r for r in d if "iOS" in r], key=lambda r:[int(x) for x in r.split("iOS-")[1].split("-")])
for r in reversed(rts):
  for dev in d[r]:
    if dev["name"].startswith(os.environ["WANT"]): print(dev["udid"]); sys.exit()')
[ -n "$UDID" ] || { log "no simulator named $WANT"; xcrun simctl list devices available | tee -a "$OUT/log.txt"; exit 1; }
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/log.txt"
$S boot "$UDID"; $S bootstatus "$UDID" -b > /dev/null

IWDP=""
start_proxy() {
  pkill -f ios_webkit_debug_proxy 2>/dev/null; sleep 1
  local sock=""
  for i in $(seq 1 30); do
    sock=$(lsof -aUc launchd_sim 2>/dev/null | grep -o '/[^ ]*com.apple.webinspectord_sim.socket' | head -1)
    [ -z "$sock" ] && sock=$(find /private/tmp -name 'com.apple.webinspectord_sim.socket' 2>/dev/null | head -1)
    [ -n "$sock" ] && break; sleep 2
  done
  log "web inspector socket: ${sock:-none}"
  [ -n "$sock" ] || return 1
  ios_webkit_debug_proxy -s "unix:$sock" > "$OUT/proxy.log" 2>&1 &
  IWDP=$!; sleep 3
}
step() { # step <name> <timeout s>: runs one driver step in the app's page, keeps its JSON
  log "step $1"
  node "$QA/inspect.mjs" "$1" "${2:-240}" > "$OUT/step-$N-$T-$1.json" 2>> "$OUT/log.txt"; local rc=$?
  head -c 4000 "$OUT/step-$N-$T-$1.json" | tee -a "$OUT/log.txt"; echo | tee -a "$OUT/log.txt"
  N=$((N+1)); return $rc
}
N=10; T=setup
shot() { $S io "$UDID" screenshot "$OUT/$T-$1.png" > /dev/null 2>&1; }
data() { $S get_app_container "$UDID" "$BID" data 2>/dev/null; }
show() { # what each store holds now, also as JSON for the summary
  local D; D=$(data); log "stores: $1"
  if [ -z "$D" ]; then echo "app not installed" | tee -a "$OUT/log.txt"; return; fi
  python3 - "$D" "$BID" "$T: $1" "$OUT/stores.jsonl" <<'PY' | tee -a "$OUT/log.txt"
import glob,json,os,plistlib,sqlite3,sys
D,BID,label,jl=sys.argv[1:5]
res={"when":label,"copy":{},"web":{}}
pl=f"{D}/Library/Preferences/{BID}.plist"
if os.path.exists(pl):
  for k,v in plistlib.load(open(pl,"rb")).items():
    if k.startswith("CapacitorStorage."): res["copy"][k[len("CapacitorStorage."):]]=v
files=glob.glob(f"{D}/Library/WebKit/**/localstorage.sqlite3",recursive=True)
res["webFiles"]=[f[len(D)+1:] for f in files]
for f in files:
  c=sqlite3.connect("file:"+f+"?mode=ro",uri=True)
  for k,v in c.execute("select key,value from ItemTable"):
    if isinstance(v,bytes): v=v.decode("utf-16-le","replace")
    res["web"][k]=v
open(jl,"a").write(json.dumps(res)+"\n")
print(json.dumps(res,indent=1))
PY
}
launch() { $S launch "$UDID" "$BID" | tee -a "$OUT/log.txt"; sleep "${1:-20}"; }
quit() { $S terminate "$UDID" "$BID" > /dev/null 2>&1; sleep 4; }

fastquit() { # ends the app right after a fast step; logs the gap between the click and the end
  local f="$1" t0 t1 clicked
  t0=$(now_ms); $S terminate "$UDID" "$BID" > /dev/null 2>&1; t1=$(now_ms)
  clicked=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["ok"]["clickedAt"])' "$f" 2>/dev/null)
  log "FAST CLOSE: click at ${clicked:-?}, terminate sent at $t0, returned at $t1: $(( t0 - ${clicked:-$t0} )) ms from click to terminate"
  sleep 4
}
fresh10() {
  log "[$T] Fresh install of the launch version (1.0)"
  $S terminate "$UDID" "$BID" > /dev/null 2>&1; $S uninstall "$UDID" "$BID" > /dev/null 2>&1
  $S install "$UDID" "$A10"
  launch 25; shot a1-v10-first-start
  start_proxy || log "NO WEB INSPECTOR"
  step load 120
}
update11() {
  log "[$T] Install the first update (1.1) over it: no uninstall"
  $S install "$UDID" "$A11"
  log "installed app now: $(plutil -extract CFBundleShortVersionString raw "$($S get_app_container "$UDID" "$BID" app)/Info.plist") ($(plutil -extract CFBundleVersion raw "$($S get_app_container "$UDID" "$BID" app)/Info.plist"))"
  show "after installing 1.1 over 1.0, before opening it"
  log "[$T] Open 1.1"
  launch 25; shot c1-v11-first-start
  start_proxy || true
  step load 120; step read 60; step look 60
}

if [[ " $TRIALS " == *" normal "* ]]; then
T=normal
log "TRIAL normal: play 1.0, close calmly, update, go on in 1.1"
fresh10
step settings 240 && step winLevel1 400 && { shot a2-v10-level1-won; step halfLevel2 300; } ; shot a3-v10-level2-half-done
step read 60
quit; show "after playing 1.0 and closing it"
update11
log "[$T] One more move in 1.1, then close and open again"
step oneMoreMove 240; shot d1-v11-one-more-move
quit; show "after a move in 1.1 and closing it"
launch 25; shot d2-v11-reopened
start_proxy || true
step load 120; step read 60; step look 60
log "[$T] Stars on the map and the settings screen in 1.1"
step toMap 120; shot e1-v11-map
step toAbout 120; shot e2-v11-settings
quit; show "end"
fi
if [[ " $TRIALS " == *" fastmove "* ]]; then
T=fastmove
log "TRIAL fastmove: play 1.0, one more move and the app ended within a second, update"
fresh10
step settings 240 && step winLevel1 400 && step halfLevel2 300
step fastMove 60; fastquit "$OUT/step-$((N-1))-$T-fastMove.json"
show "after the fast close of 1.0"
update11
step toMap 120; shot e1-v11-map
step toAbout 120; shot e2-v11-settings
quit; show "end"
fi
if [[ " $TRIALS " == *" fastsetting "* ]]; then
T=fastsetting
log "TRIAL fastsetting: play 1.0, Music turned off and the app ended within a second, update"
fresh10
step settingsButMusic 240 && step winLevel1 400
step openAbout 120; step fastMusicOff 60; fastquit "$OUT/step-$((N-1))-$T-fastMusicOff.json"
show "after the fast close of 1.0"
update11
step toAbout 120; shot e2-v11-settings
step toMap 120; shot e1-v11-map
quit; show "end"
fi

behind() { # puts the web view's storage one save behind the app's copy, with the app ended
  local D; D=$(data)
  python3 - "$D" "$OUT/lag-before.json" <<'PY2' | tee -a "$OUT/log.txt"
import glob,json,sqlite3,sys
D,before=sys.argv[1:3]
old=json.load(open(before))["ok"]["stored"]          # the stores after the second move, a calm save earlier
files=glob.glob(f"{D}/Library/WebKit/**/localstorage.sqlite3",recursive=True)
for f in files:
  c=sqlite3.connect(f)
  cur={k:(v.decode("utf-16-le") if isinstance(v,bytes) else v) for k,v in c.execute("select key,value from ItemTable")}
  p=json.loads(cur["riddle-games:progress:v1"]); p["stars"]={}            # the win not yet written
  s=json.loads(cur["riddle-games:settings:v1"]); s["music"]=True          # Music off not yet written
  new={"riddle-games:progress:v1":json.dumps(p,separators=(",",":")),
       "riddle-games:settings:v1":json.dumps(s,separators=(",",":")),
       "riddle-games:level:v1":old["level"]}                              # the third move not yet written
  for k,v in new.items(): c.execute("update ItemTable set value=? where key=?",(v.encode("utf-16-le"),k))
  c.commit(); c.execute("pragma wal_checkpoint(TRUNCATE)"); c.close()
  print("web storage set one save behind in", f[len(D)+1:], json.dumps(new))
PY2
}
lagtrial() { # lagtrial <1.1 app>
  local APP="$1"
  fresh10
  step settings 240 && step winLevel1 400 && step halfLevel2 300 && cp "$OUT/step-$((N-1))-$T-halfLevel2.json" "$OUT/lag-before.json"
  step oneMoreMove 240
  quit; show "after playing 1.0 (3 stars, Music off, level 2 at 3 moves) and closing it calmly"
  behind; show "web view storage set one save behind the copy"
  A11_SAVE="$A11"; A11="$APP"; update11; A11="$A11_SAVE"
  step toAbout 120; shot e2-v11-settings
  step toMap 120; shot e1-v11-map
  quit; show "end"
}
if [[ " $TRIALS " == *" lagged "* ]]; then
T=lagged
log "TRIAL lagged: 1.0 played, web storage one save behind its copy, then 1.1 with #313"
lagtrial "$A11"
fi
if [[ " $TRIALS " == *" control "* ]] && [ -n "$A11OLD" ]; then
T=control
log "TRIAL control: the same, then 1.1 before #313 (expected to lose the last saves)"
lagtrial "$A11OLD"
fi
[ -n "$IWDP" ] && kill "$IWDP" 2>/dev/null
$S shutdown "$UDID" > /dev/null 2>&1
log "done"
