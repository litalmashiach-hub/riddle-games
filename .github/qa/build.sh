#!/bin/bash
# build.sh <dir> <label>: sync the page into the app, build Debug and Release for the simulator (unsigned),
# and write what the Release app links, exports, imports, carries and is set to into out/<label>-*.txt.
set -euxo pipefail
DIR="$1"; L="$2"; O="$GITHUB_WORKSPACE/out"
cd "$DIR"
pnpm install --frozen-lockfile >/dev/null
pnpm ios:sync
D="$RUNNER_TEMP/dd-$L"
for C in Debug Release; do
  xcodebuild -project "$PROJ" -scheme App -configuration $C -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$D" CODE_SIGNING_ALLOWED=NO build | tail -n 5
  xcodebuild -project "$PROJ" -scheme App -configuration $C -sdk iphonesimulator -derivedDataPath "$D" -showBuildSettings 2>/dev/null \
    | sed "s#$DIR#<dir>#g; s#$D#<dd>#g; s#$RUNNER_TEMP#<tmp>#g" > "$O/$L-$C-settings.txt"
done
APP="$D/Build/Products/Release-iphonesimulator/App.app"
otool -L "$APP/App" | tail -n +2 > "$O/$L-libs.txt"
otool -l "$APP/App" | grep -E '^\s*(cmd|name) ' | grep -v 'LC_UUID' > "$O/$L-loads.txt"
nm -gU "$APP/App" | awk '{print $NF}' | sort > "$O/$L-exported.txt"
nm -u "$APP/App" | sort > "$O/$L-imported.txt"
echo "AgeRange symbols: $(nm "$APP/App" | grep -ci agerange || true)" > "$O/$L-symbols.txt"
plutil -convert xml1 -o "$O/$L-Info.plist.xml" "$APP/Info.plist"
(cd "$APP" && find . -type f ! -path './App' ! -path './_CodeSignature/*' -print0 | sort -z | xargs -0 shasum -a 256 | sed -E 's/-[A-Za-z0-9_-]{8}\.(js|css)/-H.\1/' | sort -k2) > "$O/$L-bundle.txt"
(cd "$APP" && find . -type f | sed -E 's/-[A-Za-z0-9_-]{8}\.(js|css)/-H.\1/' | sort) > "$O/$L-files.txt"
shasum -a 256 "$APP/PrivacyInfo.xcprivacy" | awk '{print $1}' > "$O/$L-privacy.txt"
(codesign -d --entitlements :- "$APP" 2>&1 || true) | sed "s#$D#<dd>#g" > "$O/$L-entitlements.txt"
(grep -rl 'AgeRange' "$APP/public" || true) | sed "s#$D#<dd>#g" > "$O/$L-page-agerange.txt"
mkdir -p "$GITHUB_WORKSPACE/qa-apps"
ditto -c -k --keepParent "$APP" "$GITHUB_WORKSPACE/qa-apps/$L.zip"
echo "APP_$L=$APP" >> "$GITHUB_ENV"
