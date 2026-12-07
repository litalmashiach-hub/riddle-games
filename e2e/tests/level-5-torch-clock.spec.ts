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
    for (const [i, move] of level.moves.entries()) {
      await page.evaluate((m) => window.__riddle!.getState().play(m), move);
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
        await page.waitForTimeout(120);
      }
    }
    expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('won');
    expect(looks).toBeGreaterThan(level.moves.length * 5);
    // Where they can, the labels step off the clock altogether.
    console.log(`level 5 at ${view.width} by ${view.height}: ${touching} of ${looks} looks had a label touching the clock`);
  });
}
