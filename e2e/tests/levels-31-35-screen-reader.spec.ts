import type { Locator, Page } from '@playwright/test';
import { countedMoves } from '../../apps/web/src/spoken';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, seedProgress, test } from './fixtures';

/**
 * The five levels of Harvest Hollow, 31 to 35, the way a VoiceOver player plays them: with the moves list
 * (apps/web/src/movesList.ts), never a tap on the 3D scene, as level-1-screen-reader.spec.ts does for level 1.
 * Every button is found by its role and spoken name and pressed with the keyboard (Enter on the focused button:
 * the click VoiceOver's double tap makes). After each move the live region must say what is written out here,
 * worked out from the riddle, not read from the game. No `?debug` hook.
 */

type Plan = { number: number; noun: string; start: string; first: string[]; steps: [string, string][] };

const acorns = (nutkin: string, top: number, middle: number, bottom: number) => `Nutkin took 1 from the ${nutkin} row. Top row: ${top}. Middle row: ${middle}. Bottom row: ${bottom}.`;
const row = (things: string, left: number) => `From the left: ${things.replace(/O/g, 'pumpkin').replace(/I/g, 'pear').replace(/_/g, 'gap').split(' ').join(', ')}. ${left} moves left.`;
const lanterns = (lit: string) => `From the left: ${[...lit].map((c) => (c === '1' ? 'lit' : 'dark')).join(', ')}.`;

