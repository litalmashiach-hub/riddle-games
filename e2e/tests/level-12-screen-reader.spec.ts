import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 12, The Twelve Coins, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-11-screen-reader.spec.ts does for level 11. Levels open in order, so without
 * this a blind player stops here. Every button is found by its role and spoken name and pressed with the keyboard
 * (Enter on the focused button: the click VoiceOver's double tap makes). After each move the live region must say
 * what is written out here, worked out by hand from the riddle, not read from the game. No `?debug` hook.
 */

const l = LEVELS.find((x) => x.number === 12)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const START = 'Could be heavier or lighter: coins 1 to 12. 3 weighings left.';
const NAMES = Array.from({ length: 12 }, (_, i) => [`Coin ${i + 1} is the fake, heavier`, `Coin ${i + 1} is the fake, lighter`]).flat();
const FIRST = [
  'Coin 1 against 2',
  'Coins 1 and 2 against 3 and 4',
  'Coins 1 to 3 against 4 to 6',
  'Coins 1 to 4 against 5 to 8',
  'Coins 1 to 5 against 6 to 10',
  'Coins 1 to 6 against 7 to 12',
  ...NAMES,
];

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last weighing plays out. */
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

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${l.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 12, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
  await expect(said(page)).toHaveText(START);
  await expect(map(page).getByRole('listitem')).toHaveText(['No weighings yet. The balance may be used 3 times.']);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
}

test('level 12 won with the moves list alone, in 4 moves, and the state said after every move is true', async ({ page }) => {
  await open(page);
  // The scene keeps its own controls for a sighted player.
  await expect(page.getByRole('button', { name: /^Weigh/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Name the fake', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Clues on', exact: true })).toHaveCount(1);

  // Worked out by hand: four against four; then three proven genuine coins against three of the doubtful four;
  // then two of the three that may be light. The vault picks its answers; the words follow from them by the rules.
  const steps: [string, string][] = [
    ['Coins 1 to 4 against 5 to 8', 'Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.'],
    ['Coins 1 to 3 against 9 to 11', 'Coins 1 to 3 against 9 to 11: the left side is heavier. Could only be lighter: coins 9 to 11. Genuine: coins 1 to 8 and 12. 1 weighing left.'],
    ['Coin 9 against 10', 'Coin 9 against 10: the right side is heavier. Could only be lighter: coin 9. Genuine: coins 1 to 8 and 10 to 12. No weighings left.'],
    ['Coin 9 is the fake, lighter', 'Solved in 4 moves!'],
  ];
  for (const [i, [name, after]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
    if (i < steps.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} moves?, best 4$`) }), 'the move counter').toHaveCount(1);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
    if (i === 1)
      await expect(map(page).getByRole('listitem')).toHaveText([
        'Weighing 1, coins 1 to 4 against 5 to 8: perfect balance.',
        'Weighing 2, coins 1 to 3 against 9 to 11: the left side is heavier.',
      ]);
    if (i === 2) await expect(moves(page).getByRole('button')).toHaveText(NAMES);
  }
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[l.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 12: a guess is said as a loss, the card gives the reason, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Coins 1 to 4 against 5 to 8', exact: true }));
  await expect(said(page)).toHaveText('Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.');
  // Naming a coin that might be the fake, before it is proven: a guess.
  await press(moves(page).getByRole('button', { name: 'Coin 9 is the fake, heavier', exact: true }));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  // The card says that it was a guess, and names another answer that still fits: never "Right coin".
  await expect(card).toContainText('A guess is not a proof! Your weighings still fit 8 answers. It could just as well be coin 9, lighter.');
  await expect(card).not.toContainText('Right coin');
  await expect(said(page)).toHaveText(/^(Oh no! )?Coins 1 to 4 against 5 to 8: perfect balance\. Could be heavier or lighter: coins 9 to 12\. Genuine: coins 1 to 8\. 2 weighings left\.$/);
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.');
  await expect(moves(page).getByRole('button', { name: 'Coin 9 is the fake, heavier', exact: true })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});
