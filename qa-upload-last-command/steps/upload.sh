# altool looks for AuthKey_<Key ID>.p8 in this folder; it is removed in the next step, whatever happens.
KEY_DIR="$HOME/.appstoreconnect/private_keys"
mkdir -p "$KEY_DIR"
(umask 077; printf '%s\n' "$ASC_KEY_P8" > "$KEY_DIR/AuthKey_$ASC_KEY_ID.p8")
xcrun altool --upload-app --type ios --file "$IPA" --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID" --output-format normal
{
  echo "### Uploaded to App Store Connect"
  echo "Version $APP_VERSION, build $BUILD_NUMBER, bundle identifier $BUNDLE_ID."
  echo "Apple processes it for a few minutes to an hour; it then shows in App Store Connect under the app, TestFlight."
} >> "$GITHUB_STEP_SUMMARY"
