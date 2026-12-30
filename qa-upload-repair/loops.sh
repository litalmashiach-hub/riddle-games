#!/usr/bin/env bash
# loops.sh <work folder> <results folder>: the three checks, old and repaired, many times over with this Mac's own tools.
set -euo pipefail
kit="$(cd "$(dirname "$0")" && pwd)"; W="$1"; OUT="$2"; mkdir -p "$W" "$OUT"
. "$kit/lib.sh"
unset GITHUB_STEP_SUMMARY GITHUB_ENV GITHUB_OUTPUT
trap idle EXIT
MANY="${MANY:-300}"; SOME="${SOME:-100}"

{
  sw_vers; uname -m; sysctl -n hw.ncpu machdep.cpu.brand_string; echo "ImageOS=${ImageOS:-} ImageVersion=${ImageVersion:-}"
  echo "bash: $(command -v bash) $BASH_VERSION; all: $(type -ap bash | tr '\n' ' ')"
  for t in grep sed base64 codesign security openssl python3 perl tr od head awk; do echo "$t: $(command -v $t)"; done
  grep --version; openssl version; /usr/bin/openssl version
  yes | head -n 1 >/dev/null; echo "a tool nobody reads any more ends with: ${PIPESTATUS[0]} (141 = SIGPIPE works as usual)"
  security list-keychains -d user
} >"$OUT/mac.txt" 2>&1 || true
cat "$OUT/mac.txt"

"$kit/prepare.sh" "$W" | tee "$OUT/files.txt"
"$kit/identities.sh" "$W" "$W/new/apps/mobile/scripts" 2>&1 | tee "$OUT/identities.txt"
standin

echo "== Apple's own intermediates on this Mac (public certificates), for the real certificate's chain"
security find-certificate -a -c "Apple Worldwide Developer Relations" -p >"$W/wwdr.pem" || true
awk -v d="$W" '/BEGIN CERT/{n++} {print > (d "/wwdr-" n ".pem")}' "$W/wwdr.pem"
for f in "$W"/wwdr-*.pem; do [ -f "$f" ] && openssl x509 -in "$f" -noout -subject -enddate | tr '\n' ' ' && echo; done | sort | uniq | tee "$OUT/apple-intermediates.txt" || true

# ── Certificates in keychains, one identity each ─────────────────────────────────────────────────────────────
for id in good development developerid wordlater untrusted expired second; do
  new_keychain "$W/$id.keychain-db"; put_in "$W/$id.keychain-db" "$KP" "$id"
done
unset KP
{
  for id in good second untrusted expired development; do
    echo "== $id, without -v"; security find-identity -p codesigning "$W/$id.keychain-db" || echo "exit $?"
    echo "== $id, with -v"; security find-identity -v -p codesigning "$W/$id.keychain-db" || echo "exit $?"
  done
  echo "== a keychain that is not there, with -v"; rc=0; security find-identity -v -p codesigning "$W/none.keychain-db" || rc=$?; echo "exit $rc"
} >"$OUT/find-identity.txt" 2>&1
cat "$OUT/find-identity.txt"

# ── Apps ─────────────────────────────────────────────────────────────────────────────────────────────────────
make_app() { # <name>: a tiny iPhone app
  local a="$W/apps/$1/Products/Applications/App.app"; mkdir -p "$a"
  echo 'int main(void){return 0;}' >"$W/m.c"
  [ -f "$W/m" ] || xcrun -sdk iphoneos clang -arch arm64 -miphoneos-version-min=16.4 -o "$W/m" "$W/m.c"
  cp "$W/m" "$a/App"
  plutil -create xml1 "$a/Info.plist"
  for kv in CFBundleIdentifier=dev.throwaway.uploadtest CFBundleExecutable=App CFBundleName=App CFBundlePackageType=APPL CFBundleVersion=1 CFBundleShortVersionString=1.0; do
    plutil -insert "${kv%%=*}" -string "${kv#*=}" "$a/Info.plist"; done
  cp "$W/ids/profiles/store.mobileprovision" "$a/embedded.mobileprovision"
}
for id in good development developerid wordlater; do
  make_app "$id"
  codesign -f -s "$(sha_of $id)" --keychain "$W/$id.keychain-db" --timestamp=none "$W/apps/$id/Products/Applications/App.app"
