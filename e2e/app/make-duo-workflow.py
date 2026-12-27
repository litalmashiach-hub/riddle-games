"""TEST ONLY (task GJWSB). Writes the workflow of the iPhone Duo play: one Mac at a time, with up to three asks for it.
The app is the one that run <from_run> built from <commit> with Xcode 26.6; it is played on an xcode-27 Mac.
  python3 make-duo-workflow.py <commit> <branch> <run whose app is taken> <label> <rounds, joined by +> <file to write>"""
import json, sys
commit, branch, from_run, label, rounds, target = sys.argv[1:7]
plan = json.dumps(dict(label=label, sim='iPhone Duo', levels='none', orient='-', flags=f'fps=6 duo-play={rounds}'))
out = f"""name: QA iPhone Duo play (test only, GJWSB)

# TEST ONLY, never for merging. The launch version {commit}, built unsigned with Xcode 26.6 for the simulator by run {from_run},
# played by real touches on a simulated iPhone Duo that is folded and opened during play. One Mac at a time.
# Results go to the branch <this branch>-out. No secrets, no signing.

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
# With a run's id as the last word, no Mac is asked for until that run of mine has ended (a small Linux job waits for it).
after = sys.argv[7] if len(sys.argv) > 7 else ''
if after:
    out += f"""  wait:
    runs-on: ubuntu-latest
    timeout-minutes: 180
    steps:
      - env:
          GH_TOKEN: ${{{{ github.token }}}}
        run: |
          until [ "$(gh api repos/${{{{ github.repository }}}}/actions/runs/{after} --jq .status)" = "completed" ]; do sleep 60; done
"""
for i in (1, 2, 3):
    out += f"  duo-{i}:\n"
    if i > 1:
        p = f'duo-{i-1}'
        out += f"    needs: [{p}]\n    if: ${{{{ always() && needs.{p}.result != 'success' && needs.{p}.result != 'skipped' && needs.{p}.outputs.started != 'true' }}}}\n"
    elif after:
        out += "    needs: [wait]\n"
    out += f"""    runs-on: xcode-27
    timeout-minutes: 355
    outputs:
      started: ${{{{ steps.mac.outputs.started }}}}
    env:
      CHECKPOINT_URL: https://x-access-token:${{{{ github.token }}}}@github.com/${{{{ github.repository }}}}.git
      XCODE_VERSION: "27.2"
      PLAN: '{plan}'
    steps:
      - id: mac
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
      - name: Xcode 27 for the test tool, and the newest iOS 27 that it can run
        run: |
          export DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer
          ls -d /Applications/Xcode* | tee xcode.txt
          e2e/app/xcode27-pick.sh
          [ -d "$DEVELOPER_DIR" ] || DEVELOPER_DIR=$(xcode-select -p)
          echo "DEVELOPER_DIR=$DEVELOPER_DIR" >> "$GITHUB_ENV"
          node --version | tee -a xcode.txt
          xcodebuild -version | tee -a xcode.txt; sw_vers | tee -a xcode.txt
          xcrun simctl list runtimes | tee -a xcode.txt
          if xcrun simctl list runtimes | grep -q "^iOS 27.2 "; then echo "SIM_RUNTIME=27.2" >> "$GITHUB_ENV"; else echo "SIM_RUNTIME=27" >> "$GITHUB_ENV"; fi
      - uses: actions/download-artifact@v4
        with:
          name: app
          run-id: {from_run}
          github-token: ${{{{ github.token }}}}
      - name: Play in the simulator
        timeout-minutes: 330
        run: e2e/app/ipad-job.sh
      - name: What happened
        if: always()
        run: grep -E "DUO|calibration|ERROR|stopped|done:" "out/{label}/run-log.txt" | cut -c1-700 || true
      - name: Keep the results on the results branch
        if: always()
        run: |
          mkdir -p out/{label}
          cp xcode.txt build-info.txt out/{label}/ || true
          e2e/app/ipad-job.sh publish
"""
open(target, 'w').write(out)
