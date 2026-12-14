#!/bin/bash
# TEST ONLY (task 4SCYD). Ends (kill -9) the game app's page processes: those started after the app's own start.
#   kill-page.sh <udid>
H="$(cd "$(dirname "$0")" && pwd)"
A=$(python3 "$H/procs.py" "$1" app); W=$(python3 "$H/procs.py" "$1" appweb)
[ -n "$W" ] && kill -9 $W
echo "app process $A; ended page process(es): ${W:-none}"
