#!/bin/bash
# run.sh <results>: every part of the test that needs no key, no secret and no altool. Bash 3.2.
out="$1"; mkdir -p "$out"; here="$(cd "$(dirname "$0")" && pwd)"; cd "$here" || exit 1
X=/Applications/Xcode_26.6.app
{ sw_vers; uname -m; /bin/bash --version | head -1; grep --version; ls -l /usr/bin/tee /usr/bin/grep; xcodebuild -version; echo "LANG=${LANG:-} LC_ALL=${LC_ALL:-}"; echo "RUNNER_TEMP=$RUNNER_TEMP"; df -h "$RUNNER_TEMP" | tail -1; shasum -a 256 steps/*.sh; } > "$out/mac.txt" 2>&1
clang -O1 -w -o "$RUNNER_TEMP/fake" fake.c || exit 1
python3 find-words.py "$X" "$out/words.txt" > /dev/null 2> "$out/words-errors.txt" &
python3 cases.py steps/new.sh "$RUNNER_TEMP/fake" 30 > "$out/cases-new.txt" 2>&1 &
python3 cases.py steps/old.sh "$RUNNER_TEMP/fake" 6 > "$out/cases-old.txt" 2>&1 &
python3 -m venv "$RUNNER_TEMP/v" && "$RUNNER_TEMP/v/bin/pip" -q install pyyaml capstone > "$out/pip.txt" 2>&1
"$RUNNER_TEMP/v/bin/python" ref/upload-check-test.py ref/testflight-patched.yml.txt 5 > "$out/given-test.txt" 2>&1
wait
: > "$out/uses.txt"
sed -nE 's/^(\/.*) \{.*UPLOAD (SUCCEEDED|FAILED).*/\1/p' "$out/words.txt" | while read -r f; do
  file "$X$f" | grep -q Mach-O && "$RUNNER_TEMP/v/bin/python" uses.py "$X$f" "$out/uses.txt" > /dev/null 2>> "$out/uses-errors.txt"
done
tail -1 "$out/cases-new.txt" "$out/given-test.txt"
exit 0
