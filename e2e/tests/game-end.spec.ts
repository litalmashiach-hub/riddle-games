import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * The end of the game: the last level's win, with every other level solved, says the game is finished, and leads
 * on to Endless Jugs with its gold button. The sideways map then rings no level as next: it opens on the Endless
 * Jugs card, ringed. Any other state of the map is as before.
 */

const last = LEVELS[LEVELS.length - 1];
const allBut = Object.fromEntries(LEVELS.slice(0, -1).map((l) => [l.id, 3]));
const FINALE = `That was the last riddle, and you have solved all ${LEVELS.length}. Well done, riddle master!`;
/** The card with the gold "up next" ring of the sideways map: the ring is on the card's face, inside the button. */
const ringed = (page: import('@playwright/test').Page) => page.locator('button:has(> .ring-amber-200)');
/** The last win card's gold button. */
const ENDLESS_BUTTON = 'Play Endless Jugs';
/** The map's Endless Jugs card, ringed and wholly in view: what is left to play once every level is solved. */
async function expectEndlessUpNext(page: import('@playwright/test').Page) {
  await expect(ringed(page)).toHaveCount(1);
  await expect(ringed(page)).toHaveAttribute('data-testid', 'endless-card');
  await expect(page.getByTestId('endless-card')).toBeInViewport({ ratio: 1 });
}

test('the last win says every riddle is solved and leads on to Endless Jugs, and the map then rings no level but Endless Jugs', async ({ page }, testInfo) => {
  await seedProgress(page, allBut);

  // At 29 of 30 the map rings the last level, as before.
  await page.goto('?quality=low');
  await expect(ringed(page)).toHaveCount(1);
  await expect(ringed(page)).toHaveAccessibleName(new RegExp(`^Level ${last.number}: `));
  await page.screenshot({ path: testInfo.outputPath('1-map-before-the-last-win.png') });

  await page.goto(`?debug&quality=low#/level/${last.id}`);
  await waitForSession(page, last.id);
  await passRulesCard(page, last.title);
  for (const [i, move] of last.moves.entries()) await playMove(page, move, i + 1);

  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.getByText(FINALE)).toBeVisible();
  await expect(card.getByText(FINALE)).toBeInViewport({ ratio: 1 });
  // VoiceOver reads the line as the card opens: it is the card's description, and the trophy is not read.
  await expect(card).toHaveAccessibleDescription(FINALE);
  await expect(card.getByRole('button', { name: 'Next level' })).toHaveCount(0);
  for (const name of [ENDLESS_BUTTON, 'Play again', 'All levels']) await expect(card.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: testInfo.outputPath('2-last-win-card.png') });

  await card.getByRole('button', { name: 'All levels' }).tap();
  await expect(page.getByText(`${LEVELS.length * 3} / ${LEVELS.length * 3}`)).toBeVisible();
  await expectEndlessUpNext(page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath('3-map-at-30-of-30.png') });
  // And after a fresh start.
  await page.goto('?quality=low');
  await expect(page.getByText(`${LEVELS.length * 3} / ${LEVELS.length * 3}`)).toBeVisible();
  await expectEndlessUpNext(page);
});

test("the last win card's gold button opens Endless Jugs", async ({ page }) => {
  await seedProgress(page, allBut);
  await page.goto(`?debug&quality=low#/level/${last.id}`);
  await waitForSession(page, last.id);
  await passRulesCard(page, last.title);
  for (const [i, move] of last.moves.entries()) await playMove(page, move, i + 1);
  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.getByRole('button', { name: ENDLESS_BUTTON }).tap();
  // Endless Jugs' first riddle, on its rules card.
  await expect(page.getByRole('dialog', { name: 'Rules: riddle 1, Endless Jugs' })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/#\/endless$/);
});

test('any other win card is as before', async ({ page }) => {
  // A win of any other level, here level 1 with all but one level solved, has no end line.
  await seedProgress(page, { ...allBut, [LEVELS[3].id]: 0 });
  const one = LEVELS[0];
  await page.goto(`?debug&all&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText(/last riddle/)).toHaveCount(0);
  await expect(card).toHaveAccessibleDescription('');
  await expect(card.getByRole('button', { name: 'Next level' })).toBeVisible();
});

test('at the largest text size the last win card shows every word, and its buttons stay in view', async ({ page }, testInfo) => {
  // Larger Text at its largest (docs/larger-text.md): the words twice their size, the buttons pinned beside them.
  await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await seedProgress(page, allBut);
  await page.goto(`?debug&quality=low#/level/${last.id}`);
  await waitForSession(page, last.id);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  await passRulesCard(page, last.title);
  for (const [i, move] of last.moves.entries()) await playMove(page, move, i + 1);

  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toHaveAccessibleDescription(FINALE);
  await expect(card.getByRole('button', { name: 'Next level' })).toHaveCount(0);
  // Cards spring in; let it land.
  await page.waitForTimeout(1200);
  expect(await textFaults(page), 'last win card').toEqual([]);
  for (const name of [ENDLESS_BUTTON, 'Play again', 'All levels']) await expect(card.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  // The end line may sit below the fold of the card's words, which scroll; scrolled to, it is wholly in view.
  await card.getByText(FINALE).scrollIntoViewIfNeeded();
  await expect(card.getByText(FINALE)).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('last-win-card-largest-text.png') });

  await card.getByRole('button', { name: 'All levels' }).tap();
  await expect(page.getByText(`${LEVELS.length * 3} / ${LEVELS.length * 3}`)).toBeVisible();
  await expectEndlessUpNext(page);
  await page.waitForTimeout(600);
  expect(await textFaults(page), 'level map at 30 of 30').toEqual([]);
});
