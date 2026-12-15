#!/bin/bash
# TEST ONLY. One iPad job: Appium and its driver, then the play (ios-play.sh), held sideways.
#   ipad-job.sh             plays the job that $PLAN describes (one entry of e2e/app/ipad-plan.json)
#   ipad-job.sh summary     prints the run log's main lines
#   ipad-job.sh publish     puts its results on the results branch, at the job's end
# The fallback is taken when an earlier attempt under this label started on the first device and never finished
# (the hosted Mac of the large iPad Pro was lost twice on 3 December): the results branch tells.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
plan() { python3 -c 'import json,os,sys; print(json.loads(os.environ["PLAN"]).get(sys.argv[1], "-"))' "$1"; }
LABEL="$(plan label)"; SIM="$(plan sim)"; FALLBACK="$(plan fallback)"; LEVELS="$(plan levels)"; FLAGS="$(plan flags)"
# TEST ONLY (branch test/touch-cancel-ATfc8): gesture recognizers for the app's touch probe to turn off ("-" for none).
PROBE_OFF="$(plan probeOff)"; [ "$PROBE_OFF" = "-" ] && PROBE_OFF=""; export PROBE_OFF
# TEST ONLY (branch test/touch-cancel-ATfc8): "off" runs the app without its touch probe.
PROBE="$(plan probe)"; [ "$PROBE" = "-" ] && PROBE="on"; export PROBE
ORIENT="$(plan orient)"; [ "$ORIENT" = "-" ] || [ "$ORIENT" = "PORTRAIT" ] || ORIENT="LANDSCAPE"
# An iPhone job passes "-" for orient: the app holds itself sideways there, as in the iPhone plays before.
if echo "$PLAN" | grep -q '"orient": *"-"\|"orient":"-"'; then ORIENT="-"; fi
echo "job $LABEL: $SIM (else $FALLBACK), levels $LEVELS, flags $FLAGS, touch probe $PROBE"
if [ "${1:-}" = "summary" ]; then
  grep -hE "card:|replay after|loss round|won by|not won|ERROR|fault|hint look failed|crowding|done:|calibration|run stopped|ipad-extras|tap trial|tapChain|storm|touch tally|PAGE CANCEL|system log" "out/$LABEL/run-log.txt" | cut -c1-700
  exit 0
fi
if [ "${1:-}" = "publish" ]; then
  mkdir -p "out/$LABEL"
  echo "Run ${GITHUB_RUN_ID:-?} attempt ${GITHUB_RUN_ATTEMPT:-?}, job $LABEL, branch commit ${GITHUB_SHA:-?}" > "out/$LABEL/RUN.txt"
  git log -3 --format='%H %s' >> "out/$LABEL/RUN.txt"
  [ -f "out/$LABEL/ATTEMPT.txt" ] || echo "${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}" > "out/$LABEL/ATTEMPT.txt"
  pkill -f checkpoint.sh || true
  sleep 25
  exec e2e/app/publish-out.sh "out/$LABEL" "$LABEL" "results of run ${GITHUB_RUN_ID:-?}" final
fi
if [ "$FALLBACK" != "-" ] && [ -n "${CHECKPOINT_URL:-}" ]; then
  P=$(mktemp -d)
  if git -C "$P" init -q && git -C "$P" fetch -q --depth 1 "$CHECKPOINT_URL" "$OUT_BRANCH" 2> /dev/null; then
    DEV=$(git -C "$P" show "FETCH_HEAD:$LABEL/device.txt" 2> /dev/null | head -1)
    LOG=$(git -C "$P" show "FETCH_HEAD:$LABEL/run-log.txt" 2> /dev/null)
    FIRST="${SIM%%|*}"
    if [ -n "$DEV" ] && echo "$DEV" | grep -q "${FIRST% (*}" && ! echo "$LOG" | grep -q " done: "; then
      echo "an earlier attempt on '$DEV' never finished: this one runs on $FALLBACK"
      SIM="$FALLBACK"
    fi
  fi
fi
mkdir -p build/ios/Build/Products/Release-iphonesimulator
tar -xzf app.tgz -C build/ios/Build/Products/Release-iphonesimulator
npm --prefix e2e/app install --no-audit --no-fund
export APPIUM_HOME="$PWD/e2e/app/.appium"
e2e/app/node_modules/.bin/appium driver install xcuitest@12.22.8
e2e/app/ios-play.sh "$LABEL" "$SIM" "$ORIENT" "$LEVELS" 0 "$FLAGS"
