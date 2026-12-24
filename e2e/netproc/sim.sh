#!/bin/bash
# TEST ONLY. sim.sh <runtime id> <device type id> : plays both apps in one new simulator of that iOS.
# A play is <app> <mode> <when>: app "pr" (82f2b8c) or "launch" (87da314); mode control, kill, bgkill or bg (away 90 s, nothing ended); when map, level or solved.
RT="$1"; TYPE="$2"; B=com.example.riddlegames; V=$(echo "$RT" | sed 's/.*iOS-//'); OUT=out/$V; mkdir -p "$OUT"
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; } # lim <seconds> <command> : no command may hang the run
U=$(lim 120 xcrun simctl create "np-$V" "$TYPE" "$RT") || exit 1
lim 120 xcrun simctl boot "$U"; lim 600 xcrun simctl bootstatus "$U" -b > /dev/null; echo "== iOS $V booted $U"
procs() { ps -axo pid=,ppid=,command= | grep -E "com.apple.WebKit.(Networking|WebContent|GPU)" | grep -v grep | sed -E 's#(^ *[0-9]+ +[0-9]+ ).*(com.apple.WebKit.[A-Za-z]+).*#\1\2#'; }
pic() { lim 60 xcrun simctl io "$U" screenshot --type=jpeg "$1" >/dev/null 2>&1; }
one() {
  local app=$1 mode=$2 when=$3 N="$1-$2-$3" L="$OUT/$1-$2-$3.log"; echo "---- iOS $V $N $(date -u +%T)"
  rm -rf now.app; cp -R "$app/App.app" now.app; sed -i '' -e "s/const WHEN = 'solved'/const WHEN = '$when'/" -e "s/const MODE = 'control'/const MODE = '$mode'/" now.app/public/autoplay.js; grep -E "const (WHEN|MODE) =" now.app/public/autoplay.js | cut -c1-40
  lim 60 xcrun simctl terminate "$U" $B 2>/dev/null; lim 60 xcrun simctl uninstall "$U" $B 2>/dev/null; lim 180 xcrun simctl install "$U" now.app
  : > "$L.raw"; ( lim 900 xcrun simctl launch --console-pty "$U" $B > "$L.raw" 2>&1 ) &
  local did=0 shot="" end=$(($(date +%s) + 600))
  while [ "$(date +%s)" -lt $end ]; do sleep 1
    if [ $did = 0 ] && grep -q "HOST-NOW" "$L.raw"; then did=1; { echo "HOST before:"; procs; } >> "$L"
      case $mode in
        kill) pkill -9 -f 'com.apple.WebKit.Networking'; echo "HOST ended the networking process at $(date -u +%T)" >> "$L";;
        bgkill) lim 60 xcrun simctl launch "$U" com.apple.Preferences >/dev/null; sleep 8; pkill -9 -f 'com.apple.WebKit.Networking'; echo "HOST app away 8 s, ended the networking process while away, at $(date -u +%T)" >> "$L"; sleep 4; lim 60 xcrun simctl launch "$U" $B >> "$L" 2>&1;;
        bg) lim 60 xcrun simctl launch "$U" com.apple.Preferences >/dev/null; sleep 90; { echo "HOST app away 90 s, nothing ended"; procs; } >> "$L"; lim 60 xcrun simctl launch "$U" $B >> "$L" 2>&1;;
      esac; sleep 2; { echo "HOST after:"; procs; } >> "$L"; fi
    for s in $(grep -ao "SHOT [a-z-]*" "$L.raw" | cut -d' ' -f2); do case " $shot " in *" $s "*) ;; *) shot="$shot $s"; pic "$OUT/$N-$s.jpg";; esac; done
    grep -aq "QANP.* END" "$L.raw" && break; done
  pic "$OUT/$N-last.jpg"; grep -ao "QANP.*" "$L.raw" >> "$L"
  if grep -aq "RESULT STUCK" "$L.raw"; then echo "HOST closes the app and opens it again" >> "$L"; lim 60 xcrun simctl terminate "$U" $B; sleep 2; : > "$L.raw2"
    ( lim 400 xcrun simctl launch --console-pty "$U" $B > "$L.raw2" 2>&1 ) & end=$(($(date +%s) + 180)); while [ "$(date +%s)" -lt $end ]; do sleep 1; grep -aq "SHOT reopened" "$L.raw2" && { pic "$OUT/$N-reopened.jpg"; break; }; done; grep -ao "QANP.*" "$L.raw2" >> "$L"; fi
  cat "$L"; rm -f "$L.raw2"; mv "$L.raw" "$OUT/$N.raw.txt"; e2e/netproc/publish.sh
}
for x in "pr bgkill level" "launch bgkill level" "pr kill level" "launch kill level" "launch control level" "pr control level" "launch bg level" "launch kill map" "pr kill map"; do one $x; done
lim 60 xcrun simctl shutdown "$U"; lim 60 xcrun simctl delete "$U"
