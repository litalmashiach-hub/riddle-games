"""Writes .github/workflows/test-upload-repair-38EZa.yml from testflight-old.yml.txt: the upload's own steps word for
word, with invented values in the place of every secret and nothing after the signed archive."""
import os, re
here = os.path.dirname(os.path.abspath(__file__))
src = open(here + "/testflight-old.yml.txt").read()
def block(name):
    i = src.index("      - name: " + name); m = re.search(r"\n(?=\n?      (?:- |# ))", src[i + 1:])
    return src[i:i + 1 + (m.start() if m else len(src))].rstrip("\n") + "\n"
def run_of(name): return block(name).split("        run: |\n", 1)[1]
CHECKOUT = "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0\n        with:\n          persist-credentials: false\n"
exports = '''          export APP_BUNDLE_ID_VAR=dev.throwaway.uploadtest APPLE_TEAM_ID=THROWAWAY1 ASC_KEY_ID=THROWAWAY1 ASC_ISSUER_ID=00000000-0000-0000-0000-000000000000
          export ASC_KEY_P8="$(printf -- '-----BEGIN %s KEY-----\\ninvented, no key\\n-----END %s KEY-----' PRIVATE PRIVATE)"
          export CERT_P12_B64="$(cat "$W/ids/good/p12.b64")" CERT_PASSWORD="$(cat "$W/ids/good/password")" PROFILE_B64="$(cat "$W/ids/profiles/store.b64")" TEAM_ID=THROWAWAY1
'''
def step(name, title=None, extra="", before="", env=None):
    body = run_of(name)
    envs = "" if env is None else "        env:\n" + "".join(f"          {k}: {v}\n" for k, v in env.items())
    return f"      - name: {title or name}\n{extra}{envs}        run: |\n{before}{body}"
def upload(name): return f'''      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2
        if: always()
        with:
          name: {name}
          path: results
          if-no-files-found: ignore
          overwrite: true
'''
def loops(): return CHECKOUT + '''      - name: The three checks, old and repaired, many times over
        timeout-minutes: 100
        run: |
          set -o pipefail
          sudo xcode-select -s "$DEVELOPER_DIR"
          mkdir -p results
          qa-upload-repair/loops.sh "$RUNNER_TEMP/w" "$PWD/results" 2>&1 | tee results/loops.log
''' + upload("loops")
def full():
    s = CHECKOUT + '''      - name: Lay out the repaired scripts, with throwaway certificates and profiles
        run: |
          set -o pipefail
          sudo xcode-select -s "$DEVELOPER_DIR"
          mkdir -p results
          echo "W=$RUNNER_TEMP/w" >> "$GITHUB_ENV"
          qa-upload-repair/prepare.sh "$RUNNER_TEMP/w" | tee results/files.txt
          qa-upload-repair/identities.sh "$RUNNER_TEMP/w" "$RUNNER_TEMP/w/new/apps/mobile/scripts" 2>&1 | tee results/identities.txt
          cp "$RUNNER_TEMP/w/new/apps/mobile/scripts/"* apps/mobile/scripts/
          git status --short | tee results/git-status.txt
'''
    s += step("Check that everything the upload needs is set", before=exports, extra="        id: preflight\n")
    for m in re.finditer(r"      - uses: (pnpm/action-setup|actions/setup-node)@.*\n", src):
        s += m.group(0) + ("        with:\n          node-version: 22\n" if "node" in m.group(1) else "")
    s += "      - run: pnpm install --frozen-lockfile\n"
    s += step("Set the bundle identifier and a new build number", env={"BUNDLE": "${{ steps.preflight.outputs.bundle }}", "OFFSET": "'0'", "RUN_NUMBER": "${{ github.run_number }}"})
    s += block("Test the game (RELEASE=1)").replace("        run:", "        id: tests\n        continue-on-error: true\n        run:")
    s += block("Build the app content and sync Capacitor (RELEASE=1)")
    for n in ("The app content has no service worker", "Xcode on this runner", "Fetch the Swift packages", "Make a keychain for this run"): s += step(n)
    s += step("Import your certificate and profile, and set manual signing", "Import, as repaired (the workflow's own step)", "        id: import_new\n        continue-on-error: true\n", exports)
    s += '''      - name: What the import wrote for GitHub
        run: |
          mkdir -p results
          sed -E 's/[0-9A-F]{40}/<SHA-1>/' "$RUNNER_TEMP/sign.env" | tee results/import-new-sign-env.txt | sed 's/^::/(::)/'
          echo "import with upload-repair.patch: ${{ steps.import_new.outcome }}" | tee results/import.txt
          echo "after it, the next step sees: SIGN_IDENTITY=${SIGN_IDENTITY:-<nothing>} PROFILE_NAME=${PROFILE_NAME:-<nothing>} TEAM_ID=${TEAM_ID:-<nothing>}" | tee -a results/import.txt
'''
    s += step("Make a keychain for this run", "Start again with the second repair and a new keychain", "        if: steps.import_new.outcome != 'success'\n",
              '          "$SIGNING" cleanup\n          git checkout -- "$PBXPROJ"\n          cp "$W/new2/apps/mobile/scripts/"* apps/mobile/scripts/\n')
    s += step("Import your certificate and profile, and set manual signing", "Import with the second repair (the workflow's own step)", "        id: import_new2\n        if: steps.import_new.outcome != 'success'\n        continue-on-error: true\n", exports)
    s += '''      - name: What the second import wrote for GitHub
        run: |
          echo "import with upload-repair-2.patch: ${{ steps.import_new2.outcome }}" | tee -a results/import.txt
          echo "after it, the next step sees: SIGN_IDENTITY=${SIGN_IDENTITY:-<nothing>} PROFILE_NAME=${PROFILE_NAME:-<nothing>} TEAM_ID=${TEAM_ID:-<nothing>}" | tee -a results/import.txt
          echo "tests: ${{ steps.tests.outcome }}" | tee results/tests.txt
          xcrun altool --help > results/altool-help.txt 2>&1 || true
'''
    s += step("Check the app target's signing settings", extra="        id: settings\n        continue-on-error: true\n")
    s += '''      - name: The signed archive with the throwaway certificate, as far as Xcode goes (nothing is sent)
        continue-on-error: true
        run: |
          echo "settings: ${{ steps.settings.outcome }}" | tee results/settings.txt
          cat "$RUNNER_TEMP/settings.txt" | tee -a results/settings.txt
          rc=0; bash -e "$W/cut/step-new.sh" > results/signed-archive.txt 2>&1 || rc=$?
          echo "exit $rc" | tee -a results/signed-archive.txt
          tail -n 30 results/signed-archive.txt
          rm -rf "$ARCHIVE"
'''
    s += step("Archive for the App Store, unsigned (check mode)", "Archive the game unsigned")
    s += step("Check the archive (check mode)", "Check the archive")
    s += '''      - name: The signed step on the game itself, old and repaired, many times
        run: |
          set -o pipefail
          qa-upload-repair/real-app.sh "$W" "$PWD/results" 2>&1 | tee results/real-app.log
'''
    s += step("Remove the keys, the keychain and the profile", extra="        if: always()\n        id: cleanup\n")
    s += '''      - name: What is left after the clean-up
        if: always()
        run: |
          mkdir -p results
          { echo "clean-up: ${{ steps.cleanup.outcome }}"; ls "$RUNNER_TEMP" "$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles" || true; security list-keychains -d user; } 2>&1 | tee results/after-cleanup.txt
''' + upload("full")
    return s
