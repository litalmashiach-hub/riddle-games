"""TEST ONLY (task 7pJS7). Writes the workflow of the plays of 931fbc1: the app with the kit, built with Xcode 26.6; the store
archive of the same game with #377's tools and fake release values; and four plays on iOS 26.5. Two lanes, so at most two
Macs are asked for at a time. GitHub drops a job that waits 15 minutes for a Mac, so each job has more tries, each taken only
if the one before never got a Mac. A job that ran and failed isn't tried again.
  python3 make-workflow.py <branch> <file to write> <commit of the build branch> [plays only, with the app of this run id]"""
import json, sys
branch, target, store = sys.argv[1:4]
from_run = sys.argv[4] if len(sys.argv) > 4 else ''
TRIES = 8
SE, PM = 'iPhone SE (3rd generation)', 'iPhone 17 Pro Max'
base = 'fps=6 card-play hint-look=false replays'
PLAYS = {
    'se-low': dict(label='iphone-se-1-17', sim=SE, levels='1-17', flags=base + ' probe5=6 reopen-play=sample+random'),
    'pm-high': dict(label='iphone-pro-max-18-35', sim=PM, levels='18-35', flags=base),
    'pm-low': dict(label='iphone-pro-max-1-17', sim=PM, levels='1-17', flags=base + ' probe5=6 reopen-play=sample+random'),
    'se-high': dict(label='iphone-se-18-35', sim=SE, levels='18-35', flags=base),
    # Level 12 alone in the app of e83737c (the same files as dfe62e1), from its own run: what the repaired version is compared with.
    'se-old12': dict(label='iphone-se-12-e83737c', sim=SE, levels='12', flags=base, app_run='52044558318'),
    'pm-old12': dict(label='iphone-pro-max-12-e83737c', sim=PM, levels='12', flags=base, app_run='52044558318'),
}
LANES = [['se-low', 'pm-high', 'se-old12'], ['pm-low', 'se-high', 'pm-old12']]
out = f"""name: QA app play 931fbc1 (test only, 7pJS7)

# TEST ONLY, never for merging. The launch version with the repair of level 12 (931fbc1) and the iPhone tools of #377 (a9cdc77),
# with test tools on top, built unsigned with Xcode 26.6 and played by real touches on simulated iPhones with iOS 26.5.
# Beside it the same game is built and archived for the store, unsigned, with fake release values. At most two Macs at a time.
# Results go to the branch <this branch>-out. No secrets, no signing, nothing goes to Apple.

on:
  push:
    branches: ['{branch}']

permissions:
  contents: read

env:
  OUT_BRANCH: ${{{{ github.ref_name }}}}-out
  DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer

jobs:
"""


def setup(ref='', cache=True):
    s = '''      - id: mac
        run: echo "started=true" >> "$GITHUB_OUTPUT"
      - uses: actions/checkout@v4
        with:
          fetch-depth: 10
'''
    s += f'          ref: {ref}\n' if ref else ''
    s += '''      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
'''
    s += '          cache: pnpm\n' if cache else ''
    return s + '      - run: pnpm install --frozen-lockfile\n'


def retry(prev):
    return f"always() && needs.{prev}.result != 'success' && needs.{prev}.result != 'skipped' && needs.{prev}.outputs.started != 'true'"


def head(name, needs, cond, minutes, write=False):
    s = f"  {name}:\n"
    if needs:
        s += f"    needs: [{', '.join(needs)}]\n"
    if cond:
        s += f"    if: ${{{{ {cond} }}}}\n"
    s += f"    runs-on: macos-26\n    timeout-minutes: {minutes}\n"
    if write:
        s += "    permissions:\n      contents: write\n      actions: read\n"
    return s + "    outputs:\n      started: ${{ steps.mac.outputs.started }}\n"


