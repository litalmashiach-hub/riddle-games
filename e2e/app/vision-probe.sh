#!/bin/bash
# TEST ONLY (NfvbT), never for merging. Looks at the app on an Apple Vision Pro simulator without the test tool.
#   vision-probe.sh <out> <udid> <bundle> before   launch it by simctl, screenshots over two minutes, what runs, the log
#   vision-probe.sh <out> <udid> <bundle> after    screenshots and what runs, at the end
#   vision-probe.sh <out> <udid> <bundle> wda      start WebDriverAgent by hand as a Designed for iPad test runner;
#                                                  exit 0 once it answers on port 8100
set -u
OUT="$1"; UDID="$2"; BUNDLE="$3"; MODE="$4"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SH="$OUT/shots"; mkdir -p "$SH"
P="$OUT/vision-probe.txt"
say() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$P"; }
shot() {
  local f="$SH/vision-$1.png"
  if xcrun simctl io "$UDID" screenshot "$f" > /dev/null 2>&1; then
    sips -Z 1600 -s format jpeg -s formatOptions 72 "$f" --out "${f%.png}.jpg" > /dev/null 2>&1 && rm -f "$f"
    say "screenshot $1: $(sips -g pixelWidth -g pixelHeight "${f%.png}.jpg" 2> /dev/null | tail -n 2 | tr -s ' \n' ' ')"
  else
    say "screenshot $1 failed"
  fi
}
procs() {
  say "processes ($1):"
  xcrun simctl spawn "$UDID" launchctl list 2> /dev/null | grep -i -E "webkit|webcontent|gpu|UIKitApplication|$BUNDLE" | tee -a "$P" | head -n 30 > /dev/null
}

case "$MODE" in
before)
  say "visionOS probe on $UDID"
  xcrun simctl list devices | grep "$UDID" | tee -a "$P"
  xcrun simctl getenv "$UDID" SIMULATOR_RUNTIME_VERSION 2> /dev/null | sed 's/^/runtime version: /' | tee -a "$P"
  shot "00-home"
  T0=$(date +%s)
  say "launch: $(xcrun simctl launch "$UDID" "$BUNDLE" 2>&1 | head -n 3)"
  for t in 10 30 60 120; do
    sleep $(( T0 + t - $(date +%s) > 0 ? T0 + t - $(date +%s) : 0 ))
    shot "01-after-launch-${t}s"
  done
  procs "two minutes after launch"
  say "app and web log of the last 3 minutes (errors, WebGL, GPU, crashes):"
  xcrun simctl spawn "$UDID" log show --last 3m --style compact \
    --predicate 'process == "App" OR process CONTAINS "WebContent" OR process CONTAINS "GPU" OR process CONTAINS "Networking"' 2> /dev/null \
    > "$OUT/vision-launch-log.txt"
  wc -l < "$OUT/vision-launch-log.txt" | sed 's/^/  lines: /' | tee -a "$P"
  grep -i -E "webgl|context lost|gpu process|crash|terminat|jetsam|error|fault" "$OUT/vision-launch-log.txt" | cut -c1-300 | head -n 60 | tee -a "$P" > /dev/null
  # The Mac's own screen with Simulator open, and its windows, to plan clicks by pointer if the test tool can't run.
  open -a Simulator --args -CurrentDeviceUDID "$UDID" 2> /dev/null; sleep 20
  screencapture -x "$SH/vision-02-mac-screen.png" 2> /dev/null && sips -Z 1600 -s format jpeg "$SH/vision-02-mac-screen.png" --out "$SH/vision-02-mac-screen.jpg" > /dev/null 2>&1 && rm -f "$SH/vision-02-mac-screen.png"
  cat > /tmp/windows.swift <<'SWIFT'
import CoreGraphics
import Foundation
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list {
  let owner = w[kCGWindowOwnerName as String] as? String ?? "?"
  let name = w[kCGWindowName as String] as? String ?? ""
  let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
  print("\(owner) | \(name) | \(b)")
}
SWIFT
  perl -e 'alarm shift; exec @ARGV' 180 xcrun swift /tmp/windows.swift > "$OUT/vision-mac-windows.txt" 2>&1 || true
  head -n 30 "$OUT/vision-mac-windows.txt" | tee -a "$P" > /dev/null
  shot "03-before-test-tool"
  xcrun simctl terminate "$UDID" "$BUNDLE" 2> /dev/null; sleep 3
  say "before: done in $(( $(date +%s) - T0 )) s"
  ;;