done
make_app adhoc; codesign -f -s - --timestamp=none "$W/apps/adhoc/Products/Applications/App.app"
make_app unsigned; codesign --remove-signature "$W/apps/unsigned/Products/Applications/App.app" 2>/dev/null || true
app() { echo "$W/apps/$1/Products/Applications/App.app"; }
APPLE_APP=/System/Applications/Calculator.app; OTHER_APP=""
for a in "/Applications/Google Chrome.app" /Applications/Firefox.app "/Applications/Microsoft Edge.app"; do [ -d "$a" ] && OTHER_APP="$a" && break; done
{
  for id in good development developerid wordlater adhoc unsigned; do echo "== $id"; codesign -dvv "$(app $id)" 2>&1 || echo "exit $?"; done
  echo "== signed by Apple: $APPLE_APP"; codesign -dvv "$APPLE_APP" 2>&1
  [ -z "$OTHER_APP" ] || { echo "== signed by another company: $OTHER_APP"; codesign -dvv "$OTHER_APP" 2>&1; }
} >"$OUT/codesign.txt"
sed "s#$W#W#g" "$OUT/codesign.txt"
APPLE_SIGNER="$(codesign -dvv "$APPLE_APP" 2>&1 | sed -n 's/^Authority=//p' | sed -n 1p)"

echo "== How each tool hands over its output (the reader waits before the tool starts)" | tee "$OUT/chunks.txt"
for i in 1 2 3 4 5; do
  { python3 -I "$kit/chunks.py" "codesign, throwaway app" codesign -dvv "$(app good)"
    python3 -I "$kit/chunks.py" "codesign, Apple's app" codesign -dvv "$APPLE_APP"
    python3 -I "$kit/chunks.py" "security find-identity -v" security find-identity -v -p codesigning "$W/good.keychain-db"
    for p in development-1-phone development-100-phones development-500-phones; do python3 -I "$kit/chunks.py" "base64, $p" base64 --decode -i "$W/ids/profiles/$p.b64"; done; } | tee -a "$OUT/chunks.txt"
done
# Reading only: does this Xcode's upload tool still know the names of the options that the workflow gives it?
{
  tool="$(xcrun -f altool)"; echo "$tool"
  for word in upload-app type file apiKey apiIssuer api-key api-issuer output-format; do
    echo "$word: $(find -L "$DEVELOPER_DIR/../SharedFrameworks/ContentDelivery.framework/Versions/A" -type f -perm +111 -print0 2>/dev/null | xargs -0 -n 1 strings -a 2>/dev/null | grep -cxE -- "-{0,2}$word" || true)"
  done
  find -L "$DEVELOPER_DIR/../SharedFrameworks/ContentDelivery.framework/Versions/A" -type f -perm +111 -print0 2>/dev/null | xargs -0 -n 1 strings -a 2>/dev/null | grep -iE 'api-?key|api-?issuer|--type|deprecat' | sort -u | cut -c1-240 | head -n 80
} >"$OUT/altool-words.txt" 2>&1 || true

# ── 2. The certificate ───────────────────────────────────────────────────────────────────────────────────────
cert_line() { # <version> <keychain> <sha1>: the lines alone
  local rc=0; keychain="$2" sha1="$3" bash "$W/cut/cert-$1.sh" >/dev/null 2>"$W/e.txt" || rc=$?
  if [ "$rc" = 0 ]; then echo "accepted"; elif grep -q "is not valid now" "$W/e.txt"; then echo "refused as not valid"; else echo "exit $rc"; fi
}
import_all() { # <version> <identity> [password]: keychain, import-certificate and cleanup, the whole script, as in the workflow
  local s="$W/$1/apps/mobile/scripts/testflight-signing.sh" rc=0 out word="accepted"
  export RUNNER_TEMP="$W/rt"; mkdir -p "$RUNNER_TEMP"
  out="$("$s" keychain)" || { echo "keychain step failed"; return; }
  KEYCHAIN_PASSWORD="$(sed -n 's/^KEYCHAIN_PASSWORD=//p' <<<"$out")" CERT_P12_B64="$(cat "$W/ids/$2/p12.b64")" \
    CERT_PASSWORD="${3:-$(cat "$W/ids/$2/password")}" "$s" import-certificate >"$W/sign.env" 2>"$W/e.txt" || rc=$?
  if [ "$rc" != 0 ]; then
    if grep -q "is not valid now" "$W/e.txt"; then word="refused as not valid"; elif grep -q "not Apple Distribution" "$W/e.txt"; then word="refused as not Apple Distribution"
    elif grep -q "would not import" "$W/e.txt"; then word="refused: password"; else word="exit $rc"; fi
  elif grep -qvE '^[A-Za-z_][A-Za-z0-9_]*=' "$W/sign.env"; then word="accepted, but its output has a line that GITHUB_ENV can't take: $(grep -vE '^[A-Za-z_][A-Za-z0-9_]*=' "$W/sign.env" | head -n 1 | sed -E 's/[0-9A-F]{40}/<SHA-1>/')"; fi
  "$s" cleanup >/dev/null 2>&1 || word="$word, cleanup failed"
  echo "$word"
}
for id in good untrusted expired development; do for v in old new new2; do
  tally "2 certificate, whole script, $id, $v" $([ $id = good ] && echo "$SOME" || echo 25) import_all $v $id; done; done
