import { LEVELS } from '../levels';
import { expect, seedProgress, test } from './fixtures';
import type { Page } from '@playwright/test';

/**
 * A tap on a locked level's card, as a new player makes it. The "no" sound alone left a muted phone silent:
 * the tap now also shakes the card and brings up a note that says what opens the level, low on the screen,
 * clear of the header and wholly in view. The level does not open, and the note goes by itself.
 */

const note = (page: Page) => page.getByTestId('locked-note');

/** The note lies wholly on the screen and covers none of the header's buttons. */
async function expectNoteClear(page: Page) {
  const faults = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="locked-note"]')!.getBoundingClientRect();
    const out: string[] = [];
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) out.push('the note is partly off the screen');
    for (const b of document.querySelectorAll('header button, header [role="img"]')) {
      const r = b.getBoundingClientRect();
      if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom) out.push(`the note covers ${b.getAttribute('aria-label')}`);
    }
    return out;
  });
  expect(faults).toEqual([]);
}

test('a new player taps locked levels: each answers with a note that names what opens it', async ({ page }) => {
  const one = LEVELS[0];
  await page.goto('');
  await expect(page.getByRole('button', { name: new RegExp(`^Level 1: ${one.title}`) })).toBeVisible();
  await expect(note(page)).toHaveCount(0);

  await page.getByRole('button', { name: /^Level 2:/ }).tap();
  await expect(note(page)).toHaveText(`Solve level 1 to open level 2.`);
  await expect(page, 'a locked level does not open').not.toHaveURL(/#\/level\//);
  await expect(page.getByRole('button', { name: "Let's go!" }), 'no rules card').toHaveCount(0);
  await expectNoteClear(page);
  // The note is in a live region, so VoiceOver reads it.
  await expect(page.getByRole('status').filter({ has: note(page) })).toHaveAttribute('aria-live', 'polite');

  // Further on, it says that the levels open one by one, and where the player is up to.
  await page.getByRole('button', { name: /^Level 5:/ }).tap();
  await expect(note(page)).toHaveText(`Level 5 is locked. Levels open one by one: you're up to level 1.`);
  await expect(page.getByRole('button', { name: "Let's go!" })).toHaveCount(0);
  await expectNoteClear(page);

  // It goes by itself, and an open level still opens at the first tap.
  await expect(note(page)).toHaveCount(0, { timeout: 6000 });
  await page.getByRole('button', { name: /^Level 1:/ }).tap();
  await expect(page).toHaveURL(new RegExp(`#/level/${one.id}$`));
  await expect(page.getByRole('button', { name: "Let's go!" })).toBeVisible();
});

test('with level 1 solved, the note on level 3 names level 2', async ({ page }) => {
  await seedProgress(page, { [LEVELS[0].id]: 3 });
  await page.goto('');
  await page.getByRole('button', { name: /^Level 3:/ }).tap();
  await expect(note(page)).toHaveText('Solve level 2 to open level 3.');
  await expectNoteClear(page);
});
