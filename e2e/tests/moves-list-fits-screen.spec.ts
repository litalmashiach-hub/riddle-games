import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectCounter, passRulesCard, test } from './fixtures';

/**
 * The moves list, once the focus is in it, is a panel on the screen (MovesList.tsx). In a level with many
 * moves it used to be taller than an iPhone held sideways: the focus on a button below the screen's edge
 * then scrolled the whole play screen up (the top bar gone, the bottom buttons 87 points higher), and the
 * first touch on Undo after that was lost. The touch moves the focus to Undo, the panel folds away, the
 * screen falls back, and the finger's lift lands on the scene where Undo had been, so no click reaches it.
 *
 * Now the panel is never taller than the screen and scrolls inside itself. Level 7 has the longest lists.
 */

const level = LEVELS.find((l) => l.number === 7)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });

/** Presses a moves-list button with a key: focus on it, then Enter. Waits while the last flight plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

test('level 7: the focus on the last button of a long moves list leaves the screen where it is, and a touch on Undo then undoes', async ({ page }) => {
  await page.goto(`?quality=low#/level/${level.id}`);
  await passRulesCard(page, level.title);
  // Two flights by key: the Coral couple over, Mr Coral back. Five birds and the balloon are then on the near
  // island, and the list is long.
  await press(moves(page).getByRole('button', { name: 'Send the Coral couple over', exact: true }));
  await expectCounter(page, 1, level.moves.length);
  await press(moves(page).getByRole('button', { name: 'Send Mr Coral back', exact: true }));
  await expectCounter(page, 2, level.moves.length);
  await expect(moves(page).getByRole('button').first()).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  expect(await moves(page).getByRole('button').count(), 'buttons in the list: enough to be taller than the screen as one panel').toBeGreaterThanOrEqual(12);

  // A key player goes down the list to its last button.
  const last = moves(page).getByRole('button').last();
  await last.focus();
  await expect(last).toBeFocused();
  const seen = await page.getByTestId('moves-list').evaluate((panel) => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
    };
    // Everything around the panel that has been scrolled: the play screen must not be.
    const scrolled: string[] = [];
    for (let e = panel.parentElement; e; e = e.parentElement) if (e.scrollTop !== 0 || e.scrollLeft !== 0) scrolled.push(`${e.tagName.toLowerCase()}.${e.className.slice(0, 40)}: ${e.scrollLeft}, ${e.scrollTop}`);
    return { screen: window.innerHeight, panel: box(panel), focused: box(document.activeElement!), rules: box(document.querySelector('button[aria-label="Rules"]')!), scrolled, page: [window.scrollX, window.scrollY] };
  });
  expect.soft(seen.scrolled, 'what the focus scrolled around the moves list').toEqual([]);
  expect.soft(seen.page, 'the page itself, scrolled').toEqual([0, 0]);
  expect.soft(seen.panel.top, 'the top of the panel').toBeGreaterThanOrEqual(0);
  expect.soft(seen.panel.bottom, 'the bottom of the panel').toBeLessThanOrEqual(seen.screen);
  expect.soft(seen.rules.top, 'the top bar is still on the screen').toBeGreaterThanOrEqual(0);
  // The focused button is where the player can see it: inside the panel's own box.
  expect.soft(seen.focused.top, 'the top of the focused button').toBeGreaterThanOrEqual(seen.panel.top);
  expect.soft(seen.focused.bottom, 'the bottom of the focused button').toBeLessThanOrEqual(seen.panel.bottom);

  // A finger on Undo, with the focus still in the list.
  await page.getByRole('button', { name: 'Undo', exact: true }).tap();
  await expectCounter(page, 1, level.moves.length);
});
