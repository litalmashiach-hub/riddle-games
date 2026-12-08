import { LEVELS } from '../levels';
import { EXPLORERS, MINUTES, NAMES } from '../../levels/05-bridge-and-torch/src/rules';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 5 (Bridge and Torch): the minutes on the torch clock are what a player watches while explorers cross, so
 * no explorer's name label may be drawn over the clock's words, minutes or bar. Mid-bridge the walkers stand just
 * under the clock, and their labels, above their heads, used to pass over it (seen in the app on an iPhone SE and
 * an iPhone Pro Max). The labels now keep off the clock where they can, and the clock lies above them where one
 * can't.
 *
 * The test plays the shortest way through and looks many times during every crossing, at the iPhone size it runs
 * at, and also at the largest iPhone held sideways (956 by 440).
 */

const level = LEVELS.find((l) => l.id === 'bridge-and-torch')!;
/**
 * How often, at the least, the test must have looked while the game was busy with crossings: once every 680 ms of
 * lock. Up to the first update after launch every crossing locked the game for 3.4 s, and the test asked for more
 * than 25 looks over the five (17 s, one per 680 ms). Now a short crossing gives the game back as soon as its walkers
 * are off the bridge (moveMsFor in the level's index.ts), and the floor follows the locks the game really had.
 */
const LOOK_EVERY_MS = 680;
/**
 * Looks the test must have taken during each crossing, the shortest (Pip's, 1.87 s) included: one, so that no crossing
 * goes unseen. Two was too many for Pip's walk with three browsers side by side (2 of 48 runs got only one); the
 * floor above still asks for many looks over all the crossings.
 */
const LOOKS_PER_CROSSING = 1;
const spoken = EXPLORERS.map((e) => `${NAMES[e]}, ${MINUTES[e]} ${MINUTES[e] === 1 ? 'minute' : 'minutes'}`);

interface Look {
  /** Labels drawn over the clock now: their names. */
  over: string[];
  /** Labels whose box meets the clock's, drawn over it or not. */
  touching: number;
}

for (const size of [null, { width: 956, height: 440 }]) {
  test(`level 5: no name label is drawn over the torch clock during a crossing${size ? ` at ${size.width} by ${size.height}` : ''}`, async ({ page }) => {
    if (size) await page.setViewportSize(size);
    await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 4).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await expect(page.getByTestId('torch-clock')).toBeVisible();
    const view = page.viewportSize()!;

    let looks = 0;
    let touching = 0;
    /** How long the game was locked for all the crossings together, as the level sets it for each. */
    let lockedMs = 0;
    for (const [i, move] of level.moves.entries()) {
      lockedMs += await page.evaluate((m) => {
        const session = window.__riddle! as any;
        const before = session.getState().history.at(-1);
        session.getState().play(m);
        const { level: l, history } = session.getState();
        const own = l.moveMsFor?.(m, before, history.at(-1));
        return own == null ? l.moveDurationMs : Math.min(l.moveDurationMs, own);
      }, move);
      let busyLooks = 0;
      // Every 120 ms until the walkers have arrived.
      for (;;) {
        const look: Look = await page.evaluate((names) => {
          /** The z-index the page stacks this element by: its nearest ancestor that has one. */
          const z = (el: Element | null) => {
            for (let e = el; e; e = e.parentElement) {
              const v = getComputedStyle(e).zIndex;
              if (v !== 'auto') return Number(v);
            }
            return 0;
          };
          const clock = document.querySelector('[data-testid="torch-clock"]')!;
          const c = clock.getBoundingClientRect();
          const over: string[] = [];
          let touching = 0;
          for (const name of names) {
            const pill = document.querySelector(`button[aria-label="${name}"] > div`);
            if (!pill) continue;
            const p = pill.getBoundingClientRect();
            if (!p.width || p.right <= c.left || p.left >= c.right || p.bottom <= c.top || p.top >= c.bottom) continue;
            touching++;
            if (z(pill) >= z(clock)) over.push(name);
          }
          return { over, touching };
        }, spoken);
        looks++;
        touching += look.touching;
        expect(look.over, `crossing ${i + 1} at ${view.width} by ${view.height}: no name label is drawn over the torch clock`).toEqual([]);
        const busy = await page.evaluate(() => window.__riddle!.getState().busy);
        if (!busy) break;
        busyLooks++;
        await page.waitForTimeout(120);
      }
      expect(busyLooks, `crossing ${i + 1}: looks taken while it played`).toBeGreaterThanOrEqual(LOOKS_PER_CROSSING);
    }
    expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('won');
    expect(looks, `looks over ${lockedMs} ms of crossings`).toBeGreaterThan(lockedMs / LOOK_EVERY_MS);
    // Where they can, the labels step off the clock altogether.
    console.log(`level 5 at ${view.width} by ${view.height}: ${touching} of ${looks} looks had a label touching the clock, over ${lockedMs} ms of crossings`);
  });
}
