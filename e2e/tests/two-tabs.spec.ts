import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, savedStars, seedProgress, test, waitForSession } from './fixtures';

const [one, two, three] = LEVELS;

/**
 * The website in two browser tabs, which share what is saved. The tab opened first still holds the old stars on its
 * page when the other erases them, and its next win used to save them all again. The logic tests cover the other
 * orders (packages/engine/src/twoTabs.test.ts).
 */
test('Reset progress in one tab is final: a win in a tab opened before it keeps that win alone', async ({ page, context }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: what is saved is the same at every size');
  await seedProgress(page, { [two.id]: 3, [three.id]: 2 });
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);

  const newer = await context.newPage();
  await newer.goto('#/about');
  await newer.getByRole('button', { name: 'Reset progress' }).tap();
  await newer.getByRole('alertdialog').getByRole('button', { name: 'Erase stars' }).tap();
  await expect.poll(() => savedStars(newer), 'erased').toEqual({});

  await page.bringToFront();
  for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
  expect(await savedStars(page), 'only the win made after the reset').toEqual({ [one.id]: 3 });

  // On screen too: the older tab's map counts what is saved.
  await page.getByRole('button', { name: 'All levels' }).tap();
  await expect(page.getByText(`3 / ${LEVELS.length * 3}`)).toBeVisible();
});
