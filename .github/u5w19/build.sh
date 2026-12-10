#!/bin/bash
# build.sh <dir> <label> [archive]: TEST ONLY. Sync the page into the app and build Release for the simulator
# (unsigned), or with "archive" a device archive for the App Store (unsigned); print warnings and errors, and zip a
# simulator app into apps/<label>.zip.
set -euo pipefail
DIR="$1"; L="$2"; KIND="${3:-sim}"
cd "$DIR"
echo "== $L at $(git rev-parse HEAD) with $(xcodebuild -version | tr '\n' ' ')"
pnpm install --frozen-lockfile >/dev/null
pnpm ios:sync >/dev/null
D="$RUNNER_TEMP/dd-$L"
if [ "$KIND" = archive ]; then
  set -o pipefail
  xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
    -archivePath "$D/App.xcarchive" CODE_SIGNING_ALLOWED=NO archive 2>&1 | tee "$RUNNER_TEMP/$L.log" | grep -E "warning:|error:|ARCHIVE|BUILD" | sort | uniq -c | sort -rn | head -n 60
  test -d "$D/App.xcarchive/Products/Applications/App.app"
  echo "RESULT $L: archive built"
  exit 0
fi
xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$D" CODE_SIGNING_ALLOWED=NO build 2>&1 \
  | tee "$RUNNER_TEMP/$L.log" | grep -E "warning:|error:|BUILD" | sort | uniq -c | sort -rn | head -n 60
APP="$D/Build/Products/Release-iphonesimulator/App.app"
test -d "$APP"
otool -l "$APP/App" | grep -A4 LC_BUILD_VERSION | grep -E 'minos|sdk'
mkdir -p "$GITHUB_WORKSPACE/apps"
ditto -c -k --keepParent "$APP" "$GITHUB_WORKSPACE/apps/$L.zip"
echo "RESULT $L: simulator app built"
