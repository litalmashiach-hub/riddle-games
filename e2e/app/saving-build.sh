#!/bin/bash
# TEST ONLY (branch test/saving-app-GN42P). Builds the app for the simulator once, unsigned (Release), from this
# branch: the first-update branch's head (cb972a0) plus the run's test hooks. Writes what the build's app and game
# files differ by from cb972a0 into build-trees.txt (only the test-hook files may show).
set -eu -o pipefail
{
  echo "== app and game files that differ from $BASE_SHA (only the test-hook files may show):"
  git diff --stat "$BASE_SHA" -- apps levels packages
  echo "== sha256 of the saving code:"
  shasum -a 256 packages/engine/src/backup.ts packages/engine/src/progress.ts packages/engine/src/levelSave.ts apps/web/src/App.tsx apps/web/src/main.tsx apps/web/src/screens/LevelGate.tsx
} | tee build-trees.txt
rm -rf apps/web/dist-app build/ios
VITE_APP_TEST_HOOKS=1 pnpm build:app
npx --yes tsx@4.20.6 e2e/app/prepare-app-build.ts
CAP_TEST_INSPECTABLE=1 pnpm --filter @riddle/mobile exec cap sync ios
xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO build | tail -n 15
tar -czf app.tgz -C build/ios/Build/Products/Release-iphonesimulator App.app
echo "== app.tgz $(wc -c < app.tgz) bytes" | tee -a build-trees.txt
