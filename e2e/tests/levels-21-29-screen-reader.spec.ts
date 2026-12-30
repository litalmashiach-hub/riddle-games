import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 21, Cricket Swap, and level 29, Cricket Crossing (the same leap on a longer patch), the way a VoiceOver
 * player plays them: with the moves list (apps/web/src/movesList.ts) and the patch's map in words beside it, never
 * a tap on the 3D scene. The line after each leap says where every cricket sits, team by team: every line is
 * checked here against crickets written out by hand, not read from the game. Each button is found by its role and
 * spoken name and pressed with the keyboard (Enter on the focused button: the click VoiceOver's double tap makes).
 * Neither level can be lost, so the second test undoes and redoes a leap from the bar. No `?debug` hook.
 */

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** "a", "a and b", "a, b and c". */
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** The line for the toadstools of each team, written by hand. */
const line = (amber: string[], blue: string[]) => `Striped amber crickets: ${and(amber)}. Spotted blue crickets: ${and(blue)}.`;
const leap = (team: 'amber' | 'blue', from: string, to: string) =>
  `Leap the ${team === 'amber' ? 'striped amber' : 'spotted blue'} cricket from the ${from} toadstool to the ${to} one`;
/** Level 29's button, the hint's words, with the toadstools named bare. */
const leap29 = (team: 'amber' | 'blue', from: string, to: string) => `Leap the ${team === 'amber' ? 'striped amber' : 'spotted blue'} cricket from ${from} to ${to}`;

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

async function open(page: Page, number: number) {
  const level = LEVELS.find((l) => l.number === number)!;
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level ${number}, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
  return level;
}

/** Level 21's patch, worked out by hand from the L: two toadstools straight and one to the side, never onto the jar. */
const MAP_21 = [
  'The patch has 3 rows of 3 toadstools: the back, middle and front rows, each with a left, middle and right toadstool.',
  'The middle toadstool holds the firefly jar: nobody can land there.',
  'Home for the spotted blue crickets: back left and back right.',
  'Home for the striped amber crickets: front left and front right.',
  'From back left, a leap lands on middle right or front middle.',
  'From back middle, a leap lands on front left or front right.',
  'From back right, a leap lands on middle left or front middle.',
  'From middle left, a leap lands on back right or front right.',
  'From middle right, a leap lands on back left or front left.',
  'From front left, a leap lands on back middle or middle right.',
  'From front middle, a leap lands on back left or back right.',
  'From front right, a leap lands on back middle or middle left.',
];

/**
 * The plan, from the map: the eight toadstools form one ring (back left, middle right, front left, back middle,
 * front right, middle left, back right, front middle, and round to back left). Each team goes round it the same
 * way, a leap at a time, never landing on a taken toadstool, until each is half way round.
 */
const PLAN_21: [string, string[], string[]][] = [
  [leap('amber', 'back left', 'middle right'), ['back right', 'middle right'], ['front left', 'front right']],
  [leap('amber', 'back right', 'front middle'), ['middle right', 'front middle'], ['front left', 'front right']],
  [leap('blue', 'front left', 'back middle'), ['middle right', 'front middle'], ['back middle', 'front right']],
  [leap('amber', 'middle right', 'front left'), ['front left', 'front middle'], ['back middle', 'front right']],
  [leap('amber', 'front middle', 'back left'), ['back left', 'front left'], ['back middle', 'front right']],
  [leap('amber', 'back left', 'middle right'), ['middle right', 'front left'], ['back middle', 'front right']],
  [leap('blue', 'front right', 'middle left'), ['middle right', 'front left'], ['back middle', 'middle left']],
  [leap('blue', 'back middle', 'front right'), ['middle right', 'front left'], ['middle left', 'front right']],
  [leap('blue', 'middle left', 'back right'), ['middle right', 'front left'], ['back right', 'front right']],
  [leap('blue', 'back right', 'front middle'), ['middle right', 'front left'], ['front middle', 'front right']],
  [leap('amber', 'front left', 'back middle'), ['back middle', 'middle right'], ['front middle', 'front right']],
  [leap('amber', 'middle right', 'front left'), ['back middle', 'front left'], ['front middle', 'front right']],
  [leap('blue', 'front middle', 'back left'), ['back middle', 'front left'], ['back left', 'front right']],
  [leap('blue', 'front right', 'middle left'), ['back middle', 'front left'], ['back left', 'middle left']],
  [leap('amber', 'back middle', 'front right'), ['front left', 'front right'], ['back left', 'middle left']],
];
const LAST_21 = leap('blue', 'middle left', 'back right');

test('level 21 won from the patch\'s map in words and the moves list alone, every line true after every leap', async ({ page }) => {
  const level = await open(page, 21);
  await expect(said(page)).toHaveText(line(['back left', 'back right'], ['front left', 'front right']));
  await expect(map(page).getByRole('listitem')).toHaveText(MAP_21);
  await expect(moves(page).getByRole('button')).toHaveText([
    leap('amber', 'back left', 'middle right'),
    leap('amber', 'back left', 'front middle'),
    leap('amber', 'back right', 'middle left'),
    leap('amber', 'back right', 'front middle'),
    leap('blue', 'front left', 'back middle'),
    leap('blue', 'front left', 'middle right'),
    leap('blue', 'front right', 'back middle'),
    leap('blue', 'front right', 'middle left'),
  ]);
  for (const [i, [name, amber, blue]] of PLAN_21.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after leap ${i + 1}, ${name}`).toHaveText(line(amber, blue));
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} leaps?, best 16$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // The map never changes: it is the patch, not who sits where.
  await expect(map(page).getByRole('listitem')).toHaveText(MAP_21);
  // Each cricket's free leaps, and no other, worked out from the map: back middle, back right, middle right and
  // front middle are empty. Middle left's leap to front right and front right's to middle left land on a cricket.
  await expect(moves(page).getByRole('button')).toHaveText([
    leap('blue', 'back left', 'middle right'),
    leap('blue', 'back left', 'front middle'),
    leap('blue', 'middle left', 'back right'),
    leap('amber', 'front left', 'back middle'),
    leap('amber', 'front left', 'middle right'),
    leap('amber', 'front right', 'back middle'),
  ]);
  await press(moves(page).getByRole('button', { name: LAST_21, exact: true }));
  await expect(said(page)).toHaveText('Solved in 16 leaps!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 21: Undo and Redo from the bar are said, and bring back the buttons', async ({ page }) => {
  await open(page, 21);
  const START = line(['back left', 'back right'], ['front left', 'front right']);
  const AFTER = line(['back right', 'middle right'], ['front left', 'front right']);
  await press(moves(page).getByRole('button', { name: leap('amber', 'back left', 'middle right'), exact: true }));
  await expect(said(page)).toHaveText(AFTER);
  await expect(moves(page).getByRole('button', { name: leap('blue', 'front left', 'middle right'), exact: true })).toHaveCount(0);
  await press(page.getByRole('button', { name: 'Undo', exact: true }));
  await expect(said(page)).toHaveText(START);
  await expect(moves(page).getByRole('button')).toHaveCount(8);
  await expect(page.getByRole('img', { name: /^0 leaps, best 16$/ })).toHaveCount(1);
  await press(page.getByRole('button', { name: 'Redo', exact: true }));
  await expect(said(page)).toHaveText(AFTER);
  await expect(page.getByRole('img', { name: /^1 leaps?, best 16$/ })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});

test('level 29 won from the moves list alone, every line true after every leap', async ({ page }) => {
  const level = await open(page, 29);
  await expect(said(page)).toHaveText(line(['back left', 'back middle', 'back right'], ['front left', 'front middle', 'front right']));
  await expect(map(page).getByRole('listitem')).toHaveCount(15);
  await expect(map(page).getByRole('listitem').first()).toHaveText(
    'The patch has 4 rows of 3 toadstools: the back, mid-back, mid-front and front rows, each with a left, middle and right toadstool.',
  );
  await expect(moves(page).getByRole('button')).toHaveCount(12);
  const plan: [string, string[], string[]][] = [
    [leap29('amber', 'back left', 'mid-back right'), ['back middle', 'back right', 'mid-back right'], ['front left', 'front middle', 'front right']],
    [leap29('amber', 'back right', 'mid-back left'), ['back middle', 'mid-back left', 'mid-back right'], ['front left', 'front middle', 'front right']],
    [leap29('amber', 'mid-back left', 'mid-front right'), ['back middle', 'mid-back right', 'mid-front right'], ['front left', 'front middle', 'front right']],
    [leap29('blue', 'front middle', 'mid-back left'), ['back middle', 'mid-back right', 'mid-front right'], ['mid-back left', 'front left', 'front right']],
    [leap29('blue', 'mid-back left', 'back right'), ['back middle', 'mid-back right', 'mid-front right'], ['back right', 'front left', 'front right']],
    [leap29('amber', 'mid-back right', 'front middle'), ['back middle', 'mid-front right', 'front middle'], ['back right', 'front left', 'front right']],
    [leap29('amber', 'mid-front right', 'mid-back left'), ['back middle', 'mid-back left', 'front middle'], ['back right', 'front left', 'front right']],
    [leap29('blue', 'front left', 'mid-front right'), ['back middle', 'mid-back left', 'front middle'], ['back right', 'mid-front right', 'front right']],
    [leap29('blue', 'front right', 'mid-front left'), ['back middle', 'mid-back left', 'front middle'], ['back right', 'mid-front left', 'mid-front right']],
    [leap29('blue', 'mid-front left', 'mid-back right'), ['back middle', 'mid-back left', 'front middle'], ['back right', 'mid-back right', 'mid-front right']],
    [leap29('amber', 'back middle', 'mid-front left'), ['mid-back left', 'mid-front left', 'front middle'], ['back right', 'mid-back right', 'mid-front right']],
    [leap29('blue', 'mid-back right', 'back left'), ['mid-back left', 'mid-front left', 'front middle'], ['back left', 'back right', 'mid-front right']],
    [leap29('amber', 'mid-front left', 'front right'), ['mid-back left', 'front middle', 'front right'], ['back left', 'back right', 'mid-front right']],
    [leap29('blue', 'mid-front right', 'back middle'), ['mid-back left', 'front middle', 'front right'], ['back left', 'back middle', 'back right']],
    [leap29('amber', 'mid-back left', 'mid-front right'), ['mid-front right', 'front middle', 'front right'], ['back left', 'back middle', 'back right']],
  ];
  for (const [i, [name, amber, blue]] of plan.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after leap ${i + 1}, ${name}`).toHaveText(line(amber, blue));
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} leaps?, best 16$`) }), 'the move counter').toHaveCount(1);
  }
  await press(moves(page).getByRole('button', { name: leap29('amber', 'mid-front right', 'front left'), exact: true }));
  await expect(said(page)).toHaveText('Solved in 16 leaps!');
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  expect((await savedStars(page))[level.id]).toBe(3);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});
