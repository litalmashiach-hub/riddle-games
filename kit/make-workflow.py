"""make-workflow.py <out>: writes the test's workflow. The step under test and the clean-up stand in it word for word."""
import textwrap, yaml, sys
wf = yaml.safe_load(open("ref/testflight-patched.yml.txt"))["jobs"]["testflight"]["steps"]
by = {s.get("name"): s for s in wf}
up, keyc, clean = by["Upload to TestFlight"]["run"], by["Make a keychain for this run"]["run"], by["Remove the keys, the keychain and the profile"]
assert clean["if"] == "always()"
ind = lambda t, n: textwrap.indent(t.rstrip("\n"), " " * n) + "\n"
h = lambda t: t.encode().hex()
G = h("UPLOAD SUCCEEDED with no errors\nDelivery UUID: 0-0\n"); B = h("UPLOAD FAILED with 1 error\n"); E = h("ERROR: [altool.1] Failed to get json from defaults for 'x.plist'.\n")
CASES = [("good", f"o {G}|x 0"), ("good-with-error-line", f"e {E}|o {G}|x 0"), ("good-then-crash", f"o {G}|k 6"), ("fail-0", f"e {E}|o {B}|x 0"), ("fail-1", f"o {B}|x 1"), ("crash", "k 11"), ("no-output", "x 0")]
def step(id, ops, name, soft):
    return f"""      - name: {name}
        id: {id}
{'        continue-on-error: true' + chr(10) if soft else ''}        env:
          FAKE_OPS_TEXT: "{ops}"
          ASC_KEY_ID: KEYIDQ7W2
          ASC_ISSUER_ID: issuer-5b1c-invented
          ASC_KEY_P8: not a key, invented for this test
        run: |
""" + ind(up, 10)
def job(n):
    prev = f"run-{n-1}"
    head = "" if n == 1 else f"    needs: [{prev}]\n    if: ${{{{ always() && needs.{prev}.result != 'success' && needs.{prev}.result != 'skipped' && needs.{prev}.outputs.started != 'true' }}}}\n"
    s = f"""  run-{n}:
{head}    runs-on: macos-26
    timeout-minutes: 40
    outputs:
      started: ${{{{ steps.mac.outputs.started }}}}
    steps:
      - id: mac
        run: echo "started=true" >> "$GITHUB_OUTPUT"
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
        with:
          persist-credentials: false
      - name: Look for the words, and run the cases with this Mac's own bash, tee and grep
        timeout-minutes: 25
        run: kit/run.sh "$PWD/results"
      - name: Put the stand-in in place of xcrun, for the steps below only
        run: |
          mkdir -p "$RUNNER_TEMP/bin"
          cp kit/fake-xcrun.sh "$RUNNER_TEMP/bin/xcrun"
          echo "FAKE=$RUNNER_TEMP/fake" >> "$GITHUB_ENV"
          echo "$RUNNER_TEMP/bin" >> "$GITHUB_PATH"
      - name: Make a keychain for this run
        run: |
""" + ind(keyc, 10)
    for id, ops in CASES: s += step(id, ops, f"Upload, with a stand-in ({id})", True)
    s += step("last", CASES[3][1], "Upload, with a stand-in that fails with 0 (this step has to end red)", False)
    s += """      - name: Not reached
        id: after
        run: echo reached
      - name: What is there before the clean-up
        if: always()
        run: |
          { echo "before the clean-up:"; ls -l "$HOME/.appstoreconnect/private_keys" "$RUNNER_TEMP/altool.txt" "$KEYCHAIN"; } > results/steps.txt 2>&1
      - name: Remove the keys, the keychain and the profile
        id: clean
        if: always()
        run: |
""" + ind(clean["run"], 10) + """      - name: Keep Xcode's export logs if signing or the upload failed
        id: keep
        if: failure()
        run: echo "this step would run"
      - name: What GitHub made of each step
        if: always()
        env:
          STEPS: ${{ toJSON(steps) }}
        run: |
          { echo "after the clean-up:"; ls -ld "$HOME/.appstoreconnect/private_keys" "$RUNNER_TEMP/altool.txt" "$KEYCHAIN"; echo; echo "$STEPS" | python3 -c 'import json,sys; [print(k, v["outcome"]) for k, v in json.load(sys.stdin).items()]'; } >> results/steps.txt 2>&1 || true
          cat results/steps.txt
      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2
        if: always()
        with:
          name: results
          path: results
          if-no-files-found: ignore
          overwrite: true
"""
    return s
w = """name: TEST ONLY, the failed-upload check on a Mac (EaZmV)

# TEST ONLY, never for merging. Runs the patched step "Upload to TestFlight" with a stand-in for Apple's tool, and looks in
# Xcode's files for that tool's last words. No secret, no protected place, no key: every value is invented. Apple's own
# altool is never started, and nothing goes to Apple. Its last upload step ends red on purpose, to see the clean-up run.
# Written by kit/make-workflow.py. Only the small job that puts text results on the branch <this branch>-out may write.
# GitHub drops a job that waits 15 minutes for a Mac, so there are three tries, each taken only if the one before got none.

on:
  push:
    branches: ['test/upload-check-EaZmV']

permissions:
  contents: read

env:
  SIGNING: kit/ref/testflight-signing.sh
  IPA: build/testflight/export/App.ipa
  APP_VERSION: "1.0"
  BUILD_NUMBER: "41"
  BUNDLE_ID: com.invented.example
  DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer

jobs:
""" + job(1) + job(2) + job(3) + """  results:
    needs: [run-1, run-2, run-3]
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
      - uses: actions/download-artifact@v4
        with:
          name: results
          path: /tmp/results
      - run: kit/publish.sh /tmp/results answers "$GITHUB_REF_NAME-out"
"""
open(sys.argv[1], "w").write(w)
j = yaml.safe_load(w)["jobs"]["run-1"]["steps"]
assert sum(s["run"] == up for s in j if s.get("name", "").startswith("Upload, with")) == 8, "not word for word"
