import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectCounter, mapButton, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * A level left unfinished comes back as the player left it (packages/engine/src/levelSave.ts): after iOS ended
 * the app in the background, or after the web page was reloaded. Here the page is reloaded, which ends the
 * game's page as the end of the app does, and starts it again from what is stored on the device.
 *
 * For every level: some moves, one undone (so there is a move to redo) and a hint asked; then a reload. The level's
 * session after the reload, read through the debug hook, must hold the same moves, the same states, the same redo
 * list and the same hint count; the top bar counts the same moves; and the level plays on from there.
 *
 * Moves are played through the game's own store, as in levels.spec.ts.
 */

const KEY = 'riddle-games:level:v1';

/** What the reload must keep: the run, as the level's own rules see it. */
async function run(page: Page) {
  return page.evaluate(() => {
    const s = window.__riddle!.getState();
    const rules = s.level.rules;
    return {
      level: s.level.id as string,
      moves: JSON.stringify(s.moves),
      states: s.history.map((x: unknown) => rules.key(x)) as string[],
      now: JSON.stringify(s.history[s.history.length - 1]),
      redo: s.future.map((f: { state: unknown }) => rules.key(f.state)) as string[],
      hints: s.hintsUsed as number,
      status: s.status.kind as string,
    };
  });
}

const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);

/** Waits until the game takes input again after an undo or a redo. */
const settled = (page: Page) => page.waitForFunction(() => !window.__riddle!.getState().busy);

for (const level of LEVELS) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}: comes back as it was left after a reload`, async ({ page }) => {
    // Some moves: half the way to a win, at most six (the long levels' animations are slow in software), at least two.
    const made = level.moves.slice(0, Math.min(6, Math.max(2, Math.floor(level.moves.length / 2))));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    for (const [i, move] of made.entries()) await playMove(page, move, i + 1);
    await page.evaluate(() => window.__riddle!.getState().askHint());
    await page.evaluate(() => window.__riddle!.getState().undo());
    await settled(page);
    const before = await run(page);
    expect(before.status).toBe('playing');
    expect(before.redo).toHaveLength(1);
    expect(before.hints).toBe(1);
    expect(await stored(page), 'the run is saved on the device').toContain(`"level":"${level.id}"`);

    await page.reload();
    await waitForSession(page, level.id);
    expect(await run(page), 'the same level, moves, states, redo list and hints').toEqual(before);
    // The way back in is the rules card, with the board behind it as it was left.
    await passRulesCard(page, level.title);
    const bestMoves = await page.evaluate(() => window.__riddle!.getState().level.bestMoves as number);
    await expectCounter(page, made.length - 1, bestMoves);

    // It plays on: Redo brings back the undone move, and the run goes on to the next move of a win.
    await page.evaluate(() => window.__riddle!.getState().redo());
    await settled(page);
    expect((await run(page)).moves).toBe(JSON.stringify(made));
    const next = level.moves[made.length];
    if (next !== undefined) await playMove(page, next, made.length + 1);
  });
}

test('a start with no address opens the level left unfinished; leaving it for the map clears it', async ({ page }) => {
  const level = LEVELS[1];
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await playMove(page, level.moves[0], 1);
  const before = await run(page);

  // As the app opens after iOS ended it: no address of a screen.
  await page.goto('about:blank');
  await page.goto('?debug&quality=low');
  await waitForSession(page, level.id);
  await expect(page).toHaveURL(new RegExp(`#/level/${level.id}$`));
  expect(await run(page)).toEqual(before);
  await passRulesCard(page, level.title);

  // Leaving for the map ends the run: the next start opens the map, and the level opens fresh.
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await expect(mapButton(page, level.number, level.title)).toBeVisible();
  expect(await stored(page), 'cleared on leaving').toBe('');
  await page.goto('about:blank');
  await page.goto('?debug&quality=low');
  await expect(mapButton(page, level.number, level.title)).toBeVisible();
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  expect((await run(page)).moves).toBe('[]');
});

test('a restart and a win each clear the save; a broken save opens the level fresh', async ({ page }) => {
  const level = LEVELS[1];
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await playMove(page, level.moves[0], 1);
  expect(await stored(page)).toContain(level.id);
  await page.evaluate(() => window.__riddle!.getState().restart());
  expect(await stored(page), 'cleared by a restart').toBe('');

  for (const [i, move] of level.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  expect(await stored(page), 'cleared by a win').toBe('');
  await page.reload();
  await waitForSession(page, level.id);
  expect((await run(page)).moves, 'a won level opens fresh').toBe('[]');

  // A save that the level's rules don't lead to (as after a change of its rules) is dropped, not half brought back.
  await page.evaluate(
    ([k, id]) => localStorage.setItem(k, JSON.stringify({ format: 1, level: id, start: 'not this start', moves: [], undone: [], hints: 1, at: 'x' })),
    [KEY, level.id] as const,
  );
  await page.reload();
  await waitForSession(page, level.id);
  const fresh = await run(page);
  expect(fresh.moves).toBe('[]');
  expect(fresh.hints).toBe(0);
  expect(await stored(page), 'and cleared').toBe('');
  await page.evaluate((k) => localStorage.setItem(k, '{not json'), KEY);
  await page.reload();
  await waitForSession(page, level.id);
  expect((await run(page)).moves).toBe('[]');
});
