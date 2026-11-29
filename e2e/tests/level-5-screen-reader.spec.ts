import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 5, Bridge and Torch, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-1-screen-reader.spec.ts does for level 1. Levels open in order, so without
 * this a blind player stops here. Every button is found by its role and spoken name and pressed with the keyboard
 * (Enter on the focused button: the click VoiceOver's double tap makes). After each crossing the live region must
 * say what is written out here, worked out by hand from the riddle, not read from the game. No `?debug` hook.
 */

const l = LEVELS.find((x) => x.number === 5)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const START = 'Near side: the torch, Pip, Juno, Bram and Grandpa Mo. Temple side: nobody. Torch time: 0 of 17 minutes.';
const FIRST = [
  'Send Pip and Juno across, 2 minutes',
  'Send Pip and Bram across, 5 minutes',
  'Send Pip and Grandpa Mo across, 10 minutes',
  'Send Pip across, 1 minute',
  'Send Juno and Bram across, 5 minutes',
  'Send Juno and Grandpa Mo across, 10 minutes',
  'Send Juno across, 2 minutes',
  'Send Bram and Grandpa Mo across, 10 minutes',
  'Send Bram across, 5 minutes',
  'Send Grandpa Mo across, 10 minutes',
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
  await expect(page.getByRole('dialog', { name: `Rules: level 5, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 5 won with the moves list alone, in 17 minutes, and the state said after every crossing is true', async ({ page }) => {
  await open(page);
  await expect(said(page)).toHaveText(START);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
  // The scene keeps its own controls for a sighted player: the name tags and the Cross button are still there.
  await expect(page.getByRole('button', { name: 'Pip, 1 minute' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Grandpa Mo, 10 minutes' })).toHaveCount(1);

  const steps: [string, string][] = [
    ['Send Pip and Juno across, 2 minutes', 'Near side: Bram and Grandpa Mo. Temple side: the torch, Pip and Juno. Torch time: 2 of 17 minutes.'],
    ['Send Pip back, 1 minute', 'Near side: the torch, Pip, Bram and Grandpa Mo. Temple side: Juno. Torch time: 3 of 17 minutes.'],
    ['Send Bram and Grandpa Mo across, 10 minutes', 'Near side: Pip. Temple side: the torch, Juno, Bram and Grandpa Mo. Torch time: 13 of 17 minutes.'],
    ['Send Juno back, 2 minutes', 'Near side: the torch, Pip and Juno. Temple side: Bram and Grandpa Mo. Torch time: 15 of 17 minutes.'],
    ['Send Pip and Juno across, 2 minutes', 'Solved in 5 crossings!'],
  ];
  for (const [i, [name, after]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after crossing ${i + 1}, ${name}`).toHaveText(after);
    if (i < steps.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} crossings?, best 5$`) }), 'the move counter').toHaveCount(1);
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

test('level 5: only the torch side walks, the spent torch is said as a loss with no minutes, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Send Pip and Grandpa Mo across, 10 minutes', exact: true }));
  await expect(said(page)).toHaveText('Near side: Juno and Bram. Temple side: the torch, Pip and Grandpa Mo. Torch time: 10 of 17 minutes.');
  await expect(moves(page).getByRole('button')).toHaveText(['Send Pip and Grandpa Mo back, 10 minutes', 'Send Pip back, 1 minute', 'Send Grandpa Mo back, 10 minutes']);
  await press(moves(page).getByRole('button', { name: 'Send Pip back, 1 minute', exact: true }));
  await press(moves(page).getByRole('button', { name: 'Send Pip and Bram across, 5 minutes', exact: true }));
  await press(moves(page).getByRole('button', { name: 'Send Pip back, 1 minute', exact: true }));
  await expect(said(page)).toHaveText('Near side: the torch, Pip and Juno. Temple side: Bram and Grandpa Mo. Torch time: 17 of 17 minutes.');
  await press(moves(page).getByRole('button', { name: 'Send Pip and Juno across, 2 minutes', exact: true }));
  // Where everyone was left; the 19 minutes are the loss card's own words.
  await expect(said(page)).toHaveText(/^(Oh no! )?Near side: nobody\. Temple side: the torch, Pip, Juno, Bram and Grandpa Mo\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('That took 19 minutes');
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Near side: the torch, Pip and Juno. Temple side: Bram and Grandpa Mo. Torch time: 17 of 17 minutes.');
  await expect(moves(page).getByRole('button')).toHaveText(['Send Pip and Juno across, 2 minutes', 'Send Pip across, 1 minute', 'Send Juno across, 2 minutes']);
  expect(await pointers(page)).toBe(0);
});
