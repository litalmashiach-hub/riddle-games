#!/bin/bash
# TEST ONLY (branch test/memory-no-inspector; test/safari-page-growth adds Safari's own process as "safari"). Every SAMPLE_SECS (3): one line "PROCS <epoch> <time>" with the
# memory footprint (top's MEM) and resident size (ps) of the simulator's drawing process (SimRenderServer), its
# Metal hosts, the app, and WebKit's web content and GPU processes; plus the Mac's load. It reads from outside the
# simulator and attaches to nothing. If the drawing process passes RENDER_MB (0: never), the app is stopped
# before the Mac freezes, and the line "WATCHDOG" says so; run.sh starts the app again.
#   sampler.sh <out dir> <simulator udid> <bundle id>
OUT="$1"; UDID="$2"; BUNDLE="$3"
RENDER_MB="${RENDER_MB:-0}"
mb() { case "$1" in *G) awk -v v="${1%G}" 'BEGIN{printf "%d", v*1024}';; *M) echo "${1%M}";; *) echo 0;; esac; }
procs() {
  ps -axo pid=,rss=,command= | awk '
    /SimRenderServer/ && !/awk/ { n="render" }
    /SimMetalHost/ && !/awk/ { n="metalhost" }
    /com\.apple\.WebKit\.WebContent/ { n="webcontent" }
    /com\.apple\.WebKit\.GPU/ { n="webkitgpu" }
    /com\.apple\.WebKit\.Networking/ { n="webkitnet" }
    /App\.app\/App( |$)/ { n="app" }
    /MobileSafari\.app\/MobileSafari( |$)/ { n="safari" }
    n != "" { printf "%s:%s:%d ", n, $1, $2/1024; n="" }'
}
N=0
while :; do
  P=$(procs)
  T=""; RMB=0
  for e in $P; do
    pid=$(echo "$e" | cut -d: -f2)
    m=$(top -l 1 -pid "$pid" -stats pid,mem 2> /dev/null | awk -v p="$pid" '$1==p { print $2 }')
    T="$T ${e%%:*}[$pid]=${m:-?}/rss$(echo "$e" | cut -d: -f3)M"
    if [ "${e%%:*}" = render ]; then R=$(mb "${m%[+-]}"); [ "${R:-0}" -gt "$RMB" ] && RMB=$R; fi
  done
  echo "PROCS $(date +%s) $(date -u +%H:%M:%S)$T load $(sysctl -n vm.loadavg)" >> "$OUT/usage.txt"
  N=$((N + 1))
  if [ $((N % 20)) = 0 ]; then
    { echo "== $(date +%s) $(date -u +%H:%M:%S)"; vm_stat | grep -E "free|compressor|Swapouts"; top -l 1 -o mem -n 8 -stats pid,command,mem,cmprs 2> /dev/null | tail -n 9; } >> "$OUT/mac.txt" 2>&1
  fi
  if [ "$RENDER_MB" -gt 0 ] && [ "${RMB:-0}" -gt "$RENDER_MB" ]; then
    echo "WATCHDOG $(date +%s) $(date -u +%H:%M:%S) the drawing process holds ${RMB} MB (limit $RENDER_MB); stopping the app |$T" | tee -a "$OUT/usage.txt" >> "$OUT/watchdog.txt"
    xcrun simctl terminate "$UDID" "$BUNDLE" >> "$OUT/watchdog.txt" 2>&1
  fi
  sleep "${SAMPLE_SECS:-3}"
done
