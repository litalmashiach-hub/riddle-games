import type { Locator, Page } from '@playwright/test';
import { countedMoves } from '../../apps/web/src/spoken';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Levels 8, 10, 13 and 14 the way a VoiceOver player plays them: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-1-screen-reader.spec.ts does for level 1. Every button is found by its role
 * and spoken name and pressed with the keyboard (Enter on the focused button: the click VoiceOver's double tap
 * makes). After each move the live region must say what is written out here, worked out by hand from the
 * riddle, not read from the game. No `?debug` hook.
 */

type Plan = { number: number; noun: string; start: string; first: string[]; steps: [string, string][] };

const PLANS: Plan[] = [
  {
    number: 8,
    noun: 'pours',
    start: '8 litre flask: 8 litres, full. 5 litre flask: empty. 3 litre flask: empty.',
    first: ['Pour the 8 litre flask into the 5 litre flask: 5 litres', 'Pour the 8 litre flask into the 3 litre flask: 3 litres'],
    steps: [
      ['Pour the 8 litre flask into the 5 litre flask: 5 litres', '8 litre flask: 3 litres. 5 litre flask: 5 litres, full. 3 litre flask: empty.'],
      ['Pour the 5 litre flask into the 3 litre flask: 3 litres', '8 litre flask: 3 litres. 5 litre flask: 2 litres. 3 litre flask: 3 litres, full.'],
      ['Pour the 3 litre flask into the 8 litre flask: 3 litres', '8 litre flask: 6 litres. 5 litre flask: 2 litres. 3 litre flask: empty.'],
      ['Pour the 5 litre flask into the 3 litre flask: 2 litres', '8 litre flask: 6 litres. 5 litre flask: empty. 3 litre flask: 2 litres.'],
      ['Pour the 8 litre flask into the 5 litre flask: 5 litres', '8 litre flask: 1 litre. 5 litre flask: 5 litres, full. 3 litre flask: 2 litres.'],
      ['Pour the 5 litre flask into the 3 litre flask: 1 litre', '8 litre flask: 1 litre. 5 litre flask: 4 litres. 3 litre flask: 3 litres, full.'],
      ['Pour the 3 litre flask into the 8 litre flask: 3 litres', 'Solved in 7 pours!'],
    ],
  },
  {
    number: 10,
    noun: 'moves',
    start: 'First pillar: 6, 5, 4, 3, 2, 1. Second: empty. Third: empty. Fourth: empty.',
    first: ['Move cog 1 to the second pillar', 'Move cog 1 to the third pillar', 'Move cog 1 to the fourth pillar'],
    steps: [
      ['Move cog 1 to the second pillar', 'First pillar: 6, 5, 4, 3, 2. Second: 1. Third: empty. Fourth: empty.'],
      ['Move cog 2 to the fourth pillar', 'First pillar: 6, 5, 4, 3. Second: 1. Third: empty. Fourth: 2.'],
      ['Move cog 3 to the third pillar', 'First pillar: 6, 5, 4. Second: 1. Third: 3. Fourth: 2.'],
      ['Move cog 2 to the third pillar', 'First pillar: 6, 5, 4. Second: 1. Third: 3, 2. Fourth: empty.'],
      ['Move cog 4 to the fourth pillar', 'First pillar: 6, 5. Second: 1. Third: 3, 2. Fourth: 4.'],
      ['Move cog 1 to the third pillar', 'First pillar: 6, 5. Second: empty. Third: 3, 2, 1. Fourth: 4.'],
      ['Move cog 5 to the second pillar', 'First pillar: 6. Second: 5. Third: 3, 2, 1. Fourth: 4.'],
      ['Move cog 4 to the second pillar', 'First pillar: 6. Second: 5, 4. Third: 3, 2, 1. Fourth: empty.'],
      ['Move cog 6 to the fourth pillar', 'First pillar: empty. Second: 5, 4. Third: 3, 2, 1. Fourth: 6.'],
      ['Move cog 4 to the first pillar', 'First pillar: 4. Second: 5. Third: 3, 2, 1. Fourth: 6.'],
      ['Move cog 5 to the fourth pillar', 'First pillar: 4. Second: empty. Third: 3, 2, 1. Fourth: 6, 5.'],
      ['Move cog 4 to the fourth pillar', 'First pillar: empty. Second: empty. Third: 3, 2, 1. Fourth: 6, 5, 4.'],
      ['Move cog 1 to the first pillar', 'First pillar: 1. Second: empty. Third: 3, 2. Fourth: 6, 5, 4.'],
      ['Move cog 2 to the second pillar', 'First pillar: 1. Second: 2. Third: 3. Fourth: 6, 5, 4.'],
      ['Move cog 3 to the fourth pillar', 'First pillar: 1. Second: 2. Third: empty. Fourth: 6, 5, 4, 3.'],
      ['Move cog 2 to the fourth pillar', 'First pillar: 1. Second: empty. Third: empty. Fourth: 6, 5, 4, 3, 2.'],
      ['Move cog 1 to the fourth pillar', 'Solved in 17 moves!'],
    ],
  },
  {
    number: 13,
    noun: 'hops',
    start: 'Pads 1 to 7: green, green, green, empty, orange, orange, orange.',
    first: ['The flowered green frog on pad 3 hops right', 'The crowned orange frog on pad 5 hops left'],
    steps: [
      ['The flowered green frog on pad 3 hops right', 'Pads 1 to 7: green, green, empty, green, orange, orange, orange.'],
      ['The crowned orange frog on pad 5 leaps left over the flowered green frog', 'Pads 1 to 7: green, green, orange, green, empty, orange, orange.'],
      ['The crowned orange frog on pad 6 hops left', 'Pads 1 to 7: green, green, orange, green, orange, empty, orange.'],
      ['The flowered green frog on pad 4 leaps right over the crowned orange frog', 'Pads 1 to 7: green, green, orange, empty, orange, green, orange.'],
      ['The flowered green frog on pad 2 leaps right over the crowned orange frog', 'Pads 1 to 7: green, empty, orange, green, orange, green, orange.'],
      ['The flowered green frog on pad 1 hops right', 'Pads 1 to 7: empty, green, orange, green, orange, green, orange.'],
      ['The crowned orange frog on pad 3 leaps left over the flowered green frog', 'Pads 1 to 7: orange, green, empty, green, orange, green, orange.'],
      ['The crowned orange frog on pad 5 leaps left over the flowered green frog', 'Pads 1 to 7: orange, green, orange, green, empty, green, orange.'],
      ['The crowned orange frog on pad 7 leaps left over the flowered green frog', 'Pads 1 to 7: orange, green, orange, green, orange, green, empty.'],
      ['The flowered green frog on pad 6 hops right', 'Pads 1 to 7: orange, green, orange, green, orange, empty, green.'],
      ['The flowered green frog on pad 4 leaps right over the crowned orange frog', 'Pads 1 to 7: orange, green, orange, empty, orange, green, green.'],
      ['The flowered green frog on pad 2 leaps right over the crowned orange frog', 'Pads 1 to 7: orange, empty, orange, green, orange, green, green.'],
      ['The crowned orange frog on pad 3 hops left', 'Pads 1 to 7: orange, orange, empty, green, orange, green, green.'],
      ['The crowned orange frog on pad 5 leaps left over the flowered green frog', 'Pads 1 to 7: orange, orange, orange, green, empty, green, green.'],
      ['The flowered green frog on pad 4 hops right', 'Solved in 15 hops!'],
    ],
  },
  {
    number: 14,
    noun: 'taps',
    // Lit at the start: back left, back right and front right.
    start: 'Back row: lit, dark, lit. Middle row: dark, dark, dark. Front row: dark, dark, lit. 12 taps left.',
    first: [
      'Tap the back left lily pad', 'Tap the back middle lily pad', 'Tap the back right lily pad',
      'Tap the middle left lily pad', 'Tap the centre lily pad', 'Tap the middle right lily pad',
      'Tap the front left lily pad', 'Tap the front middle lily pad', 'Tap the front right lily pad',
    ],
    steps: [
      ['Tap the back left lily pad', 'Back row: dark, lit, lit. Middle row: lit, dark, dark. Front row: dark, dark, lit. 11 taps left.'],
      ['Tap the back middle lily pad', 'Back row: lit, dark, dark. Middle row: lit, lit, dark. Front row: dark, dark, lit. 10 taps left.'],
      ['Tap the centre lily pad', 'Back row: lit, lit, dark. Middle row: dark, dark, lit. Front row: dark, lit, lit. 9 taps left.'],
      ['Tap the middle right lily pad', 'Back row: lit, lit, lit. Middle row: dark, lit, dark. Front row: dark, lit, dark. 8 taps left.'],
      ['Tap the front left lily pad', 'Back row: lit, lit, lit. Middle row: lit, lit, dark. Front row: lit, dark, dark. 7 taps left.'],
      ['Tap the front right lily pad', 'Solved in 6 taps!'],
    ],
  },
];

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');
const level = (n: number) => LEVELS.find((l) => l.number === n)!;

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus (see level 1's test). */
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

async function open(page: Page, n: number) {
  const l = level(n);
  await page.goto(`?quality=low#/level/${l.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level ${l.number}, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
}

for (const plan of PLANS) {
  test(`level ${plan.number} won with the moves list alone, and the state said after every move is true`, async ({ page }) => {
    const l = level(plan.number);
    await open(page, plan.number);
    await expect(said(page)).toHaveText(plan.start);
    await expect(moves(page).getByRole('button')).toHaveText(plan.first);
    const best = plan.steps.length;

    for (const [i, [name, after]] of plan.steps.entries()) {
      await press(moves(page).getByRole('button', { name, exact: true }));
      await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
      if (i < best - 1) {
        await expect(page.getByRole('img', { name: new RegExp(`^${countedMoves(i + 1, plan.noun)}, best ${best}$`) }), 'the move counter').toHaveCount(1);
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
      }
    }

    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
    expect((await savedStars(page))[l.id]).toBe(3);
    await expect(moves(page)).toHaveCount(0);
    expect(await pointers(page), 'pointer presses on the page').toBe(0);
  });
}

test('level 13: a hop that dooms the row is said, and Undo brings the list back', async ({ page }) => {
  await open(page, 13);
  await press(moves(page).getByRole('button', { name: 'The flowered green frog on pad 3 hops right', exact: true }));
  await expect(said(page)).toHaveText('Pads 1 to 7: green, green, empty, green, orange, orange, orange.');
  await press(moves(page).getByRole('button', { name: 'The flowered green frog on pad 2 hops right', exact: true }));
  // Where every frog was left; the reason ("no way to swap sides") is the loss card's own, and not said twice.
  await expect(said(page)).toHaveText('Pads 1 to 7: green, empty, green, green, orange, orange, orange.');
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Pads 1 to 7: green, green, empty, green, orange, orange, orange.');
  await expect(moves(page).getByRole('button')).toHaveText(['The flowered green frog on pad 2 hops right', 'The crowned orange frog on pad 5 leaps left over the flowered green frog']);
  expect(await pointers(page)).toBe(0);
});

test('level 14: the twelfth tap is said as a loss, with no count, and Undo gives back the last tap', async ({ page }) => {
  await open(page, 14);
  // The back left pad twelve times: each pair of taps puts the lanterns back, so the twelfth leaves the start's lanterns.
  const back = 'Back row: dark, lit, lit. Middle row: lit, dark, dark. Front row: dark, dark, lit.';
  const start = 'Back row: lit, dark, lit. Middle row: dark, dark, dark. Front row: dark, dark, lit.';
  for (let t = 1; t <= 12; t++) {
    await press(moves(page).getByRole('button', { name: 'Tap the back left lily pad', exact: true }));
    const left = 12 - t;
    const lanterns = t % 2 ? back : start;
    await expect(said(page), `after tap ${t}`).toHaveText(left === 0 ? lanterns : `${lanterns} ${left === 1 ? '1 tap' : `${left} taps`} left.`);
  }
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(`${back} 1 tap left.`);
  await expect(moves(page).getByRole('button')).toHaveCount(9);
  expect(await pointers(page)).toBe(0);
});
