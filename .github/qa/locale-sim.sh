#!/usr/bin/env bash
# TEST ONLY, never for merging (task 8Z2ug). The launch version (7b571d7) as the iPhone app in the simulator, with the
# device's language, region, calendar, digits and time zone set to settings other than US English, one trial each:
# fresh install, settings changed, level 1 won and level 2 left half done through the game's own buttons, the app
# ended and opened again, then stars, settings, the unfinished level and the map read back. Crash logs are kept.
# Usage: locale-sim.sh <App.app> <out dir> <device name prefix>
set -uo pipefail
APP="$1"; OUT="$2"; WANT="$3"
QA="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
log() { echo "== $*" | tee -a "$OUT/log.txt"; }
S="xcrun simctl"
BID=$(plutil -extract CFBundleIdentifier raw "$APP/Info.plist")
log "app: $BID $(plutil -extract CFBundleShortVersionString raw "$APP/Info.plist") ($(plutil -extract CFBundleVersion raw "$APP/Info.plist"))"
UDID=$(xcrun simctl list devices available -j | WANT="$WANT" python3 -c '
import json,os,sys
d=json.load(sys.stdin)["devices"]
rts=sorted([r for r in d if "iOS" in r], key=lambda r:[int(x) for x in r.split("iOS-")[1].split("-")])
for r in reversed(rts):
  for dev in d[r]:
    if dev["name"].startswith(os.environ["WANT"]): print(dev["udid"]); sys.exit()')
[ -n "$UDID" ] || { log "no simulator named $WANT"; xcrun simctl list devices available | tee -a "$OUT/log.txt"; exit 1; }
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/log.txt"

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
  ios_webkit_debug_proxy -s "unix:$sock" > "$OUT/proxy-$T.log" 2>&1 &
  IWDP=$!; sleep 3
}
N=10; T=setup
step() { # step <name> <timeout s>
  log "[$T] step $1"
  node "$QA/inspect.mjs" "$1" "${2:-240}" > "$OUT/step-$N-$T-$1.json" 2>> "$OUT/log.txt"; local rc=$?
  head -c 3000 "$OUT/step-$N-$T-$1.json" | tee -a "$OUT/log.txt"; echo | tee -a "$OUT/log.txt"
  [ $rc -eq 0 ] || log "[$T] STEP FAILED: $1 (exit $rc)"
  N=$((N+1)); return $rc
}
shot() { $S io "$UDID" screenshot "$OUT/$T-$1.png" > /dev/null 2>&1; }
launch() { $S launch "$UDID" "$BID" | tee -a "$OUT/log.txt"; sleep "${1:-20}"; }
quit() { $S terminate "$UDID" "$BID" > /dev/null 2>&1; sleep 4; }
crashes() { ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i -E "^App[-_.]|WebContent|com.apple.WebKit" | head -20; }

trial() { # trial <name> <language> <AppleLocale> <time zone>
  T="$1"; local LANGS="$2" LOC="$3" TZNAME="$4"
  log "TRIAL $T: language $LANGS, region $LOC, time zone $TZNAME"
  $S shutdown "$UDID" > /dev/null 2>&1
  sudo systemsetup -settimezone "$TZNAME" > /dev/null 2>&1 || sudo ln -sf "/usr/share/zoneinfo/$TZNAME" /etc/localtime
  log "host time now: $(date)"
  $S boot "$UDID"; $S bootstatus "$UDID" -b > /dev/null
  $S spawn "$UDID" defaults write -g AppleLanguages -array "$LANGS" en
  $S spawn "$UDID" defaults write -g AppleLocale -string "$LOC"
  $S shutdown "$UDID"; $S boot "$UDID"; $S bootstatus "$UDID" -b > /dev/null
  log "device now: languages $($S spawn "$UDID" defaults read -g AppleLanguages | tr -d '\n ') locale $($S spawn "$UDID" defaults read -g AppleLocale)"
  local before; before=$(crashes | wc -l)
  $S uninstall "$UDID" "$BID" > /dev/null 2>&1
  $S install "$UDID" "$APP"
  launch 25; shot 1-first-start
  start_proxy || log "[$T] NO WEB INSPECTOR"
  step load 120; step locale 60; step mapFits 60; shot 2-map
  step settings 240 && step winLevel1 400 && { shot 3-level1-won; step halfLevel2 300; }; shot 4-level2-half
  step read 60
  quit
  log "[$T] Open again"
  launch 25; shot 5-reopened
  start_proxy || true
  step load 120; step read 60; step look 60
  step toMap 120; shot 6-map-after; step mapFits 60
  step toAbout 120; shot 7-settings-after
  quit
  log "[$T] crash reports, newest first (were $before before the trial):"; crashes | tee -a "$OUT/log.txt"
}
trial ar 'ar-SA' 'ar_SA@calendar=islamic-umalqura;numbers=arab' 'Asia/Riyadh'
trial he 'he-IL' 'he_IL' 'Asia/Jerusalem'
trial th 'th-TH' 'th_TH@calendar=buddhist;numbers=thai' 'Asia/Bangkok'
trial ja 'ja-JP' 'ja_JP@calendar=japanese' 'Pacific/Kiritimati'
trial hi 'hi-IN' 'hi_IN@numbers=deva' 'Pacific/Pago_Pago'
[ -n "$IWDP" ] && kill "$IWDP" 2>/dev/null
$S shutdown "$UDID" > /dev/null 2>&1
log "done"
