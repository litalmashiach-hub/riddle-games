import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, test, waitForSession } from './fixtures';

/**
 * The rules card's right-hand side, at the sizes of an iPhone held sideways (667 by 375 and 852 by 393), with
 * the standard text size:
 * - every level's line on three stars shows without scrolling, as the first look at a level should tell the goal
 *   (the newcomer walk found level 12's below the fold on the small iPhone, with a "more" mark);
 * - a line on keys (levels 15 and 24: "Arrow keys or WASD work too.") shows only where a keyboard is likely, never
 *   on a phone used by touch alone, where it would speak of keys the player doesn't have (apps/web/src/keyboard.ts).
 */

const KEY_LINE = 'Arrow keys or WASD work too.';
const KEY_LEVELS = LEVELS.filter((level) => level.number === 15 || level.number === 24);

async function openRules(page: Page, id: string, title: string) {
  await page.goto(`?all&debug&quality=low#/level/${id}`);
  await waitForSession(page, id);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: "Let's go!" })).toBeVisible();
  // The card springs in; let it land.
  await page.waitForTimeout(800);
}

test('every level\'s rules card shows its line on three stars without scrolling', async ({ page }) => {
  test.setTimeout(LEVELS.length * 20_000);
  const size = page.viewportSize()!;
  const faults: string[] = [];
  for (const level of LEVELS) {
    await openRules(page, level.id, level.title);
    const howTo = page.getByTestId('rules-how-to');
    const fit = await howTo.evaluate((box) => {
      const star = box.lastElementChild!.getBoundingClientRect();
      return { hidden: box.scrollHeight - box.clientHeight, starBottom: star.bottom, boxBottom: box.getBoundingClientRect().bottom, text: box.lastElementChild!.textContent };
    });
    if (fit.hidden > 1 || fit.starBottom > fit.boxBottom + 1 || fit.starBottom > size.height) {
      faults.push(`level ${level.number}: "${fit.text}" is ${Math.round(fit.hidden)} points below the fold`);
    }
    if (await page.getByTestId('rules-how-to-more').isVisible()) {
      const shown = await page.getByTestId('rules-how-to-more').evaluate((e) => getComputedStyle(e).opacity !== '0');
      if (shown) faults.push(`level ${level.number}: the "more" mark shows under the how-to box`);
    }
  }
  expect(faults).toEqual([]);
});

test('level 12\'s rules card says what its 4 moves count', async ({ page }) => {
  const level = LEVELS.find((l) => l.number === 12)!;
  await openRules(page, level.id, level.title);
  const star = page.getByText('Solve it in 4 moves (3 weighings and 1 naming), with no hint, for three stars.');
  await expect(star).toBeInViewport({ ratio: 1 });
});

for (const level of KEY_LEVELS) {
  test(`level ${level.number}: no line on keys on a phone used by touch alone, until a key is pressed`, async ({ page }) => {
    await openRules(page, level.id, level.title);
    expect(await page.evaluate(() => matchMedia('(any-pointer: fine)').matches), 'the test plays a touch-only phone').toBe(false);
    await expect(page.getByTestId('rules-how-to')).toContainText('Tap a glowing arrow');
    await expect(page.getByText(KEY_LINE)).toHaveCount(0);
    // A keyboard joined to the phone or iPad: the first key shows the line at once. (Shift moves nothing in the level.)
    await page.keyboard.press('Shift');
    await expect(page.getByText(KEY_LINE)).toBeVisible();
    await expect(page.getByTestId('rules-how-to').locator('p').last()).toBeInViewport({ ratio: 1 });
  });

  test(`level ${level.number}: the line on keys shows with a mouse or trackpad`, async ({ browser, baseURL }) => {
    // The runner hands a new context the project's touch settings: a computer's are set here, with no touch.
    const context = await browser.newContext({ baseURL, viewport: test.info().project.use.viewport!, hasTouch: false, isMobile: false, serviceWorkers: 'block' });
    const page = await context.newPage();
    try {
      await openRules(page, level.id, level.title);
      expect(await page.evaluate(() => matchMedia('(any-pointer: fine)').matches), 'the test plays a computer').toBe(true);
      await expect(page.getByText(KEY_LINE)).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
