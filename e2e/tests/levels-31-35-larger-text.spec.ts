import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { lossCases } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { expect, playMove, test, waitForSession } from './fixtures';

/**
 * Larger Text (docs/larger-text.md) on the five levels of Harvest Hollow, 31 to 35: at the largest text size
 * every word of the rules card, the play screen with a hint, and the loss or win card shows whole, and the
 * cards' buttons stay in view. larger-text.spec.ts checks the shell on the levels with the longest words of
 * the first thirty; this file does the same on each of the new five.
 */

const HOLLOW = LEVELS.filter((l) => l.number >= 31 && l.number <= 35);

async function expectFits(page: Page, where: string) {
  // Cards spring in; let them land.
  await page.waitForTimeout(600);
  expect(await textFaults(page), where).toEqual([]);
}

test('Harvest Hollow has its five levels', () => {
  expect(HOLLOW.map((l) => l.number)).toEqual([31, 32, 33, 34, 35]);
});

for (const level of HOLLOW) {
  test(`level ${level.number} ${level.id}: at the largest text size the rules, a hint and the end card fit`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith('app-'), 'website build with ?debug');
    await setSystemBodySize(page, SYSTEM_BODY.ax5);
    await page.goto(`?all&debug&quality=low#/level/${level.id}`);
    await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
    await expectFits(page, `rules card of level ${level.number}`);
    await expect(page.getByRole('button', { name: "Let's go!" })).toBeInViewport({ ratio: 1 });

    await waitForSession(page, level.id);
    await page.getByRole('button', { name: "Let's go!" }).tap();
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
    await page.keyboard.press('h');
    await expect(page.getByTestId('hint-toast')).toBeVisible();
    await expectFits(page, `play screen of level ${level.number}, with a hint`);

    // The loss card where the level can be lost; else the win card.
    const loss = (await lossCases()).find((c) => c.level.id === level.id);
    if (loss) {
      for (const [i, move] of loss.path.entries()) await playMove(page, move, i + 1);
      await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
      await expectFits(page, `loss card of level ${level.number}`);
      for (const name of ['Undo', 'Restart']) await expect(page.getByRole('dialog').getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    } else {
      for (const [i, move] of level.moves.entries()) await playMove(page, move, i + 1);
      await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
      await expectFits(page, `win card of level ${level.number}`);
      for (const name of ['Play again', 'All levels']) await expect(page.getByRole('dialog').getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    }
  });
}
