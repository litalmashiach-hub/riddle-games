import { LEVELS } from '../levels';
import { READ_SCENE } from '../taps/harness';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 6: a rider's hop off the barge is over 120 ms before the game takes taps again, but a frame has to draw it.
 * Here the browser gives the page no frame over that moment, as a busy device may, and the frames come back 40 ms
 * after the unlock: the first one drawn then shows every rider on the bank. Before the mend a rider last drawn in the
 * air came down in a time of their own from there, and one last drawn aboard began a whole new hop.
 *
 * final-proof-mends.spec.ts looks at the same moment with the frames as they come, so it met this only now and then.
 */
const ID = 'explorers-guardians';
const DECK = 0.4;

/** Page script: while `__hold` is true no animation frame is run; those asked for wait, in order. Timers go on. */
const HOLD_FRAMES = () => {
  const w = window as any;
  w.__hold = false;
  const raf = window.requestAnimationFrame.bind(window);
  const run = (cb: FrameRequestCallback, t: number) => (w.__hold ? void raf((n) => run(cb, n)) : cb(t));
  window.requestAnimationFrame = (cb) => raf((t) => run(cb, t));
};

for (const last of [
  { name: 'in the air', from: 2100, to: 2400 },
  { name: 'aboard', from: 1000, to: 1900 },
]) {
  test(`level 6: riders last drawn ${last.name} stand on the bank in the first frame after a late one`, async ({ page, faults }) => {
    await page.addInitScript(READ_SCENE);
    await page.addInitScript(HOLD_FRAMES);
    const l = LEVELS.find((x) => x.id === ID)!;
    await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < l.number).map((x) => [x.id, 3])));
    await page.goto(`?debug&quality=low#/level/${ID}`);
    await waitForSession(page, ID);
    await passRulesCard(page, l.title);
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
    await page.waitForTimeout(3000);
    let forced = 0;
    for (const [i, move] of l.moves.slice(0, 5).entries()) {
      await page.waitForFunction(() => !window.__riddle!.getState().busy);
      await page.waitForTimeout(700);
      const seen = await page.evaluate(
        async ([m, from, to]) => {
          const w = window as any;
          const session = window.__riddle!;
          const figures = window.__taps.targets().filter((t) => Math.abs(t.world[1] - 0.4) < 0.05 && Math.abs(t.world[0]) > 2.5).map((t) => t.uuid);
          const heights = () => {
            const now = window.__taps.targets();
            return figures.map((u) => now.find((t) => t.uuid === u)!.world[1]);
          };
          const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
          const start = performance.now();
          session.getState().play(m);
          // The last frame before the unlock: one drawn while the riders hop, or while they still sail.
          let t = 0;
          while ((t = performance.now() - start) < from) await frame();
          const caught = t < to;
          w.__hold = caught;
          const before = heights();
          await new Promise<void>((done) => {
            const look = () => (session.getState().busy ? setTimeout(look, 5) : done());
            look();
          });
          await new Promise((r) => setTimeout(r, 40));
          w.__hold = false;
          // Two frames on: the scene has been drawn at least once since, whichever of the two callbacks ran first.
          await frame();
          await frame();
          return { figures: figures.length, caught, before, after: heights() };
        },
        [move, last.from, last.to] as const,
      );
      const off = (ys: number[]) => Math.max(...ys.map((y) => Math.abs(y - DECK)));
      expect(seen.figures, `crossing ${i + 1}: the six figures`).toBe(6);
      // A frame that came too late to be the last one before the landing: nothing was forced on this crossing.
      if (!seen.caught || off(seen.before) < 0.06) continue;
      forced++;
      expect(off(seen.after), `crossing ${i + 1}: how far from the bank's height a figure is in the first frame drawn after the late one`).toBeLessThan(0.06);
    }
    expect(forced, 'crossings on which the frames stopped at the wanted moment').toBeGreaterThanOrEqual(3);
    expectClean(faults);
  });
}
