import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 7, Three Jealous Couples, the way a VoiceOver player plays it: with the moves list
 * (apps/web/src/movesList.ts), never a tap on the 3D scene, as screen-reader-levels.spec.ts does for levels 2 to 6.
 * Every button is found by its role and its spoken name, and pressed with the keyboard (Enter on the focused
 * button: the click that VoiceOver's double tap makes). After each flight the list's live region must say the
 * truth, as written out here by hand, not read from the game. No `?debug` hook: the game is not reached into.
 */

const START = 'Near island: the balloon and all three couples. Far island: nobody.';
/** The buttons at the start, by group: each group a heading of its own, which VoiceOver's rotor jumps by. */
const GROUPS: [string, string[]][] = [
  ['One bird flies', ['Send Mr Coral over', 'Send Mrs Coral over', 'Send Mr Teal over', 'Send Mrs Teal over', 'Send Mr Plum over', 'Send Mrs Plum over']],
  ['A couple flies', ['Send the Coral couple over', 'Send the Teal couple over', 'Send the Plum couple over']],
  [
    'Two of different couples fly',
    [
      'Send Mr Coral and Mr Teal over',
      'Send Mr Coral and Mrs Teal over',
      'Send Mr Coral and Mr Plum over',
      'Send Mr Coral and Mrs Plum over',
      'Send Mrs Coral and Mr Teal over',
      'Send Mrs Coral and Mrs Teal over',
      'Send Mrs Coral and Mr Plum over',
      'Send Mrs Coral and Mrs Plum over',
      'Send Mr Teal and Mr Plum over',
      'Send Mr Teal and Mrs Plum over',
      'Send Mrs Teal and Mr Plum over',
      'Send Mrs Teal and Mrs Plum over',
    ],
  ],
];
const FIRST = GROUPS.flatMap(([, names]) => names);
const WIN: [string, string][] = [
  ['Send the Coral couple over', 'Near island: the Teal couple and the Plum couple. Far island: the balloon and the Coral couple.'],
  ['Send Mr Coral back', 'Near island: the balloon, the Teal couple, the Plum couple and Mr Coral. Far island: Mrs Coral.'],
  ['Send Mrs Teal and Mrs Plum over', 'Near island: Mr Coral, Mr Teal and Mr Plum. Far island: the balloon, Mrs Coral, Mrs Teal and Mrs Plum.'],
  ['Send Mrs Coral back', 'Near island: the balloon, the Coral couple, Mr Teal and Mr Plum. Far island: Mrs Teal and Mrs Plum.'],
  ['Send Mr Teal and Mr Plum over', 'Near island: the Coral couple. Far island: the balloon, the Teal couple and the Plum couple.'],
  ['Send the Teal couple back', 'Near island: the balloon, the Coral couple and the Teal couple. Far island: the Plum couple.'],
  ['Send Mr Coral and Mr Teal over', 'Near island: Mrs Coral and Mrs Teal. Far island: the balloon, the Plum couple, Mr Coral and Mr Teal.'],
  ['Send Mrs Plum back', 'Near island: the balloon, Mrs Coral, Mrs Teal and Mrs Plum. Far island: Mr Coral, Mr Teal and Mr Plum.'],
  ['Send Mrs Coral and Mrs Teal over', 'Near island: Mrs Plum. Far island: the balloon, the Coral couple, the Teal couple and Mr Plum.'],
  ['Send Mrs Coral back', 'Near island: the balloon, Mrs Coral and Mrs Plum. Far island: the Teal couple, Mr Coral and Mr Plum.'],
  ['Send Mrs Coral and Mrs Plum over', 'Solved in 11 flights!'],
];
// Mrs Coral in the basket with Mr Teal, without Mr Coral: jealousy.
const LOSS: [string, string] = ['Send Mrs Coral and Mr Teal over', 'Near island: the Plum couple, Mr Coral and Mrs Teal. Far island: the balloon, Mrs Coral and Mr Teal.'];

const level = LEVELS.find((l) => l.number === 7)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last flight plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus: no button of it lies under a finger. */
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
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 7, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await expect(said(page)).toHaveText(START);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
  await expect(moves(page).getByRole('heading')).toHaveText(GROUPS.map(([name]) => name));
  for (const [name, buttons] of GROUPS)
    await expect(moves(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) }).getByRole('button')).toHaveText(buttons);
}

test('level 7 won with the moves list alone, and the state said after every flight is true', async ({ page }) => {
  await open(page);
  for (const [i, [name, after]] of WIN.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after flight ${i + 1}, ${name}`).toHaveText(after);
    if (i < WIN.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} ${i ? 'flights' : 'flight'}, best 11$`) }), 'the move counter').toHaveCount(1);
      // The focus stays in the list, so VoiceOver goes on from there and not from the top of the page.
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
  }
  // The last flight's count is on the win card: the top bar, with the counter, hides behind the card.
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toContainText('11 flights.');
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  await expectUnseen(page);
});

test('level 7: a jealous flight is said, the loss card gives the reason, and Undo brings the list back', async ({ page }) => {
  await open(page);
  const [name, after] = LOSS;
  await press(moves(page).getByRole('button', { name, exact: true }));
  await expect(said(page)).toHaveText(after);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('Mrs Coral was in the balloon with Mr Teal without Mr Coral. Jealousy!');
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(START);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
  await expect(moves(page).getByRole('heading')).toHaveText(GROUPS.map(([name]) => name));
  for (const [name, buttons] of GROUPS)
    await expect(moves(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) }).getByRole('button')).toHaveText(buttons);
});
