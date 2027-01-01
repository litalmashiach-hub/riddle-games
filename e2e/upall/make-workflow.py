# TEST ONLY (PBzn1, from XirwB's). Writes .github/workflows/all-repairs-safari-PBzn1.yml.
# make-workflow.py <lane>:<minutes>:<ios,ios,...> ...   Each system in the list is one try; a try starts only if the ones before never got a Mac.
import pathlib, sys
HEAD = '''name: All saved repairs in Safari (test only, PBzn1)

# TEST ONLY, never for merging. Written by e2e/upall/make-workflow.py. Builds the first update (5b59ad5) with all its saved repairs on ("new") and
# without them ("base"), and plays them by touch in Mobile Safari on simulated iPhones. GitHub drops a job that has waited 15 minutes for a Mac,
# so each lane has several tries, each taken only if the ones before never got a Mac. Results go to the branch
# test/all-repairs-safari-out-PBzn1. No signing, no secrets.

on:
  push:
    branches: ['test/all-repairs-safari-PBzn1']

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - name: Build the version with the repairs and the one without
        run: |
          set -euo pipefail
          mkdir -p "$RUNNER_TEMP/sites"
          for p in new:931879ecaa9ac9bbac36d2d02c007caec2838f9e base:5b59ad5b6f8a27c1e5e8afcc503bc3d1391c434b; do
            v=${p%%:*}; c=${p##*:}
            git worktree add --detach "$RUNNER_TEMP/$v" "$c"
            (cd "$RUNNER_TEMP/$v" && pnpm install --frozen-lockfile && pnpm build)
            cp -R "$RUNNER_TEMP/$v/apps/web/dist" "$RUNNER_TEMP/sites/$v"
            echo "$v $c tree $(git -C "$RUNNER_TEMP/$v" rev-parse 'HEAD^{tree}') files $(cd "$RUNNER_TEMP/sites/$v" && find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64)" | tee -a "$RUNNER_TEMP/sites/HASHES.txt"
          done
          tar -czf sites.tgz -C "$RUNNER_TEMP/sites" .
      - uses: actions/upload-artifact@v4
        with:
          name: sites
          path: sites.tgz
'''
LANE = '''  %(lane)s-%(n)d:
    needs: [%(needs)s]
%(cond)s    runs-on: %(run)s
    timeout-minutes: %(most)d
    outputs:
      ran: ${{ steps.ran.outputs.ran }}
    env:
      IOS: '%(ios)s'
      LANE: %(lane)s
      OUT_BRANCH: test/all-repairs-safari-out-PBzn1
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
      - name: Play in Mobile Safari
        timeout-minutes: %(minutes)d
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
MACS = {'26-5': 'macos-26', '15-5': 'macos-26', '27-2': 'xcode-27'}
y = HEAD
for arg in sys.argv[1:]:
    lane, minutes, systems = arg.split(':')
    for n, ios in enumerate(systems.split(','), 1):
        b = f'{lane}-{n - 1}'
        cond = '' if n == 1 else "    if: ${{ always() && needs.build.result == 'success' && needs.%s.result != 'success' && needs.%s.result != 'skipped' && needs.%s.outputs.ran != 'yes' }}\n" % (b, b, b)
        y += LANE % {'lane': lane, 'n': n, 'needs': 'build' if n == 1 else f'build, {b}', 'cond': cond, 'run': MACS[ios], 'ios': ios, 'minutes': int(minutes), 'most': int(minutes) + 20}
p = pathlib.Path(__file__).resolve().parents[2] / '.github/workflows/all-repairs-safari-PBzn1.yml'
p.write_text(y)
print(p, len(y))
