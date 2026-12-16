#!/bin/bash
# TEST ONLY (branch test/store-archive-224d483). Reads an unsigned .xcarchive the way App Store Connect's upload
# checks would, and prints what it finds. macOS bash 3.2: no arrays of arrays, no mapfile.
#   store-archive-inspect.sh <path to App.xcarchive>
set -u
ARCHIVE="$1"
APP="$ARCHIVE/Products/Applications/App.app"
FAILS=0
fail() { echo "FAIL: $*"; FAILS=$((FAILS + 1)); }
ok() { echo "ok: $*"; }
h() { echo; echo "=================== $* ==================="; }
pl() { /usr/libexec/PlistBuddy -c "Print :$1" "$2" 2>/dev/null; }

h "Archive layout"
find "$ARCHIVE" -maxdepth 3 | sed "s#^$ARCHIVE#.#" | sort
echo "--- archive Info.plist"
plutil -p "$ARCHIVE/Info.plist"
test -d "$APP" || { fail "no App.app in the archive"; exit 1; }

h "App Info.plist (compiled)"
IP="$APP/Info.plist"
plutil -p "$IP"
for k in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion CFBundleExecutable CFBundleIconName MinimumOSVersion UILaunchStoryboardName DTPlatformName DTSDKName DTXcode DTXcodeBuild ITSAppUsesNonExemptEncryption UIRequiresFullScreen LSRequiresIPhoneOS; do
  printf '%-34s %s\n' "$k" "$(pl "$k" "$IP" | tr '\n' ' ')"
done
[ "$(pl MinimumOSVersion "$IP")" = "16.4" ] && ok "MinimumOSVersion 16.4" || fail "MinimumOSVersion is $(pl MinimumOSVersion "$IP")"
[ "$(pl DTPlatformName "$IP")" = "iphoneos" ] && ok "built for iphoneos" || fail "DTPlatformName $(pl DTPlatformName "$IP")"
case "$(pl DTSDKName "$IP")" in iphoneos2[6-9]*) ok "iOS 26+ SDK";; *) fail "SDK $(pl DTSDKName "$IP")";; esac
[ "$(pl ITSAppUsesNonExemptEncryption "$IP")" = "false" ] && ok "ITSAppUsesNonExemptEncryption false" || fail "encryption key"
[ -n "$(pl CFBundleIcons:CFBundlePrimaryIcon:CFBundleIconName "$IP")" ] && ok "CFBundleIconName set (under CFBundleIcons)" || fail "CFBundleIconName missing (ITMS-90713)"
echo "$(pl CFBundleShortVersionString "$IP")" | grep -Eq '^[0-9]+(\.[0-9]+){0,2}$' && ok "short version format" || fail "CFBundleShortVersionString format"
echo "$(pl CFBundleVersion "$IP")" | grep -Eq '^[0-9]+(\.[0-9]+){0,2}$' && ok "bundle version format" || fail "CFBundleVersion format"
echo "--- iPad orientations / full screen"
pl 'UISupportedInterfaceOrientations~ipad' "$IP"; pl UIRequiresFullScreen "$IP"
echo "--- usage descriptions present"
plutil -p "$IP" | grep -E 'UsageDescription' || echo "(none)"
echo "--- URL schemes, background modes, ATS, associated domains"
plutil -p "$IP" | grep -E 'CFBundleURLTypes|UIBackgroundModes|NSAppTransportSecurity|LSApplicationQueriesSchemes|UIFileSharingEnabled|NSUserActivityTypes' || echo "(none)"

h "Launch screen and asset catalogue"
ls -la "$APP" | grep -Ei 'storyboardc|Assets.car|lproj' || true
find "$APP" -name 'LaunchScreen.storyboardc' -print
test -n "$(find "$APP" -name 'LaunchScreen.storyboardc')" && ok "LaunchScreen.storyboardc compiled" || fail "no compiled launch storyboard"
test -f "$APP/Assets.car" && ok "Assets.car present" || fail "no Assets.car"
xcrun --sdk iphoneos assetutil --info "$APP/Assets.car" > "$RUNNER_TEMP/assets.json" 2>/dev/null
python3 - "$RUNNER_TEMP/assets.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
for e in d:
    n = e.get("Name") or e.get("AssetType")
    if not isinstance(e, dict) or "Name" not in e:
        if "Platform" in e or "MainVersion" in e: print("catalogue:", {k: e[k] for k in e if k in ("Platform","PlatformVersion","MainVersion","Authoring Tool","DeploymentTarget","SchemaVersion")})
        continue
    keep = {k: e[k] for k in ("Name","AssetType","Idiom","PixelWidth","PixelHeight","Opaque","Appearances","Encoding","Scale","Size","RenditionName","Colorspace") if k in e}
    print(keep)
