import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 11, Family Crossing, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-9-screen-reader.spec.ts does for level 9. Levels open in order, so without
 * this a blind player stops here. Every button is found by its role and spoken name and pressed with the keyboard
 * (Enter on the focused button: the click VoiceOver's double tap makes). After each crossing the live region must
 * say what is written out here, worked out by hand from the riddle, not read from the game. No `?debug` hook.
 */

const l = LEVELS.find((x) => x.number === 11)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const START = 'Near bank: the raft, Dad, Mom, both sons, both daughters, the guard and the thief. Far bank: nobody.';
const FIRST = [
  'Send Dad across',
  'Send Dad and Mom across',
  'Send Dad and a son across',
  'Send Dad and the guard across',
  'Send Mom across',
  'Send Mom and a daughter across',
  'Send Mom and the guard across',
  'Send the guard and a son across',
  'Send the guard and a daughter across',
  'Send the guard across',
  'Send the guard and the thief across',
];

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last crossing plays out. */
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
  await expect(page.getByRole('dialog', { name: `Rules: level 11, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
  await expect(said(page)).toHaveText(START);
  await expect(page.getByRole('list', { name: 'Map' })).toHaveCount(0);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
}

test('level 11 won with the moves list alone, in 17 crossings, and the state said after every crossing is true', async ({ page }) => {
  await open(page);
  // The scene keeps its own controls for a sighted player: the name labels and the raft's button are still there.
  await expect(page.getByRole('button', { name: 'Son, the first', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Cast off, / })).toHaveCount(1);

  // Worked out by hand from the riddle: the guard ferries the thief so he is never left with the family.
  const steps: [string, string][] = [
    ['Send the guard and the thief across', 'Near bank: Dad, Mom, both sons and both daughters. Far bank: the raft, the guard and the thief.'],
    ['Send the guard back', 'Near bank: the raft, Dad, Mom, both sons, both daughters and the guard. Far bank: the thief.'],
    ['Send the guard and a son across', 'Near bank: Dad, Mom, a son and both daughters. Far bank: the raft, a son, the guard and the thief.'],
    ['Send the guard and the thief back', 'Near bank: the raft, Dad, Mom, a son, both daughters, the guard and the thief. Far bank: a son.'],
    ['Send Dad and a son across', 'Near bank: Mom, both daughters, the guard and the thief. Far bank: the raft, Dad and both sons.'],
    ['Send Dad back', 'Near bank: the raft, Dad, Mom, both daughters, the guard and the thief. Far bank: both sons.'],
    ['Send Dad and Mom across', 'Near bank: both daughters, the guard and the thief. Far bank: the raft, Dad, Mom and both sons.'],
    ['Send Mom back', 'Near bank: the raft, Mom, both daughters, the guard and the thief. Far bank: Dad and both sons.'],
    ['Send the guard and the thief across', 'Near bank: Mom and both daughters. Far bank: the raft, Dad, both sons, the guard and the thief.'],
    ['Send Dad back', 'Near bank: the raft, Dad, Mom and both daughters. Far bank: both sons, the guard and the thief.'],
    ['Send Dad and Mom across', 'Near bank: both daughters. Far bank: the raft, Dad, Mom, both sons, the guard and the thief.'],
    ['Send Mom back', 'Near bank: the raft, Mom and both daughters. Far bank: Dad, both sons, the guard and the thief.'],
    ['Send Mom and a daughter across', 'Near bank: a daughter. Far bank: the raft, Dad, Mom, both sons, a daughter, the guard and the thief.'],
    ['Send the guard and the thief back', 'Near bank: the raft, a daughter, the guard and the thief. Far bank: Dad, Mom, both sons and a daughter.'],
    ['Send the guard and a daughter across', 'Near bank: the thief. Far bank: the raft, Dad, Mom, both sons, both daughters and the guard.'],
    ['Send the guard back', 'Near bank: the raft, the guard and the thief. Far bank: Dad, Mom, both sons and both daughters.'],
    ['Send the guard and the thief across', 'Solved in 17 crossings!'],
  ];
  for (const [i, [name, after]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after crossing ${i + 1}, ${name}`).toHaveText(after);
    if (i < steps.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} crossings?, best 17$`) }), 'the move counter').toHaveCount(1);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
  }
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[l.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 11: only the raft side rides, a broken rule is said as a loss, the card gives the reason, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Send the guard and the thief across', exact: true }));
  await expect(said(page)).toHaveText('Near bank: Dad, Mom, both sons and both daughters. Far bank: the raft, the guard and the thief.');
  await expect(moves(page).getByRole('button')).toHaveText(['Send the guard back', 'Send the guard and the thief back']);
  await press(moves(page).getByRole('button', { name: 'Send the guard back', exact: true }));
  // Mom takes a daughter and leaves Dad with the other one.
  await press(moves(page).getByRole('button', { name: 'Send Mom and a daughter across', exact: true }));
  await expect(said(page)).toHaveText(/^(Oh no! )?Near bank: Dad, both sons, a daughter and the guard\. Far bank: the raft, Mom, a daughter and the thief\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('Dad was left with a daughter without Mom.');
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Near bank: the raft, Dad, Mom, both sons, both daughters and the guard. Far bank: the thief.');
  expect(await pointers(page)).toBe(0);
});
