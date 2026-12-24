import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 9, Bridge of Five, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-5-screen-reader.spec.ts does for level 5. Levels open in order, so without
 * this a blind player stops here. Every button is found by its role and spoken name and pressed with the keyboard
 * (Enter on the focused button: the click VoiceOver's double tap makes). After each crossing the live region must
 * say what is written out here, worked out by hand from the riddle, not read from the game. No `?debug` hook.
 */

const l = LEVELS.find((x) => x.number === 9)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const START = 'Near island: the lantern, Zip, Mira, Bo, Granny Elm and Tuk. Far island: nobody. Lantern time: 0 of 30 minutes.';
const MAP = [
  'Zip crosses in 1 minute.',
  'Mira crosses in 3 minutes.',
  'Bo crosses in 6 minutes.',
  'Granny Elm crosses in 8 minutes.',
  'Tuk crosses in 12 minutes.',
  "Two who walk together go at the slower one's pace.",
];
const FIRST = [
  'Send Zip and Mira across, 3 minutes',
  'Send Zip and Bo across, 6 minutes',
  'Send Zip and Granny Elm across, 8 minutes',
  'Send Zip and Tuk across, 12 minutes',
  'Send Mira and Bo across, 6 minutes',
  'Send Mira and Granny Elm across, 8 minutes',
  'Send Mira and Tuk across, 12 minutes',
  'Send Bo and Granny Elm across, 8 minutes',
  'Send Bo and Tuk across, 12 minutes',
  'Send Granny Elm and Tuk across, 12 minutes',
  'Send Zip across, 1 minute',
  'Send Mira across, 3 minutes',
  'Send Bo across, 6 minutes',
  'Send Granny Elm across, 8 minutes',
  'Send Tuk across, 12 minutes',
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
  await expect(page.getByRole('dialog', { name: `Rules: level 9, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
  await expect(said(page)).toHaveText(START);
  await expect(map(page).getByRole('listitem')).toHaveText(MAP);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
}

test('level 9 won with the moves list alone, in 29 minutes, and the state said after every crossing is true', async ({ page }) => {
  await open(page);
  // The scene keeps its own controls for a sighted player: the time labels are still there.
  await expect(page.getByRole('button', { name: 'Zip, 1 minute' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Tuk, 12 minutes' })).toHaveCount(1);

  const steps: [string, string][] = [
    ['Send Zip and Mira across, 3 minutes', 'Near island: Bo, Granny Elm and Tuk. Far island: the lantern, Zip and Mira. Lantern time: 3 of 30 minutes.'],
    ['Send Zip back, 1 minute', 'Near island: the lantern, Zip, Bo, Granny Elm and Tuk. Far island: Mira. Lantern time: 4 of 30 minutes.'],
    ['Send Granny Elm and Tuk across, 12 minutes', 'Near island: Zip and Bo. Far island: the lantern, Mira, Granny Elm and Tuk. Lantern time: 16 of 30 minutes.'],
    ['Send Mira back, 3 minutes', 'Near island: the lantern, Zip, Mira and Bo. Far island: Granny Elm and Tuk. Lantern time: 19 of 30 minutes.'],
    ['Send Zip and Mira across, 3 minutes', 'Near island: Bo. Far island: the lantern, Zip, Mira, Granny Elm and Tuk. Lantern time: 22 of 30 minutes.'],
    ['Send Zip back, 1 minute', 'Near island: the lantern, Zip and Bo. Far island: Mira, Granny Elm and Tuk. Lantern time: 23 of 30 minutes.'],
    ['Send Zip and Bo across, 6 minutes', 'Solved in 7 crossings!'],
  ];
  for (const [i, [name, after]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after crossing ${i + 1}, ${name}`).toHaveText(after);
    if (i < steps.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} crossings?, best 7$`) }), 'the move counter').toHaveCount(1);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
  }
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[l.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 9: only the lantern side walks, the spent lantern is said as a loss with no minutes, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Send Zip and Tuk across, 12 minutes', exact: true }));
  await expect(said(page)).toHaveText('Near island: Mira, Bo and Granny Elm. Far island: the lantern, Zip and Tuk. Lantern time: 12 of 30 minutes.');
  await expect(moves(page).getByRole('button')).toHaveText(['Send Zip and Tuk back, 12 minutes', 'Send Zip back, 1 minute', 'Send Tuk back, 12 minutes']);
  for (const name of ['Send Zip back, 1 minute', 'Send Zip and Granny Elm across, 8 minutes', 'Send Zip back, 1 minute', 'Send Zip and Bo across, 6 minutes', 'Send Zip back, 1 minute'])
    await press(moves(page).getByRole('button', { name, exact: true }));
  await expect(said(page)).toHaveText('Near island: the lantern, Zip and Mira. Far island: Bo, Granny Elm and Tuk. Lantern time: 29 of 30 minutes.');
  await press(moves(page).getByRole('button', { name: 'Send Zip and Mira across, 3 minutes', exact: true }));
  // Where everyone was left; the 32 minutes are the loss card's own words.
  await expect(said(page)).toHaveText(/^(Oh no! )?Near island: nobody\. Far island: the lantern, Zip, Mira, Bo, Granny Elm and Tuk\.$/);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('That took 32 minutes');
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Near island: the lantern, Zip and Mira. Far island: Bo, Granny Elm and Tuk. Lantern time: 29 of 30 minutes.');
  await expect(moves(page).getByRole('button')).toHaveText(['Send Zip and Mira across, 3 minutes', 'Send Zip across, 1 minute', 'Send Mira across, 3 minutes']);
  expect(await pointers(page)).toBe(0);
});