PY
echo "--- app icon files in the bundle (loose copies actool writes)"
ls -la "$APP" | grep -i 'AppIcon' || echo "(no loose AppIcon files)"
for f in "$APP"/AppIcon*.png; do [ -f "$f" ] && sips -g pixelWidth -g pixelHeight -g hasAlpha "$f" | tail -n 3 | tr '\n' ' ' && echo " $(basename "$f")"; done
echo "--- source icons"
for f in apps/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/*.png; do echo "$(basename "$f"): $(sips -g pixelWidth -g pixelHeight -g hasAlpha "$f" | tail -n 3 | tr -s ' ' | tr '\n' ' ')"; done
cat apps/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/Contents.json
STD="apps/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
[ "$(sips -g hasAlpha "$STD" | awk '/hasAlpha/{print $2}')" = "no" ] && ok "standard 1024 icon has no alpha" || fail "standard icon has alpha (ITMS-90717)"
[ "$(sips -g pixelWidth "$STD" | awk '/pixelWidth/{print $2}')" = "1024" ] && ok "standard icon 1024 wide" || fail "standard icon size"

h "Every file that is Mach-O code: architecture and platform"
find "$APP" -type f -print0 | while IFS= read -r -d '' f; do
  if file -b "$f" | grep -q 'Mach-O'; then
    rel="${f#$APP/}"
    archs="$(lipo -archs "$f" 2>/dev/null)"
    plat="$(otool -l "$f" | awk '/LC_BUILD_VERSION/{b=1} b&&/platform/{p=$2} b&&/minos/{m=$2} b&&/sdk/{s=$2; print "platform="p" minos="m" sdk="s; b=0}' | sort -u | tr '\n' ' ')"
    llvm="$(otool -l "$f" | grep -c '__LLVM' || true)"
    printf '%s | archs: %s | %s| bitcode segments: %s\n' "$rel" "$archs" "$plat" "$llvm"
    echo "$archs" | grep -Eq 'x86_64|i386' && echo "FAIL: simulator architecture in $rel"
    echo "$archs" | grep -qw arm64 || echo "FAIL: no arm64 in $rel"
    echo "$plat" | grep -Eq 'platform=(7|6|11|12)\b' && echo "FAIL: simulator or other platform in $rel"
    echo "$rel" >> "$RUNNER_TEMP/macho.txt"
  fi
done | tee "$RUNNER_TEMP/macho-report.txt"
grep -q '^FAIL' "$RUNNER_TEMP/macho-report.txt" && FAILS=$((FAILS + 1))
echo "--- Mach-O outside Frameworks/ or the main executable (Apple refuses stray binaries)"
grep -vE '^(App|Frameworks/[^/]+\.framework/[^/]+)$' "$RUNNER_TEMP/macho.txt" || echo "(none)"

h "Embedded frameworks: Info.plist"
for fw in "$APP"/Frameworks/*.framework; do
  [ -d "$fw" ] || continue
  echo "--- $(basename "$fw")"
  for k in CFBundleIdentifier CFBundleExecutable CFBundlePackageType CFBundleShortVersionString CFBundleVersion MinimumOSVersion CFBundleSupportedPlatforms DTPlatformName DTSDKName; do
    printf '  %-28s %s\n' "$k" "$(pl "$k" "$fw/Info.plist" | tr '\n' ' ')"
  done
  m="$(pl MinimumOSVersion "$fw/Info.plist")"
  python3 -c "import sys; a=tuple(map(int,'$m'.split('.'))); sys.exit(0 if a<=(16,4) else 1)" 2>/dev/null && echo "  ok: framework minimum $m <= app's 16.4" || { echo "  FAIL: framework minimum '$m' above the app's 16.4 or missing (ITMS-90208/90360)"; FAILS=$((FAILS + 1)); }
  ls "$fw"
done
ls "$APP/Frameworks" 2>/dev/null
echo "--- other bundles inside the app"
find "$APP" -maxdepth 2 -name '*.bundle' -print || true
find "$APP" -name '*.appex' -o -name '*.dylib' | head

h "Linked libraries"
BIN="$APP/App"
for f in $(cat "$RUNNER_TEMP/macho.txt"); do echo "--- $f"; otool -L "$APP/$f" | tail -n +2 | sed 's/ (compatibility.*//'; done
otool -L "$BIN" | grep -i PrivateFrameworks && fail "links a private framework" || ok "no private framework linked"

