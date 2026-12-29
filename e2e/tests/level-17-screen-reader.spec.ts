import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 17, Moonbeam Mirrors, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts)
 * and the pond's map in words beside it, never a tap on the 3D scene. The win turns five crystals the beam
 * doesn't reach yet, so the player plans from the map: every line of it is checked here against words written
 * out by hand from the riddle, not read from the game. Each button is found by its role and spoken name and
 * pressed with the keyboard (Enter on the focused button: the click VoiceOver's double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 17)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const R = 'a crystal that leans right';
const L = 'a crystal that leans left';
/** The pond's map, row by row, for given leans of its eight crystals and given flowers lit. */
function pond(leans: string[], lit: { r1c3: boolean; r1c4: boolean; r3c3: boolean }, beam: string, count: number) {
  const f = (on: boolean) => (on ? 'lit' : 'dark');
  return [
    'The pond has 5 rows, from row 1 at the back to row 5 at the front, and 5 columns, from left to right.',
    'The moonbeam comes in from the left on row 3.',
    `Row 1, at the back: column 3, a flower, ${f(lit.r1c3)}; column 4, a flower, ${f(lit.r1c4)}; column 5, ${leans[0]}.`,
    `Row 2: column 1, ${leans[1]}; column 3, ${leans[2]}; column 4, a rock.`,
    `Row 3: column 1, a flower, lit; column 2, ${leans[3]}; column 3, a flower, ${f(lit.r3c3)}.`,
    `Row 4: column 3, ${leans[4]}; column 5, ${leans[5]}.`,
    `Row 5, at the front: column 1, ${leans[6]}; column 2, ${leans[7]}; column 5, the sleeping toad.`,
    'A crystal that leans right bounces the beam between its left and back sides, and between its front and right sides. One that leans left bounces it between its left and front sides, and between its back and right sides.',
    `The beam now: ${beam}. Lit: ${count} of 4 flowers.`,
  ];
}
const DARK = { r1c3: false, r1c4: false, r3c3: false };
const OUT_AT_BACK = 'in from the left on row 3, heading right, then off the crystal on row 3, column 2 to the back, and leaves the pond at the back';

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
  await expect(page.getByRole('dialog', { name: `Rules: level 17, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 17 won from the pond\'s map in words and the moves list alone, every line true after every turn', async ({ page }) => {
  await open(page);
  // The start, worked out by hand: the beam comes in on row 3, meets the crystal on row 3, column 2 (leaning
  // right, so between its left and back sides) and goes off the back of the pond, past no flower but row 3's first.
  const leans = [R, R, L, R, R, L, R, L];
  await expect(said(page)).toHaveText('Lit: 1 of 4 flowers. The beam leaves the pond at the back. 10 turns left.');
  await expect(map(page).getByRole('listitem')).toHaveText(pond(leans, DARK, OUT_AT_BACK, 1));
  await expect(moves(page).getByRole('button')).toHaveText([
    'Turn the crystal on row 1, column 5 to lean left',
    'Turn the crystal on row 2, column 1 to lean left',
    'Turn the crystal on row 2, column 3 to lean right',
    'Turn the crystal on row 3, column 2 to lean left: the beam would hit the toad',
    'Turn the crystal on row 4, column 3 to lean left',
    'Turn the crystal on row 4, column 5 to lean right',
    'Turn the crystal on row 5, column 1 to lean left',
    'Turn the crystal on row 5, column 2 to lean right',
  ]);

  // The plan, from the map: turned to lean left, the crystal on row 3, column 2 sends the beam to the front, to
  // row 5, column 2. Leaning right, that one sends it left, to row 5, column 1; leaning left, that one sends it to
  // the back, up column 1 past row 3's flower to row 2, column 1, which (leaning right) sends it right, to row 2,
  // column 3; that one (leaning left) sends it to the front, through row 3's second flower to row 4, column 3;
  // leaning left, that one sends it right to row 4, column 5; leaning right, that one sends it to the back, up
  // column 5 to row 1, column 5; leaning left, that one sends it left along row 1, through both flowers
  // and off the pond. So: five crystals off the beam first, then the one in it, and the toad is never met.
  const steps: [string, number, string][] = [
    ['Turn the crystal on row 1, column 5 to lean left', 0, L],
    ['Turn the crystal on row 4, column 3 to lean left', 4, L],
    ['Turn the crystal on row 4, column 5 to lean right', 5, R],
    ['Turn the crystal on row 5, column 1 to lean left', 6, L],
    ['Turn the crystal on row 5, column 2 to lean right', 7, R],
  ];
  for (const [i, [name, crystal, now]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    leans[crystal] = now;
    await expect(said(page), `after turn ${i + 1}, ${name}`).toHaveText(`Lit: 1 of 4 flowers. The beam leaves the pond at the back. ${9 - i} turns left.`);
    await expect(map(page).getByRole('listitem'), `the map after turn ${i + 1}`).toHaveText(pond(leans, DARK, OUT_AT_BACK, 1));
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} turns?, best 6$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // Now the one crystal in the beam says what its turn would do: all four flowers.
  await press(moves(page).getByRole('button', { name: 'Turn the crystal on row 3, column 2 to lean left: 4 of 4 flowers would be lit', exact: true }));
  await expect(said(page)).toHaveText('Solved in 6 turns!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 17: the turn that wakes the toad is said on its button and as the loss, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Turn the crystal on row 3, column 2 to lean left: the beam would hit the toad', exact: true }));
  // Where the beam was left; the sneeze is the loss card's own words.
  await expect(said(page)).toHaveText(/^(Oh no! )?Lit: 1 of 4 flowers\. The beam hits the toad\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Lit: 1 of 4 flowers. The beam leaves the pond at the back. 10 turns left.');
  await expect(moves(page).getByRole('button')).toHaveCount(8);
  await expect(map(page).getByRole('listitem')).toHaveCount(9);
  expect(await pointers(page)).toBe(0);
});