for v in old new new2; do tally "2 certificate, whole script, wrong password, $v" 10 import_all $v good wrong; done
cert_lines() {
  local v
  for v in old new; do
    tally "2 certificate, lines alone, $1, good, $v" "$MANY" cert_line $v "$W/good.keychain-db" "$(sha_of good)"
    tally "2 certificate, lines alone, $1, another one is valid, $v" "$SOME" cert_line $v "$W/second.keychain-db" "$(sha_of good)"
    tally "2 certificate, lines alone, $1, untrusted, $v" "$SOME" cert_line $v "$W/untrusted.keychain-db" "$(sha_of untrusted)"
    tally "2 certificate, lines alone, $1, expired, $v" "$SOME" cert_line $v "$W/expired.keychain-db" "$(sha_of expired)"
    tally "2 certificate, lines alone, $1, no such keychain, $v" "$SOME" cert_line $v "$W/none.keychain-db" "$(sha_of good)"
  done
}

# ── 1. The signer ────────────────────────────────────────────────────────────────────────────────────────────
signers() {
  local v
  for v in old new; do
    tally "1 signer, whole step, $1, right one, $v" "$MANY" whole_step $v "$W/apps/good" "Apple Distribution"
    for id in development developerid wordlater adhoc unsigned; do
      tally "1 signer, whole step, $1, $id, $v" "$SOME" whole_step $v "$W/apps/$id" "Apple Distribution"; done
    tally "1 signer, lines alone, $1, throwaway app, right one, $v" "$MANY" signer $v "$(app good)" "Apple Distribution"
    tally "1 signer, lines alone, $1, Apple's app asked for Apple's signer, $v" "$MANY" signer $v "$APPLE_APP" "$APPLE_SIGNER"
    tally "1 signer, lines alone, $1, Apple's app asked for Apple Distribution, $v" "$SOME" signer $v "$APPLE_APP" "Apple Distribution"
    if [ -n "$OTHER_APP" ]; then
      tally "1 signer, lines alone, $1, another company's app, its own signer, $v" "$MANY" signer $v "$OTHER_APP" "Developer ID Application"
      tally "1 signer, lines alone, $1, another company's app asked for Apple Distribution, $v" "$SOME" signer $v "$OTHER_APP" "Apple Distribution"
    fi
    tally "1 signer, lines alone, $1, no app there, $v" "$SOME" signer $v "$W/none.app" "Apple Distribution"
  done
}

# ── 3. The profile, with the whole first check and every other value invented and well formed ────────────────
preflight() { # <version> <profile> [wrapped]
  local rc=0 b; b="$(cat "$W/ids/profiles/$2.b64")"; [ -z "${3:-}" ] || b="$(fold -w 76 <<<"$b")"
  APP_BUNDLE_ID_VAR=dev.throwaway.uploadtest APPLE_TEAM_ID=THROWAWAY1 ASC_KEY_ID=THROWAWAY1 ASC_ISSUER_ID=00000000-0000-0000-0000-000000000000 \
    ASC_KEY_P8="$(printf -- '-----BEGIN %s KEY-----\ninvented, no key\n-----END %s KEY-----' PRIVATE PRIVATE)" \
    CERT_P12_B64="$(cat "$W/ids/good/p12.b64")" CERT_PASSWORD=x PROFILE_B64="$b" "$W/$1/apps/mobile/scripts/testflight-preflight.sh" >"$W/o.txt" 2>"$W/e.txt" || rc=$?
  if [ "$rc" = 0 ] && grep -q '^BUNDLE_ID=dev.throwaway.uploadtest$' "$W/o.txt"; then echo "let through"
  elif grep -q "is a development or ad hoc profile" "$W/e.txt" && [ "$(grep -c '^  - ' "$W/e.txt")" = 1 ]; then echo "refused as development or ad hoc"; else echo "other (exit $rc)"; fi
}
profiles() {
  local v p n
  for v in old new; do for p in store development-1-phone development-100-phones development-500-phones adhoc-3-phones enterprise; do
    n="$SOME"; case "$p" in store | development-1*) n="$MANY" ;; esac
    tally "3 profile, whole first check, $1, $p, $v" "$n" preflight $v $p; done
    tally "3 profile, whole first check, $1, development-100-phones with line breaks, $v" "$SOME" preflight $v development-100-phones wrapped
  done
}

