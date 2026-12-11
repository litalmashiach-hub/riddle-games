#!/bin/bash
# TEST ONLY. size.sh <label> <out dir>: sizes of one version's untouched builds, as "SIZE <label> <what> <bytes>" lines.
set -uo pipefail
L="$1"; OUT="$2"
DEV="$OUT/$L.xcarchive/Products/Applications/App.app"
SIM="$OUT/$L-plain/Build/Products/Release-iphonesimulator/App.app"
b() { find "$1" -type f -print0 2>/dev/null | xargs -0 stat -f %z 2>/dev/null | awk '{s+=$1} END {print s+0}'; }
for kind in device simulator; do
  A=$([ $kind = device ] && echo "$DEV" || echo "$SIM")
  [ -d "$A" ] || { echo "SIZE $L $kind-missing 0"; continue; }
  echo "SIZE $L $kind-app-bytes $(b "$A")"
  echo "SIZE $L $kind-app-disk-kb $(du -sk "$A" | awk '{print $1}')"
  echo "SIZE $L $kind-files $(find "$A" -type f | wc -l | tr -d ' ')"
  echo "SIZE $L $kind-public $(b "$A/public")"
  echo "SIZE $L $kind-frameworks $(b "$A/Frameworks")"
  echo "SIZE $L $kind-binary $(stat -f %z "$A/App")"
  echo "SIZE $L $kind-assets-car $(stat -f %z "$A/Assets.car" 2>/dev/null || echo 0)"
done
if [ -d "$DEV" ]; then
  T=$(mktemp -d); mkdir -p "$T/Payload"; cp -R "$DEV" "$T/Payload/"
  (cd "$T" && ditto -c -k --sequesterRsrc --keepParent Payload est.ipa)
  echo "SIZE $L device-ipa-zip $(stat -f %z "$T/est.ipa")"
  rm -rf "$T"
  echo "--- $L: biggest files in the device app"
  find "$DEV" -type f -print0 | xargs -0 stat -f '%z %N' | sort -rn | head -n 15 | sed "s#$DEV/##"
  echo "--- $L: binaries"
  for f in "$DEV/App" "$DEV"/Frameworks/*.framework/*; do [ -f "$f" ] && file "$f" | grep -q Mach-O && echo "$(stat -f %z "$f") $(basename "$f")"; done
fi
exit 0
