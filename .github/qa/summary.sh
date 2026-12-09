#!/bin/bash
# Prints the run's text results and small screenshot previews into the log.
for f in out/*.txt; do
  case "$f" in *-settings.txt|*-exported.txt|*-imported.txt|*-bundle.txt|*-files.txt) continue;; esac
  echo "===== $f"; cat "$f"
done
for f in out/*.png; do
  [ -f "$f" ] || continue
  sips -s format jpeg -s formatOptions 45 -Z 800 "$f" --out "$RUNNER_TEMP/p.jpg" >/dev/null
  echo "-----BEGIN PREVIEW $(basename "$f" .png)-----"; base64 -i "$RUNNER_TEMP/p.jpg" | fold -w 120; echo "-----END PREVIEW-----"
done