XCODE = '''      - name: This Mac and Xcode 26.6
        run: |
          git log -5 --format='%H tree %T %s'
          echo "ImageOS=$ImageOS ImageVersion=$ImageVersion"; sw_vers; uname -m
          test -d "$DEVELOPER_DIR"; sudo xcode-select -s "$DEVELOPER_DIR"
          xcodebuild -version > xcode.txt; cat xcode.txt; grep -qx "Xcode 26.6" xcode.txt
          xcrun simctl list runtimes
'''
NO_SW = '''      - name: The app content has no service worker
        run: |
          test -f apps/mobile/ios/App/App/public/index.html
          test ! -e apps/mobile/ios/App/App/public/sw.js
          if grep -rl "sw.js" apps/mobile/ios/App/App/public; then exit 1; fi
'''


def names(stem):
    return [f'{stem}-{i}' for i in range(1, TRIES + 1)]


builds, sims, archives = ([] if from_run else names(s) for s in ('build', 'sim', 'archive'))


def tries(stem_names, first_needs, first_cond, minutes, steps, write=False):
    global out
    for i, n in enumerate(stem_names):
        out += head(n, [stem_names[i - 1]] if i else first_needs, retry(stem_names[i - 1]) if i else first_cond, minutes, write) + steps


tries(builds, [], '', 60, '    steps:\n' + setup() + XCODE + '''      - name: App content with the read-only test hooks, synced into the iOS project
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
          plutil -p $APP/Info.plist
          tar -czf app.tgz -C build/ios/Build/Products/Release-iphonesimulator App.app
      - name: The blank-screen fix stands before React in the built app
        run: node e2e/app/fix-first.mjs build/ios/Build/Products/Release-iphonesimulator/App.app/public
      - uses: actions/upload-artifact@v4
        with:
          name: app
          path: app.tgz
''')

ENV = '''    env:
      PROJECT: apps/mobile/ios/App/App.xcodeproj
      DERIVED: build/ios
      IDENTITY: apps/mobile/ios/AppIdentity.xcconfig
      ARCHIVE: build/testflight/App.xcarchive
'''
tries(sims, [], '', 45, ENV + '    steps:\n' + setup(store) + XCODE + '''      - name: Build the app content and sync Capacitor
        run: pnpm ios:sync
''' + NO_SW + '''      - name: Build for the simulator (Debug and Release)
        run: |
          set -o pipefail
          for c in Debug Release; do
            xcodebuild -project "$PROJECT" -scheme App -configuration $c -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \\
              -derivedDataPath "$DERIVED" CODE_SIGNING_ALLOWED=NO build | tail -n 30
          done
      - name: The blank-screen fix stands before React in both built apps
        run: |
          for c in Debug Release; do node apps/mobile/scripts/fix-first.mjs "$DERIVED/Build/Products/$c-iphonesimulator/App.app/public"; done
      - name: Run in an iPhone simulator, still running after 40 s, and a small preview in the log
        timeout-minutes: 15
        run: |
          set -euxo pipefail
          APP="$DERIVED/Build/Products/Release-iphonesimulator/App.app"; plutil -p "$APP/Info.plist"
          BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
          UDID="$(xcrun simctl list devices available -j | python3 -c '
          import json, sys
          for r, ds in sorted(json.load(sys.stdin)["devices"].items(), reverse=True):
              for d in ds:
                  if "iOS-26-5" in r and d["name"].startswith("iPhone 17"): print(r, d["name"], file=sys.stderr); print(d["udid"]); sys.exit(0)
          ')"
          test -n "$UDID"
          xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID"; xcrun simctl install "$UDID" "$APP"; xcrun simctl launch "$UDID" "$BUNDLE_ID"
          sleep 40
          xcrun simctl spawn "$UDID" launchctl list | grep -F "$BUNDLE_ID"
          xcrun simctl io "$UDID" screenshot "$RUNNER_TEMP/map.png"
          sips -s format jpeg -s formatOptions 55 -Z 900 "$RUNNER_TEMP/map.png" --out "$RUNNER_TEMP/preview.jpg" >/dev/null
          set +x; echo "-----BEGIN PREVIEW-----"; base64 -i "$RUNNER_TEMP/preview.jpg" | fold -w 120; echo "-----END PREVIEW-----"
''')

