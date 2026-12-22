import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 24, Frosty Maze, the way a VoiceOver player plays it: level 15's scene and rules on another pond, with
 * level 15's moves list (apps/web/src/movesList.ts) and map in words, never a tap on the 3D scene. Every line of
 * the map is checked here against words written out by hand from the pond (levels/24-frosty-maze/src/rules.ts),
 * not read from the game. Each button is found by its role and spoken name and pressed with the keyboard (Enter on
 * the focused button: the click VoiceOver's double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 24)!;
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
    1: [[1, 'a rock'], [4, 'a rock']],
    2: [[1, 'a rock'], [4, 'a snow drift'], [7, 'a rock']],
    3: [[3, 'a rock'], [4, 'an ice hole'], [5, 'a snow drift'], [6, 'an ice hole']],
    4: [[1, 'a rock']],
    5: [[4, 'a rock'], [5, 'the basket of fish']],
    6: [],
    7: [[1, 'an ice hole'], [3, 'a rock']],
  };
  const out = ['The pond has 7 rows, from row 1 at the back to row 7 at the front, and 7 columns, from left to right. A snowy rim runs all round it.'];
  for (let r = 1; r <= 7; r++) {
    let row = things[r].filter(([c]) => !(r === pr && c === pc));
    if (r === pr) row = [...row, [pc, onSnow ? 'Pip on a snow drift' : 'Pip'] as [number, string]].sort((a, b) => a[0] - b[0]);
    const end = r === 1 ? ', at the back' : r === 7 ? ', at the front' : '';
    out.push(`Row ${r}${end}: ${row.length ? row.map(([c, t]) => `column ${c}, ${t}`).join('; ') : 'all ice'}.`);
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
  await expect(page.getByRole('dialog', { name: `Rules: level 24, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 24 won from the pond\'s map in words and the moves list alone, every line true after every slide', async ({ page }) => {
  test.slow();
  await open(page);
  await expect(said(page)).toHaveText('Pip is on row 7, column 4, on the ice.');
  await expect(map(page).getByRole('listitem')).toHaveText([
    ...rows(7, 4),
    'Up, toward the back from Pip: a rock on row 5, column 4, after 1 tile of ice.',
    'Down, toward the front from Pip: the rim, right beside Pip.',
    'Left from Pip: a rock on row 7, column 3, right beside Pip.',
    'Right from Pip: the rim, after 3 tiles of ice.',
  ]);
  await expect(moves(page).getByRole('button')).toHaveText([UP, RIGHT]);

  // The plan, from the map: the long way round the rocks to the drift on row 3, column 5, then down to the basket.
  // Each step: the button pressed, the line said after it, where Pip is on the map, and the buttons left.
  const steps: [string, string, string[], string[]][] = [
    [UP, 'Pip is on row 6, column 4, on the ice.', rows(6, 4), [DOWN, LEFT, RIGHT]],
    [LEFT, 'Pip is on row 6, column 1, on the ice.', rows(6, 1), [UP, DOWN, RIGHT]],
    [UP, 'Pip is on row 5, column 1, on the ice.', rows(5, 1), [DOWN, RIGHT]],
    [RIGHT, 'Pip is on row 5, column 3, on the ice.', rows(5, 3), [UP, DOWN, LEFT]],
    [UP, 'Pip is on row 4, column 3, on the ice.', rows(4, 3), [DOWN, LEFT, RIGHT]],
    [LEFT, 'Pip is on row 4, column 2, on the ice.', rows(4, 2), [UP, DOWN, RIGHT]],
    [UP, 'Pip is on row 1, column 2, on the ice.', rows(1, 2), [DOWN, RIGHT]],
    [RIGHT, 'Pip is on row 1, column 3, on the ice.', rows(1, 3), [DOWN, LEFT]],
    [DOWN, 'Pip is on row 2, column 3, on the ice.', rows(2, 3), [UP, LEFT, RIGHT]],
    [RIGHT, 'Pip is on row 2, column 4, on a snow drift.', rows(2, 4, true), [DOWN, LEFT, RIGHT]],
    [RIGHT, 'Pip is on row 2, column 6, on the ice.', rows(2, 6), [UP, DOWN, LEFT]],
    [UP, 'Pip is on row 1, column 6, on the ice.', rows(1, 6), [DOWN, LEFT, RIGHT]],
    [LEFT, 'Pip is on row 1, column 5, on the ice.', rows(1, 5), [DOWN, RIGHT]],
    [DOWN, 'Pip is on row 3, column 5, on a snow drift.', rows(3, 5, true), [UP, DOWN, LEFT, RIGHT]],
  ];
  for (const [i, [name, line, pond, buttons]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after slide ${i + 1}, ${name}`).toHaveText(line);
    await expect(map(page).getByRole('listitem'), `the map after slide ${i + 1}`).toHaveText([...pond, /^Up, /, /^Down, /, /^Left /, /^Right /]);
    await expect(moves(page).getByRole('button'), `the buttons after slide ${i + 1}`).toHaveText(buttons);
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} slides?, best 15$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // On the drift, the look ahead says the basket is in a straight line below, one tile of ice away.
  await expect(map(page).getByRole('listitem').nth(9)).toHaveText('Down, toward the front from Pip: the basket of fish on row 5, column 5, after 1 tile of ice.');
  await press(moves(page).getByRole('button', { name: DOWN, exact: true }));
  await expect(said(page)).toHaveText('Solved in 15 slides!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 24: a slide into a hole is said as the loss, and Undo brings the list back', async ({ page }) => {
  await open(page);
  // Up to the rock, left to the rim, then down into the hole on row 7, column 1.
  for (const name of [UP, LEFT]) await press(moves(page).getByRole('button', { name, exact: true }));
  await expect(said(page)).toHaveText('Pip is on row 6, column 1, on the ice.');
  await press(moves(page).getByRole('button', { name: DOWN, exact: true }));
  await expect(said(page)).toHaveText(/^(Oh no! )?Pip fell into the ice hole on row 7, column 1\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Pip is on row 6, column 1, on the ice.');
  await expect(moves(page).getByRole('button')).toHaveText([UP, DOWN, RIGHT]);
  await expect(map(page).getByRole('listitem')).toHaveCount(12);
  expect(await pointers(page)).toBe(0);
});

// The hint, asked for with the keyboard as VoiceOver would, names its slide as the moves list's button does, on
// both ponds that share these words. Each hint is followed by pressing the button of that very name, to the win.
for (const number of [15, 24]) {
  test(`level ${number}: every hint on the way to the win is the name of a moves-list button`, async ({ page }) => {
    test.slow();
    const lv = LEVELS.find((l) => l.number === number)!;
    await page.goto(`?quality=low#/level/${lv.id}`);
    await passRulesCard(page, lv.title);
    await countPointers(page);
    const hint = page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
    const toast = page.getByTestId('hint-toast');
    for (let i = 0; i < lv.moves.length; i++) {
      await expect(hint).toBeEnabled({ timeout: 30_000 });
      await hint.focus();
      await hint.press('Enter');
      // The toast leads with a bulb, a picture only: the words after it are the hint.
      await expect(toast).toHaveText(/^\W*Slide (?:up, toward the back|down, toward the front|left|right)$/);
      const name = /Slide .+$/.exec((await toast.innerText()).trim())![0];
      await press(moves(page).getByRole('button', { name, exact: true }));
      await expect(toast, 'the hint leaves once its slide is made').toHaveCount(0);
    }
    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    expect(await pointers(page), 'pointer presses on the page').toBe(0);
  });
}
