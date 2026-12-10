#!/bin/bash
# logpatch.sh <dir>: test only. Adds two log lines to the launch cover in <dir>'s GameViewController.swift: one when
# the page answers the "drawn" call and the cover lifts, one when the 20-second fallback fires. Fails if either
# place isn't found, so a run can't pass on an unpatched build.
set -euo pipefail
F="$1/apps/mobile/ios/App/App/GameViewController.swift"
perl -0pi -e 's/\n(\s+)self\?\.uncover\(\)\n/\n$1NSLog("SGbns: page answered, cover lifts"); self?.uncover()\n/' "$F"
perl -0pi -e 's/\.now\(\) \+ 20\) \{ \[weak self\] in self\?\.uncover\(\) \}/.now() + 20) { [weak self] in NSLog("SGbns: 20 s fallback fired"); self?.uncover() }/' "$F"
grep -c 'SGbns: page answered' "$F" | grep -qx 1
grep -c 'SGbns: 20 s fallback' "$F" | grep -qx 1
grep -n -B2 -A1 'SGbns:' "$F"