# The steps of #377's testflight.yml in check mode, up to the unsigned archive: no package cache, as there.
tries(archives, sims, 'always()', 60, ENV + '      RELEASE: "1"\n    steps:\n' + setup(store, cache=False) + XCODE + '''      - name: A build number for the test archive
        run: |
          sed -i '' "s/^APP_BUILD = .*/APP_BUILD = ${{ github.run_number }}/" "$IDENTITY"
          grep -E '^APP_(BUNDLE_ID|DISPLAY_NAME|VERSION|BUILD) =' "$IDENTITY"
          echo "BUNDLE_ID=$(sed -n 's/^APP_BUNDLE_ID = //p' "$IDENTITY")" >> "$GITHUB_ENV"
          echo "BUILD_NUMBER=${{ github.run_number }}" >> "$GITHUB_ENV"
      - name: Test the game (RELEASE=1)
        run: |
          set -o pipefail
          pnpm test 2>&1 | tail -n 12
      - name: Build the app content and sync Capacitor (RELEASE=1)
        run: pnpm ios:sync
''' + NO_SW + '''      - name: Fetch the Swift packages
        run: |
          for try in 1 2 3; do
            if xcodebuild -project "$PROJECT" -scheme App -resolvePackageDependencies; then exit 0; fi
            echo "::warning::Fetching the Swift packages failed (try $try of 3)."; sleep $(( try * 20 ))
          done
          exit 1
      - name: Archive for the App Store, unsigned (check mode)
        run: |
          set -o pipefail
          xcodebuild -project "$PROJECT" -scheme App -configuration Release \\
            -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" \\
            CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \\
            archive | tail -n 40
      - name: Check the archive (check mode)
        run: |
          PLIST="$ARCHIVE/Products/Applications/App.app/Info.plist"
          test -f "$PLIST"
          for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion ITSAppUsesNonExemptEncryption DTXcode DTXcodeBuild DTSDKName; do
            echo "$key: $(/usr/libexec/PlistBuddy -c "Print :$key" "$PLIST")"
          done
          test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$PLIST")" = "$BUILD_NUMBER"
          test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$PLIST")" = "$BUNDLE_ID"
          test -f "$ARCHIVE/Products/Applications/App.app/PrivacyInfo.xcprivacy"
      - name: The blank-screen fix stands before React in the archived app
        run: node apps/mobile/scripts/fix-first.mjs "$ARCHIVE/Products/Applications/App.app/public"
      - name: Read the archive against App Store Connect's upload checks (test only)
        run: apps/mobile/scripts/store-archive-inspect.sh "$ARCHIVE"
''')

built = '(' + ' || '.join(f"needs.{b}.result == 'success'" for b in builds) + ')'
for lane in LANES:
    before = [] if lane is LANES[0] else archives
    for short in lane:
        p = PLAYS[short]
        label = p['label']
        run_id = p.pop('app_run', from_run)
        source = f"\n          run-id: {run_id}\n          github-token: ${{{{ github.token }}}}" if run_id else ''
        plan = json.dumps({**p, 'orient': '-'})
        first = f'always() && {built}' if builds else ('always()' if before else '')
        tries(names(short), builds + before, first, 330, f"""    env:
      CHECKPOINT_URL: https://x-access-token:${{{{ github.token }}}}@github.com/${{{{ github.repository }}}}.git
      SIM_RUNTIME: "26.5"
      PLAN: '{plan}'
    steps:
{setup()}{XCODE}      - uses: actions/download-artifact@v4
        with:
          name: app{source}
      - name: Play {label}
        timeout-minutes: 300
        run: e2e/app/ipad-job.sh
      - name: What happened
        if: always()
        run: e2e/app/ipad-job.sh summary || true
      - name: Keep the results on the results branch
        if: always()
        run: |
          mkdir -p out/{label}
          cp xcode.txt out/{label}/ || true
          e2e/app/ipad-job.sh publish
""", write=True)
        before = names(short)
open(target, 'w').write(out)
