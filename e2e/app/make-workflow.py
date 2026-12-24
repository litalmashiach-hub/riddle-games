"""TEST ONLY. Writes the workflow of the iOS 27 play (task MGFHu): one job after another, so it asks for one Mac at a time.
The app is built with Xcode 26.6 on a macos-26 Mac, then played on an xcode-27 Mac, in simulators with iOS 27.
GitHub drops a job that waits 15 minutes for a Mac, so each job has a second try, taken only if the first never got a Mac:
six asks at the very most.
  python3 make-workflow.py <branch> <file to write> [plays, such as large,small] [build run id, to take that run's app]"""
import json, sys
branch, target = sys.argv[1], sys.argv[2]
want = (sys.argv[3] if len(sys.argv) > 3 else 'large,small').split(',')
from_run = sys.argv[4] if len(sys.argv) > 4 else ''
TRIES = 2
FLAGS = 'fps=6 card-play hint-look=false replays reopen-play=sample ipad-extras only-extras=ending+loss extras skip-extras=upright'
PLAYS = {
    'large': dict(label='ios27-large-1-35', sim='iPhone 18 Pro Max|iPhone 17 Pro Max', levels='1-35', flags=FLAGS),
    'small': dict(label='ios27-small-1-35', sim='iPhone SE (3rd generation)', levels='1-35', flags=FLAGS),
}
out = f"""name: QA iOS 27 app play (test only, MGFHu)

# TEST ONLY, never for merging. The launch version 3df35a8 with the iPhone tools of #206 and test tools on top, built
# unsigned with Xcode 26.6 for the simulator, then played by real touches on simulated iPhones with iOS 27, one job
# after another (one Mac at a time). Results go to the branch <this branch>-out. No secrets, no signing.

on:
  push:
    branches: ['{branch}']

permissions:
  contents: write
  actions: read

env:
  OUT_BRANCH: ${{{{ github.ref_name }}}}-out

jobs:
"""
SETUP = """      - id: mac
        run: echo "started=true" >> "$GITHUB_OUTPUT"
      - uses: actions/checkout@v4
        with:
          fetch-depth: 10
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
"""


def retry(prev):
    return f"always() && needs.{prev}.result != 'success' && needs.{prev}.result != 'skipped' && needs.{prev}.outputs.started != 'true'"


def head(name, needs, cond, runner, minutes):
    s = f"  {name}:\n"
    if needs:
        s += f"    needs: [{', '.join(needs)}]\n"
    if cond:
        s += f"    if: ${{{{ {cond} }}}}\n"
    return s + f"    runs-on: {runner}\n    timeout-minutes: {minutes}\n    outputs:\n      started: ${{{{ steps.mac.outputs.started }}}}\n"


builds = [] if from_run else [f'build-{i}' for i in range(1, TRIES + 1)]
for i, b in enumerate(builds):
    out += head(b, builds[i - 1:i], retry(builds[i - 1]) if i else '', 'macos-26', 60) + """    env:
      DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer
    steps:
""" + SETUP + """      - name: The commits, the Mac and Xcode 26.6
        run: |
          { git log -4 --format='%H tree %T %s'; echo "ImageOS=$ImageOS ImageVersion=$ImageVersion"; sw_vers; xcodebuild -version; } | tee build-info.txt
          grep -qx "Xcode 26.6" build-info.txt
      - name: App content with the read-only test hooks, synced into the iOS project
        run: |
          VITE_APP_TEST_HOOKS=1 pnpm build:app
          npx --yes tsx@4.20.6 e2e/app/prepare-app-build.ts
          CAP_TEST_INSPECTABLE=1 pnpm --filter @riddle/mobile exec cap sync ios
      - name: Build the app for the simulator (Release)
        run: |
          set -o pipefail
          xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release \\
            -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \\
            -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO build | tail -n 20
          APP=build/ios/Build/Products/Release-iphonesimulator/App.app
          plutil -p $APP/Info.plist | tee -a build-info.txt
          tar -czf app.tgz -C build/ios/Build/Products/Release-iphonesimulator App.app
      - name: The blank-screen fix stands before React in the built app
        run: |
          set -o pipefail
          node e2e/app/fix-first.mjs build/ios/Build/Products/Release-iphonesimulator/App.app/public | tee -a build-info.txt
      - uses: actions/upload-artifact@v4
        with:
          name: app
          path: |
            app.tgz
            build-info.txt
"""
built = '(' + ' || '.join(f"needs.{b}.result == 'success'" for b in builds) + ')'
source = f"""
          run-id: {from_run}
          github-token: ${{{{ github.token }}}}""" if from_run else ''
prev = None
for short in want:
    p = PLAYS[short]
    label = p['label']
    plan = json.dumps({**p, 'orient': '-'})
    for i in range(1, TRIES + 1):
        name = f'{short}-{i}'
        cond = retry(prev) if i > 1 else (f'always() && {built}' if builds else ('always()' if prev else ''))
        out += head(name, builds + ([f'{q}-{k}' for q in want[:want.index(short)] for k in range(1, TRIES + 1)] if i == 1 else [prev]), cond, 'xcode-27', 355)
        out += f"""    env:
      CHECKPOINT_URL: https://x-access-token:${{{{ github.token }}}}@github.com/${{{{ github.repository }}}}.git
      XCODE_VERSION: "27.2"
      PLAN: '{plan}'
    steps:
{SETUP}      - name: Xcode 27 for the test tool, and the newest iOS 27 that it can run
        run: |
          export DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer
          e2e/app/xcode27-pick.sh
          [ -d "$DEVELOPER_DIR" ] || DEVELOPER_DIR=$(xcode-select -p)
          echo "DEVELOPER_DIR=$DEVELOPER_DIR" >> "$GITHUB_ENV"
          xcodebuild -version | tee xcode.txt; sw_vers | tee -a xcode.txt
          xcrun simctl list runtimes | tee -a xcode.txt
          if xcrun simctl list runtimes | grep -q "^iOS 27.2 "; then echo "SIM_RUNTIME=27.2" >> "$GITHUB_ENV"; else echo "SIM_RUNTIME=27" >> "$GITHUB_ENV"; fi
      - uses: actions/download-artifact@v4
        with:
          name: app{source}
      - name: Play in the simulator
        timeout-minutes: 330
        run: e2e/app/ipad-job.sh
      - name: What happened
        if: always()
        run: e2e/app/ipad-job.sh summary || true
      - name: Keep the results on the results branch
        if: always()
        run: |
          mkdir -p out/{label}
          cp xcode.txt build-info.txt out/{label}/ || true
          e2e/app/ipad-job.sh publish
"""
        prev = name
open(target, 'w').write(out)
