# TEST ONLY (XirwB). Writes .github/workflows/ios-15-XirwB.yml: each lane has three tries, each taken only if the ones before never got a Mac.
import pathlib
HEAD = '''name: The website on iOS 15 (test only, XirwB)

# TEST ONLY, never for merging. Written by e2e/upall/make-workflow.py. Opens every level of the website in Safari on a simulated iPhone with
# iOS 15.5: the version that waits (9540113), today's website (b640272), and the first update (5b59ad5) with its saved repairs and the one
# for levels 19 and 28, which are also won by touch. GitHub drops a job that has waited 15 minutes for a Mac, so each lane has three tries.
# Results go to the branch test/ios-15-out-XirwB. No signing, no secrets.

on:
  push:
    branches: ['test/ios-15-XirwB']

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - name: Build the websites
        run: |
          set -euo pipefail
          mkdir -p "$RUNNER_TEMP/sites"
          u=5b59ad5b6f8a27c1e5e8afcc503bc3d1391c434b
          for p in launch:9540113d66edee2327200e9a160df9e212ce28f6 live:b640272b58ede8510a34b63d44a8897173284736 base:$u alone:$u patched:$u; do
            v=${p%%:*}; c=${p##*:}
            git worktree add --detach "$RUNNER_TEMP/$v" "$c"
            if [ "$v" = alone ]; then git -C "$RUNNER_TEMP/$v" apply "$PWD/e2e/upall/saved/12-ios-15-canvas.patch"; fi
            if [ "$v" = patched ]; then for f in "$PWD"/e2e/upall/saved/*.patch; do git -C "$RUNNER_TEMP/$v" apply "$f"; done; fi
            (cd "$RUNNER_TEMP/$v" && pnpm install --frozen-lockfile && pnpm build)
            cp -R "$RUNNER_TEMP/$v/apps/web/dist" "$RUNNER_TEMP/sites/$v"
            echo "$v $c $(cd "$RUNNER_TEMP/sites/$v" && find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64)" | tee -a "$RUNNER_TEMP/sites/HASHES.txt"
          done
          (cd e2e/upall/saved && sha256sum *.patch) | tee -a "$RUNNER_TEMP/sites/HASHES.txt"
          tar -czf sites.tgz -C "$RUNNER_TEMP/sites" .
      - uses: actions/upload-artifact@v4
        with:
          name: sites
          path: sites.tgz
'''
LANE = '''  %(lane)s-%(n)d:
    needs: [%(needs)s]
%(cond)s    runs-on: macos-26
    timeout-minutes: 300
    outputs:
      ran: ${{ steps.ran.outputs.ran }}
    env:
      LANE: %(lane)s
      OUT_BRANCH: test/ios-15-out-XirwB
      CHECKPOINT_URL: https://x-access-token:${{ github.token }}@github.com/${{ github.repository }}.git
    steps:
      - id: ran
        run: echo ran=yes >> "$GITHUB_OUTPUT"
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: pnpm install --frozen-lockfile --ignore-scripts
      - uses: actions/download-artifact@v4
        with:
          name: sites
      - name: Open and play in Safari
        timeout-minutes: 280
        run: e2e/upall/job.sh
      - name: What happened
        if: always()
        run: cat "out/$LANE/"*-log.txt | cut -c1-900 || true
      - name: Keep the results on the results branch
        if: always()
        run: |
          pkill -f checkpoint-loop || true
          sleep 5
          e2e/upall/publish-out.sh "out/$LANE" "$LANE" "results of run $GITHUB_RUN_ID" final
'''
y = HEAD
for lane in 'ab':
    for n in (1, 2, 3):
        b = f'{lane}-{n - 1}'
        cond = '' if n == 1 else "    if: ${{ always() && needs.build.result == 'success' && needs.%s.result != 'success' && needs.%s.result != 'skipped' && needs.%s.outputs.ran != 'yes' }}\n" % (b, b, b)
        y += LANE % {'lane': lane, 'n': n, 'needs': 'build' if n == 1 else f'build, {b}', 'cond': cond}
p = pathlib.Path(__file__).resolve().parents[2] / '.github/workflows/ios-15-XirwB.yml'
p.write_text(y)
print(p)