# ── 4. The other parts of the scripts, once each, with their words kept ──────────────────────────────────────
for v in old new new2; do
  s="$W/$v/apps/mobile/scripts"; r="$OUT/scripts-$v.txt"; export RUNNER_TEMP="$W/rt"; mkdir -p "$RUNNER_TEMP"
  {
    echo "== preflight, nothing set"; rc=0; "$s/testflight-preflight.sh" 2>&1 || rc=$?; echo "exit $rc"
    echo "== signing, no word"; rc=0; "$s/testflight-signing.sh" 2>&1 || rc=$?; echo "exit $rc"
    out="$("$s/testflight-signing.sh" keychain)"; export KEYCHAIN_PASSWORD="$(sed -n 's/^KEYCHAIN_PASSWORD=//p' <<<"$out")"
    echo "== import, rehearsal, untrusted certificate"; rc=0
    REHEARSAL=1 CERT_P12_B64="$(cat "$W/ids/untrusted/p12.b64")" CERT_PASSWORD="$(cat "$W/ids/untrusted/password")" "$s/testflight-signing.sh" import-certificate 2>&1 || rc=$?; echo "exit $rc"
    "$s/testflight-signing.sh" cleanup; out="$("$s/testflight-signing.sh" keychain)"; export KEYCHAIN_PASSWORD="$(sed -n 's/^KEYCHAIN_PASSWORD=//p' <<<"$out")"
    echo "== import, good certificate: what it prints on stdout, line by line, then stderr"; rc=0
    CERT_P12_B64="$(cat "$W/ids/good/p12.b64")" CERT_PASSWORD="$(cat "$W/ids/good/password")" "$s/testflight-signing.sh" import-certificate 2>"$W/e.txt" || rc=$?; echo "exit $rc"; cat "$W/e.txt"
    "$s/testflight-signing.sh" cleanup; out="$("$s/testflight-signing.sh" keychain)"; export KEYCHAIN_PASSWORD="$(sed -n 's/^KEYCHAIN_PASSWORD=//p' <<<"$out")"
    put_in "$RUNNER_TEMP/testflight.keychain-db" "$KEYCHAIN_PASSWORD" second
    echo "== import, good certificate beside a second one: stdout, then stderr"; rc=0
    CERT_P12_B64="$(cat "$W/ids/good/p12.b64")" CERT_PASSWORD="$(cat "$W/ids/good/password")" "$s/testflight-signing.sh" import-certificate 2>"$W/e.txt" || rc=$?; echo "exit $rc"; cat "$W/e.txt"
    for p in store development-1-phone enterprise store-other-team store-other-app; do
      echo "== install-profile, $p"; rc=0
      PROFILE_B64="$(cat "$W/ids/profiles/$p.b64")" TEAM_ID=THROWAWAY1 BUNDLE_ID=dev.throwaway.uploadtest SIGN_SHA1="$(sha_of good)" "$s/testflight-signing.sh" install-profile 2>&1 || rc=$?; echo "exit $rc"
    done
    echo "== install-profile, made for another certificate"; rc=0
    PROFILE_B64="$(cat "$W/ids/profiles/store.b64")" TEAM_ID=THROWAWAY1 BUNDLE_ID=dev.throwaway.uploadtest SIGN_SHA1="$(sha_of second)" "$s/testflight-signing.sh" install-profile 2>&1 || rc=$?; echo "exit $rc"
    echo "== set-project"; cp "$kit/../apps/mobile/ios/App/App.xcodeproj/project.pbxproj" "$W/p.pbxproj"; rc=0
    PBXPROJ="$W/p.pbxproj" TEAM_ID=THROWAWAY1 SIGN_IDENTITY="Apple Distribution" PROFILE_UUID=00000000-38EA-4000-8000-000000000005 "$s/testflight-signing.sh" set-project 2>&1 || rc=$?; echo "exit $rc"
    diff "$kit/../apps/mobile/ios/App/App.xcodeproj/project.pbxproj" "$W/p.pbxproj" || true
    echo "== cleanup"; rc=0; PROFILE_UUID=00000000-38EA-4000-8000-000000000005 "$s/testflight-signing.sh" cleanup 2>&1 || rc=$?; echo "exit $rc"
    ls "$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles" "$RUNNER_TEMP" 2>&1 || true
  } >"$r"
  unset KEYCHAIN_PASSWORD
done
sed 's/^::/(::)/' "$OUT/scripts-new.txt"; diff "$OUT/scripts-old.txt" "$OUT/scripts-new.txt" && echo "old and new say the same"
diff "$OUT/scripts-new.txt" "$OUT/scripts-new2.txt" | sed 's/^\([<>]\) ::/\1 (::)/' || true

cert_lines idle; signers idle; profiles idle
busy; sleep 3; uptime | tee "$OUT/busy.txt"
cert_lines busy; signers busy; profiles busy
uptime | tee -a "$OUT/busy.txt"; idle
echo done >"$OUT/finished.txt"
