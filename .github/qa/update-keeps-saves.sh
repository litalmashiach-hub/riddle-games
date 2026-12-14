#!/usr/bin/env bash
# TEST ONLY, never for merging. A player's launch install updated to the first update, in the iPhone simulator:
# 1.0 is installed and played (settings changed, level 1 won, level 2 left half done) through the game's own buttons,
# then 1.1 is installed OVER it (no uninstall), as the App Store does, and opened. Both stores are read at each step.
# Usage: update-keeps-saves.sh <1.0 App.app> <1.1 App.app> <out dir> <device name prefix>
set -uo pipefail
A10="$1"; A11="$2"; OUT="$3"; WANT="$4"
QA="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
log() { echo "== $*" | tee -a "$OUT/log.txt"; }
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
  node "$QA/inspect.mjs" "$1" "${2:-240}" > "$OUT/step-$N-$1.json" 2>> "$OUT/log.txt"; local rc=$?
  head -c 4000 "$OUT/step-$N-$1.json" | tee -a "$OUT/log.txt"; echo | tee -a "$OUT/log.txt"
  N=$((N+1)); return $rc
}
N=10
shot() { $S io "$UDID" screenshot "$OUT/$1.png" > /dev/null 2>&1; }
data() { $S get_app_container "$UDID" "$BID" data 2>/dev/null; }
show() { # what each store holds now, also as JSON for the summary
  local D; D=$(data); log "stores: $1"
  if [ -z "$D" ]; then echo "app not installed" | tee -a "$OUT/log.txt"; return; fi
  python3 - "$D" "$BID" "$1" "$OUT/stores.jsonl" <<'PY' | tee -a "$OUT/log.txt"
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

log "A. Install the launch version (1.0) on a fresh simulator and play it"
$S uninstall "$UDID" "$BID" > /dev/null 2>&1
$S install "$UDID" "$A10"
launch 25; shot a1-v10-first-start
start_proxy || log "NO WEB INSPECTOR"
step load 120 && step settings 240 && step winLevel1 400 && { shot a2-v10-level1-won; step halfLevel2 300; } ; shot a3-v10-level2-half-done
PLAYED=$?
step read 60
quit; show "after playing 1.0 and closing it"

log "B. Install the first update (1.1) over it: no uninstall"
$S install "$UDID" "$A11"
log "installed app now: $(plutil -extract CFBundleShortVersionString raw "$($S get_app_container "$UDID" "$BID" app)/Info.plist") ($(plutil -extract CFBundleVersion raw "$($S get_app_container "$UDID" "$BID" app)/Info.plist"))"
show "after installing 1.1 over 1.0, before opening it"

log "C. Open 1.1"
launch 25; shot c1-v11-first-start
start_proxy || true
step load 120; step read 60; step look 60
log "D. Go on with the half-done level in 1.1: one more move, then close and open again"
step oneMoreMove 240; shot d1-v11-one-more-move
quit; show "after a move in 1.1 and closing it"
launch 25; shot d2-v11-reopened
start_proxy || true
step load 120; step read 60; step look 60
log "E. Stars on the map and the settings screen in 1.1"
step toMap 120; shot e1-v11-map
step toAbout 120; shot e2-v11-settings
quit; show "end"
[ -n "$IWDP" ] && kill "$IWDP" 2>/dev/null
$S shutdown "$UDID" > /dev/null 2>&1
log "done"
