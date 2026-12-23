#!/bin/bash
# TEST ONLY (NLfbo, never for merging). On one simulated iPhone: installs each build of the app in turn and measures its
# sound (sound-run.ts). Where this Mac already has a loopback sound device, also records what the Mac itself puts out.
# It installs no sound driver and changes no privacy setting: where recording is refused, the recording is silent and
# the report says so.
#   sound-job.sh <device name>        (needs app-new/App.app and app-old/App.app)
set -u
NAME="$1"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
BASE="$ROOT/out/sound"
mkdir -p "$BASE"
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$BASE/ATTEMPT.txt"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}"; git log -1 --format='%H %s'; sw_vers; xcodebuild -version; sysctl -n machdep.cpu.brand_string hw.ncpu hw.memsize; } > "$BASE/RUN.txt" 2>&1
BUNDLE=$(sed -n 's/^APP_BUNDLE_ID *= *//p' apps/mobile/ios/AppIdentity.xcconfig | tr -d ' ')

# The Mac's sound devices, as they are.
{ system_profiler SPAudioDataType; echo "tools:"; command -v sox SwitchAudioSource ffmpeg; osascript -e 'set volume output volume 100' -e 'set volume without output muted' -e 'get volume settings'; } > "$BASE/mac-audio.txt" 2>&1
cat "$BASE/mac-audio.txt"
LOOP=$(system_profiler SPAudioDataType | sed -n 's/^ *\(BlackHole[^:]*\):.*$/\1/p' | head -1)
if [ -n "$LOOP" ] && ! command -v sox > /dev/null; then HOMEBREW_NO_AUTO_UPDATE=1 brew install sox > "$BASE/brew.txt" 2>&1; fi
echo "loopback device: ${LOOP:-none}" | tee -a "$BASE/mac-audio.txt"
# A 997 Hz tone at -20 dB of full scale, played by the Mac itself, shows whether the recording hears and at what level.
python3 -c "
import math,struct,wave
w=wave.open('$ROOT/tone.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(48000)
w.writeframes(b''.join(struct.pack('<hh',*[int(3276.7*math.sin(2*math.pi*997*i/48000))]*2) for i in range(96000))); w.close()"

UDID=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
for rt in sorted([k for k in d if 'iOS-' in k], key=lambda k:[int(n) for n in k.split('iOS-')[1].split('-')], reverse=True):
  for x in d[rt]:
    if x['name']=='$NAME': print(x['udid']); sys.exit()")
[ -z "$UDID" ] && { echo "no simulator for $NAME" | tee "$BASE/device.txt"; exit 1; }
xcrun simctl list devices -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; print('$NAME', '$UDID', [k for k in d for x in d[k] if x['udid']=='$UDID'])" | tee "$BASE/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b > /dev/null

export APPIUM_HOME="$ROOT/e2e/app/.appium"
e2e/app/node_modules/.bin/appium --address 127.0.0.1 --port 4723 --log-timestamp --log-no-colors --log "$BASE/appium.txt" --log-level info:debug > /dev/null 2>&1 &
APPIUMPID=$!
for i in $(seq 1 60); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
CAPS="{\"platformName\":\"iOS\",\"appium:automationName\":\"XCUITest\",\"appium:udid\":\"$UDID\",\"appium:bundleId\":\"$BUNDLE\",\"appium:noReset\":true,\"appium:newCommandTimeout\":3600,\"appium:wdaLaunchTimeout\":1800000,\"appium:wdaConnectionTimeout\":1800000,\"appium:webviewConnectTimeout\":120000,\"appium:includeSafariInWebviews\":false,\"appium:autoWebview\":false,\"appium:nativeWebScreenshot\":true,\"appium:showXcodeLog\":false,\"appium:waitForIdleTimeout\":0,\"appium:skipLogCapture\":true,\"appium:webviewConnectRetries\":20,\"appium:additionalWebviewBundleIds\":[\"*\"],\"appium:forceAppLaunch\":true}"

STATUS=0
for B in new old; do
  OUT="$BASE/$B"; mkdir -p "$OUT"
  xcrun simctl uninstall "$UDID" "$BUNDLE" || true
  xcrun simctl install "$UDID" "$ROOT/app-$B/App.app" || { echo "install failed: $B"; STATUS=1; continue; }
  RECPID=""
  if [ -n "$LOOP" ] && command -v sox > /dev/null; then
    python3 -c 'import time; print(int(time.time()*1000))' > "$OUT/mac-start.txt"
    sox -q -t coreaudio "$LOOP" -b 24 -c 2 "$ROOT/mac-$B.wav" > "$OUT/mac-sox.txt" 2>&1 &
    RECPID=$!
    sleep 3; python3 -c 'import time; print(int(time.time()*1000))' >> "$OUT/mac-start.txt"; afplay "$ROOT/tone.wav"; sleep 1
  fi
  e2e/app/node_modules/.bin/tsx e2e/app/sound-run.ts --backend appium --build "$B" --out "$OUT" --caps "$CAPS" --bundle-id "$BUNDLE" || STATUS=1
  if [ -n "$RECPID" ]; then
    kill -TERM "$RECPID" 2> /dev/null; sleep 5; kill -9 "$RECPID" 2> /dev/null
    ls -l "$ROOT/mac-$B.wav"
    e2e/app/node_modules/.bin/tsx e2e/app/wav-blocks.ts "$ROOT/mac-$B.wav" "$OUT" || true
  fi
  for f in "$OUT"/shots/*.png; do sips -Z 1000 -s format jpeg -s formatOptions 70 "$f" --out "${f%.png}.jpg" > /dev/null 2>&1 && rm "$f"; done
  if [ -n "${CHECKPOINT_URL:-}" ]; then e2e/app/publish-out.sh "$BASE" sound "after build $B" || true; fi
done
kill $APPIUMPID 2> /dev/null
mkdir -p "$BASE/crashes"
find ~/Library/Logs/DiagnosticReports -newer "$BASE/ATTEMPT.txt" \( -name 'App*' -o -name '*WebKit*' -o -name '*WebContent*' \) -exec cp {} "$BASE/crashes/" \; 2> /dev/null
ls "$BASE/crashes" > "$BASE/crashes.txt"
gzip -f "$BASE/appium.txt" 2> /dev/null
exit $STATUS