def job(name, n, steps, minutes):
    prev = f"{name}-{n-1}"
    cond = "" if n == 1 else f"    needs: [{prev}]\n    if: ${{{{ always() && needs.{prev}.result != 'success' && needs.{prev}.result != 'skipped' && needs.{prev}.outputs.started != 'true' }}}}\n"
    return f'''  {name}-{n}:
{cond}    runs-on: macos-26
    timeout-minutes: {minutes}
    outputs:
      started: ${{{{ steps.mac.outputs.started }}}}
    steps:
      - id: mac
        run: echo "started=true" >> "$GITHUB_OUTPUT"
''' + steps
def out(name): return f'''  {name}-results:
    needs: [{", ".join(f"{name}-{i}" for i in range(1, TRIES + 1))}]
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
      - uses: actions/download-artifact@v4
        with:
          name: {name}
          path: /tmp/results
      - run: qa-upload-repair/publish.sh /tmp/results {name} "$GITHUB_REF_NAME-out"
'''
TRIES = 3
head = '''name: TEST ONLY, the upload's repair on a Mac (38EZa)

# TEST ONLY, never for merging. Tries upload-repair.patch, the repair of "TestFlight upload", with this Mac's own
# codesign, security, base64 and bash. Every certificate, key and profile is invented and made on the runner, and stays
# there. No secret, no protected place, no upload step: nothing goes to Apple. Written by qa-upload-repair/make-workflow.py.
# Only the two small jobs that put text results on the branch <this branch>-out may write.
# GitHub drops a job that waits 15 minutes for a Mac, so each has more tries, taken only if the one before got none.

on:
  push:
    branches: ['test/upload-repair-mac-38EZa']

permissions:
  contents: read

env:
  PROJECT: apps/mobile/ios/App/App.xcodeproj
  PBXPROJ: apps/mobile/ios/App/App.xcodeproj/project.pbxproj
  SIGNING: apps/mobile/scripts/testflight-signing.sh
  IDENTITY: apps/mobile/ios/AppIdentity.xcconfig
  ARCHIVE: build/testflight/App.xcarchive
  RELEASE: "1"
  CHECK_ONLY: "false"
  XCODE_VERSION: "26.6"
  DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer

jobs:
'''
# The first run's "loops" went on by itself; this second run has only the upload's own steps.
LOOPS = False
text = head + ("".join(job("loops", n, loops(), 110) for n in range(1, TRIES + 1)) + out("loops") if LOOPS else "") + "".join(job("full", n, full(), 90) for n in range(1, TRIES + 1)) + out("full")
assert "secrets." not in text and "environment:" not in text and "--upload-app --type" not in text and "exportArchive" not in text
open(here + "/../.github/workflows/test-upload-repair-38EZa.yml", "w").write(text)
