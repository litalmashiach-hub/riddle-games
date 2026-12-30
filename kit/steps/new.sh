# altool looks for AuthKey_<Key ID>.p8 in this folder; it is removed in the next step, whatever happens.
KEY_DIR="$HOME/.appstoreconnect/private_keys"
mkdir -p "$KEY_DIR"
(umask 077; printf '%s\n' "$ASC_KEY_P8" > "$KEY_DIR/AuthKey_$ASC_KEY_ID.p8")
# altool's exit code is not enough: since Xcode 26 it can end with 0 after a failed upload, and an ERROR line or a
# crash can come with a good one. So its own last word decides: "UPLOAD SUCCEEDED with no errors".
set -o pipefail
LOG="$RUNNER_TEMP/altool.txt"
CODE=0
{
xcrun altool --upload-app --type ios --file "$IPA" --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID" --output-format normal
} 2>&1 | tee "$LOG" || CODE=$?
if ! grep -q "UPLOAD SUCCEEDED" "$LOG" || grep -q "UPLOAD FAILED" "$LOG"; then
  echo "::error title=Upload not confirmed::Apple's upload tool did not say that the upload succeeded (exit code $CODE). See its lines above."
  {
    echo "### Upload not confirmed"
    echo "Apple's upload tool did not say that build $BUILD_NUMBER of version $APP_VERSION was uploaded. Most likely it was not."
    echo "Before running this again, look in App Store Connect under the app, TestFlight, whether build $BUILD_NUMBER is there. The log of the step \"Upload to TestFlight\" says why."
  } >> "$GITHUB_STEP_SUMMARY"
  exit 1
fi
[ "$CODE" = 0 ] || echo "::warning::altool said that the upload succeeded, then ended with exit code $CODE. Don't upload this build again."
{
  echo "### Uploaded to App Store Connect"
  echo "Version $APP_VERSION, build $BUILD_NUMBER, bundle identifier $BUNDLE_ID."
  echo "Apple processes it for a few minutes to an hour; it then shows in App Store Connect under the app, TestFlight."
} >> "$GITHUB_STEP_SUMMARY"
