# Shared by loops.sh and real-app.sh. Counting: tally <what> <times> <command that echoes one outcome>.
row() { printf '%-86s %s\n' "$1" "$2" | tee -a "$OUT/table.txt"; }
tally() {
  local what="$1" n="$2" i=0 t0=$SECONDS; shift 2
  : >"$W/tally.txt"
  while [ "$i" -lt "$n" ] && [ $((SECONDS - t0)) -lt "${CAP:-150}" ]; do "$@" >>"$W/tally.txt" </dev/null; i=$((i + 1)); done
  row "$what" "$(sort "$W/tally.txt" | uniq -c | sort -rn | awk '{n=$1; $1=""; printf "%s%s x%s", s, n, $0; s=", "}') [$((SECONDS - t0)) s]"
}
burners=()
busy() { local i; for i in $(seq $(( $(sysctl -n hw.ncpu) * 2 ))); do yes >/dev/null & burners+=($!); done; }
idle() { local p; for p in "${burners[@]:-}"; do [ -z "$p" ] || kill "$p" 2>/dev/null || true; done; wait 2>/dev/null || true; burners=(); }
# The signer's lines alone, as `bash -e <file>`, the way GitHub starts a step.
signer() { # <version> <app> <signer asked for>
  local rc=0; APP="$2" SIGN_IDENTITY="$3" bash -e "$W/cut/signer-$1.sh" >/dev/null 2>&1 || rc=$?
  if [ "$rc" = 0 ]; then echo "passed"; else echo "refused (exit $rc)"; fi
}
# The whole signed step, with only xcodebuild replaced: Apple's certificate alone could make it sign.
whole_step() { # <version> <archive> <signer asked for>
  local rc=0; PATH="$W/standin:$PATH" PROJECT=p ARCHIVE="$2" SIGN_IDENTITY="$3" bash -e "$W/cut/step-$1.sh" >/dev/null 2>&1 || rc=$?
  if [ "$rc" = 0 ]; then echo "passed"; else echo "refused (exit $rc)"; fi
}
standin() {
  mkdir -p "$W/standin"
  printf '%s\n' '#!/bin/bash' 'for i in $(seq 200); do echo "stand-in for xcodebuild, line $i"; done' >"$W/standin/xcodebuild"
  chmod +x "$W/standin/xcodebuild"
}
new_keychain() { # <path>: a keychain with a random password, first in the search list; sets KP
  KP="$(openssl rand -hex 24)"
  security create-keychain -p "$KP" "$1"; security set-keychain-settings -lut 21600 "$1"; security unlock-keychain -p "$KP" "$1"
  # shellcheck disable=SC2046
  security list-keychains -d user -s "$1" $(security list-keychains -d user | tr -d '"')
}
put_in() { # <keychain> <its password> <identity's folder>
  openssl base64 -d -A -in "$W/ids/$3/p12.b64" -out "$W/put.p12"
  security import "$W/put.p12" -k "$1" -P "$(cat "$W/ids/$3/password")" -f pkcs12 -T /usr/bin/codesign -T /usr/bin/security >/dev/null
  rm -f "$W/put.p12"
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$2" "$1" >/dev/null
}
sha_of() { openssl x509 -in "$W/ids/$1/leaf.pem" -outform DER | shasum -a 1 | cut -c1-40 | tr a-f A-F; }
