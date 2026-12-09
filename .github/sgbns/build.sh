#!/bin/bash
# build.sh <dir> <label>: sync the page into the app, build Release for the simulator (unsigned), print what the
# binary is built for and links, and zip the app into apps/<label>.zip.
set -euo pipefail
DIR="$1"; L="$2"
cd "$DIR"
echo "== $L at $(git rev-parse HEAD) with $(xcodebuild -version | tr '\n' ' ')"
pnpm install --frozen-lockfile >/dev/null
pnpm ios:sync >/dev/null
D="$RUNNER_TEMP/dd-$L"
xcodebuild -project "$PROJ" -scheme App -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$D" CODE_SIGNING_ALLOWED=NO build | tail -n 3
APP="$D/Build/Products/Release-iphonesimulator/App.app"
echo "== $L: deployment target and SDK of the binary"
otool -l "$APP/App" | grep -A4 LC_BUILD_VERSION | grep -E 'platform|minos|sdk'
echo "MinimumOSVersion: $(/usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' "$APP/Info.plist")"
echo "DTSDKName: $(/usr/libexec/PlistBuddy -c 'Print :DTSDKName' "$APP/Info.plist")  DTXcode: $(/usr/libexec/PlistBuddy -c 'Print :DTXcode' "$APP/Info.plist")"
echo "== $L: libraries linked (weak marked)"
otool -l "$APP/App" | awk '/cmd LC_(LOAD|LOAD_WEAK|REEXPORT|LAZY_LOAD)_DYLIB/{c=$2} /name /{if(c){print c, $2; c=""}}'
echo "== $L: embedded frameworks"
ls "$APP/Frameworks" 2>/dev/null || echo "(none)"
echo "== $L: architectures"; lipo -archs "$APP/App"
mkdir -p "$GITHUB_WORKSPACE/apps"
ditto -c -k --keepParent "$APP" "$GITHUB_WORKSPACE/apps/$L.zip"
