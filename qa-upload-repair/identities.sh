#!/usr/bin/env bash
# identities.sh <work folder> <repository's scripts folder>: throwaway authorities, certificates and profiles, all
# invented and made on this Mac. Nothing here comes from Apple or goes to Apple, and no key or password is printed.
set -euo pipefail
kit="$(cd "$(dirname "$0")" && pwd)"; w="$1"; scripts="$2"; ids="$w/ids"
umask 077
mkdir -p "$ids"; cd "$ids"
openssl version
authority() { # <folder> <name>
  mkdir -p "$1/new"; : >"$1/index.txt"; echo 1000 >"$1/serial"
  cat >"$1/ca.cnf" <<CNF
[ca]
default_ca = d
[d]
dir = $ids/$1
database = \$dir/index.txt
serial = \$dir/serial
new_certs_dir = \$dir/new
certificate = \$dir/ca.pem
private_key = \$dir/ca.key
default_md = sha256
policy = any
unique_subject = no
copy_extensions = none
[any]
commonName = supplied
organizationName = optional
organizationalUnitName = optional
countryName = optional
[leaf]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
[req]
distinguished_name = dn
x509_extensions = top
prompt = no
[dn]
CN = $2
O = Throwaway test, not Apple
[top]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
CNF
  openssl genrsa -out "$1/ca.key" 2048 2>/dev/null
  openssl req -x509 -new -key "$1/ca.key" -sha256 -days 30 -config "$1/ca.cnf" -out "$1/ca.pem"
}
issue() { # <authority> <csr> <name of the certificate> <output .pem> <start> <end>
  openssl ca -batch -notext -config "$1/ca.cnf" -extensions leaf -in "$2" -subj "/CN=$3/O=Throwaway test, not Apple/C=US" \
    -startdate "$5" -enddate "$6" -out "$4" 2>"$4.log" || { cat "$4.log"; return 1; }
}
authority trusted "Throwaway Root for the upload test"
authority stranger "Untrusted Throwaway Root for the upload test"
now="$(date -u -v-1d +%Y%m%d%H%M%SZ)"; later="$(date -u -v+20d +%Y%m%d%H%M%SZ)"

# The right signer: made as the owner makes theirs, with make-signing-files.sh, from request to finish.
SIGNING_DIR="$ids/owner" "$scripts/make-signing-files.sh" request >/dev/null
issue trusted owner/distribution.csr "Apple Distribution: Throwaway Test (THROWAWAY1)" owner/leaf.pem "$now" "$later"
openssl x509 -in owner/leaf.pem -outform DER -out owner/leaf.cer
/usr/bin/env python3 -I "$kit/profiles.py" "$ids"
for p in "$ids"/profiles/*.plist; do
  openssl smime -sign -nodetach -binary -outform DER -in "$p" -signer owner/leaf.pem -inkey owner/distribution.key \
    -certfile trusted/ca.pem -out "${p%.plist}.mobileprovision"
  openssl base64 -A -in "${p%.plist}.mobileprovision" -out "${p%.plist}.b64"
done
SIGNING_DIR="$ids/owner" "$scripts/make-signing-files.sh" finish owner/leaf.cer profiles/store.mobileprovision >owner/finish.txt
grep -c "secret" owner/finish.txt

# Other signers and other certificates, each as a .p12 with a password of its own.
other() { # <short name> <authority> <certificate's name> <start> <end>
  mkdir -p "$1"
  openssl genrsa -out "$1/key" 2048 2>/dev/null
  openssl req -new -key "$1/key" -subj "/CN=request" -out "$1/csr"
  issue "$2" "$1/csr" "$3" "$1/leaf.pem" "$4" "$5"
  openssl rand -hex 24 | tr -d '\n' >"$1/password"
  PASS="$(cat "$1/password")" openssl pkcs12 -export -inkey "$1/key" -in "$1/leaf.pem" -name "$1" \
    -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -passout env:PASS -out "$1/p12"
  openssl base64 -A -in "$1/p12" -out "$1/p12.b64"
}
other development trusted "Apple Development: Throwaway Test (THROWAWAY1)" "$now" "$later"
other developerid trusted "Developer ID Application: Throwaway Test (THROWAWAY1)" "$now" "$later"
other wordlater trusted "Not Apple Distribution: Throwaway Test (THROWAWAY1)" "$now" "$later"
other untrusted stranger "Apple Distribution: Untrusted Throwaway (THROWAWAY1)" "$now" "$later"
other expired trusted "Apple Distribution: Expired Throwaway (THROWAWAY1)" 20250101000000Z 20250201000000Z
other second trusted "Apple Distribution: Second Throwaway (THROWAWAY1)" "$now" "$later"
mkdir -p good; cp owner/leaf.pem good/leaf.pem
cp owner/APPLE_DISTRIBUTION_CERTIFICATE.txt good/p12.b64; cp owner/APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD.txt good/password

# This throwaway Mac has to trust the first authority, as every Mac trusts Apple's; the second stays unknown to it.
trusts() { sudo -n security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain trusted/ca.pem; }
if trusts; then echo "trusted at the first ask"; else
  echo "asking once more, with this runner's own trust setting opened"
  sudo -n security authorizationdb write com.apple.trust-settings.admin allow
  trusts && echo "trusted at the second ask" || echo "NOT TRUSTED: the good certificate can't be tested as valid"
fi
