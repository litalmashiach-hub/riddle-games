#!/bin/bash
# TEST ONLY. Builds one version of the app for the simulator, unsigned (Release), from a checkout of it, with two
# test-only switches that change no saving code: the web view can be read by the run (webContentsDebuggingEnabled),
# and the app build exposes the play session's debug hook (`hasTestFlag('debug')`), as earlier simulator runs did.
#   build.sh <checkout> <out.tgz>
set -eu -o pipefail
SRC="$1"; OUT="$2"
cd "$SRC"
# The two test switches, by text replacement; the run fails if either line isn't found.
grep -q "return !APP_SHELL && new URLSearchParams(location.search).has(name);" apps/web/src/appShell.ts
perl -pi -e 's|^  return !APP_SHELL && new URLSearchParams\(location.search\).has\(name\);|  if (APP_SHELL && import.meta.env.VITE_APP_TEST_HOOKS === "1") return name === "debug"; // TEST ONLY\n  return !APP_SHELL && new URLSearchParams(location.search).has(name);|' apps/web/src/appShell.ts
grep -q "allowsLinkPreview: false," apps/mobile/capacitor.config.ts
perl -pi -e 's|^    allowsLinkPreview: false,|    allowsLinkPreview: false,\n    ...(process.env.CAP_TEST_INSPECTABLE === "1" ? { webContentsDebuggingEnabled: true } : {}), // TEST ONLY|' apps/mobile/capacitor.config.ts
echo "== $(git rev-parse HEAD): files changed for the test (only these two may show):"
git diff --stat
git diff
echo "== sha256 of the saving code:"
shasum -a 256 packages/engine/src/backup.ts packages/engine/src/progress.ts packages/engine/src/levelSave.ts packages/fx/src/settings.ts apps/web/src/backup.ts apps/web/src/App.tsx apps/web/src/main.tsx
pnpm install --frozen-lockfile
rm -rf apps/web/dist-app build/ios
VITE_APP_TEST_HOOKS=1 pnpm build:app
CAP_TEST_INSPECTABLE=1 pnpm --filter @riddle/mobile exec cap sync ios
grep -n "APP_BUNDLE_ID\|MARKETING_VERSION\|CURRENT_PROJECT_VERSION" apps/mobile/ios/AppIdentity.xcconfig
xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO build | tail -n 15
tar -czf "$OUT" -C build/ios/Build/Products/Release-iphonesimulator App.app
echo "== $OUT $(wc -c < "$OUT") bytes"