const PLANS: Plan[] = [
  {
    number: 31,
    noun: 'turns',
    start: 'Top row: 3. Middle row: 4. Bottom row: 5.',
    first: [
      'Take 1 acorn from the top row', 'Take 2 acorns from the top row', 'Take the whole top row',
      'Take 1 acorn from the middle row', 'Take 2 acorns from the middle row', 'Take 3 acorns from the middle row', 'Take the whole middle row',
      'Take 1 acorn from the bottom row', 'Take 2 acorns from the bottom row', 'Take 3 acorns from the bottom row', 'Take 4 acorns from the bottom row', 'Take the whole bottom row',
    ],
    // Two from the top leaves 1, 4 and 5, which nobody can win from: Nutkin can only nibble, and each answer of yours keeps him there.
    steps: [
      ['Take 2 acorns from the top row', acorns('bottom', 1, 4, 4)],
      ['Take the whole top row', acorns('middle', 0, 3, 4)],
      ['Take 1 acorn from the bottom row', acorns('middle', 0, 2, 3)],
      ['Take 1 acorn from the bottom row', acorns('middle', 0, 1, 2)],
      ['Take 1 acorn from the bottom row', acorns('middle', 0, 0, 1)],
      ['Take the whole bottom row', 'Solved in 6 turns!'],
    ],
  },
  {
    number: 32,
    noun: 'moves',
    start: row('O I O I O I O I _ _', 10),
    first: [
      'Move the pumpkin and the pear from places 1 and 2 into the gap', 'Move the pear and the pumpkin from places 2 and 3 into the gap',
      'Move the pumpkin and the pear from places 3 and 4 into the gap', 'Move the pear and the pumpkin from places 4 and 5 into the gap',
      'Move the pumpkin and the pear from places 5 and 6 into the gap', 'Move the pear and the pumpkin from places 6 and 7 into the gap',
      'Move the pumpkin and the pear from places 7 and 8 into the gap',
    ],
    steps: [
      ['Move the pear and the pumpkin from places 2 and 3 into the gap', row('O _ _ I O I O I I O', 9)],
      ['Move the pumpkin and the pear from places 5 and 6 into the gap', row('O O I I _ _ O I I O', 8)],
      ['Move the two pears from places 8 and 9 into the gap', row('O O I I I I O _ _ O', 7)],
      ['Move the two pumpkins from places 1 and 2 into the gap', 'Solved in 4 moves!'],
    ],
  },
  {
    number: 33,
    noun: 'moves',
    start: 'Grandpa Hoot on B5. No other owl yet. 12 stumps are unwatched.',
    first: ['A1', 'C1', 'D1', 'E1', 'A2', 'C2', 'D2', 'A3', 'C3', 'E3', 'D4', 'E4'].map((cell) => `Seat an owl on ${cell}`),
    steps: [
      ['Seat an owl on D1', 'Grandpa Hoot on B5. An owl on D1. 5 stumps are unwatched.'],
      ['Seat an owl on A2', 'Grandpa Hoot on B5. Owls on D1, A2. 3 stumps are unwatched.'],
      ['Seat an owl on C3', 'Grandpa Hoot on B5. Owls on D1, A2, C3. 1 stump is unwatched.'],
      ['Seat an owl on E4', 'Solved in 4 moves!'],
    ],
  },
  {
    number: 34,
    noun: 'leaps',
    start: '14 bunnies up. Empty burrow: 1.',
    first: ['Leap from burrow 4 over 2 into 1', 'Leap from burrow 6 over 3 into 1'],
    steps: [
      ['Leap from burrow 4 over 2 into 1', '13 bunnies up. Empty burrows: 2 and 4.'],
      ['Leap from burrow 6 over 5 into 4', '12 bunnies up. Empty burrows: 2, 5 and 6.'],
      ['Leap from burrow 1 over 3 into 6', '11 bunnies up. Empty burrows: 1, 2, 3 and 5.'],
      ['Leap from burrow 7 over 4 into 2', '10 bunnies up. Empty burrows: 1, 3, 4, 5 and 7.'],
      ['Leap from burrow 10 over 6 into 3', '9 bunnies up. Empty burrows: 1, 4, 5, 6, 7 and 10.'],
      ['Leap from burrow 12 over 8 into 5', '8 bunnies up. Empty burrows: 1, 4, 6, 7, 8, 10 and 12.'],
      ['Leap from burrow 13 over 9 into 6', '7 bunnies up, in burrows 2, 3, 5, 6, 11, 14 and 15.'],
      ['Leap from burrow 2 over 5 into 9', '6 bunnies up, in burrows 3, 6, 9, 11, 14 and 15.'],
      ['Leap from burrow 3 over 6 into 10', '5 bunnies up, in burrows 9, 10, 11, 14 and 15.'],
      ['Leap from burrow 15 over 10 into 6', '4 bunnies up, in burrows 6, 9, 11 and 14.'],
      ['Leap from burrow 6 over 9 into 13', '3 bunnies up, in burrows 11, 13 and 14.'],
      ['Leap from burrow 14 over 13 into 12', '2 bunnies up, in burrows 11 and 12.'],
      ['Leap from burrow 11 over 12 into 13', 'Solved in 13 leaps!'],
    ],
  },
  {
    number: 35,
    noun: 'switches',
    start: lanterns('00000'),
    first: ['Light the first lantern'],
    // The old ring puzzle's there-and-back: each lantern further right needs the one before it lit and the rest dark.
    steps: [
      ['Light the first lantern', lanterns('10000')],
      ['Light the second lantern', lanterns('11000')],
      ['Put out the first lantern', lanterns('01000')],
      ['Light the third lantern', lanterns('01100')],
      ['Light the first lantern', lanterns('11100')],
      ['Put out the second lantern', lanterns('10100')],
      ['Put out the first lantern', lanterns('00100')],
      ['Light the fourth lantern', lanterns('00110')],
      ['Light the first lantern', lanterns('10110')],
      ['Light the second lantern', lanterns('11110')],
      ['Put out the first lantern', lanterns('01110')],
      ['Put out the third lantern', lanterns('01010')],
      ['Light the first lantern', lanterns('11010')],
      ['Put out the second lantern', lanterns('10010')],
      ['Put out the first lantern', lanterns('00010')],
      ['Light the fifth lantern', lanterns('00011')],
      ['Light the first lantern', lanterns('10011')],
      ['Light the second lantern', lanterns('11011')],
      ['Put out the first lantern', lanterns('01011')],
      ['Light the third lantern', lanterns('01111')],
      ['Light the first lantern', 'Solved in 21 switches!'],
    ],
  },
];

