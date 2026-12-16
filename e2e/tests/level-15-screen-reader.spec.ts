import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 15, Slippery Pond, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts)
 * and the pond's map in words beside it, never a tap on the 3D scene. A slide goes on until something stops it,
 * so the player plans from the map: every line of it is checked here against words written out by hand from the
 * pond, not read from the game. Each button is found by its role and spoken name and pressed with the keyboard
 * (Enter on the focused button: the click VoiceOver's double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 15)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const UP = 'Slide up, toward the back';
const DOWN = 'Slide down, toward the front';
const LEFT = 'Slide left';
const RIGHT = 'Slide right';

/** The pond's rows, with Pip put in by hand on row `pr`, column `pc`. */
function rows(pr: number, pc: number, onSnow = false): string[] {
  const things: Record<number, [number, string][]> = {
    1: [[2, 'a rock'], [5, 'the basket of fish'], [7, 'an ice hole']],
    2: [[4, 'a rock'], [6, 'a rock']],
    3: [[1, 'an ice hole'], [2, 'a snow drift']],
    4: [[6, 'a rock']],
    5: [[4, 'a rock'], [7, 'a rock']],
    6: [[1, 'a rock']],
    7: [[2, 'an ice hole']],
  };
  const out = ['The pond has 7 rows, from row 1 at the back to row 7 at the front, and 7 columns, from left to right. A snowy rim runs all round it.'];
  for (let r = 1; r <= 7; r++) {
    let row = things[r].filter(([c]) => !(r === pr && c === pc));
    if (r === pr) row = [...row, [pc, onSnow ? 'Pip on a snow drift' : 'Pip'] as [number, string]].sort((a, b) => a[0] - b[0]);
    const end = r === 1 ? ', at the back' : r === 7 ? ', at the front' : '';
    out.push(`Row ${r}${end}: ${row.map(([c, t]) => `column ${c}, ${t}`).join('; ')}.`);
  }
  return out;
}

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last slide plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list, the map included, takes room on the screen while nothing in it has the focus. */
async function expectUnseen(page: Page) {
  const big = await page.getByTestId('moves-list').evaluate((panel) =>
    [panel, ...panel.querySelectorAll('p, button, [data-testid="moves-map"], [data-testid="moves-map"] li')]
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
  await expect(page.getByRole('dialog', { name: `Rules: level 15, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 15 won from the pond\'s map in words and the moves list alone, every line true after every slide', async ({ page }) => {
  await open(page);
  await expect(said(page)).toHaveText('Pip is on row 7, column 4, on the ice.');
  await expect(map(page).getByRole('listitem')).toHaveText([
    ...rows(7, 4),
    'Up, toward the back from Pip: a rock on row 5, column 4, after 1 tile of ice.',
    'Down, toward the front from Pip: the rim, right beside Pip.',
    'Left from Pip: an ice hole on row 7, column 2, after 1 tile of ice.',
    'Right from Pip: the rim, after 3 tiles of ice.',
  ]);
  await expect(moves(page).getByRole('button')).toHaveText([UP, LEFT, RIGHT]);

  // The plan, from the map: up stops under the rock on row 5; left, along row 6, stops at the rock in column 1,
  // on column 2; up column 2 stops on the snow drift on row 3; up again stops under the rock on row 1; right stops
  // against the rock on row 2, column 4; up to the rim on row 1; and right slides into the basket.
  const steps: [string, string, string[], string[]][] = [
    [UP, 'Pip is on row 6, column 4, on the ice.', rows(6, 4), [DOWN, LEFT, RIGHT]],
    [LEFT, 'Pip is on row 6, column 2, on the ice.', rows(6, 2), [UP, DOWN, RIGHT]],
    [UP, 'Pip is on row 3, column 2, on a snow drift.', rows(3, 2, true), [UP, DOWN, LEFT, RIGHT]],
    [UP, 'Pip is on row 2, column 2, on the ice.', rows(2, 2), [DOWN, LEFT, RIGHT]],
    [RIGHT, 'Pip is on row 2, column 3, on the ice.', rows(2, 3), [UP, DOWN, LEFT]],
    [UP, 'Pip is on row 1, column 3, on the ice.', rows(1, 3), [DOWN, RIGHT]],
  ];
  for (const [i, [name, line, pond, buttons]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after slide ${i + 1}, ${name}`).toHaveText(line);
    await expect(map(page).getByRole('listitem'), `the map after slide ${i + 1}`).toHaveText([...pond, /^Up, /, /^Down, /, /^Left /, /^Right /]);
    await expect(moves(page).getByRole('button'), `the buttons after slide ${i + 1}`).toHaveText(buttons);
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} slides?, best 7$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // On row 1, the last look ahead says the basket is in a straight line, one tile of ice away.
  await expect(map(page).getByRole('listitem').last()).toHaveText('Right from Pip: the basket of fish on row 1, column 5, after 1 tile of ice.');
  await press(moves(page).getByRole('button', { name: RIGHT, exact: true }));
  await expect(said(page)).toHaveText('Solved in 7 slides!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 15: a slide into the hole is said as the loss, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: LEFT, exact: true }));
  // Where Pip fell in; the splash is the loss card's own words.
  await expect(said(page)).toHaveText(/^(Oh no! )?Pip fell into the ice hole on row 7, column 2\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Pip is on row 7, column 4, on the ice.');
  await expect(moves(page).getByRole('button')).toHaveText([UP, LEFT, RIGHT]);
  await expect(map(page).getByRole('listitem')).toHaveCount(12);
  expect(await pointers(page)).toBe(0);
});
