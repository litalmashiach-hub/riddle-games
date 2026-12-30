"""test-upload-check.py <testflight.yml> : runs the step "Upload to TestFlight", word for word as the workflow holds it,
with GitHub's own shell line (bash -e) and a stand-in for `xcrun altool` that plays back what altool printed for others.
Nothing is sent anywhere. Quotes and their sources: failed-upload-details.md. "…" marks where a source was cut."""
import os, re, stat, subprocess, sys, tempfile, yaml

E = "2026-07-21 07:20:49.569 ERROR: [altool.10190B070] "
U = "2026-07-21 07:22:45.591 ERROR: [ContentDelivery.Uploader.10586AD30] "
BANNER = "==========================================\nUPLOAD SUCCEEDED with no errors%s\nDelivery UUID: ff6a2650-409c-4493-ab8d-0cc914e5ce77\nTransferred 217902678 bytes in 40.412 seconds (5.4MB/s, 43.137Mbps)\n==========================================\n"
INFO = "2026-07-21 07:22:45.591  INFO: [ContentDelivery.Uploader.C5D044B40] \n"
# name, stdout, stderr, exit codes to try, must the run be green?
CASES = [
 ("bad: build number used before (fastlane 29739, Xcode 26.0.1)", "Failed to upload archive at '/x/App.ipa'.\n", U+"The provided entity includes an attribute with…\n"+E+"Failed to upload package.\n", (0, 1), False),
 ("bad: 'This bundle is invalid', 409 (fastlane 29743, 26.0.1)", "", "UPLOAD FAILED with 1 error\n"+U+"\n"+E+"Validation failed (409) This bundle is invalid.\nFailed to upload package.\n", (0, 1), False),
 ("bad: three 409 errors (fastlane 29938, 26.2)", "UPLOAD FAILED with 3 errors\n", U+"\n", (0, 1), False),
 ("bad: contract missing, 403 (fastlane 29938, May 2026)", "Failed to upload archive at '/x/App.ipa'.\n", U+"FORBIDDEN_ERROR.CONTRACT_NOT_VALID You do not have required contracts to perform an operation\n", (0, 1), False),
 ("bad: invalid bundle (B4X 169255, Nov 2025)", "Failed to upload package.\nUPLOAD FAILED with 1 error\n", E+"Validation failed (409) Invalid Bundle.\n", (0, 1), False),
 ("bad: sign-in refused (B4X 171693, July 2026)", "", E+"Failed to determine the appleID from bundleID … Please sign in with an app-specific password. … (-22910) (12)\n", (0, 1), False),
 ("bad: key refused, 401 (leas.dev)", "", "Error: HTTP status code: 401. Unable to authenticate.\n", (0, 1), False),
 ("bad: key file unreadable (qiita, 26.2)", "", "Error: CryptoKitError.underlyingCoreCryptoError(error: -7)\n", (0, 1), False),
 ("bad: no network, seen on our Mac (altool 26.40.1, Xcode 26.6)", "", "Error: The file doesn\u2019t exist.\n 'The file \u201cDefaults.properties\u201d couldn\u2019t be opened because there is no such file.'.\n", (1, 0), False),
 ("bad: no word at all", "", "", (0, 1), False),
 ("bad: crash before the last word", INFO, "Abort trap: 6\n", (134,), False),
 ("bad: other tools' words for success (fastlane 29739's own line)", "Successfully uploaded package to App Store Connect. It might take a few minutes until it's visible online.\n", E+"Failed to upload package.\n", (0,), False),
 ("bad: both last words (never seen)", BANNER % "", "UPLOAD FAILED with 1 error\n", (0,), False),
 ("good: with an ERROR line first (fastlane 30130, Xcode 26.6)", E+"Failed to get json from defaults for 'com.apple.cds_C640A748.plist'.\n"+INFO+BANNER % "", "", (0,), True),
 ("good: the same on stderr, stdout empty (as frict-ios 14)", "", E+"Failed to get json from defaults for 'com.apple.cds_C640A748.plist'.\n"+INFO+BANNER % "", (0,), True),
 ("good: ERROR 500 while asking for the state (fastlane 30033, 26.5)", INFO+BANNER % "", U+"GET UPLOAD STATE (ASSET_DESCRIPTION): received status code 500; internal server error.\n", (0,), True),
 ("good: 1 warning (frict-ios 14)", "", BANNER % ", 1 warning", (0,), True),
 ("good: 2 warnings (B4X 171693)", BANNER % ", 2 warnings", "2026-07-30 18:45:09.605 WARN: [altool.6000028E4740]\n", (0,), True),
 ("good: resume file line (fastlane 30586, 27.2)", BANNER % "", U+"Failed to create URL for 'CDUploaderStateInfoResumeFilePath'.\n", (0,), True),
 ("good, then a crash (fastlane 30130, 26.3)", BANNER % "", "freed pointer was not the last allocation\n", (134, 133, 1), True),
 ("good: long log, odd bytes, no last line end", INFO*40000+"\udcff\udcfe\n"+(BANNER % "").rstrip("\n"), "", (0,), True),
]
step = next(s for s in yaml.safe_load(open(sys.argv[1]))["jobs"]["testflight"]["steps"] if s.get("name") == "Upload to TestFlight")
wrong = 0; repeats = int(sys.argv[2]) if len(sys.argv) > 2 else 1
for name, out, err, codes, green in CASES:
    for code in codes:
        seen = set()
        for _ in range(repeats):
            with tempfile.TemporaryDirectory() as d:
                for n, t in (("o", out), ("e", err)): open(f"{d}/{n}", "w", errors="surrogateescape").write(t)
                fake = f"{d}/bin/xcrun"; os.mkdir(f"{d}/bin")
                open(fake, "w").write(f'#!/bin/bash\n[ "$1" = altool ] || exit 99\nprintf "%s\\n" "$*" > {d}/args\ncat {d}/e >&2; cat {d}/o\n' + (f'kill -ABRT $$\n' if code == 134 else f'exit {code}\n'))
                os.chmod(fake, 0o755); open(f"{d}/run.sh", "w").write(step["run"])
                env = {"PATH": f"{d}/bin:/usr/bin:/bin", "HOME": d, "RUNNER_TEMP": d, "GITHUB_STEP_SUMMARY": f"{d}/sum", "IPA": "/x/My App.ipa", "ASC_KEY_ID": "KEY1", "ASC_ISSUER_ID": "ISS1", "ASC_KEY_P8": "not a key", "APP_VERSION": "1.0", "BUILD_NUMBER": "7", "BUNDLE_ID": "com.example.x"}
                r = subprocess.run(["bash", "-e", f"{d}/run.sh"], env=env, capture_output=True)
                s = open(f"{d}/sum").read() if os.path.exists(f"{d}/sum") else ""
                head = (re.findall(r"^### (.*)", s, re.M) or ["(empty)"])
                text = r.stdout + r.stderr
                shown = all(l.encode(errors="surrogateescape") in text for l in set((out + err).splitlines()))
                args = open(f"{d}/args").read().strip()
                assert re.fullmatch(r"altool --upload-app --type ios (--file|-f) /x/My App.ipa --apiKey KEY1 --apiIssuer ISS1 --output-format normal", args), args
                claims = "Uploaded to App Store Connect" in head
                ok = (r.returncode == 0) == green and claims == green and len(head) == 1 and shown
                seen.add((ok, r.returncode, head[0], b"::warning::" in r.stdout))
        assert len(seen) == 1, seen
        ok, rc, head, warn = seen.pop(); wrong += not ok
        print(f"{'ok   ' if ok else 'WRONG'} altool ends with {code:<3} -> {'green' if rc == 0 else 'red  '} \"{head}\"{' + warning' if warn else ''} | {name}")
print(f"{wrong} wrong")
sys.exit(bool(wrong))
