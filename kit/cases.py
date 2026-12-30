"""cases.py <step.sh> <fake> <repeats> [shell]: task EaZmV's own cases for the step "Upload to TestFlight".
The step's text is what the workflow holds, run as GitHub runs it (<shell> -e <file>). The stand-in opens no network."""
import os, re, subprocess, sys, tempfile, time, shutil, collections
step, fake, reps = sys.argv[1], os.path.abspath(sys.argv[2]), int(sys.argv[3])
shell = sys.argv[4] if len(sys.argv) > 4 else "/bin/bash"
h = lambda t: (t if isinstance(t, bytes) else t.encode()).hex()
o = lambda t: "o " + h(t)
e = lambda t: "e " + h(t)
p = lambda t: "p " + h(t)
GOOD = "=====\nUPLOAD SUCCEEDED with no errors\nDelivery UUID: 0-0\nTransferred 9 bytes in 1.0 seconds\n=====\n"
ERR = "2026-07-21 07:20:49.569 ERROR: [altool.10190B070] Failed to get json from defaults for 'x.plist'.\n"
BAD = "UPLOAD FAILED with 1 error\n"
KEY, ISS, P8 = "KEYIDQ7W2", "issuer-5b1c-invented", "-----BEGIN INVENTED-----\nc2VjcmV0LWludmVudGVk\n-----END INVENTED-----"
# name, orders, want: G green, W green with a warning, R red, F red although the build arrived (a false alarm)
C = [
 ("failure, ends 0", [e(ERR), o(BAD), "x 0"], "R"),
 ("failure, ends 1", [e(ERR), o(BAD), "x 1"], "R"),
 ("failure, ends 255", [e("Error: no\n"), "x 255"], "R"),
 ("failure, one line, no banner, ends 0", [e("Error: Unable to authenticate. (-19209)\n"), "x 0"], "R"),
 ("no output, ends 0", ["x 0"], "R"),
 ("no output, ends 1", ["x 1"], "R"),
 ("crash (segfault) before any word", [o("Uploading\n"), "k 11"], "R"),
 ("crash (abort) before any word", ["k 6"], "R"),
 ("killed (9) half way", [o("Uploading 40%\n"), "k 9"], "R"),
 ("ended (15) half way", [o("Uploading 40%\n"), "k 15"], "R"),
 ("only a check passed: VERIFY SUCCEEDED", [o("VERIFY SUCCEEDED with no errors\n"), "x 0"], "R"),
 ("small letters: upload succeeded", [o("upload succeeded\n"), "x 0"], "R"),
 ("both banners", [o(GOOD), e(BAD), "x 0"], "R"),
 ("both banners, FAILED first", [e(BAD), "s 20", o(GOOD), "x 0"], "R"),
 ("good", [o(GOOD), "x 0"], "G"),
 ("good, on stderr", [e(GOOD), "x 0"], "G"),
 ("good, ERROR line before", [e(ERR), "s 20", o(GOOD), "x 0"], "G"),
 ("good, ERROR line after", [o(GOOD), "s 20", e(ERR), "x 0"], "G"),
 ("good, printed through the program's buffer", [p(GOOD), "x 0"], "G"),
 ("good, 3 warnings", [o(GOOD.replace("no errors", "no errors, 3 warnings")), "x 0"], "G"),
 ("good, Windows line ends", [o(GOOD.replace("\n", "\r\n")), "x 0"], "G"),
 ("good, colour codes round the words", [o("\x1b[32mUPLOAD SUCCEEDED\x1b[0m\n"), "x 0"], "G"),
 ("good, no last line end", [o(GOOD.rstrip()), "x 0"], "G"),
 ("good, after broken letters and zero bytes", [o(b"\xff\xfe\x00\x00\xc3\n\x00\n"), o(GOOD), "x 0"], "G"),
 ("good, broken letters in the same line", [o(b"\xff\xc3( \x00 UPLOAD SUCCEEDED with no errors \xff\n"), "x 0"], "G"),
 ("good, after 100 MB of log", ["O {d}/big 100", o(GOOD), "x 0"], "G"),
 ("good, at the end of one 10 MB line", ["O {d}/line 10", o(GOOD), "x 0"], "G"),
 ("good, then 100 MB more", [o(GOOD), "E {d}/big 100", "x 0"], "G"),
 ("good, ends 1", [o(GOOD), "x 1"], "W"),
 ("good, then abort (words already out)", [o(GOOD), e("freed pointer was not the last allocation\n"), "k 6"], "W"),
 ("good, then segfault", [e(GOOD), "k 11"], "W"),
 ("good, then trap", [o(GOOD), "k 5"], "W"),
 ("good, a silent child keeps the output open 3 s", [o(GOOD), "c 3000", "x 0"], "G"),
 ("good, then abort, words still in the buffer", [p(GOOD), "k 6"], "F"),
 ("good, older words: No errors uploading", [o("No errors uploading '/x/App.ipa'.\n"), "x 0"], "F"),
 ("good, words cut in two by the other stream", [o("UPLOAD SUCC"), "s 5", e(ERR), "s 5", o("EEDED with no errors\n"), "x 0"], "F"),
 ("good, but the log file can't be written", [o(GOOD), "x 0", "!notmp"], "F"),
 ("failure ends 0, a good log from before lies there", [e(BAD), "x 0", "!stale"], "R"),
]
LOCALES = [{}, {"LANG": "en_US.UTF-8", "LC_ALL": "en_US.UTF-8"}, {"LC_ALL": "C"}]
tot = collections.Counter(); wrong = 0
for name, ops, want in C:
    heavy = any("{d}/big" in x for x in ops)
    seen = collections.Counter(); worst = 0
    for n in range(3 if heavy or "3 s" in name else reps):
        d = tempfile.mkdtemp(); os.mkdir(d + "/bin"); rt = d + "/runner temp"
        os.mkdir(rt)
        if heavy: open(d + "/big", "w").write((ERR * 11000)[:1 << 20])
        open(d + "/line", "w").write("." * (1 << 20))
        open(d + "/ops", "w").write("\n".join(x.replace("{d}", d) for x in ops if x[0] != "!") + "\n")
        open(d + "/bin/xcrun", "w").write(f'#!/bin/bash\n[ "$1" = altool ] && shift || exit 72\nexec "{fake}" "$@"\n'); os.chmod(d + "/bin/xcrun", 0o755)
        if "!stale" in ops: open(rt + "/altool.txt", "w").write(GOOD)
        env = {"PATH": d + "/bin:/usr/bin:/bin", "HOME": d, "RUNNER_TEMP": rt if "!notmp" not in ops else d + "/nowhere", "GITHUB_STEP_SUMMARY": d + "/sum",
               "FAKE_OPS": d + "/ops", "FAKE_ARGS": d + "/args", "IPA": "build/testflight/export/My App.ipa", "ASC_KEY_ID": KEY, "ASC_ISSUER_ID": ISS,
               "ASC_KEY_P8": P8, "APP_VERSION": "1.0", "BUILD_NUMBER": "41", "BUNDLE_ID": "com.invented.x", **LOCALES[n % 3]}
        t = time.time(); r = subprocess.run([shell, "-e", step], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT); worst = max(worst, time.time() - t)
        s = open(d + "/sum").read() if os.path.exists(d + "/sum") else ""
        notes = [l for l in r.stdout.decode(errors="replace").splitlines() if l.startswith("::")]
        heads = re.findall(r"^### (.*)", s, re.M); green = r.returncode == 0
        args = open(d + "/args").read().split("\n")[:-1]
        key = f"{d}/.appstoreconnect/private_keys/AuthKey_{KEY}.p8"
        prob = []
        if args != ["--upload-app", "--type", "ios", "--file", "build/testflight/export/My App.ipa", "--apiKey", KEY, "--apiIssuer", ISS, "--output-format", "normal"]: prob.append("options changed")
        if oct(os.stat(key).st_mode)[-3:] != "600": prob.append("key readable by others")
        for secret in (KEY, ISS, P8.split("\n")[1]):
            if secret in s or any(secret in l for l in notes): prob.append("SECRET in summary or annotation")
            if secret.encode() in r.stdout: prob.append("secret in the log")
        log = rt + "/altool.txt"
        if os.path.exists(log) and "!stale" not in ops:
            b = open(log, "rb").read()
            if b not in r.stdout: prob.append("log file differs from what is shown")
        got = ("W" if any(l.startswith("::warning") for l in notes) else "G") if green else "R"
        if len(heads) != 1 or (heads[0] == "Uploaded to App Store Connect") != green: prob.append(f"summary says {heads}")
        if got == "R" and "new" in step and not any(l.startswith("::error title=Upload not confirmed::") for l in notes): prob.append("no annotation")
        seen[(got, r.returncode, *sorted(set(prob)))] += 1; shutil.rmtree(d)
    for (got, rc, *prob), k in seen.items():
        ok = got == want.replace("F", "R") and not prob; wrong += not ok; tot["as wanted" if ok else "not as wanted"] += k
        label = {"G": "green", "W": "green+warning", "R": "red"}[got] + (" FALSE ALARM" if want == "F" and got == "R" else "")
        print(f"{'ok ' if ok else '-- '} {k:>3}x {label:<18} step ends {rc:<4} {worst:5.1f}s  {name}{'  [' + '; '.join(prob) + ']' if prob else ''}")
print(dict(tot), "| shell", shell, "| rows not as wanted:", wrong)
