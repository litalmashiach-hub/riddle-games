"""TEST ONLY. Writes the workflow of the iPadOS 27 play (task WE986). The app is built once with Xcode 26.6 on a macos-26
Mac, then played on xcode-27 Macs, in simulators with iPadOS 27.2. Two chains side by side, so at most two Macs are asked
for at a time. GitHub drops a job that waits 15 minutes for a Mac, so each job has more tries, each taken only if the one
before never got a Mac.
  python3 make-workflow.py <branch> <file to write> [chains, such as mini+pro-low/mini-reopens+pro-high] [build run id, to take that run's app]"""
import json, sys
branch, target = sys.argv[1], sys.argv[2]
chains = [c.split('+') for c in (sys.argv[3] if len(sys.argv) > 3 else 'mini+pro-low/mini-reopens+pro-high').split('/')]
from_run = sys.argv[4] if len(sys.argv) > 4 else ''
TRIES = 4
MINI, PRO = 'iPad mini (A17 Pro)', 'iPad Pro 13-inch (M5)|iPad Pro 13-inch (M4)'
base = 'fps=6 card-play hint-look=false replays relaunch-each=2 '
PLAYS = {
    'mini': dict(label='ipados27-mini-1-35', sim=MINI, levels='1-35', flags=base + 'reopen-play=sample ipad-extras only-extras=ending+loss extras'),
    'mini-reopens': dict(label='ipados27-mini-reopens', sim=MINI, levels='none', flags='fps=6 many-reopens=50 bare-reopens=40'),
    'pro-low': dict(label='ipados27-pro-13-1-17', sim=PRO, levels='1-17', flags=base + 'reopen-play=sample'),
    'pro-high': dict(label='ipados27-pro-13-18-35', sim=PRO, levels='18-35', flags=base + 'ipad-extras only-extras=ending+loss extras'),
    'pro-reopens': dict(label='ipados27-pro-13-reopens', sim=PRO, levels='none', flags='fps=6 many-reopens=25 reopens-from=17 bare-reopens=20'),
}
out = f"""name: QA iPadOS 27 app play (test only, WE986)

# TEST ONLY, never for merging. The launch version 3df35a8 with the iPhone tools of #206 and test tools on top, built
# unsigned with Xcode 26.6 for the simulator, then played by real touches on simulated iPads with iPadOS 27, and closed
# and opened again many times. At most two Macs at a time. Results go to the branch <this branch>-out. No secrets, no signing.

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
          { git log -5 --format='%H tree %T %s'; echo "ImageOS=$ImageOS ImageVersion=$ImageVersion"; sw_vers; xcodebuild -version; } | tee build-info.txt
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
for chain in chains:
    before = []
    for short in chain:
        p = PLAYS[short]
        label = p['label']
        plan = json.dumps({**p, 'orient': 'LANDSCAPE'})
        tries = [f'{short}-{i}' for i in range(1, TRIES + 1)]
        for i, name in enumerate(tries):
            needs = builds + (before if i == 0 else [tries[i - 1]])
            cond = retry(tries[i - 1]) if i else (f'always() && {built}' if builds else ('always()' if before else ''))
            out += head(name, needs, cond, 'xcode-27', 355)
            out += f"""    env:
      CHECKPOINT_URL: https://x-access-token:${{{{ github.token }}}}@github.com/${{{{ github.repository }}}}.git
      XCODE_VERSION: "27.2"
      PLAN: '{plan}'
    steps:
{SETUP}      - name: Xcode 27 for the test tool, and the newest iPadOS 27 that it can run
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
        before = tries
open(target, 'w').write(out)
