#!/bin/bash
# TEST ONLY. The runner's own Firefox and geckodriver, on a screen of its own (Xvfb). Needs PART, sites.tgz.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT"
OUT="$ROOT/out/$PART"; mkdir -p "$OUT" sites
tar -xzf sites.tgz -C sites
echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "$OUT/ATTEMPT.txt"
GECKO="${GECKOWEBDRIVER:-}/geckodriver"; [ -x "$GECKO" ] || GECKO="$(command -v geckodriver || true)"
FOX="$(command -v firefox || true)"
{ echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, branch commit ${GITHUB_SHA:-?}, image ${ImageOS:-?} ${ImageVersion:-?}"
  echo "firefox: $FOX -> $(readlink -f "$FOX") $("$FOX" --version 2>&1 | tail -1)"; echo "geckodriver: $GECKO $("$GECKO" --version 2>&1 | head -1)"
  nproc; free -g | head -2; lspci 2>/dev/null | grep -iE 'vga|3d|display'; } | tee "$OUT/RUN.txt"
[ -n "$FOX" ] && [ -x "$GECKO" ] || { echo "Firefox or geckodriver is missing on this runner" | tee "$OUT/run-log.txt"; exit 1; }
sudo apt-get update -q > /dev/null 2>&1; sudo apt-get install -yq xvfb xdotool imagemagick libgl1-mesa-dri libegl1 libgl1 > "$OUT/apt.txt" 2>&1 || tail -3 "$OUT/apt.txt"
npm --prefix e2e/firefox install --no-audit --no-fund > "$OUT/npm.txt" 2>&1 || { tail -20 "$OUT/npm.txt"; exit 1; }
# What there is so far goes to the results branch every two minutes.
bash -c 'while sleep 120; do e2e/firefox/publish-out.sh "$0" "$1" "so far"; done # checkpoint-loop' "$OUT" "$PART" > /dev/null 2>&1 &
CK=$!
Xvfb :77 -screen 0 1440x900x24 +extension GLX > "$OUT/xvfb.txt" 2>&1 &
XV=$!
sleep 2
DISPLAY=:77 e2e/firefox/node_modules/.bin/tsx e2e/firefox/run.ts --browser firefox --part "$PART" --geckodriver "$GECKO" --binary "$(readlink -f "$FOX")" --old sites/old --new sites/new --out "$OUT" --profile "$RUNNER_TEMP/profile-$PART"
STATUS=$?
kill $CK $XV 2> /dev/null
exit $STATUS
