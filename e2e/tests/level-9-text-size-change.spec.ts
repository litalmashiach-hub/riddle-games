import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 9 (Bridge of Five) with the text size changed while the level is open, as a player can from Control Centre.
 *
 * Grown past the compact size, the lantern clock stands apart under the top bar; at smaller sizes it sits in the Cross
 * row. The level's blank-label repair rebuilds its labels when one that should be showing is missing. When the text
 * was made smaller, the clock went back into the row, but the repair still waited for the clock standing apart: it
 * rebuilt the Cross row and the clock ten times over about 30 seconds, and was then spent for the rest of the level.
 *
 * Here the level opens at the largest size, the setting is lowered to the standard size and raised again, and each
 * time the clock must stand where that size puts it, with the Cross row and the clock drawn once and left alone: not
 * one of them may be taken off the page and built again over the next 9 seconds (the repair acts on a label missing
 * at two checks in a row, 1.5 seconds apart).
 */

const level = LEVELS.find((l) => l.id === 'bridge-five')!;

/** Sets the size the hidden text-size probe wears, as the system setting would, while the page is open. */
function changeTextSize(page: Page, px: number) {
  return page.evaluate((size) => {
    for (const s of document.querySelectorAll('style')) {
      if (s.textContent?.startsWith('[data-text-size-probe]')) s.textContent = `[data-text-size-probe]{font-size:${size}px!important}`;
    }
  }, px);
}

/** Counts every Cross row and lantern clock taken off the page from now on. */
function startCountingRebuilds(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __rebuilt: number };
    w.__rebuilt = 0;
    const watched = '[data-cross-row], [data-testid="lantern-clock"]';
    new MutationObserver((changes) => {
      for (const c of changes) {
        for (const n of c.removedNodes) {
          if (n instanceof Element && (n.matches(watched) || n.querySelector(watched))) w.__rebuilt += 1;
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

const rebuilt = (page: Page) => page.evaluate(() => (window as unknown as { __rebuilt: number }).__rebuilt);
const clockInRow = (page: Page) => page.locator('[data-cross-row] [data-testid="lantern-clock"]');
const clock = (page: Page) => page.getByTestId('lantern-clock');

test('level 9: the text size changed while the level is open moves the clock once, and the labels are not rebuilt', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-small-landscape', 'run once, on the small iPhone, where the clock stands apart when grown');
  await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await page.getByRole('button', { name: "Let's go!" }).click();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  await expect(clock(page)).toBeVisible();
  await expect(clockInRow(page), 'grown, the clock stands apart from the Cross row').toHaveCount(0);
  // Past any early rebuild of the labels as the page settles.
  await page.waitForTimeout(4000);

  await changeTextSize(page, SYSTEM_BODY.standard);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', '1');
  await expect(clockInRow(page), 'at the standard size, the clock is back in the Cross row').toBeVisible();
  await startCountingRebuilds(page);
  await page.waitForTimeout(9000);
  expect(await rebuilt(page), 'Cross rows and clocks rebuilt in the 9 seconds after the text was made smaller').toBe(0);
  await expect(clockInRow(page)).toBeVisible();

  await changeTextSize(page, SYSTEM_BODY.ax5);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  await expect(clockInRow(page), 'grown again, the clock stands apart once more').toHaveCount(0);
  await expect(clock(page)).toBeVisible();
  await startCountingRebuilds(page);
  await page.waitForTimeout(9000);
  expect(await rebuilt(page), 'Cross rows and clocks rebuilt in the 9 seconds after the text was made larger').toBe(0);
  await expect(clock(page)).toBeVisible();
});
