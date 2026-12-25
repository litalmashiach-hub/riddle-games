#!/usr/bin/env bash
# On a hosted Mac: imports the MADE-UP certificates that the page packed, with #377's own scripts and checks, unchanged,
# and signs a small file with each. The Mac is thrown away afterwards.
#   import.sh <folder with <name>.txt and <name>-issuer.pem>
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; scripts="$here/../../scripts"; signing="$scripts/testflight-signing.sh"
notes=""; failed=0
note() { echo "$1"; notes="$notes$1%0A"; }
val() { sed -n "s/^$1=//p" <<<"$2"; }

note "macOS $(sw_vers -productVersion), $(xcodebuild -version | head -n 1)"
# A real certificate chains to Apple, which every Mac trusts. This throwaway Mac is told to trust the made-up issuer.
sudo security authorizationdb write com.apple.trust-settings.admin allow >/dev/null 2>&1

try() {
  set -euo pipefail
  local folder="$1" name="$2" copy="$1/$2.txt" made got
  value() { awk -v n="$1" '$0==n{getline; print; exit}' "$copy"; }
  export CERT_P12_B64="$(value APPLE_DISTRIBUTION_CERTIFICATE)" CERT_PASSWORD="$(value APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD)"
  export PROFILE_B64="$(value APPSTORE_PROVISIONING_PROFILE)" TEAM_ID="$(value APPLE_TEAM_ID)" BUNDLE_ID="$(value APP_BUNDLE_ID)"
  export KEYCHAIN="$RUNNER_TEMP/$name.keychain-db"
  APP_BUNDLE_ID_VAR="$BUNDLE_ID" APPLE_TEAM_ID="$TEAM_ID" ASC_KEY_ID=MADEUP1234 ASC_ISSUER_ID=00000000-0000-0000-0000-000000000000 \
    ASC_KEY_P8=$'-----BEGIN PRIVATE KEY-----\nMADE UP\n-----END PRIVATE KEY-----' "$scripts/testflight-preflight.sh" >/dev/null
  echo "- testflight-preflight.sh accepts the values"

  made="$("$signing" keychain)"; export KEYCHAIN_PASSWORD="$(val KEYCHAIN_PASSWORD "$made")"
  if CERT_PASSWORD=wrong "$signing" import-certificate >/dev/null 2>&1; then echo "- a WRONG password was accepted"; exit 1; fi
  echo "- with a wrong password, the import is refused"
  if "$signing" import-certificate >/dev/null 2>&1; then echo "- an UNTRUSTED issuer was accepted"; exit 1; fi
  echo "- before this Mac trusts the made-up issuer, the check for a valid certificate refuses it"
  "$signing" cleanup

  sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$folder/$name-issuer.pem"
  made="$("$signing" keychain)"; export KEYCHAIN_PASSWORD="$(val KEYCHAIN_PASSWORD "$made")"
  got="$("$signing" import-certificate)"; export SIGN_SHA1="$(val SIGN_SHA1 "$got")"
  echo "- import-certificate: imported, SIGN_IDENTITY=$(val SIGN_IDENTITY "$got"), valid for signing"
  got="$("$signing" install-profile)"; export PROFILE_UUID="$(val PROFILE_UUID "$got")"
  echo "- install-profile: installed $(val PROFILE_NAME "$got"), $PROFILE_UUID"

  printf 'int main(void){return 0;}\n' > "$RUNNER_TEMP/small.c"
  clang "$RUNNER_TEMP/small.c" -o "$RUNNER_TEMP/$name-small"
  codesign --force --timestamp=none --sign "$SIGN_SHA1" --keychain "$KEYCHAIN" "$RUNNER_TEMP/$name-small"
  codesign --verify --strict "$RUNNER_TEMP/$name-small"
  echo "- signed a small program, codesign --verify --strict accepts it, $(codesign -dvv "$RUNNER_TEMP/$name-small" 2>&1 | grep -E '^Authority=' | head -n 1)"
  "$signing" cleanup
}

for copy in "$1"/*.txt; do
  name="$(basename "$copy" .txt)"
  (try "$1" "$name") > "$RUNNER_TEMP/$name.log" 2> "$RUNNER_TEMP/$name.err" </dev/null
  status=$?
  if [ "$status" = 0 ]; then note "OK $name"; else note "FAIL $name"; failed=1; fi
  while IFS= read -r line; do note "$line"; done < "$RUNNER_TEMP/$name.log"
  [ "$status" = 0 ] || note "$(tail -n 4 "$RUNNER_TEMP/$name.err" | tr '\n' ' ')"
  cat "$RUNNER_TEMP/$name.err"
done
note "Apple's intermediate certificates on this Mac: $(security find-certificate -a -c 'Apple Worldwide Developer Relations' | grep '"alis"\|"subj"' | grep -o 'G[0-9]' | sort | uniq -c | tr '\n' ' ')"
echo "::notice title=Import on a Mac::$notes"
exit "$failed"
