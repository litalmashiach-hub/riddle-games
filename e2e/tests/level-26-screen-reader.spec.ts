import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 26, Moonbeam Maze, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts)
 * and the pond's map in words beside it, never a tap on the 3D scene. It is level 17's riddle on a fuller pond
 * (eleven crystals, five flowers, two rocks), with the toad right beside the way in: at the start both crystals
 * the beam meets would wake him. Every line of the map is checked here against words written out by hand from
 * the riddle, not read from the game. Each button is found by its role and spoken name and pressed with the
 * keyboard (Enter on the focused button: the click VoiceOver's double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 26)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

type Lean = 'right' | 'left';
/** The crystals' leans, by "row,column", at the start. */
const START: Record<string, Lean> = {
  '1,2': 'left', '1,4': 'right', '2,2': 'right', '2,5': 'right', '3,1': 'left', '3,3': 'left',
  '3,4': 'left', '4,1': 'right', '4,3': 'right', '4,5': 'left', '5,3': 'left',
};
/** The five flowers, by "row,column". */
type Lit = Partial<Record<'1,3' | '2,3' | '2,4' | '4,4' | '5,1', true>>;

/** The pond's map, row by row, for given leans, flowers lit and the beam's way. */
function pond(leans: Record<string, Lean>, lit: Lit, beam: string) {
  const c = (k: string) => `a crystal that leans ${leans[k]}`;
  const f = (k: keyof Lit) => `a flower, ${lit[k] ? 'lit' : 'dark'}`;
  const count = Object.keys(lit).length;
  return [
    'The pond has 5 rows, from row 1 at the back to row 5 at the front, and 5 columns, from left to right.',
    'The moonbeam comes in from the left on row 3.',
    `Row 1, at the back: column 1, a rock; column 2, ${c('1,2')}; column 3, ${f('1,3')}; column 4, ${c('1,4')}; column 5, a rock.`,
    `Row 2: column 1, the sleeping toad; column 2, ${c('2,2')}; column 3, ${f('2,3')}; column 4, ${f('2,4')}; column 5, ${c('2,5')}.`,
    `Row 3: column 1, ${c('3,1')}; column 3, ${c('3,3')}; column 4, ${c('3,4')}.`,
    `Row 4: column 1, ${c('4,1')}; column 3, ${c('4,3')}; column 4, ${f('4,4')}; column 5, ${c('4,5')}.`,
    `Row 5, at the front: column 1, ${f('5,1')}; column 3, ${c('5,3')}.`,
    'A crystal that leans right bounces the beam between its left and back sides, and between its front and right sides. One that leans left bounces it between its left and front sides, and between its back and right sides.',
    `The beam now: ${beam}. Lit: ${count} of 5 flowers.`,
  ];
}
const IN = 'in from the left on row 3, heading right, then off the crystal on row 3, column 1 to the front';
const OUT_LEFT = `${IN}, then off the crystal on row 4, column 1 left, and leaves the pond on the left`;
const ROUND = `${IN}, then off the crystal on row 4, column 1 right, then off the crystal on row 4, column 3 to the back, then off the crystal on row 3, column 3 right`;
const OUT_FRONT = `${ROUND}, then off the crystal on row 3, column 4 to the front, and leaves the pond at the front`;
const TO_ROCK = `${ROUND}, then off the crystal on row 3, column 4 to the back, then off the crystal on row 1, column 4 right, and stops at the rock on row 1, column 5`;
const OUT_BACK = `${ROUND}, then off the crystal on row 3, column 4 to the back, then off the crystal on row 1, column 4 left, then off the crystal on row 1, column 2 to the back, and leaves the pond at the back`;

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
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
  await expect(page.getByRole('dialog', { name: `Rules: level 26, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 26 won from the pond\'s map in words and the moves list alone, every line true after every turn', async ({ page }) => {
  await open(page);
  // The start, worked out by hand: the beam comes in on row 3 and meets the crystal on row 3, column 1 at once
  // (leaning left: between its left and front sides), so it goes to the front, to row 4, column 1 (leaning right:
  // between its back and left sides) and off the pond on the left, past no flower.
  const leans = { ...START };
  await expect(said(page)).toHaveText('Lit: 0 of 5 flowers. The beam leaves the pond on the left. 14 turns left.');
  await expect(map(page).getByRole('listitem')).toHaveText(pond(leans, {}, OUT_LEFT));
  await expect(moves(page).getByRole('button')).toHaveText([
    'Turn the crystal on row 4, column 1 to lean left: the beam would hit the toad',
    'Turn the crystal on row 5, column 3 to lean right',
    'Turn the crystal on row 3, column 3 to lean right',
    'Turn the crystal on row 2, column 5 to lean left',
    'Turn the crystal on row 3, column 1 to lean right: the beam would hit the toad',
    'Turn the crystal on row 3, column 4 to lean right',
    'Turn the crystal on row 1, column 4 to lean left',
    'Turn the crystal on row 4, column 5 to lean right',
    'Turn the crystal on row 1, column 2 to lean right',
    'Turn the crystal on row 4, column 3 to lean left',
    'Turn the crystal on row 2, column 2 to lean left',
  ]);

  // The plan, from the map, worked back from the five flowers: the beam must come along row 2 (both its flowers),
  // down column 5, back along row 4 (its flower), down column 3 and along row 5 to its flower, and reach row 1's
  // flower before that. Turned to lean left, the crystal on row 4, column 1 sends the beam right along row 4 to
  // the crystal on row 4, column 3 (leaning right: to the back) and on to row 3, column 3, which must lean right
  // first, or it would send the beam left and into the toad's column. Each turn's words are checked as it goes.
  const steps: [string, string, Lean, string, Lit, string][] = [
    ['Turn the crystal on row 5, column 3 to lean right', '5,3', 'right', 'Lit: 0 of 5 flowers. The beam leaves the pond on the left. 13 turns left.', {}, OUT_LEFT],
    ['Turn the crystal on row 3, column 3 to lean right', '3,3', 'right', 'Lit: 0 of 5 flowers. The beam leaves the pond on the left. 12 turns left.', {}, OUT_LEFT],
    ['Turn the crystal on row 4, column 1 to lean left: 1 of 5 flowers would be lit', '4,1', 'left', 'Lit: 1 of 5 flowers. The beam leaves the pond at the front. 11 turns left.', { '4,4': true }, OUT_FRONT],
    ['Turn the crystal on row 2, column 5 to lean left', '2,5', 'left', 'Lit: 1 of 5 flowers. The beam leaves the pond at the front. 10 turns left.', { '4,4': true }, OUT_FRONT],
    ['Turn the crystal on row 3, column 4 to lean right: 1 of 5 flowers would be lit', '3,4', 'right', 'Lit: 1 of 5 flowers. The beam stops at the rock on row 1, column 5. 9 turns left.', { '2,4': true }, TO_ROCK],
    ['Turn the crystal on row 1, column 4 to lean left: 2 of 5 flowers would be lit', '1,4', 'left', 'Lit: 2 of 5 flowers. The beam leaves the pond at the back. 8 turns left.', { '2,4': true, '1,3': true }, OUT_BACK],
    ['Turn the crystal on row 4, column 5 to lean right', '4,5', 'right', 'Lit: 2 of 5 flowers. The beam leaves the pond at the back. 7 turns left.', { '2,4': true, '1,3': true }, OUT_BACK],
    ['Turn the crystal on row 2, column 2 to lean left', '2,2', 'left', 'Lit: 2 of 5 flowers. The beam leaves the pond at the back. 6 turns left.', { '2,4': true, '1,3': true }, OUT_BACK],
  ];
  for (const [i, [name, crystal, now, line, lit, beam]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    leans[crystal] = now;
    await expect(said(page), `after turn ${i + 1}, ${name}`).toHaveText(line);
    await expect(map(page).getByRole('listitem'), `the map after turn ${i + 1}`).toHaveText(pond(leans, lit, beam));
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} turns?, best 9$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // Last, row 1, column 2 leans right: the beam goes to the front, off row 2, column 2 (now leaning left) right
  // along row 2 through both its flowers, off row 2, column 5 to the front, off row 4, column 5 left through row
  // 4's flower, off row 4, column 3 to the front, off row 5, column 3 left through row 5's flower, and away.
  await press(moves(page).getByRole('button', { name: 'Turn the crystal on row 1, column 2 to lean right: 5 of 5 flowers would be lit', exact: true }));
  await expect(said(page)).toHaveText('Solved in 9 turns!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 26: the turns that wake the toad are said on their buttons and as the loss, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Turn the crystal on row 3, column 1 to lean right: the beam would hit the toad', exact: true }));
  await expect(said(page)).toHaveText(/^(Oh no! )?Lit: 0 of 5 flowers\. The beam hits the toad\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Lit: 0 of 5 flowers. The beam leaves the pond on the left. 14 turns left.');
  await expect(moves(page).getByRole('button')).toHaveCount(11);
  await expect(map(page).getByRole('listitem')).toHaveText(pond(START, {}, OUT_LEFT));
  expect(await pointers(page)).toBe(0);
});
