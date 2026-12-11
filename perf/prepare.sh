#!/bin/bash
# TEST ONLY, never for merging. prepare.sh <checkout dir> <label> <out dir>
# Builds one version of the game the same way for both versions:
#   1. its app content and Capacitor sync (pnpm ios:sync), untouched;
#   2. an unsigned Release archive for real iPhones (generic/platform=iOS), for size;
#   3. a Release simulator build of the untouched content, for size;
#   4. a Release simulator build with perf/probe.js put first in the page and the page's console passed to the app's
#      output (loggingBehavior "production"), under its own bundle id, for timing. Nothing else differs.
set -euo pipefail
D="$1"; L="$2"; OUT="$3"
HERE="$(cd "$(dirname "$0")" && pwd)"
PROJECT=apps/mobile/ios/App/App.xcodeproj
mkdir -p "$OUT"
cd "$D"
echo "== $L: $(git log -1 --format='%H tree %T %s')"
pnpm install --frozen-lockfile > "$OUT/$L-install.log" 2>&1 || { tail -n 40 "$OUT/$L-install.log"; exit 1; }
pnpm ios:sync > "$OUT/$L-sync.log" 2>&1 || { tail -n 60 "$OUT/$L-sync.log"; exit 1; }
tail -n 5 "$OUT/$L-sync.log"
for try in 1 2 3; do
  if xcodebuild -project "$PROJECT" -scheme App -resolvePackageDependencies > "$OUT/$L-spm.log" 2>&1; then break; fi
  tail -n 20 "$OUT/$L-spm.log"; sleep $(( try * 20 ))
done
set -o pipefail
xcodebuild -project "$PROJECT" -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$OUT/$L.xcarchive" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  archive > "$OUT/$L-archive.log" 2>&1 || { tail -n 80 "$OUT/$L-archive.log"; exit 1; }
tail -n 2 "$OUT/$L-archive.log"
xcodebuild -project "$PROJECT" -scheme App -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT/$L-plain" CODE_SIGNING_ALLOWED=NO \
  build > "$OUT/$L-plain.log" 2>&1 || { tail -n 80 "$OUT/$L-plain.log"; exit 1; }
tail -n 2 "$OUT/$L-plain.log"
# The timing build: the probe first in <head>, the page's console passed on, its own bundle id.
python3 - "$HERE/probe.js" apps/mobile/ios/App/App/public/index.html apps/mobile/ios/App/App/capacitor.config.json <<'PY'
import json, sys
probe, page, conf = sys.argv[1:4]
html = open(page).read()
assert html.count('<head>') == 1
open(page, 'w').write(html.replace('<head>', '<head><script>' + open(probe).read() + '</script>', 1))
c = json.load(open(conf)); c['loggingBehavior'] = 'production'; json.dump(c, open(conf, 'w'), indent=1)
print('probe put in', page, '; config', json.dumps(c)[:300])
PY
xcodebuild -project "$PROJECT" -scheme App -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT/$L-timed" CODE_SIGNING_ALLOWED=NO \
  APP_BUNDLE_ID="com.example.riddlegames.timing$L" \
  build > "$OUT/$L-timed.log" 2>&1 || { tail -n 80 "$OUT/$L-timed.log"; exit 1; }
tail -n 2 "$OUT/$L-timed.log"
/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$OUT/$L-timed/Build/Products/Release-iphonesimulator/App.app/Info.plist"
