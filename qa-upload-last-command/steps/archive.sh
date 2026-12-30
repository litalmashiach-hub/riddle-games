set -o pipefail
xcodebuild -project "$PROJECT" -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" \
  archive | tail -n 60
APP="$ARCHIVE/Products/Applications/App.app"
codesign --verify --strict "$APP"
codesign -dvv "$APP" 2>&1 | grep -E '^(Identifier|TeamIdentifier)='
# Read whole, then searched: "codesign ... | grep -q" can fail on the right signer under pipefail (exit 141).
SIGNER="$(codesign -dvv "$APP" 2>&1)"
grep -q "^Authority=$SIGN_IDENTITY" <<<"$SIGNER"
test -f "$APP/embedded.mobileprovision"
