#!/usr/bin/env bash
# run.sh <results folder>: everything the test asks. For bash 3.2, as on the Mac.
set -uo pipefail
kit="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$1"; OUT="$(cd "$1" && pwd)"; T="$RUNNER_TEMP/w"; mkdir -p "$T"
unset API_PRIVATE_KEYS_DIR
limit() { perl -e 'my $s = shift; alarm $s; exec @ARGV or exit 127' "$@"; }
closed() { limit 90 sandbox-exec -f "$kit/closed.sb" "$@"; }

echo "== 1. This Mac"
{ sw_vers; uname -m; echo "ImageOS=${ImageOS:-} ImageVersion=${ImageVersion:-}"; xcode-select -p; xcodebuild -version; } 2>&1 | tee "$OUT/mac.txt"

echo "== 2. The tools' own help"
mkdir -p "$OUT/help"
closed xcrun altool --help >"$OUT/help/altool.txt" 2>&1
xcodebuild -help >"$OUT/help/xcodebuild.txt" 2>&1
man xcodebuild 2>/dev/null | col -b >"$OUT/help/man-xcodebuild.txt"
man altool 2>/dev/null | col -b >"$OUT/help/man-altool.txt"
man codesign 2>/dev/null | col -b >"$OUT/help/man-codesign.txt"
codesign --help >"$OUT/help/codesign.txt" 2>&1
plutil -help >"$OUT/help/plutil.txt" 2>&1
for c in create-keychain set-keychain-settings unlock-keychain list-keychains import set-key-partition-list find-identity cms delete-keychain; do
  echo "--- security help $c"; security help "$c"; done >"$OUT/help/security.txt" 2>&1
