#!/bin/bash
# TEST ONLY (test/ipad-windows-ios26-BrD4P, never for merging). Picks the Xcode for this runner, then makes the
# plan's simulator on the newest iOS runtime here of the plan's major version (IOS, 26 if not given), under a name of
# its own ("u26 ...", "u18 ...", "u27 ..."), so that ios-play.sh finds it by that name and never takes a device of
# another iOS version. (3Vc5D: any major version, for the iPhones on iOS 18 and 27.)
set -u
if [ -n "${PLAY_XCODE:-}" ] && [ -d "$PLAY_XCODE" ]; then sudo xcode-select -s "$PLAY_XCODE/Contents/Developer"; fi
unset DEVELOPER_DIR
xcodebuild -version
xcrun simctl list runtimes
IOS_MAJOR="${IOS:-26}"
RT="$(xcrun simctl list runtimes -j | IOS_MAJOR="$IOS_MAJOR" python3 -c 'import json,os,sys; m=os.environ["IOS_MAJOR"]+"."; r=[x for x in json.load(sys.stdin)["runtimes"] if x.get("isAvailable") and x["platform"]=="iOS" and x["version"].startswith(m)]; r.sort(key=lambda x:[int(p) for p in x["version"].split(".")]); print(r[-1]["identifier"] if r else "")')"
[ -z "$RT" ] && { echo "RESULT no iOS $IOS_MAJOR runtime on this runner"; exit 1; }
echo "RESULT runtime $RT"
IFS='|' read -ra NAMES <<< "$SIM"
for N in "${NAMES[@]}"; do
  TYPE_NAME="${N#u$IOS_MAJOR }"
  TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys; t=[t['identifier'] for t in json.load(sys.stdin)['devicetypes'] if t['name']=='$TYPE_NAME']; print(t[0] if t else '')")
  [ -z "$TYPE" ] && { echo "no device type $TYPE_NAME"; continue; }
  if U=$(xcrun simctl create "$N" "$TYPE" "$RT"); then
    echo "RESULT made $N ($TYPE) on $RT: $U"
    # The simulator on iOS 26 starts in Full Screen Apps, and its Settings app has no Multitasking page to change
    # that by touches (first run of this branch): the window mode is set in SpringBoard's settings, then a restart.
    if [ -n "${WINDOWING:-}" ]; then
      xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" -b | tail -n 1
      for KV in $WINDOWING; do xcrun simctl spawn "$U" defaults write com.apple.springboard "${KV%%=*}" -bool "${KV#*=}"; done
      echo "RESULT springboard window keys: $(xcrun simctl spawn "$U" defaults read com.apple.springboard 2>/dev/null | grep -E 'Chamois|Medusa|Windowing' | tr -s ' \n' ' ')"
      xcrun simctl shutdown "$U"
    fi
    exit 0
  fi
done
echo "RESULT could not make any of $SIM on $RT"
exit 1
