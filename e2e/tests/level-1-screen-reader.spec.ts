import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 1 the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts), never a tap on
 * the 3D scene. Every button is found by its role and its spoken name, as VoiceOver finds it, and pressed with
 * the keyboard (Enter on the focused button: the click that VoiceOver's double tap makes). After each move the
 * list's live region must say the truth about the banks, as written out here by hand, not read from the game.
 *
 * No `?debug` hook: the game is not reached into at all.
 */

const one = LEVELS[0];

/** The winning crossings, as the buttons name them, and what the live region must say after each one. */
const PLAN: [string, string][] = [
  ['Take the wolf across', 'Near bank: both sheep. Far bank: the boat and the wolf.'],
  ['Cross back alone', 'Near bank: the boat and both sheep. Far bank: the wolf.'],
  ['Take a sheep across', 'Near bank: a sheep. Far bank: the boat, the wolf and a sheep.'],
  ['Bring the wolf back', 'Near bank: the boat, the wolf and a sheep. Far bank: a sheep.'],
  ['Take a sheep across', 'Near bank: the wolf. Far bank: the boat and both sheep.'],
  ['Cross back alone', 'Near bank: the boat and the wolf. Far bank: both sheep.'],
  ['Take the wolf across', 'Solved in 7 crossings!'],
];

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/**
 * The list takes no room on the screen while nothing in it has the focus: a touch player sees no change, and no
 * button of it lies under a finger. The panel, its line and every button are each a 1 by 1 box: a clipped
 * panel alone is not enough, as a button's own box still takes touches and shows in the layout checks.
 */
async function expectUnseen(page: Page) {
  const big = await page.getByTestId('moves-list').evaluate((panel) =>
    [panel, ...panel.querySelectorAll('p, button')]
      .map((e) => ({ what: e.tagName + ' ' + (e.textContent ?? '').slice(0, 30), r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 || r.height > 1)
      .map(({ what, r }) => `${what}: ${Math.round(r.width)} by ${Math.round(r.height)}`),
  );
  expect(big, 'parts of the moves list that take room on the screen').toEqual([]);
}

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${one.id}`);
  // The rules card is up first, and the list waits behind it: no buttons, so nothing to reach past the card.
  await expect(page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, one.title);
  await expectUnseen(page);
}

test('level 1 won with the moves list alone, and the state said after every move is true', async ({ page }) => {
  await open(page);
  await expect(said(page)).toHaveText('Near bank: the boat, the wolf and both sheep. Far bank: nobody.');
  // Three choices at the start: the two sheep are one button.
  await expect(moves(page).getByRole('button')).toHaveText(['Cross alone', 'Take the wolf across', 'Take a sheep across']);

  for (const [i, [name, after]] of PLAN.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} ${i ? 'crossings' : 'crossing'}, best 7$`) }), 'the move counter').toHaveCount(1);
    if (i < PLAN.length - 1) {
      // The focus stays in the list, so VoiceOver goes on from there and not from the top of the page.
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
  }

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[one.id]).toBe(3);
  // With the card up the list has no buttons: the card's own are the ones to press.
  await expect(moves(page)).toHaveCount(0);
});

test('a losing move is said, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Take a sheep across', exact: true }));
  await expect(said(page)).toHaveText('Near bank: the wolf and a sheep. Far bank: the boat and a sheep.');
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('dialog', { name: 'Oh no!' }).getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Near bank: the boat, the wolf and both sheep. Far bank: nobody.');
  await expect(moves(page).getByRole('button')).toHaveText(['Cross alone', 'Take the wolf across', 'Take a sheep across']);
});

test('a keyboard user who tabs into the list sees it', async ({ page }) => {
  await open(page);
  await moves(page).getByRole('button', { name: 'Cross alone', exact: true }).focus();
  const box = (await page.getByTestId('moves-list').boundingBox())!;
  expect(box.width, 'the panel shows while it has the focus').toBeGreaterThan(100);
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  await page.locator('canvas').focus().catch(() => {});
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expectUnseen(page);
});
