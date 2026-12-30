import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { PLAYERS } from '../players';

/**
 * A game closed in the middle of a level opens again as the player left it, whatever they tapped to get there.
 *
 * In seven levels a finger can make moves that the solver never makes: a pair picked in the other order (levels 6,
 * 7, 9 and 11), another of the like explorers (6), any weighing (12), a firefly alone in its jar sent to an empty
 * one (16 and 25). Each used to lose the whole run when the game was closed (packages/engine/src/levelSave.ts).
 *
 * Such moves are tapped on the scene, then the page is closed and the game opened with no address, as the app opens
 * after iOS ended it. The run must be whole: every move and position, and the count in the top bar. Then Undo is
 * tapped, the game closed and opened once more, and Redo tapped; and the next move is tapped on the scene.
 *
 * Then the level is lost by taps, and the game closed on its "Oh no!" card. It opens as one Undo leaves the loss: every
 * move before the losing one, and Redo makes the same loss again. (Levels 16 and 25 are lost only after some thirty
 * moves: their loss is held without a browser.)
 * Every level, with moves of every kind, is held without a browser in levelSave.everyMove.test.ts.
 */

interface Case {
  level: number;
  /** Tapped before the game is closed. The last one is also undone and redone. */
  made: unknown[];
  /** Tapped at the end, in the reopened game. */
  next: unknown;
  /** Tapped after that: the last one loses. */
  lost?: unknown[];
}

const CASES: Case[] = [
  { level: 6, made: [{ riders: ['e1', 'g2'] }, { riders: ['e1'] }], next: { riders: ['g1', 'g0'] }, lost: [{ riders: ['g2'] }, { riders: ['e1'] }] },
  { level: 7, made: [{ riders: ['l0', 'g0'] }, { riders: ['g0'] }, { riders: ['l2', 'l1'] }], next: { riders: ['l0'] }, lost: [{ riders: ['g1', 'l0'] }] },
  { level: 9, made: [{ walkers: ['mira', 'zip'] }, { walkers: ['mira'] }], next: { walkers: ['tuk', 'elm'] }, lost: [{ walkers: ['tuk', 'elm'] }, { walkers: ['tuk', 'elm'] }] },
  { level: 11, made: [{ riders: ['thief', 'guard'] }, { riders: ['guard'] }, { riders: ['sonB', 'guard'] }], next: { riders: ['thief', 'guard'] }, lost: [{ riders: ['daughterB', 'mother'] }] },
  { level: 12, made: [{ kind: 'weigh', left: [3, 0, 9, 6], right: [11, 4, 1, 8] }, { kind: 'weigh', left: [9, 2], right: [5, 0] }], next: { kind: 'weigh', left: [7], right: [10] }, lost: [{ kind: 'accuse', coin: 4, heavy: true }] },
  { level: 16, made: [{ from: 0, to: 5 }, { from: 5, to: 4 }], next: { from: 1, to: 5 } },
  { level: 25, made: [{ from: 0, to: 6 }, { from: 6, to: 5 }], next: { from: 1, to: 6 } },
];

/** The whole run, as the game holds it. */
const run = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    return { level: s.level.id as string, history: s.history as unknown[], moves: s.moves as unknown[], future: s.future as unknown[], status: s.status.kind as string };
  });

for (const { level: n, made, next, lost } of CASES) {
  const level = LEVELS.find((l) => l.number === n)!;
  test(`level ${n} ${level.id}: closed after taps the solver never makes, it opens again as it was`, async ({ page, faults }) => {
    const taps = new Taps(page, level, page.viewportSize()!);
    const player = PLAYERS[level.id];
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    const redo = page.getByRole('button', { name: 'Redo', exact: true });
    const count = (c: number) => expect(page.locator('[data-hud-panel][role=img]')).toHaveAttribute('aria-label', new RegExp(`^${c} `));

    const ready = async () => {
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction(() => window.__taps.ready());
      await waitCameraStill(page);
      await waitIdle(page);
    };
    const reopen = async () => {
      // Any page without the game: leaving for it ends the game's page.
      await page.goto('favicon.svg');
      await page.goto('?debug&quality=low');
      await ready();
    };
    const play = async (move: unknown, i: number) => {
      taps.step = i + 1;
      await player.move(taps, move, (await taps.snapshot()).state, i);
      await page.waitForFunction((c) => window.__riddle!.getState().moves.length === c, i + 1);
      await waitIdle(page);
      expect((await run(page)).moves[i], 'the move tapped is the move played, in the order it was tapped').toEqual(move);
    };

    await page.addInitScript(READ_SCENE);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < n).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await ready();
    await player.setup?.(taps);
    for (const [i, move] of made.entries()) await play(move, i);
    const left = await run(page);
    expect(left.status).toBe('playing');

    await reopen();
    expect(await run(page), 'the whole run is back').toEqual(left);
    await count(made.length);

    await taps.tapButton(undo, 'Undo');
    await count(made.length - 1);
    const undone = await run(page);
    expect(undone.history).toEqual(left.history.slice(0, -1));
    expect(undone.future).toHaveLength(1);

    await reopen();
    expect(await run(page), 'the run and its undone move are back').toEqual(undone);
    await taps.tapButton(redo, 'Redo');
    await count(made.length);
    await waitIdle(page);
    expect(await run(page)).toEqual(left);

    await player.setup?.(taps);
    await play(next, made.length);

    if (lost) {
      const card = page.getByRole('dialog', { name: 'Oh no!' });
      for (const [i, move] of lost.entries()) {
        await player.setup?.(taps);
        await play(move, made.length + 1 + i);
      }
      await expect(card).toBeVisible({ timeout: 30_000 });
      const over = await run(page);
      expect(over.status).toBe('lost');

      await reopen();
      const state = over.history[over.history.length - 1];
      expect(await run(page), 'closed on the loss: it opens as one Undo leaves it').toEqual({
        level: level.id,
        history: over.history.slice(0, -1),
        moves: over.moves.slice(0, -1),
        future: [{ state, move: over.moves[over.moves.length - 1] }],
        status: 'playing',
      });
      await count(over.moves.length - 1);
      await taps.tapButton(redo, 'Redo');
      await expect(card).toBeVisible({ timeout: 30_000 });
      expect(await run(page)).toEqual(over);
    }
    expectClean(faults);
  });
}
