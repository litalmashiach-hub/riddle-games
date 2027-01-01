import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, savedStars, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { SYSTEM_BODY, setSystemBodySize } from '../../textFit';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { PLAYERS } from '../players';

/**
 * Level 12 on a low page with the buttons' panel at the bottom: a small phone held upright under a browser's bars,
 * or a window a little over 500 high. The line that names the coins on each pan had made the panel higher there, and it
 * lay over coins 7 to 12 once coins were on the pans: in Chromium with a page of 375 by 547 or 553, 360 by 560, 700 by
 * 510 or 759 by 501, the level could not be won by touch (lowPage in levels/12-twelve-coins/src/Scene.tsx). That was
 * seen in test browsers at those page sizes, not on a phone.
 *
 * The level is won by touches at each size, and before each touch on the scene, also with coins on both pans, no coin may
 * lie under the panel. On a page with room the line keeps its place over the buttons.
 * At the largest text size the buttons stand in a column beside the coins (GROWN_CSS). That layout never had the fault;
 * its case holds that it keeps the line in its own left column. Pages up to 479 wide and lower than 540 take the same
 * columns at any text size (LOWEST_UPRIGHT): there the short panel still lay over the front coins, and from 500 high down
 * the layout of a phone held sideways put the buttons over the coins on the right. In Chromium 360 by 512, 375 by 499
 * and 320 by 449 could not be won by touch.
 * Sideways, on the lowest page there is (568 by 256), the same line pushed "Weigh" down under the Hint button.
 * Run in the `iphone-landscape` project only: the test sets its page.
 */
const level = LEVELS.find((l) => l.id === 'twelve-coins')!;
const LOW: { name: string; width: number; height: number; body?: number; sideways?: true }[] = [
  { name: 'a small page held upright', width: 375, height: 547 },
  { name: 'another height of the same, at the largest text size', width: 375, height: 553, body: SYSTEM_BODY.ax5 },
  { name: 'a small phone upright in Chrome', width: 360, height: 560 },
  { name: 'the narrowest phone', width: 320, height: 560 },
  { name: 'a wide phone, very low', width: 430, height: 540 },
  { name: 'a small phone upright, lower still', width: 360, height: 512 },
  { name: 'upright, low enough for the layout of a phone held sideways', width: 375, height: 499 },
  { name: 'the narrowest phone upright, very low', width: 320, height: 449 },
  { name: 'a low window', width: 700, height: 510 },
  { name: 'the widest with the buttons at the bottom, and the lowest', width: 759, height: 501 },
  { name: 'the narrowest phone turned sideways in a browser', width: 568, height: 256, sideways: true },
];

/**
 * The least room between a coin and the buttons' panel, below it or beside it, in points: below 0, the panel lies over a
 * coin. The same for the left column, beside the coin or above it, where the page has one.
 */
const roomAtPanel = (page: Page) =>
  page.evaluate(() => {
    const panel = document.querySelector('.tc-controls > div')!.getBoundingClientRect();
    const column = document.querySelector('.tc-left')?.getBoundingClientRect();
    const coins = window.__taps.targets().filter((t) => t.handlers.includes('onClick') && t.visible && t.drawn);
    return Math.min(
      ...coins.flatMap(({ drawn: d }) => [
        Math.max(panel.top - d!.y1, panel.left - d!.x1),
        column ? Math.max(d!.x0 - column.right, d!.y0 - column.bottom) : Infinity,
      ]),
    );
  });

/** Taps on the scene that also read the room at the panel before each one, so with every number of coins on the pans. */
class WatchedTaps extends Taps {
  least = Infinity;
  override async tapAt(...at: Parameters<Taps['tapAt']>) {
    this.least = Math.min(this.least, await roomAtPanel(this.page));
    return super.tapAt(...at);
  }
}

async function open(page: Page, width: number, height: number, body: number) {
  test.skip(test.info().project.name !== 'iphone-landscape', 'the test sets its page');
  await page.setViewportSize({ width, height });
  await setSystemBodySize(page, body);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new WatchedTaps(page, level, { width, height });
  await PLAYERS[level.id].setup?.(taps);
  return taps;
}

for (const { name, width, height, body = SYSTEM_BODY.standard, sideways } of LOW)
  test(`level 12 at ${width} by ${height} (${name}): won by touches`, async ({ page, faults }) => {
    const taps = await open(page, width, height, body);
    for (const [i, move] of level.moves.entries()) {
      taps.step = i + 1;
      await PLAYERS[level.id].move(taps, move, (await taps.snapshot()).state, i);
      await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, i + 1, { timeout: 12_000 });
      await waitIdle(page);
    }
    expect((await taps.snapshot()).moves).toHaveLength(level.moves.length);
    await expect.poll(async () => (await savedStars(page))[level.id], { timeout: 20_000 }).toBe(3);
    // Sideways the buttons stand beside the coins, not below them.
    if (!sideways) expect(taps.least, 'room between the front coins and the panel, in points').toBeGreaterThan(0);
    expectClean(faults);
  });

test('level 12 on a page with room (390 by 664): the line that names the coins on each pan stays over the buttons', async ({ page, faults }) => {
  const taps = await open(page, 390, 664, SYSTEM_BODY.standard);
  await taps.tapWorld([-2, 0.95, 1.15], 'coin 1 on the table');
  await expect(page.locator('.tc-controls .tc-pans')).toHaveText('Left: 1 · Right: none');
  await expect(page.locator('.tc-ledger')).toContainText('Weighing 1');
  expectClean(faults);
});
