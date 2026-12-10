#!/bin/bash
# TEST ONLY (QA of #241). What Apple's own SDK says about the call the mend uses: the Objective-C declaration in
# WKWebView.h (public header) and its NS_REFINED_FOR_SWIFT mark, and which WebKit members the Swift overlay
# (WebKit.swiftmodule's .swiftinterface, i.e. libswiftWebKit) adds. Also NS_REFINED_FOR_SWIFT's definition.
set -uo pipefail
for S in iphonesimulator iphoneos; do
  SDK="$(xcrun --sdk $S --show-sdk-path)"
  echo "################ SDK $S: $SDK ($(xcrun --sdk $S --show-sdk-version))"
  H="$SDK/System/Library/Frameworks/WebKit.framework/Headers/WKWebView.h"
  echo "== WKWebView.h: callAsyncJavaScript declarations (with 4 lines before for the API_AVAILABLE marks)"
  grep -n -B4 -A1 'callAsyncJavaScript' "$H"
  echo "== WKWebView.h: evaluateJavaScript declarations"
  grep -n -B2 -A1 'evaluateJavaScript' "$H"
  echo "== every NS_REFINED_FOR_SWIFT in WebKit's public headers"
  grep -rn 'NS_REFINED_FOR_SWIFT' "$SDK/System/Library/Frameworks/WebKit.framework/Headers" | sed "s|$SDK/System/Library/Frameworks/WebKit.framework/Headers/||"
  echo "== the definition of NS_REFINED_FOR_SWIFT"
  grep -rn 'define NS_REFINED_FOR_SWIFT' "$SDK/System/Library/Frameworks/Foundation.framework/Headers" | head -3
  echo "== WebKit's Swift overlay (swiftinterface): files, and its public members"
  M="$SDK/System/Library/Frameworks/WebKit.framework/Modules/WebKit.swiftmodule"
  ls "$M" 2>/dev/null | head -20
  F="$(ls "$M"/*arm64*.swiftinterface 2>/dev/null | grep -v private | head -1)"
  echo "file: $F"
  [ -n "$F" ] && grep -nE 'public (func|var|static|init|convenience|class|struct|enum|extension)|^extension|^@available' "$F" | grep -vE '^\s*$' | head -200
  echo "== libswiftWebKit in the SDK (tbd)"
  find "$SDK/usr/lib/swift" -name 'libswiftWebKit*' 2>/dev/null
done
