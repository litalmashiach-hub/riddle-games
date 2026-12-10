#!/bin/bash
# TEST ONLY (task 7A8G6). Lists every member of WebKit's Swift overlay (libswiftWebKit) in the current SDK, and
# builds one tiny program per call form in probes/ to show which forms make an app load libswiftWebKit.dylib.
# Probes named links-* are expected to load it; none-* (Objective-C methods, as the shell calls them) are not.
set -uo pipefail
OUT="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT/overlay" "$OUT/probes"
xcodebuild -version > "$OUT/xcode.txt" 2>&1; sw_vers >> "$OUT/xcode.txt"
for S in iphonesimulator iphoneos; do
  SDK="$(xcrun --sdk "$S" --show-sdk-path)"
  echo "$S $SDK $(xcrun --sdk "$S" --show-sdk-version)" >> "$OUT/xcode.txt"
  M="$SDK/System/Library/Frameworks/WebKit.framework/Modules/WebKit.swiftmodule"
  ls -la "$M" > "$OUT/overlay/$S-files.txt" 2>&1
  for F in "$M"/*.swiftinterface; do cp "$F" "$OUT/overlay/$S-$(basename "$F")"; done
  find "$SDK" -iname '*swiftWebKit*' > "$OUT/overlay/$S-libswiftWebKit-paths.txt" 2>&1
  while read -r T; do
    case "$T" in *.tbd) cp "$T" "$OUT/overlay/$S-$(basename "$T")" ;; esac
  done < "$OUT/overlay/$S-libswiftWebKit-paths.txt"
done
SDK="$(xcrun --sdk iphonesimulator --show-sdk-path)"
printf 'probe\texpect\tbuilt\tlibswiftWebKit_load_commands\tsymbols_from_libswiftWebKit\tverdict\n' > "$OUT/results.tsv"
for P in "$HERE"/probes/*.swift; do
  N="$(basename "$P" .swift)"; E="${N%%-*}"
  B="$RUNNER_TEMP/probe-$N"
  if xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -sdk "$SDK" \
      -target arm64-apple-ios16.4-simulator "$P" -o "$B" > "$OUT/probes/$N.build.txt" 2>&1; then
    L="$(otool -L "$B" | grep -c libswiftWebKit)"
    nm -m "$B" | grep 'from libswiftWebKit' > "$OUT/probes/$N.symbols.txt"
    Y="$(wc -l < "$OUT/probes/$N.symbols.txt" | tr -d ' ')"
    otool -L "$B" > "$OUT/probes/$N.otool.txt"
    if [ "$E" = links ] && [ "$L" -gt 0 ]; then V=ok; elif [ "$E" = none ] && [ "$L" -eq 0 ]; then V=ok; else V=UNEXPECTED; fi
    printf '%s\t%s\tyes\t%s\t%s\t%s\n' "$N" "$E" "$L" "$Y" "$V" >> "$OUT/results.tsv"
  else
    printf '%s\t%s\tno\t-\t-\tBUILD-FAILED\n' "$N" "$E" >> "$OUT/results.tsv"
  fi
done
column -t -s $'\t' "$OUT/results.tsv"
