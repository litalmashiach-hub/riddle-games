import { LEVELS } from '../levels';
import { expect, mapButton, passRulesCard, playMove, PROGRESS_KEY, savedStars, seedProgress, test, waitForSession } from './fixtures';

/**
 * A game closed right after the winning move, before the "Solved!" card, keeps the win (packages/engine/src/levelSave.ts,
 * keepLevelSaved's `onWon`; apps/web/src/rating.ts, keepWin). Each level's own end scene plays for 0.8 to 6.6 s
 * between the winning move and its card. When the stars were saved only with the card, a player who swiped the app
 * away in that time, or whose app iOS ended in the background (where the card's timer never runs), lost them, and the
 * level's save was already cleared, so it opened fresh. Here the page is reloaded in that time, which ends the game's
 * page as the end of the app does.
 */

const LEVEL_KEY = 'riddle-games:level:v1';

for (const level of LEVELS.slice(0, 2)) {
  test(`level ${level.number}: a reload right after the winning move, before the card, keeps the stars`, async ({ page }) => {
    // Level 2 as a later win: level 1 already solved, so that the map shows it unlocked.
    if (level.number > 1) await seedProgress(page, { [LEVELS[0].id]: 3 });
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    const last = level.moves.length - 1;
    for (const [i, move] of level.moves.slice(0, last).entries()) await playMove(page, move, i + 1);

    // The winning move, and in the same moment (no wait for the card) what the device holds.
    const now = await page.evaluate(
      ([m, pk, lk, id]) => {
        window.__riddle!.getState().play(m);
        const s = window.__riddle!.getState();
        return {
          status: s.status.kind as string,
          card: !!document.querySelector('[role="dialog"][aria-label="Solved!"]'),
          stars: (JSON.parse(localStorage.getItem(pk) ?? '{"stars":{}}').stars ?? {})[id] ?? 0,
          save: localStorage.getItem(lk),
        };
      },
      [level.moves[last], PROGRESS_KEY, LEVEL_KEY, level.id] as const,
    );
    expect(now.status).toBe('won');
    expect(now.card, 'the card is not up yet').toBe(false);
    expect(now.stars, 'the stars are saved at the winning move itself').toBe(3);
    expect(now.save, 'and the level save is cleared').toBe('');

    await page.reload();
    await waitForSession(page, level.id);
    expect(await savedStars(page)).toMatchObject({ [level.id]: 3 });
    expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'a won level opens fresh').toBe(0);
    await page.goto('?quality=low#/');
    await expect(mapButton(page, level.number, level.title)).toHaveAccessibleName(/, 3 of 3 stars$/);
  });
}

test('the stars are kept once, at the winning move: the card that follows changes nothing', async ({ page }) => {
  const level = LEVELS[0];
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  const writes = await page.evaluate((pk) => {
    const w = window as unknown as { __progressWrites: string[] };
    w.__progressWrites = [];
    const o = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === pk) w.__progressWrites.push(v);
      return o.call(this, k, v);
    };
    return true;
  }, PROGRESS_KEY);
  expect(writes).toBe(true);
  for (const [i, move] of level.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  const seen = await page.evaluate(() => (window as unknown as { __progressWrites: string[] }).__progressWrites);
  expect(seen.length).toBeGreaterThan(0);
  for (const text of seen) expect(JSON.parse(text).stars[level.id]).toBe(3);
  expect(await savedStars(page)).toMatchObject({ [level.id]: 3 });
});
