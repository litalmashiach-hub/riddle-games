#!/bin/bash
# TEST ONLY. One iOS ($IOS, like 27-2) on this Mac; sim.sh publishes after every play, and a heartbeat does so meanwhile.
TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys;t={x['name']:x['identifier'] for x in json.load(sys.stdin)['devicetypes']};print(t.get('iPhone 17e') or t.get('iPhone 17') or [v for k,v in t.items() if k.startswith('iPhone')][-1])")
RT="com.apple.CoreSimulator.SimRuntime.iOS-$IOS"
echo "$TYPE; $RT" | tee -a out/machine.txt; e2e/netproc/publish.sh
( while sleep 60; do { date -u +%T; uptime; top -l 1 -n 6 -o cpu -stats pid,command,cpu,mem | tail -n 7; tail -n 3 out/run.txt; tail -n 2 out/*/*.raw 2>/dev/null | cut -c1-200; } >> out/heartbeat.txt 2>&1; e2e/netproc/publish.sh; done ) & H=$!
e2e/netproc/sim.sh "$RT" "$TYPE" 2>&1 | tee -a out/run.txt; kill $H; e2e/netproc/publish.sh