after)
  shot "90-at-end"
  procs "at the end"
  xcrun simctl spawn "$UDID" log show --last 10m --style compact --predicate 'process == "App" OR process CONTAINS "WebContent" OR process CONTAINS "GPU"' 2> /dev/null \
    | grep -i -E "webgl|context lost|gpu process|crash|terminat|jetsam" | cut -c1-300 | tail -n 40 | tee -a "$P" > /dev/null
  # The whole run's WebKit GPU and web process events, from the run's own log stream.
  grep -i -E "unresponsive|took [0-9.]+ seconds to launch|GPUProcessProxy|WebProcessProxy::(didClose|processDidTerminate)|context lost|webglcontext|jetsam|crash" "$OUT/unified.txt" 2> /dev/null \
    | cut -c1-260 | tail -n 300 > "$OUT/vision-gpu-events.txt"
  say "WebKit GPU and web process events in the run: $(wc -l < "$OUT/vision-gpu-events.txt") lines, of which unresponsive: $(grep -c -i unresponsive "$OUT/vision-gpu-events.txt")"
  # A close and a fresh open at the end, with nothing else running, to see whether the app draws again.
  xcrun simctl terminate "$UDID" "$BUNDLE" 2> /dev/null; sleep 5
  T0=$(date +%s)
  say "reopen at the end: $(xcrun simctl launch "$UDID" "$BUNDLE" 2>&1 | head -n 2)"
  for t in 30 90 180 300; do
    sleep $(( T0 + t - $(date +%s) > 0 ? T0 + t - $(date +%s) : 0 ))
    shot "91-reopen-${t}s"
  done
  ;;
wda)
  PROJ=$(find "${APPIUM_HOME:-$ROOT/e2e/app/.appium}" -maxdepth 9 -name WebDriverAgent.xcodeproj 2> /dev/null | head -n 1)
  say "WebDriverAgent project: ${PROJ:-none}"
  [ -n "$PROJ" ] || exit 1
  pkill -f "xcodebuild.*WebDriverAgent" 2> /dev/null; sleep 2
  perl -e 'alarm shift; exec @ARGV' 300 xcodebuild -showdestinations -project "$PROJ" -scheme WebDriverAgentRunner > "$OUT/vision-wda-destinations.txt" 2>&1
  grep -i -E "vision|xr|$UDID" "$OUT/vision-wda-destinations.txt" | tee -a "$P"
  N=0
  for DEST in "id=$UDID" "platform=visionOS Simulator,id=$UDID" "platform=visionOS Simulator,variant=Designed for iPad,id=$UDID"; do
    N=$(( N + 1 )); L="$OUT/vision-wda-try$N.txt"
    say "WebDriverAgent by hand, try $N: -destination '$DEST'"
    xcodebuild build-for-testing test-without-building -project "$PROJ" -scheme WebDriverAgentRunner -destination "$DEST" \
      -derivedDataPath /tmp/wda-dd CODE_SIGNING_ALLOWED=NO GCC_TREAT_WARNINGS_AS_ERRORS=0 > "$L" 2>&1 &
    XP=$!
    for i in $(seq 1 120); do
      if curl -sf -m 5 http://127.0.0.1:8100/status > "$OUT/vision-wda-status.json" 2> /dev/null; then
        say "WebDriverAgent answers after $(( i * 10 )) s (try $N): $(head -c 300 "$OUT/vision-wda-status.json")"
        exit 0
      fi
      kill -0 $XP 2> /dev/null || break
      sleep 10
    done
    kill $XP 2> /dev/null
    say "try $N gave no WebDriverAgent; last lines:"
    grep -E "error|Error|failed|Unable|BUILD|TEST" "$L" | tail -n 12 | cut -c1-300 | tee -a "$P"
  done
  exit 1
  ;;
esac