/** Level 34: six leaps that leave eight bunnies, in rows 3 and 5, with the whole row between them empty. */
const STUCK: [string, string][] = [
  ['Leap from burrow 4 over 2 into 1', '13 bunnies up. Empty burrows: 2 and 4.'],
  ['Leap from burrow 13 over 8 into 4', '12 bunnies up. Empty burrows: 2, 8 and 13.'],
  ['Leap from burrow 10 over 9 into 8', '11 bunnies up. Empty burrows: 2, 9, 10 and 13.'],
  ['Leap from burrow 7 over 8 into 9', '10 bunnies up. Empty burrows: 2, 7, 8, 10 and 13.'],
  ['Leap from burrow 6 over 9 into 13', '9 bunnies up. Empty burrows: 2, 6, 7, 8, 9 and 10.'],
  ['Leap from burrow 1 over 3 into 6', '8 bunnies up. Empty burrows: 1, 2, 3, 7, 8, 9 and 10.'],
];

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
/** Every move's button, whichever heading it stands under in a level that groups its moves. */
const allMoves = (page: Page) => moves(page).getByRole('button');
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
  // As a player who has solved every level before it: the new world's levels open in order.
  await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < n).map((x) => [x.id, 3])));
  await page.goto(`?quality=low#/level/${l.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level ${l.number}, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
}
const button = (page: Page, name: string) => moves(page).getByRole('button', { name, exact: true });

for (const plan of PLANS) {
  test(`level ${plan.number} won with the moves list alone, and the state said after every move is true`, async ({ page }) => {
    const l = level(plan.number);
    await open(page, plan.number);
    await expect(said(page)).toHaveText(plan.start);
    await expect(allMoves(page)).toHaveText(plan.first);
    const best = plan.steps.length;

    for (const [i, [name, after]] of plan.steps.entries()) {
      await press(button(page, name));
      await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
      if (i < plan.steps.length - 1) {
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

test('level 31: the rows are headings, a slip is said as Nutkin\'s last take, and Undo gives the turn back', async ({ page }) => {
  await open(page, 31);
  await expect(moves(page).getByRole('heading')).toHaveText(['Top row', 'Middle row', 'Bottom row']);
  // The whole bottom row leaves 3 and 4: Nutkin evens them, and from two equal rows he can always copy you.
  await press(button(page, 'Take the whole bottom row'));
  await expect(said(page)).toHaveText('Nutkin took 1 from the middle row. Top row: 3. Middle row: 3. Bottom row: 0.');
  await expect(moves(page).getByRole('heading')).toHaveText(['Top row', 'Middle row']);
  await press(button(page, 'Take the whole middle row'));
  await expect(said(page)).toHaveText('Nutkin took the last 3 acorns, from the top row.');
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('Nutkin took the last acorn');
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Nutkin took 1 from the middle row. Top row: 3. Middle row: 3. Bottom row: 0.');
  await expect(allMoves(page)).toHaveCount(6);
  expect(await pointers(page)).toBe(0);
});

test('level 32: the tenth move is said as a loss, with no count, and Undo gives back the last move', async ({ page }) => {
  await open(page, 32);
  // The left pair into the gap at the right end, and back again, five times over.
  for (let n = 1; n <= 10; n++) {
    await press(button(page, `Move the pumpkin and the pear from places ${n % 2 ? '1 and 2' : '9 and 10'} into the gap`));
    const things = n % 2 ? '_ _ O I O I O I O I' : 'O I O I O I O I _ _';
    if (n < 9) await expect(said(page), `after move ${n}`).toHaveText(row(things, 10 - n));
    else if (n === 9) await expect(said(page)).toHaveText(row(things, 1).replace('1 moves', '1 move'));
    else await expect(said(page), 'after the last move').toHaveText(row(things, 0).replace(' 0 moves left.', ''));
  }
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('nodded off');
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(row('_ _ O I O I O I O I', 1).replace('1 moves', '1 move'));
  await expect(allMoves(page)).toHaveCount(7);
  expect(await pointers(page)).toBe(0);
});

test('level 33: a dead end leaves only owls to lift, under a heading of their own', async ({ page }) => {
  await open(page, 33);
  await expect(moves(page).getByRole('heading')).toHaveText(['Row 1', 'Row 2', 'Row 3', 'Row 4']);
  await press(button(page, 'Seat an owl on A1'));
  await expect(said(page)).toHaveText('Grandpa Hoot on B5. An owl on A1. 4 stumps are unwatched.');
  await press(button(page, 'Seat an owl on C2'));
  await expect(said(page)).toHaveText('Grandpa Hoot on B5. Owls on A1, C2. 1 stump is unwatched.');
  await press(button(page, 'Seat an owl on E3'));
  await expect(said(page)).toHaveText('Grandpa Hoot on B5. Owls on A1, C2, E3. No stump is unwatched.');
  await expect(moves(page).getByRole('heading')).toHaveText(['Lift an owl']);
  await expect(allMoves(page)).toHaveText(['Lift the owl off A1', 'Lift the owl off C2', 'Lift the owl off E3']);
  await press(button(page, 'Lift the owl off E3'));
  await expect(said(page)).toHaveText('Grandpa Hoot on B5. Owls on A1, C2. 1 stump is unwatched.');
  expect(await pointers(page)).toBe(0);
});

test('level 34: bunnies left too far apart are said where they are, and the loss card offers a way back', async ({ page }) => {
  await open(page, 34);
  for (const [i, [name, after]] of STUCK.entries()) {
    await press(button(page, name));
    await expect(said(page), `after leap ${i + 1}`).toHaveText(after);
  }
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText(/No bunny can leap, and \d+ are still up\. They are stuck!/);
  await expect(moves(page)).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Restart' })).toBeVisible();
  expect(await pointers(page)).toBe(0);
});
