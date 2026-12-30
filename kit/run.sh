#!/bin/bash
# run.sh <results>: the third run follows the calls inside Xcode's files. (The runs before are one and two commits back.)
mkdir -p "$1"; export PYTHONDONTWRITEBYTECODE=1
python3 -m venv "$RUNNER_TEMP/v" && "$RUNNER_TEMP/v/bin/pip" -q install lief capstone > "$1/pip.txt" 2>&1
"$RUNNER_TEMP/v/bin/python" "$(dirname "$0")/trace.py" /Applications/Xcode_26.6.app "$1/trace.txt" 2> "$1/trace-errors.txt"; wc "$1"/*; cat "$1/trace-errors.txt"
