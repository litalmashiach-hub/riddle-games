import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, seedProgress, test } from './fixtures';

/**
 * Cues that once leaned on colour alone now say it in words too, for a player who can't tell some colours apart
 * (a color-blind check of every level, 11 Dec 2026):
 *
 * - Level 11: the Cast off button turns pink when the crew aboard breaks a rule, and gold when it can go. To a player
 *   who can't tell blue from yellow those look the same, so the button also says "✕ can’t go", and VoiceOver says
 *   "can’t go" with it. Its spoken name starts with the words it shows, then says which son or daughter
 *   rides ("Cast off, Son + Guard (the first son)"), so two of a kind aboard are told apart.
 * - Levels 13 and 23: green and orange frogs look alike to a player who can't tell red from green. The rules card
 *   names each team's badge too, the green frogs' flower and the orange frogs' crown, as do Hint's words.
 *
 * Level 10's cog names and the frogs' hint words are pinned by the levels' own unit tests.
 */

const level = (n: number) => LEVELS.find((l) => l.number === n)!;

async function open(page: Page, n: number) {
  const l = level(n);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < n).map((x) => [x.id, 3])));
  await page.goto(`?quality=low#/level/${l.id}`);
  return l;
}

/** Presses a button as VoiceOver would: focus on it, then Enter. */
async function press(page: Page, name: string) {
  const b = page.getByRole('button', { name, exact: true });
  await expect(b).toBeVisible();
  await b.focus();
  await b.press('Enter');
}

test('level 11: the Cast off button says in words when the crew aboard can’t go', async ({ page }) => {
  const l = await open(page, 11);
  await passRulesCard(page, l.title);
  const castOff = page.getByRole('button', { name: /^Cast off, / });
  await expect(castOff).toHaveAccessibleName('Cast off, tap people to board');
  await expect(castOff).not.toContainText('can’t go');

  // A son can't steer: the raft can't go with him alone.
  await press(page, 'Son, the first');
  await expect(castOff).toHaveAccessibleName('Cast off, can’t go: Son (the first son)');
  await expect(castOff.locator('div')).toHaveText('✕ can’t go: Son');

  // With the guard to steer, it can.
  await press(page, 'Guard');
  await expect(castOff).toHaveAccessibleName('Cast off, Son + Guard (the first son)');
  await expect(castOff.locator('div')).toHaveText('Son + Guard');

  // The longest crew that can't go, the two daughters, still fits on the screen in one line. Both daughters
  // aboard need no word on which: the spoken name is the shown words.
  await press(page, 'Son, the first');
  await press(page, 'Guard');
  await expect(castOff).toHaveAccessibleName('Cast off, tap people to board');
  await press(page, 'Daughter, the first');
  await press(page, 'Daughter, the second');
  await expect(castOff).toHaveAccessibleName('Cast off, can’t go: Daughter + Daughter');
  await expect(castOff.locator('div')).toHaveText('✕ can’t go: Daughter + Daughter');
  await expect(castOff).toBeInViewport({ ratio: 1 });
  const lines = await castOff.locator('div').evaluate((d) => Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).lineHeight)));
  expect(lines, 'lines of the crew under Cast off').toBe(1);

  // A press still gives the reason, and casts nothing off.
  await castOff.focus();
  await castOff.press('Enter');
  await expect(page.getByText('Only Dad, Mom or the guard can steer.')).toBeVisible();
});

for (const [n, count] of [
  [13, 'Three'],
  [23, 'Four'],
] as const) {
  test(`level ${n}: the rules card names each frog team's badge as well as its colour`, async ({ page }) => {
    const l = await open(page, n);
    const card = page.getByRole('dialog', { name: `Rules: level ${n}, ${l.title}` });
    await expect(card).toBeVisible();
    await expect(card).toContainText(`${count} green frogs with flowers and ${count.toLowerCase()} orange frogs with crowns want to swap sides of the lagoon.`);
  });
}
