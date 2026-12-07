#!/bin/bash
# TEST ONLY. Every 20 s: load, memory and the busiest processes on the hosted Mac.
OUT="$1"
while :; do
  {
    echo "== $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(vm_stat | awk '/Swapouts/ {print "swapouts " $2}')"
    vm_stat | grep -E "Pages free|occupied by compressor"
    top -l 2 -s 1 -o cpu -n 8 -stats pid,command,cpu,mem,state 2> /dev/null | tail -n 9
  } >> "$OUT/usage.txt" 2>&1
  sleep 20
done
