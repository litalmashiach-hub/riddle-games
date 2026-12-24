import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 28, Family Portrait (level 19's sliding stones, with a new picture and 80 slides), the way a VoiceOver
 * player plays it: with the moves list (apps/web/src/movesList.ts) alone, never a tap on the 3D scene. The line
 * after each slide says each row of stones by its corner numbers, back row first, and Shelly's patience: every
 * line is checked here against rows written out by hand, not read from the game. Each button is found by its role
 * and spoken name and pressed with the keyboard (Enter on the focused button: the click VoiceOver's double tap
 * makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 28)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** The line for three rows of stones, each written left to right, and the slides left (none once she is asleep). */
const tiles = (back: string, middle: string, front: string, patience: number) =>
  `Back row: ${back}. Middle row: ${middle}. Front row: ${front}.${patience > 0 ? ` Shelly's patience: ${patience}.` : ''}`;

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last slide plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus. */
async function expectUnseen(page: Page) {
  const big = await page.getByTestId('moves-list').evaluate((panel) =>
    [panel, ...panel.querySelectorAll('p, button')]
      .map((e) => ({ what: e.tagName + ' ' + (e.textContent ?? '').slice(0, 30), r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 || r.height > 1)
      .map(({ what, r }) => `${what}: ${Math.round(r.width)} by ${Math.round(r.height)}`),
  );
  expect(big, 'parts of the moves list that take room on the screen').toEqual([]);
}

/** No tap reaches the scene in these tests: any pointer press on the page is counted, and must stay at none. */
async function countPointers(page: Page) {
  await page.evaluate(() => {
    (window as any).__pointers = 0;
    for (const type of ['pointerdown', 'touchstart', 'mousedown'])
      window.addEventListener(type, () => ((window as any).__pointers += 1), { capture: true });
  });
}
const pointers = (page: Page) => page.evaluate(() => (window as any).__pointers as number);

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 28, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 28 won from the moves list alone, every line true after every slide', async ({ page }) => {
  test.slow();
  await open(page);
  await expect(said(page)).toHaveText(tiles('5, 1, gap', '2, 4, 8', '6, 7, 3', 80));
  // The gap starts in the back right corner: only the stone below it and the one to its left can move.
  await expect(moves(page).getByRole('button')).toHaveText(['Slide tile 8 away from you', 'Slide tile 1 right']);

  // The fewest slides, 24, found by a search of its own over the rows as written here, not by the game's solver:
  // 4, 1 and 2 gathered in the back row by slide 13, then the rest turned round into place.
  const steps: [string, string][] = [
    ['Slide tile 1 right', tiles('5, gap, 1', '2, 4, 8', '6, 7, 3', 79)],
    ['Slide tile 4 away from you', tiles('5, 4, 1', '2, gap, 8', '6, 7, 3', 78)],
    ['Slide tile 2 right', tiles('5, 4, 1', 'gap, 2, 8', '6, 7, 3', 77)],
    ['Slide tile 6 away from you', tiles('5, 4, 1', '6, 2, 8', 'gap, 7, 3', 76)],
    ['Slide tile 7 left', tiles('5, 4, 1', '6, 2, 8', '7, gap, 3', 75)],
    ['Slide tile 3 left', tiles('5, 4, 1', '6, 2, 8', '7, 3, gap', 74)],
    ['Slide tile 8 towards you', tiles('5, 4, 1', '6, 2, gap', '7, 3, 8', 73)],
    ['Slide tile 2 right', tiles('5, 4, 1', '6, gap, 2', '7, 3, 8', 72)],
    ['Slide tile 6 right', tiles('5, 4, 1', 'gap, 6, 2', '7, 3, 8', 71)],
    ['Slide tile 5 towards you', tiles('gap, 4, 1', '5, 6, 2', '7, 3, 8', 70)],
    ['Slide tile 4 left', tiles('4, gap, 1', '5, 6, 2', '7, 3, 8', 69)],
    ['Slide tile 1 left', tiles('4, 1, gap', '5, 6, 2', '7, 3, 8', 68)],
    ['Slide tile 2 away from you', tiles('4, 1, 2', '5, 6, gap', '7, 3, 8', 67)],
    ['Slide tile 6 right', tiles('4, 1, 2', '5, gap, 6', '7, 3, 8', 66)],
    ['Slide tile 3 away from you', tiles('4, 1, 2', '5, 3, 6', '7, gap, 8', 65)],
    ['Slide tile 8 left', tiles('4, 1, 2', '5, 3, 6', '7, 8, gap', 64)],
    ['Slide tile 6 towards you', tiles('4, 1, 2', '5, 3, gap', '7, 8, 6', 63)],
    ['Slide tile 3 right', tiles('4, 1, 2', '5, gap, 3', '7, 8, 6', 62)],
    ['Slide tile 5 right', tiles('4, 1, 2', 'gap, 5, 3', '7, 8, 6', 61)],
    ['Slide tile 4 towards you', tiles('gap, 1, 2', '4, 5, 3', '7, 8, 6', 60)],
    ['Slide tile 1 left', tiles('1, gap, 2', '4, 5, 3', '7, 8, 6', 59)],
    ['Slide tile 2 left', tiles('1, 2, gap', '4, 5, 3', '7, 8, 6', 58)],
    ['Slide tile 3 away from you', tiles('1, 2, 3', '4, 5, gap', '7, 8, 6', 57)],
    ['Slide tile 6 away from you', 'Solved in 24 slides!'],
  ];
  for (const [i, [name, after]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after slide ${i + 1}, ${name}`).toHaveText(after);
    if (i < steps.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} slides?, best 24$`) }), 'the move counter').toHaveCount(1);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
  }

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 28: the 80th slide is said as the loss, with no count, and Undo brings the list back', async ({ page }) => {
  // 80 slides, each pressed only once the last has played out: drawn in software at 852 by 393 with four browsers
  // side by side, it took 20 of the 24 minutes test.slow() gives. The game is right to need 80 (Shelly's patience),
  // so the test gets room of its own: 40 minutes, whatever the number of workers.
  test.setTimeout(40 * 60_000);
  await open(page);
  // Stone 1 right and back again, 40 times: Shelly falls asleep on the 80th slide, with the stones as at the start.
  const right = 'Slide tile 1 right';
  const left = 'Slide tile 1 left';
  const MOVED_1 = tiles('5, gap, 1', '2, 4, 8', '6, 7, 3', 1);
  for (let i = 0; i < 79; i++) await press(moves(page).getByRole('button', { name: i % 2 ? left : right, exact: true }));
  await expect(said(page)).toHaveText(MOVED_1);
  await press(moves(page).getByRole('button', { name: left, exact: true }));
  // Where the stones were left, with no count; her falling asleep is the loss card's own words.
  const asleep = tiles('5, 1, gap', '2, 4, 8', '6, 7, 3', 0);
  await expect(said(page)).toHaveText(asleep);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(MOVED_1);
  await expect(moves(page).getByRole('button', { name: left, exact: true })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});