h "Privacy manifests in the bundle"
find "$APP" -name '*.xcprivacy' | while read -r p; do echo "--- ${p#$APP/}"; plutil -p "$p"; done
test -f "$APP/PrivacyInfo.xcprivacy" && ok "app manifest at the top of the bundle" || fail "app manifest missing"
plutil -lint $(find "$APP" -name '*.xcprivacy') || fail "a privacy manifest is not a valid plist"

h "Required-reason API: symbols and selectors each binary really uses"
RR_SYMS='_stat$|_stat\$INODE64|_fstat$|_fstat\$INODE64|_lstat$|_lstat\$INODE64|_fstatat|_getattrlist|_fgetattrlist|_getattrlistat|_getattrlistbulk|_statfs|_fstatfs|_statvfs|_fstatvfs|_mach_absolute_time|_NSFileCreationDate|_NSFileModificationDate|_NSURLContentModificationDateKey|_NSURLCreationDateKey|_NSURLContentAccessDateKey|_NSURLAttributeModificationDateKey|_NSFileSystemFreeSize|_NSFileSystemSize|_NSURLVolumeAvailableCapacity|_NSURLVolumeTotalCapacityKey|_OBJC_CLASS_\$_NSUserDefaults|_OBJC_CLASS_\$_UITextInputMode|_CFPreferences'
RR_SELS='^systemUptime$|^activeInputModes$|^attributesOfItemAtPath:error:$|^fileModificationDate$|^fileCreationDate$|^creationDate$|^modificationDate$|^contentModificationDate|^attributesOfFileSystemForPath:error:$|^volumeAvailableCapacity|^standardUserDefaults$|^initWithSuiteName:$|^dictionaryRepresentation$'
for f in $(cat "$RUNNER_TEMP/macho.txt"); do
  echo "--- $f"
  echo "  undefined symbols on Apple's list:"
  nm -u "$APP/$f" 2>/dev/null | grep -E "$RR_SYMS" | sort -u | sed 's/^/    /' || true
  echo "  defined symbols on Apple's list (static code inside):"
  nm -U "$APP/$f" 2>/dev/null | awk '{print $3}' | grep -E "$RR_SYMS" | sort -u | sed 's/^/    /' || true
  echo "  selectors on Apple's list:"
  otool -v -s __TEXT __objc_methname "$APP/$f" 2>/dev/null | awk '{ $1=""; sub(/^ /,""); print }' | grep -E "$RR_SELS" | sort -u | sed 's/^/    /' || true
  echo "  Swift UserDefaults / ProcessInfo uptime references:"
  nm "$APP/$f" 2>/dev/null | grep -E 'UserDefaults|systemUptime|NSProcessInfo' | awk '{print $NF}' | sort -u | head -n 12 | sed 's/^/    /' || true
done

h "APIs that need a usage description (camera, microphone, location, photos, contacts, ...)"
USAGE='AVCaptureDevice|AVCaptureSession|requestRecordPermission|recordPermission|AVAudioApplication|CLLocationManager|PHPhotoLibrary|PHAsset|PHPickerViewController|UIImagePickerController|CNContactStore|EKEventStore|CBCentralManager|CBPeripheralManager|HKHealthStore|CMMotionActivityManager|CMPedometer|SFSpeechRecognizer|LAContext|ATTrackingManager|ASIdentifierManager|advertisingIdentifier|MPMediaLibrary|INPreferences|NFCNDEFReaderSession|NFCTagReaderSession|HMHomeManager|NWBrowser|NSNetServiceBrowser|UNUserNotificationCenter|MusicAuthorization|SKCloudServiceController|FCPXML|CMHeadphoneMotionManager|SRSensorReader|NEHotspot|WKWebView.*requestMediaCapture|requestMediaCapturePermission'
for f in $(cat "$RUNNER_TEMP/macho.txt"); do
  echo "--- $f"
  { nm -u "$APP/$f" 2>/dev/null | awk '{print $NF}'; otool -v -s __TEXT __objc_methname "$APP/$f" 2>/dev/null | awk '{ $1=""; print }'; otool -v -s __TEXT __objc_classname "$APP/$f" 2>/dev/null | awk '{ $1=""; print }'; } | grep -E "$USAGE" | sort -u | sed 's/^/    /' || echo "    (none)"