wc -l "$OUT"/help/*

echo "== 3. The text inside altool"
find "$DEVELOPER_DIR/.." -name 'altool*' \( -type f -o -type l \) 2>/dev/null | tee "$T/altools.txt"
{
  while read -r f; do
    echo "### $f"; ls -l "$f"; file "$f"
    n="$T/thin-$(echo "$f" | shasum | cut -c1-8)"
    lipo -thin arm64 "$f" -output "$n" 2>/dev/null || cp "$f" "$n"
    echo "--- whole texts that begin with - (strings)"; strings -a "$n" | grep -E '^--?[A-Za-z][A-Za-z-]*$' | sort -u | tr '\n' ' '; echo
    echo "--- short texts kept inside instructions"; python3 -I "$kit/smallstrings.py" "$n" 2>&1 | head -n 200
    echo "--- background transfers named"; strings -a "$n" | grep -ciE 'backgroundSessionConfiguration|nsurlsessiond'
  done <"$T/altools.txt"
} >"$OUT/altool-text.txt" 2>&1
wc -l "$OUT/altool-text.txt"

echo "== 4. Is the network closed? (a public address of GitHub, nothing of Apple's)"
swiftc -O -o "$T/probe" "$kit/probe.swift" 2>"$T/swiftc.log" || { tail -n 20 "$T/swiftc.log"; }
host=api.github.com
probes() { "$@" "$T/probe" "$host"; if "$@" curl -sS -o /dev/null -m 12 "https://$host/" 2>&1; then echo "curl: OPEN"; else echo "curl: closed"; fi
  if "$@" nc -z -G 8 "$ip" 443 >/dev/null 2>&1; then echo "connection to the bare number: OPEN"; else echo "connection to the bare number: closed"; fi; }
ip="$(python3 -c "import socket;print(socket.gethostbyname('$host'))")"
direct() { limit 90 "$@"; }
{ echo "-- open, as a comparison"; probes direct; } 2>&1 | tee "$T/open.txt"
{ echo "-- with the network closed for the process"; probes closed; echo "a program still runs there: $(closed /bin/echo yes)"; } 2>&1 | tee "$T/closed.txt"
cat "$T/open.txt" "$T/closed.txt" "$kit/closed.sb" >"$OUT/network-closed.txt"
if [ "$(grep -c OPEN "$T/open.txt")" -ne 5 ] || [ "$(grep -c ': closed' "$T/closed.txt")" -ne 5 ] || grep -q OPEN "$T/closed.txt" || ! grep -q 'runs there: yes' "$T/closed.txt"; then
  echo "NOT SHOWN CLOSED: altool is not run with any upload option" | tee "$OUT/altool-answers.txt"; exit 0
fi

echo "== 5. altool's answers"
P="$T/no-such-game.ipa"; [ ! -e "$P" ] || exit 1
K=THROWAWAY1; I=00000000-0000-0000-0000-000000000000
A="$OUT/altool-answers.txt"; : >"$A"
start="$(date '+%Y-%m-%d %H:%M:%S')"
row() { # <label> <exit code>: one line of the table, from the answer in $T/o and $T/e
  printf '%s | exit %s | %s\n' "$1" "$2" "$(cat "$T/o" "$T/e" | sed -E -e "s#$T#<T>#g" -e 's/^[0-9-]+ [0-9:.]+ //' | grep -vE '^Running altool|^ *$|Copyright' | head -n 6 | cut -c1-220 | tr '\n' '~')" | tee -a "$OUT/altool-table.txt"
}
ask() { # <label> <altool's options...>
  local label="$1" rc; shift
  closed xcrun altool "$@" >"$T/o" 2>"$T/e" </dev/null; rc=$?
  { echo "=== $label"; echo "\$ altool $*"; echo "exit $rc"; echo "[stdout]"; cat "$T/o"; echo "[stderr]"; cat "$T/e"; echo; } | sed -e "s#$T#<T>#g" >>"$A"
  row "$label" "$rc"
}
: >"$OUT/altool-table.txt"
echo "-- no key and no issuer"
ask "file: --file" --upload-app --type ios --file "$P"
ask "file: -f" --upload-app --type ios -f "$P"
ask "file: invented --filx" --upload-app --type ios --filx "$P"
ask "file: none" --upload-app --type ios
ask "command: --upload-appx" --upload-appx --type ios -f "$P"
echo "-- with an invented key name, for which no key file exists"
au="--apiKey $K --apiIssuer $I --output-format normal"
ask "key: --file" --upload-app --type ios --file "$P" $au
ask "key: -f" --upload-app --type ios -f "$P" $au
ask "key: invented --filx" --upload-app --type ios --filx "$P" $au
ask "key: no file option" --upload-app --type ios $au
ask "type: none" --upload-app -f "$P" $au
ask "type: -t" --upload-app -t ios -f "$P" $au
ask "type: invented --typx" --upload-app --typx ios -f "$P" $au
ask "type: --type with an invented value" --upload-app --type nonsense -f "$P" $au
ask "names: --api-key --api-issuer" --upload-app --type ios -f "$P" --api-key $K --api-issuer $I --output-format normal
ask "names: invented --apiKex" --upload-app --type ios -f "$P" --apiKex $K --apiIssuer $I --output-format normal
ask "names: invented --apiIssuex" --upload-app --type ios -f "$P" --apiKey $K --apiIssuex $I --output-format normal
ask "names: no issuer" --upload-app --type ios -f "$P" --apiKey $K --output-format normal
ask "output: none" --upload-app --type ios -f "$P" --apiKey $K --apiIssuer $I
ask "output: json" --upload-app --type ios -f "$P" --apiKey $K --apiIssuer $I --output-format json
ask "output: invented value" --upload-app --type ios -f "$P" --apiKey $K --apiIssuer $I --output-format nonsense
ask "output: invented --output-formax" --upload-app --type ios -f "$P" --apiKey $K --apiIssuer $I --output-formax normal
ask "extra: --no-such-option" --upload-app --type ios -f "$P" $au --no-such-option
ask "other command: --upload-package" --upload-package "$P" $au

echo "-- the workflow's own step, word for word; the key file holds a sentence and no key"
own() { # <label> <step>
  local rc
  rm -f "$T/summary"
  ( export IPA="$P" ASC_KEY_ID=$K ASC_ISSUER_ID=$I ASC_KEY_P8="This is a sentence and not a key." GITHUB_STEP_SUMMARY="$T/summary" APP_VERSION=1.0 BUILD_NUMBER=1 BUNDLE_ID=dev.throwaway.uploadtest
    closed bash -e "$2" >"$T/o" 2>"$T/e" </dev/null ); rc=$?
  { echo "=== $1"; echo "exit $rc"; echo "[stdout]"; cat "$T/o"; echo "[stderr]"; cat "$T/e"; echo "[would the run say Uploaded?] $([ -s "$T/summary" ] && echo YES || echo no)"; echo; } | sed "s#$T#<T>#g" >>"$A"
  row "$1" "$rc"
  rm -rf "$HOME/.appstoreconnect/private_keys"
}
own "step: as written (--file)" "$kit/steps/upload.sh"
sed 's/ --file / -f /' "$kit/steps/upload.sh" >"$T/step-f.sh"; own "step: with -f" "$T/step-f.sh"
sed 's/ --file / --filx /' "$kit/steps/upload.sh" >"$T/step-x.sh"; own "step: with the invented --filx" "$T/step-x.sh"
sleep 3
log show --start "$start" --style compact --predicate 'eventMessage CONTAINS "deny" AND eventMessage CONTAINS "altool"' 2>/dev/null | sed "s#$T#<T>#g" | tail -n 60 >"$OUT/refused-by-the-sandbox.txt"
wc -l "$OUT/refused-by-the-sandbox.txt"

echo "== 6. The export step, on a tiny app of its own, with an invented signer (it can only be refused)"
app="$T/App.xcarchive/Products/Applications/App.app"; mkdir -p "$app"
echo 'int main(void){return 0;}' >"$T/m.c"; xcrun -sdk iphoneos clang -arch arm64 -miphoneos-version-min=16.4 -o "$app/App" "$T/m.c"
cp "$kit/tiny-app.plist" "$app/Info.plist"; cp "$kit/tiny-archive.plist" "$T/App.xcarchive/Info.plist"
plutil -lint "$app/Info.plist" "$T/App.xcarchive/Info.plist"
codesign -f -s - "$app" 2>&1
: >"$OUT/export.txt"; : >"$OUT/export-table.txt"
exp() { # <label> <step>
  local rc; rm -rf "$T/export"
  ( export ARCHIVE="$T/App.xcarchive" EXPORT="$T/export" TEAM_ID=THROWAWAY1 SIGN_IDENTITY="Apple Distribution" BUNDLE_ID=dev.throwaway.uploadtest PROFILE_UUID=00000000-38EA-4000-8000-000000000005 GITHUB_ENV="$T/env"
    limit 240 sandbox-exec -f "$kit/closed.sb" bash -e "$2" >"$T/o" 2>&1 </dev/null ); rc=$?
  { echo "=== $1"; echo "exit $rc"; cat "$T/o"; echo; } | sed "s#$T#<T>#g" >>"$OUT/export.txt"
  printf '%s | exit %s | %s\n' "$1" "$rc" "$(grep -iE 'error|warning|deprecat' "$T/o" | sed -E -e "s#$T#<T>#g" -e 's/^[0-9-]+ [0-9:.]+ //' | head -n 5 | cut -c1-260 | tr '\n' '~')" | tee -a "$OUT/export-table.txt"
}
E="$kit/steps/export.sh"
exp "as written" "$E"
sed 's/app-store-connect/no-such-method/' "$E" >"$T/x1.sh"; exp "invented method" "$T/x1.sh"
sed 's#<string>app-store-connect<#<string>app-store<#' "$E" >"$T/x2.sh"; exp "the old name app-store" "$T/x2.sh"
sed 's#<key>uploadSymbols</key>#<key>noSuchKey</key>#' "$E" >"$T/x3.sh"; exp "invented key" "$T/x3.sh"
sed 's#<string>manual</string>#<string>nonsense</string>#' "$E" >"$T/x4.sh"; exp "invented signingStyle" "$T/x4.sh"
sed 's#<string>export</string>#<string>nonsense</string>#' "$E" >"$T/x5.sh"; exp "invented destination" "$T/x5.sh"
sed 's/-exportOptionsPlist/-exportOptionsPlisx/' "$E" >"$T/x6.sh"; exp "invented option of xcodebuild" "$T/x6.sh"

echo "== 7. The reading of a signed app, and the clean-up"
{
  echo "--- codesign as in the signed step, on the tiny app (ad hoc, so no Authority line)"
  codesign --verify --strict "$app"; echo "codesign --verify --strict: exit $?"
  codesign -dvv "$app" 2>&1 | sed "s#$T#<T>#g"
  echo "--- the clean-up step, word for word, with a keychain, a profile and key files there"
  s="$kit/steps/testflight-signing.sh"
  KEYCHAIN="$T/test.keychain-db" RUNNER_TEMP="$T" bash "$s" keychain | sed -e 's/PASSWORD=.*/PASSWORD=<hidden>/' -e "s#$T#<T>#"
  u=00000000-38EA-4000-8000-000000000005
  d1="$HOME/Library/MobileDevice/Provisioning Profiles"; d2="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
  mkdir -p "$d1" "$d2" "$HOME/.appstoreconnect/private_keys"
  echo x >"$d1/$u.mobileprovision"; echo x >"$d2/$u.mobileprovision"; echo x >"$HOME/.appstoreconnect/private_keys/AuthKey_X.p8"
  touch "$T/distribution.p12" "$T/appstore.mobileprovision" "$T/appstore-profile.plist"
  ( export SIGNING="$s" KEYCHAIN="$T/test.keychain-db" RUNNER_TEMP="$T" PROFILE_UUID=$u; bash -e "$kit/steps/cleanup.sh" ); echo "clean-up: exit $?"
  left=0
  for f in "$T/test.keychain-db" "$HOME/.appstoreconnect/private_keys" "$T/distribution.p12" "$T/appstore.mobileprovision" "$T/appstore-profile.plist" "$d1/$u.mobileprovision" "$d2/$u.mobileprovision"; do
    [ ! -e "$f" ] || { left=1; echo "STILL THERE: $f"; }; done
  echo "anything left: $left"; security list-keychains -d user
} >"$OUT/reading-and-cleanup.txt" 2>&1
cat "$OUT/reading-and-cleanup.txt"
a="$RUNNER_WORKSPACE/../_actions/actions/upload-artifact"; [ -d "$a" ] && find "$a" -maxdepth 2 -name action.yml -exec cat {} \; >"$OUT/help/upload-artifact-action.yml"
echo done >"$OUT/finished.txt"
