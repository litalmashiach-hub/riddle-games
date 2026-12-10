#!/bin/bash
# TEST ONLY (QA of #241), from test/ios185-crash-SGbns.
# logpatch.sh <dir>: test only. Adds two log lines to the launch cover in <dir>'s GameViewController.swift: one when
# the page answers the "drawn" call and the cover lifts, one when the 20-second fallback fires. Fails if either
# place isn't found, so a run can't pass on an unpatched build.
set -euo pipefail
F="$1/apps/mobile/ios/App/App/GameViewController.swift"
perl -0pi -e 's/\n(\s+)self\?\.uncover\(\)\n/\n$1NSLog("QA: page answered, cover lifts"); self?.uncover()\n/' "$F"
perl -0pi -e 's/\.now\(\) \+ 20\) \{ \[weak self\] in self\?\.uncover\(\) \}/.now() + 20) { [weak self] in NSLog("QA: 20 s fallback fired"); self?.uncover() }/' "$F"
# The mend's form passes (result, error): log the error too, to show the call itself succeeds.
perl -0pi -e 's/\{ \[weak self\] _, _ in\n(\s+)NSLog\("QA: page answered, cover lifts"\);/{ [weak self] _, qaError in\n$1NSLog("QA: page answered, cover lifts, error: %@", String(describing: qaError) as NSString);/' "$F"
grep -c 'QA: page answered' "$F" | grep -qx 1
grep -c 'QA: 20 s fallback' "$F" | grep -qx 1
grep -n -B2 -A1 'QA:' "$F"