done

h "Private or removed API: UIWebView and the like"
BAD='UIWebView|_OBJC_CLASS_\$_UIWebView|LSApplicationWorkspace|UIStatusBarWindow|_UIStatusBar|UIKeyboardImpl|MobileGestalt|IOSurfaceAccelerator|GraphicsServices|SpringBoardServices|_setValue:forKey:|valueForKey:@"_|LSApplicationProxy|UIApplication.*_openURL|setStatusBarHidden:withAnimation|beginIgnoringInteractionEvents'
for f in $(cat "$RUNNER_TEMP/macho.txt"); do
  echo "--- $f"
  n_sym="$( { nm -u "$APP/$f" 2>/dev/null | awk '{print $NF}'; otool -v -s __TEXT __objc_classname "$APP/$f" 2>/dev/null | awk '{ $1=""; print }'; otool -v -s __TEXT __objc_methname "$APP/$f" 2>/dev/null | awk '{ $1=""; print }'; } | grep -E "$BAD" | sort -u)"
  n_str="$(strings -a "$APP/$f" | grep -E 'UIWebView' | sort -u | head -n 5)"
  echo "  symbols/classes/selectors: ${n_sym:-(none)}"
  echo "  plain strings mentioning UIWebView: ${n_str:-(none)}"
  [ -n "$n_sym" ] && echo "$n_sym" | grep -q UIWebView && { echo "  FAIL: UIWebView referenced (ITMS-90809)"; FAILS=$((FAILS + 1)); }
done
echo "--- dlopen / dlsym use (report only)"
for f in $(cat "$RUNNER_TEMP/macho.txt"); do nm -u "$APP/$f" 2>/dev/null | grep -E '_dlopen|_dlsym' | sed "s#^#  $f: #"; done || true
echo "--- web content naming UIWebView or private schemes"
grep -rlE 'UIWebView|itms-services' "$APP/public" 2>/dev/null | head || echo "(none)"

h "Signature and entitlements (expected: unsigned here)"
codesign -dv "$APP" 2>&1 | head -n 3
codesign -d --entitlements - "$APP" 2>&1 | head -n 5
find apps/mobile/ios -name '*.entitlements' -print | head || true
grep -n 'CODE_SIGN_ENTITLEMENTS\|SystemCapabilities' apps/mobile/ios/App/App.xcodeproj/project.pbxproj || echo "(no entitlements file, no capabilities in the project)"

h "Bundle hygiene"
echo "files: $(find "$APP" -type f | wc -l)"
echo "hidden files:"; find "$APP" -name '.*' | head
echo "source maps:"; find "$APP" -name '*.map' | head
echo "node_modules / .git inside:"; find "$APP" -name node_modules -o -name .git | head
echo "names with odd characters:"; find "$APP" | LC_ALL=C grep -E '[^A-Za-z0-9._/@+ -]' | head
echo "symlinks:"; find "$APP" -type l | head
echo "executable non-Mach-O files:"; find "$APP" -type f -perm -u+x | while read -r f; do file -b "$f" | grep -q Mach-O || echo "  ${f#$APP/}"; done
echo "dSYMs in the archive:"; ls "$ARCHIVE/dSYMs" 2>/dev/null || echo "(none)"

h "Size"
du -sh "$APP"
du -sh "$APP/public" "$APP/Frameworks" "$APP/App" "$APP/Assets.car" 2>/dev/null
echo "--- largest files"
find "$APP" -type f -exec stat -f '%z %N' {} + | sort -rn | head -n 15 | sed "s#$APP/##"
echo "--- the store package's size, estimated (zip of Payload/App.app, the way an .ipa is made)"
rm -rf "$RUNNER_TEMP/Payload" && mkdir -p "$RUNNER_TEMP/Payload" && cp -R "$APP" "$RUNNER_TEMP/Payload/"
(cd "$RUNNER_TEMP" && ditto -c -k --sequesterRsrc --keepParent Payload estimate.ipa && stat -f 'estimated .ipa: %z bytes' estimate.ipa)
echo "uncompressed app: $(du -sk "$APP" | awk '{print $1}') KB"

h "Result"
echo "hard failures counted: $FAILS"
[ "$FAILS" -eq 0 ]
