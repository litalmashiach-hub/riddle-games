#!/usr/bin/env bash
# real-app.sh <work folder> <results folder>: the game itself, archived unsigned by Xcode, signed here with the
# throwaway certificate; then the whole signed step, old and repaired, many times on it. Only xcodebuild is replaced.
set -euo pipefail
kit="$(cd "$(dirname "$0")" && pwd)"; W="$1"; OUT="$2"; . "$kit/lib.sh"; trap idle EXIT; standin
unset GITHUB_STEP_SUMMARY GITHUB_ENV GITHUB_OUTPUT
new_keychain "$W/real.keychain-db"; put_in "$W/real.keychain-db" "$KP" good; put_in "$W/real.keychain-db" "$KP" development; unset KP
for id in good development; do
  mkdir -p "$W/real/$id"; cp -R "$ARCHIVE" "$W/real/$id/App.xcarchive"
  a="$W/real/$id/App.xcarchive/Products/Applications/App.app"
  cp "$W/ids/profiles/store.mobileprovision" "$a/embedded.mobileprovision"
  find "$a" -name '*.framework' -o -name '*.dylib' | while read -r f; do codesign -f -s "$(sha_of $id)" --keychain "$W/real.keychain-db" --timestamp=none "$f"; done
  codesign -f -s "$(sha_of $id)" --keychain "$W/real.keychain-db" --timestamp=none "$a"
done
codesign -dvv "$W/real/good/App.xcarchive/Products/Applications/App.app" 2>&1 | sed "s#$W#W#g" | tee "$OUT/real-app-codesign.txt"
real() {
  local v; for v in old new; do
    tally "1 signer, whole step on the game itself, $1, right one, $v" 300 whole_step $v "$W/real/good/App.xcarchive" "Apple Distribution"
    tally "1 signer, whole step on the game itself, $1, development, $v" 100 whole_step $v "$W/real/development/App.xcarchive" "Apple Distribution"; done
}
real idle; busy; sleep 3; real busy; idle
security delete-keychain "$W/real.keychain-db"
echo done >"$OUT/real-app-finished.txt"
