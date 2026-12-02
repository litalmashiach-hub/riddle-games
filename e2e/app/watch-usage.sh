#!/bin/bash
# TEST ONLY. Every 10 s: memory and processor use on the hosted Mac, the biggest processes with their
# compressed memory, and one line "PROCS" with the processes that matter here: the simulator's drawing
# process (SimRenderServer), its Metal hosts, the app, and WebKit's web content and GPU processes
# (top's MEM, the memory footprint, and ps's resident size). If the Mac starts swapping hard (more than
# WATCHDOG_PAGES pages written out in one round, default 50000, about 0.8 GB), the app is stopped, so
# the run can go on instead of the whole Mac freezing; the line "WATCHDOG" says when and why.
#   watch-usage.sh <out dir> <simulator udid> <bundle id>
OUT="$1"; UDID="$2"; BUNDLE="$3"
LIMIT="${WATCHDOG_PAGES:-50000}"
# Also stop the app once the drawing process passes RENDER_MB of footprint (0: never), before the Mac freezes.
RENDER_MB="${RENDER_MB:-0}"
mb() { case "$1" in *G) awk -v v="${1%G}" 'BEGIN{printf "%d", v*1024}';; *M) echo "${1%M}";; *K) echo 0;; *) echo 0;; esac; }
swapouts() { vm_stat | awk '/Swapouts/ { gsub("\\.", "", $2); print $2 }'; }
procs() {
  # name=pid for each process of interest, then each one's footprint from top and resident size from ps.
  ps -axo pid=,rss=,command= | awk '
    /SimRenderServer/ && !/awk/ { n="render" }
    /SimMetalHost/ && !/awk/ { n="metalhost" }
    /com\.apple\.WebKit\.WebContent/ { n="webcontent" }
    /com\.apple\.WebKit\.GPU/ { n="webkitgpu" }
    /App\.app\/App( |$)/ { n="app" }
    n != "" { printf "%s:%s:%d ", n, $1, $2/1024; n="" }'
}
PREV=$(swapouts)
while :; do
  NOW=$(swapouts)
  P=$(procs)
  T=""; RMB=0
  for e in $P; do
    pid=$(echo "$e" | cut -d: -f2)
    m=$(top -l 1 -pid "$pid" -stats pid,mem 2> /dev/null | awk -v p="$pid" '$1==p { print $2 }')
    T="$T ${e%%:*}[$pid]=${m:-?}/rss$(echo "$e" | cut -d: -f3)M"
    [ "${e%%:*}" = render ] && RMB=$(mb "${m%[+-]}")
  done
  {
    echo "== $(date +%H:%M:%S) swapouts $NOW (+$((NOW - PREV))) load $(sysctl -n vm.loadavg)"
    echo "PROCS $(date +%H:%M:%S)$T"
    vm_stat | grep -E "free|compressor"
    top -l 1 -o mem -n 8 -stats pid,command,mem,cmprs 2> /dev/null | tail -n 9
  } >> "$OUT/usage.txt" 2>&1
  WHY=""
  [ $((NOW - PREV)) -gt "$LIMIT" ] && WHY="the Mac wrote $((NOW - PREV)) pages to swap in one round"
  [ "$RENDER_MB" -gt 0 ] && [ "${RMB:-0}" -gt "$RENDER_MB" ] && WHY="the drawing process holds ${RMB} MB (limit $RENDER_MB)"
  if [ -n "$WHY" ]; then
    echo "$(date +%H:%M:%S) WATCHDOG: $WHY; stopping the app" | tee -a "$OUT/usage.txt" >> "$OUT/watchdog.txt"
    echo "PROCS $T" >> "$OUT/watchdog.txt"
    top -l 1 -o mem -n 12 -stats pid,command,mem,cmprs,cpu 2> /dev/null | tail -n 13 >> "$OUT/watchdog.txt"
    xcrun simctl terminate "$UDID" "$BUNDLE" >> "$OUT/watchdog.txt" 2>&1
  fi
  PREV=$NOW
  sleep "${SAMPLE_SECS:-10}"
done
