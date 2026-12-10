#!/bin/bash
# TEST ONLY (QA of #241). bin.sh <label>: unzips apps/<label>.zip and says what its App binary links (otool -L),
# whether it names libswiftWebKit, and which WebKit selectors and Swift WebKit symbols it uses.
set -uo pipefail
L="$1"; X="$RUNNER_TEMP/x-$L"
rm -rf "$X"; ditto -x -k "apps/$L.zip" "$X"
B="$X/App.app/App"
echo "################ binary $L"
echo "RESULT $L links libswiftWebKit: $(otool -L "$B" | grep -c libswiftWebKit)"
echo "== otool -L"; otool -L "$B"
echo "== WebKit-related Objective-C selectors in __objc_methname"
otool -v -s __TEXT __objc_methname "$B" 2>/dev/null | grep -iE 'JavaScript|contentWorld|pageWorld' | sed 's/^[0-9a-f]* *//' | sort -u
echo "== undefined symbols from WebKit or Swift WebKit"
nm -um "$B" 2>/dev/null | grep -iE 'webkit' | head -40
echo "RESULT $L swift WebKit symbols: $(nm -u "$B" 2>/dev/null | grep -c 's6WebKit\|\$s6WebKit\|_\$s6WebKit')"
