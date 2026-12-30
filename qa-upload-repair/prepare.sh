#!/usr/bin/env bash
# prepare.sh <work folder>: lays the upload's files out three times, as they are at a9cdc77 (old), with
# upload-repair.patch (new) and with upload-repair-2.patch (new2), and cuts the tested lines out of each, unchanged.
set -euo pipefail
kit="$(cd "$(dirname "$0")" && pwd)"; repo="$kit/.."; w="$1"
( cd "$kit" && shasum -a 256 -c patches.sha256 )
for v in old new new2; do
  mkdir -p "$w/$v/.github/workflows" "$w/$v/apps/mobile/ios"
  cp -R "$repo/apps/mobile/scripts" "$w/$v/apps/mobile/scripts"
  cp "$repo/apps/mobile/ios/AppIdentity.xcconfig" "$w/$v/apps/mobile/ios/"
  cp "$kit/testflight-old.yml.txt" "$w/$v/.github/workflows/testflight.yml"
  # The folder is no repository of its own; --unsafe-paths is not needed inside its own top folder.
  ( cd "$w/$v" && git init -q . )
done
( cd "$w/new" && git apply "$kit/upload-repair.patch" )
( cd "$w/new2" && git apply "$kit/upload-repair-2.patch" )
/usr/bin/env python3 -I "$kit/cut.py" "$w"
( cd "$w" && shasum -a 256 {old,new,new2}/{.github/workflows/testflight.yml,apps/mobile/scripts/testflight-preflight.sh,apps/mobile/scripts/testflight-signing.sh} cut/* )
