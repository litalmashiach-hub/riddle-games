"""TEST ONLY (task FJMjf). Writes the workflow of the lost-tap test: one Mac builds both apps, then two Macs side by side
play them, one as an iPad mini and one as an iPhone SE. GitHub drops a job that waits 15 minutes for a Mac, so each job has
four tries, each taken only if the one before never got a Mac.
    python3 lost-tap-workflow.py <branch> <file to write> [mini|iphone]      with a device named, only that one plays
    python3 lost-tap-workflow.py <branch> <file to write> 'iphone=<mended plan>|<launch version's plan>' [mini=...] [label=-more]
                                                                                    other plans, the mended build first"""
import sys
branch, target = sys.argv[1:3]
TRIES = 4
out = f"""name: QA lost first tap (test only, FJMjf)

# TEST ONLY, never for merging. The launch version 3df35a8 and the same with the mend for "Let's go!", built unsigned for the
# simulator with test tools, then touched on a simulated iPad mini and a sideways iPhone SE with iOS 27. At most two Macs at a
# time. Results go to the branch <this branch>-out. No secrets, no signing.

on:
  push:
    branches: ['{branch}']

permissions:
  contents: write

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


def head(name, needs, cond, runner, minutes):
    return (f"  {name}:\n" + (f"    needs: [{', '.join(needs)}]\n" if needs else '') + (f"    if: ${{{{ {cond} }}}}\n" if cond else '')
            + f"    runs-on: {runner}\n    timeout-minutes: {minutes}\n    outputs:\n      started: ${{{{ steps.mac.outputs.started }}}}\n")


def retry(prev):
    return f"always() && needs.{prev}.result != 'success' && needs.{prev}.result != 'skipped' && needs.{prev}.outputs.started != 'true'"


builds = [f'build-{i}' for i in range(1, TRIES + 1)]
for i, b in enumerate(builds):
    out += head(b, builds[i - 1:i], retry(builds[i - 1]) if i else '', 'macos-26', 75) + """    env:
      DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer
    steps:
""" + SETUP + """      - name: The commits, the Mac and Xcode 26.6
        run: |
          { git log -5 --format='%H tree %T %s'; echo "ImageOS=$ImageOS ImageVersion=$ImageVersion"; sw_vers; xcodebuild -version; } | tee build-info.txt
          grep -qx "Xcode 26.6" build-info.txt
      - name: Build the launch version, then the same with the mend
        run: |
          set -euo pipefail
          for BUILD in as-it-is mended; do
            if [ "$BUILD" = mended ]; then git apply --verbose e2e/app/lost-tap-mend.patch; git diff --stat | tee -a build-info.txt; fi
            VITE_APP_TEST_HOOKS=1 pnpm build:app
            npx --yes tsx@4.20.6 e2e/app/prepare-app-build.ts
            node e2e/app/lost-tap-prepare.mjs "$BUILD" | tee -a build-info.txt
            CAP_TEST_INSPECTABLE=1 pnpm --filter @riddle/mobile exec cap sync ios
            xcodebuild -project apps/mobile/ios/App/App.xcodeproj -scheme App -configuration Release \\
              -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \\
              -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO build | tail -n 20
            PRODUCTS=build/ios/Build/Products/Release-iphonesimulator
            # The app itself is asked which build it holds, not only the folder it was made from.
            node e2e/app/lost-tap-prepare.mjs "$BUILD" "$PRODUCTS/App.app/public" | tee -a build-info.txt
            node e2e/app/fix-first.mjs "$PRODUCTS/App.app/public" | tee -a build-info.txt
            tar -czf "app-$BUILD.tgz" -C "$PRODUCTS" App.app
          done
      - uses: actions/upload-artifact@v4
        with:
          name: apps
          path: |
            app-as-it-is.tgz
            app-mended.tgz
            build-info.txt
"""
built = '(' + ' || '.join(f"needs.{b}.result == 'success'" for b in builds) + ')'
more = [a for a in sys.argv[3:] if not a.startswith('label=')]
suffix = next((a[6:] for a in sys.argv[3:] if a.startswith('label=')), '')
plans = dict(a.split('=', 1) for a in more if '=' in a)
for kind in plans or more or ('mini', 'iphone'):
    PLAN = ''
    if kind in plans:
        mended, as_it_is = plans[kind].split('|')
        PLAN = f'\n      FIRST: mended\n      LABEL_MORE: "{suffix}"\n      PLAN_MENDED: "{mended}"\n      PLAN_AS: "{as_it_is}"'
    tries = [f'{kind}-{i}' for i in range(1, TRIES + 1)]
    for i, name in enumerate(tries):
        cond = f'{retry(tries[i - 1])} && {built}' if i else f'always() && {built}'
        out += head(name, builds + tries[i - 1:i] if i else builds, cond, 'xcode-27', 355)
        out += f"""    env:
      CHECKPOINT_URL: https://x-access-token:${{{{ github.token }}}}@github.com/${{{{ github.repository }}}}.git
      XCODE_VERSION: "27.2"{PLAN}
    steps:
{SETUP}      - name: Xcode 27 for the test tool, and the newest iOS 27 that it can run
        run: |
          export DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer
          e2e/app/xcode27-pick.sh
          [ -d "$DEVELOPER_DIR" ] || DEVELOPER_DIR=$(xcode-select -p)
          echo "DEVELOPER_DIR=$DEVELOPER_DIR" >> "$GITHUB_ENV"
          xcodebuild -version | tee xcode.txt; sw_vers | tee -a xcode.txt
          xcrun simctl list runtimes | tee -a xcode.txt
          if grep -q "^iOS 27.2 " xcode.txt; then echo "SIM_RUNTIME=27.2" >> "$GITHUB_ENV"; else echo "SIM_RUNTIME=27" >> "$GITHUB_ENV"; fi
      - uses: actions/download-artifact@v4
        with:
          name: apps
      - name: Touch "Let's go!" in the simulator
        timeout-minutes: 335
        run: e2e/app/lost-tap-play.sh {kind}
      - name: The result, and all of it on the results branch
        if: always()
        run: |
          mkdir -p out/lost-tap-{kind}{suffix}
          cp xcode.txt build-info.txt out/lost-tap-{kind}{suffix}/ || true
          e2e/app/lost-tap-play.sh {kind} publish
"""
with open(target, 'w') as f:
    f.write(out)
