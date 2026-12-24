#!/bin/bash
# TEST ONLY. sim.sh <runtime id> <device type id> : plays both apps in one new simulator.
RT="$1"; TYPE="$2"; B=com.example.riddlegames; V=$(echo "$RT" | sed 's/.*iOS-//'); OUT=out/$V; mkdir -p "$OUT"
U=$(xcrun simctl create "np-$V" "$TYPE" "$RT") || exit 1
xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" -b > /dev/null; echo "== iOS $V booted $U"
procs() { ps -axo pid=,ppid=,command= | grep -E "com.apple.WebKit.(Networking|WebContent|GPU)" | grep -v grep | sed -E 's#(^ *[0-9]+ +[0-9]+ ).*(com.apple.WebKit.[A-Za-z]+).*#\1\2#'; }
one() { # <app launch|fix> <mode control|kill|bgkill|bg>
  local app=$1 mode=$2 L="$OUT/$1-$2.log"; echo "---- iOS $V $app $mode"
  xcrun simctl terminate "$U" $B 2>/dev/null; xcrun simctl uninstall "$U" $B 2>/dev/null; xcrun simctl install "$U" "$app/App.app"
  ( xcrun simctl launch --console-pty "$U" $B > "$L.raw" 2>&1 ) & local J=$!
  local did=0 shot="" t=0
  while [ $t -lt 420 ]; do sleep 1; t=$((t+1))
    if [ $did = 0 ] && grep -q "HOST-NOW" "$L.raw"; then did=1; { echo "HOST before:"; procs; } >> "$L"
      case $mode in
        kill) pkill -9 -f 'com.apple.WebKit.Networking'; echo "HOST ended the networking process" >> "$L";;
        bgkill) xcrun simctl launch "$U" com.apple.Preferences >/dev/null; sleep 8; pkill -9 -f 'com.apple.WebKit.Networking'; echo "HOST app away 8 s, ended the networking process while away" >> "$L"; sleep 4; xcrun simctl launch "$U" $B >> "$L" 2>&1;;
        bg) xcrun simctl launch "$U" com.apple.Preferences >/dev/null; sleep 90; echo "HOST app away 90 s, nothing ended" >> "$L"; procs >> "$L"; xcrun simctl launch "$U" $B >> "$L" 2>&1;;
      esac; sleep 2; { echo "HOST after:"; procs; } >> "$L"; fi
    for s in $(grep -o "SHOT [a-z-]*" "$L.raw" | cut -d' ' -f2); do case " $shot " in *" $s "*) ;; *) shot="$shot $s"; xcrun simctl io "$U" screenshot --type=jpeg "$OUT/$app-$mode-$s.jpg" >/dev/null 2>&1;; esac; done
    grep -q "QANP.* END" "$L.raw" && break; done
  grep -o "QANP.*" "$L.raw" >> "$L"
  if grep -q "RESULT STUCK" "$L.raw"; then echo "HOST closes the app and opens it again" >> "$L"; xcrun simctl terminate "$U" $B; sleep 2
    ( xcrun simctl launch --console-pty "$U" $B > "$L.raw2" 2>&1 ) & t=0; while [ $t -lt 200 ]; do sleep 1; t=$((t+1)); grep -q "SHOT reopened" "$L.raw2" && { xcrun simctl io "$U" screenshot --type=jpeg "$OUT/$app-$mode-reopened.jpg" >/dev/null 2>&1; break; }; done; grep -o "QANP.*" "$L.raw2" >> "$L"; fi
  cat "$L"; rm -f "$L.raw2"; mv "$L.raw" "$OUT/$app-$mode.raw.txt"
}
for x in "launch control" "launch kill" "launch bgkill" "fix kill" "fix bgkill" "launch bg"; do one $x; done
xcrun simctl shutdown "$U"; xcrun simctl delete "$U"
