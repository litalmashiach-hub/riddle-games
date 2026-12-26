#!/bin/bash
# TEST ONLY (XdnYH). Needs LABEL, DEVICE, IOS (26-5), FRAME (w=..&h=..), and site.tgz. Mac Safari first, then Mobile Safari in the simulator.
set -u
cd "$(dirname "$0")/../.."; ROOT=$PWD; OUT="$ROOT/out/$LABEL"; mkdir -p "$OUT" site site-basic; tar -xzf site.tgz -C site; tar -xzf site-basic.tgz -C site-basic
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
X="/Applications/Xcode_${IOS/-/.}.app"; [ -d "$X" ] || X=$(ls -d /Applications/Xcode_${IOS%%-*}*.app | sort -V | tail -1); sudo -n xcode-select -s "$X"
lim() { perl -e 'alarm shift; exec @ARGV' "$@"; }
{ sw_vers; xcodebuild -version; sysctl -n hw.ncpu hw.memsize machdep.cpu.brand_string; xcrun simctl list runtimes; } > "$OUT/RUN.txt" 2>&1
sudo -n mdutil -a -i off > /dev/null 2>&1
bash -c 'while sleep 240; do e2e/shadow/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$LABEL" > /dev/null 2>&1 &
node e2e/shadow/server.mjs "$ROOT/site" "$OUT" "$(cat e2e/shadow/ids.txt)" > "$OUT/server.txt" 2>&1 &
sleep 2
xcrun swiftc e2e/shadow/gpu.swift -o gpu-mac && echo "mac: $(lim 60 ./gpu-mac)" | tee -a "$OUT/gpu.txt"
xcrun -sdk iphonesimulator swiftc -target arm64-apple-ios18.0-simulator e2e/shadow/gpu.swift -o gpu-sim
# play <tag> <address> <seconds> <open command...>: opens the page and waits for its end; opened again if nothing was heard for five minutes.
play() { local tag=$1 url=$2 end=$((SECONDS + $3)) last=$SECONDS n=0 m; shift 3; lim 120 "$@" "$url"
  while [ $SECONDS -lt $end ]; do sleep 5; grep "\"tag\":\"$tag\"" "$OUT/log.jsonl" 2> /dev/null | grep -q '"done":true' && return 0
    m=$(grep -c "\"tag\":\"$tag\"" "$OUT/log.jsonl" 2> /dev/null); [ "$m" != "$n" ] && { n=$m; last=$SECONDS; }
    [ $((SECONDS - last)) -gt 300 ] && { echo "$tag opened again at $(date -u +%T)" >> "$OUT/device.txt"; last=$SECONDS; lim 120 "$@" "$url"; }
  done; echo "$tag ran out of time" >> "$OUT/device.txt"; }
B=http://127.0.0.1:8765/run
mkdir -p "$OUT/screens"; (for i in $(seq 1 30); do sleep 12; screencapture -x "$OUT/s.png" && sips -s format jpeg -Z 1300 "$OUT/s.png" --out "$OUT/screens/$i.jpg"; done > /dev/null 2>&1) &
play mac-safari "$B?tag=mac-safari&probe=1&$FRAME&modes=plain&levels=2,4,12,19,28,31" 1500 open -a Safari
screencapture -x "$OUT/mac.png" && sips -s format jpeg -Z 1400 "$OUT/mac.png" --out "$OUT/mac-screen.jpg" > /dev/null; pkill -x Safari; find "$OUT/mac-safari" -name '*.raw' -exec gzip -f {} +; [ "${MACONLY:-}" ] && exit 0
TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; print(next(t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']==sys.argv[1]))" "$DEVICE")
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; w=sys.argv[1].replace('-','.'); r=[x for x in json.load(sys.stdin)['runtimes'] if x['platform']=='iOS' and x['isAvailable']]; r.sort(key=lambda x:[int(n) for n in x['version'].split('.')]); m=[x for x in r if x['version'].startswith(w)] or [x for x in r if x['version'].split('.')[0]==w.split('.')[0]] or r; print(m[-1]['identifier'])" "$IOS")
UDID=$(lim 180 xcrun simctl create XdnYH "$TYPE" "$RT") || { echo "no simulator" >> "$OUT/device.txt"; exit 3; }
echo "$DEVICE $RT $UDID" >> "$OUT/device.txt"
lim 180 xcrun simctl boot "$UDID"; lim 900 xcrun simctl bootstatus "$UDID" -b > /dev/null
for i in $(seq 60); do L=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$L" -lt 30 ] && break; sleep 10; done
echo "booted, load $(sysctl -n vm.loadavg) $(date -u +%T)" >> "$OUT/device.txt"
echo "sim: $(lim 120 xcrun simctl spawn "$UDID" "$ROOT/gpu-sim" 2>&1)" | tee -a "$OUT/gpu.txt"
play sim "$B?tag=sim&probe=1&$FRAME&modes=basic,plain&levels=${SIMLEVELS:-2,4,12,31}" "${SIMSECS:-6600}" xcrun simctl openurl "$UDID"
lim 60 xcrun simctl io "$UDID" screenshot "$OUT/sim.png" && sips -s format jpeg -Z 1400 "$OUT/sim.png" --out "$OUT/sim-screen.jpg" > /dev/null
cat "$OUT/gpu.txt" "$OUT/device.txt"; grep '"probe"' "$OUT/log.jsonl"
