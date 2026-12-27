#!/bin/bash
# TEST ONLY (test/xcode27-5jgt1). Selects the pinned Xcode ($XCODE_VERSION at $DEVELOPER_DIR). If this runner image
# lacks it, says so loudly and takes the newest released Xcode 27 there instead (no beta, no release candidate), so
# that the test still runs; the report then names the Xcode that really built it.
set -u
if [ -d "$DEVELOPER_DIR" ]; then
  echo "PIN FOUND: Xcode $XCODE_VERSION at $DEVELOPER_DIR"
else
  echo "PIN MISSING: Xcode $XCODE_VERSION is not on this runner at $DEVELOPER_DIR. On this runner:"; ls -d /Applications/Xcode* || true
  PICK=$(ls -d /Applications/Xcode_27*.app 2> /dev/null | grep -viE "beta|release_candidate|_rc" | sort -V | tail -n 1)
  [ -z "$PICK" ] && { echo "no released Xcode 27 here"; exit 1; }
  DEVELOPER_DIR="$PICK/Contents/Developer"
  echo "DEVELOPER_DIR=$DEVELOPER_DIR" >> "$GITHUB_ENV"
  echo "PIN FALLBACK: $DEVELOPER_DIR"
fi
sudo xcode-select -s "$DEVELOPER_DIR"
