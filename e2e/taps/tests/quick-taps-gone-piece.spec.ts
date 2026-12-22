import type { Page } from '@playwright/test';
import { BENCH_TOP, slotX } from '../../../levels/32-pumpkin-shuffle/src/layout';
import { rules as SHUFFLE } from '../../../levels/32-pumpkin-shuffle/src/rules';
import { acornPos } from '../../../levels/31-last-acorn/src/layout';
import { rules as ACORNS } from '../../../levels/31-last-acorn/src/rules';
import type { RiddleRules } from '../../../packages/engine/src/types';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Levels 31 and 32: several taps made while one move runs, where an earlier one of them takes away the piece that a
 * later one was made on. In these two levels a piece's tap target leaves the scene with the piece. The later tap is
 * still held (packages/fx/src/heldTaps.tsx), and must be read against the board as it is when it is taken:
 *
 * - on a piece that has gone, it does nothing. Before, it played a move worked out from the old board: a pumpkin
 *   vanished for good, a move was spent on nothing, or acorns went that nobody picked, and could lose the game. The
 *   saved game then held a move that the rules don't allow, and closing the game lost every move;
 * - on a piece that is still there, or on a place that has been filled again since, it counts, as it always did.
 *
 * Real touches, sent on the beat of the clock and not one after the answer to the other, as `page.touchscreen.tap`
 * does: drawn in software, a touch is answered only after most of a second, so taps that wait for each other come
 * a whole move apart, whatever pause was asked for. After each run the game is closed and opened again, and the run must be whole.
 */

/** Milliseconds between taps: as fast as two fingers drum, a quick double tap, and a brisk player. */
const GAPS_MS = [40, 120, 240];
/** A slow machine can put the last touch down after the first move is over: the try proves nothing, and is made again. */
const TRIES = 5;

/** The thing in place `slot` of level 32's row, and acorn `i` from the left in row `row` of level 31. */
const place = (slot: number): Vec3 => [slotX(slot), BENCH_TOP + 0.35, 0];
const acorn = (row: number, i: number): Vec3 => acornPos(row, i) as Vec3;

const CASES: { level: number; name: string; taps: Vec3[]; moves: unknown[] }[] = [
  { level: 32, name: 'the same pumpkin twice', taps: [place(4), place(0), place(0)], moves: [{ at: 4 }, { at: 0 }] },
  { level: 32, name: 'a pumpkin, then the pear that went with it', taps: [place(4), place(0), place(1)], moves: [{ at: 4 }, { at: 0 }] },
  { level: 32, name: 'a place that is emptied and filled again counts', taps: [place(4), place(0), place(2), place(0)], moves: [{ at: 4 }, { at: 0 }, { at: 2 }, { at: 0 }] },
  { level: 31, name: 'the same acorn twice', taps: [acorn(0, 0), acorn(2, 2), acorn(2, 2)], moves: [{ row: 0, take: 3 }, { row: 2, take: 2 }] },
  { level: 31, name: 'an acorn, then one that is still there', taps: [acorn(0, 0), acorn(2, 2), acorn(2, 1)], moves: [{ row: 0, take: 3 }, { row: 2, take: 2 }, { row: 2, take: 1 }] },
];

/** Taps at these points, `gap` ms from one to the next. Each finger is down for 20 ms. */
async function tapEvery(page: Page, points: Point[], gap: number) {
  const cdp = await page.context().newCDPSession(page);
  const sent: Promise<unknown>[] = [];
  const start = Date.now();
  const at = async (ms: number, event: Parameters<typeof cdp.send<'Input.dispatchTouchEvent'>>[1]) => {
    const wait = start + ms - Date.now();
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    sent.push(cdp.send('Input.dispatchTouchEvent', event));
  };
  for (const [i, p] of points.entries()) {
    await at(i * gap, { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
    await at(i * gap + 20, { type: 'touchEnd', touchPoints: [] });
  }
  await Promise.all(sent);
  await cdp.detach();
}

/** The whole run, as the game holds it. */
const run = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    return { moves: s.moves as unknown[], history: s.history as unknown[], status: s.status.kind as string };
  });

/** Waits until a move has been made and nothing has moved for a while: every held tap has been taken or let go. */
const allTaken = (page: Page) =>
  page.waitForFunction((quiet) => {
    const w = window as any;
    const s = w.__riddle.getState();
    if (s.busy || s.moves.length !== w.__quiet?.moves) w.__quiet = { moves: s.moves.length, since: performance.now() };
    return s.moves.length > 0 && performance.now() - w.__quiet.since > quiet;
  }, 1500);

for (const c of CASES) {
  const level = LEVELS.find((l) => l.number === c.level)!;
  // Four taps at the longest pause take as long as the first move: too close to tell what came during it.
  for (const gap of GAPS_MS.filter((g) => g * (c.taps.length - 1) <= 500)) {
    test(`level ${c.level}, taps ${gap} ms apart during a move: ${c.name}`, async ({ page, faults }) => {
      const taps = new Taps(page, level, page.viewportSize()!);
      const ready = async () => {
        await waitForSession(page, level.id);
        await passRulesCard(page, level.title);
        await page.waitForFunction(() => window.__taps.ready());
        await waitCameraStill(page);
        await waitIdle(page);
      };
      // Every board that these moves lead to, by the rules.
      const rules: RiddleRules<any, any> = c.level === 32 ? SHUFFLE : ACORNS;
      const boards = c.moves.reduce<unknown[]>((h, m) => [...h, rules.apply(h[h.length - 1], m)], [rules.initialState]);

      await page.addInitScript(READ_SCENE);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await ready();
      // How many moves had been made as each finger came down.
      await page.evaluate(() => {
        const w = window as any;
        document.addEventListener('pointerdown', () => w.__downs?.push(w.__riddle.getState().moves.length), true);
      });

      const points = await Promise.all(c.taps.map((p) => taps.screenOf(p)));
      for (let tri = 1; ; tri++) {
        await page.evaluate(() => ((window as any).__downs = []));
        await tapEvery(page, points, gap);
        await allTaken(page);
        const downs: number[] = await page.evaluate(() => (window as any).__downs);
        // Every tap after the first came down while the first move was the only one made: the case this is about.
        if (downs.length === c.taps.length && downs.slice(1).every((n) => n === 1)) break;
        expect(tri, `every tap down during the first move, in ${TRIES} tries (moves made at each: ${downs})`).toBeLessThan(TRIES);
        await page.getByRole('button', { name: 'Restart', exact: true }).tap();
        await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
        await waitIdle(page);
      }
      const played = { moves: c.moves, history: boards, status: 'playing' };
      expect(await run(page), 'the moves made, and the board after each').toEqual(played);

      // Any page without the game: leaving for it ends the game's page, as iOS ends the app.
      await page.goto('favicon.svg');
      await page.goto('?debug&quality=low');
      await ready();
      expect(await run(page), 'closed and opened again, the run is whole').toEqual(played);
      expectClean(faults);
    });
  }
}
