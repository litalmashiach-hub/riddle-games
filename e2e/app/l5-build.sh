#!/bin/bash
# TEST ONLY. Builds the app for the simulator twice, unsigned (Release): "fix" from this branch's game (pull request
# 215's head, 892e706, plus the read-only test hooks) and "launch" with the game files of 27fabe0 put back
# (levels/05-bridge-and-torch/src and packages/engine/src, the only game files 215 changes). Writes what each build's
# game differs by into build-trees.txt.
set -eu -o pipefail
build() {
  local name="$1" base="$2"
  {
    echo "== $name: app and game files that differ from $base (only the two test-hook files may show):"
    git diff --stat "$base" -- apps levels packages
    echo "== $name: sha256 of the level 5 scene and index, and the engine session:"
    shasum -a 256 levels/05-bridge-and-torch/src/Scene.tsx levels/05-bridge-and-torch/src/index.ts packages/engine/src/session.ts
  } | tee -a build-trees.txt
  rm -rf apps/web/dist-app build/ios
  VITE_APP_TEST_HOOKS=1 pnpm build:app
  npx --yes tsx@4.20.6 e2e/app/prepare-app-build.ts
  CAP_TEST_INSPECTABLE=1 pnpm --filter @riddle/mobile exec cap sync ios
  xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release \
    -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO build | tail -n 15
  tar -czf "app-$name.tgz" -C build/ios/Build/Products/Release-iphonesimulator App.app
  echo "== $name: app.tgz $(wc -c < "app-$name.tgz") bytes" | tee -a build-trees.txt
}
build fix "$FIX_SHA"
git checkout "$LAUNCH_SHA" -- levels/05-bridge-and-torch/src packages/engine/src
rm -f levels/05-bridge-and-torch/src/crossingLock.test.ts
build launch "$LAUNCH_SHA"
git checkout HEAD -- levels/05-bridge-and-torch/src packages/engine/src
