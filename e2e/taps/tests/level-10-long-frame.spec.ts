import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 10: one long frame in the middle of a move, then a tap on the first pillar. Real touches on the 3D scene
 * (docs/real-tap-tests.md), judged by what the game does after the touch and by where the moving cog was when the
 * finger came down, never by how long anything took.
 *
 * A phone can hold one frame for half a second or more (a shader compiled on first use, memory being freed, the app
 * coming back from the background). A cog's move is three legs (lift, glide, drop) in a 1.0 s move, and each leg used
 * to count from the frame the one before ended in: one frame of 650 ms pushed the rest of the path that much later,
 * and the cog was still gliding, in the air between two pillars, for up to half a second after the game took taps
 * again (found by the 30/120 frames-a-second play, on the launch version and the first update alike). A cog in the air
 * stands for the pillar it is going to, so a finger that met it then picked that pillar. The path now keeps to the
 * move's own clock, as level 6's paths do: by the time the lock lifts, the cog is over the pillar it lands on.
 *
 * Two moves of the solution carry a cog from the first pillar to the fourth. In each, one frame takes 650 ms as soon
 * as the cog is seen lifting, and the moment the game takes taps again a real tap goes to the first pillar's middle.
 * The moving cog must then be over the fourth pillar (its last leg drops it straight down there), and the first
 * pillar's top cog must be the one lifted. The touch counts only if it came after the lock lifted; one held by the
 * game for after the move (quick-taps.spec.ts) proves nothing here, and the move is tried again.
 */

const level = LEVELS.find((l) => l.id === 'four-pillar-tower')!;

// From levels/10-four-pillar-tower/src/Scene.tsx: pillar places (PX), the lowest cog (BASE), one cog's height (T) and
// where a lifted cog hovers (LIFT).
const PX = [-3.75, -1.25, 1.25, 3.75];
const BASE = 0.46;
const T = 0.24;
const LIFT = BASE + 6 * T + 0.62;
const NAME = ['the first pillar', 'the second pillar', 'the third pillar', 'the fourth pillar'];
/** The pillar tapped after each long frame, and the one the moves checked carry a cog to. */
const TAPPED = 0;
const FAR = 3;

/** How long the one long frame lasts. */
const STALL_MS = 650;
/** The move's busy time (MOVE_MS in the level): the long frame must be over before it, so a touch can follow it. */
const MOVE_MS = 1000;
/** A try where the long frame or the touch after the lock did not come about tells nothing: try again, at most so often. */
const TRIES = 3;

interface Move {
  from: number;
  to: number;
}

interface Seen {
  /** True if the long frame was held while the cog was seen lifting. */
  stalled: boolean;
  /** True if the touch came after the move's lock lifted. */
  late: boolean;
  /** Where the moving cog was when the finger came down. */
  cogAtTouch: Vec3 | null;
  /** The pillar whose top cog hovers lifted after the touch, or null. */
  picked: number | null;
}

/**
 * Drawn in software, as on the test machines, one frame of this scene takes about 85 ms, and a touch then waits that
 * long to be handed over: by the time it lands, the moment this test is about has passed. So the GPU's own drawing
 * calls are left out: three.js still lays out the scene each frame (where each thing is, which is what a touch is
 * tested against), and frames come at the screen's pace, as on a phone. Nothing is drawn, so nothing here reads pixels.
 */
const NO_DRAWING = () => {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext] as any[]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
      if (typeof C.prototype[name] === 'function') C.prototype[name] = function () {};
    }
  }
};

async function open(page: import('@playwright/test').Page) {
  await page.addInitScript(NO_DRAWING);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  // Each touch, as the game stood when the finger came down: was the move's lock on, and where was the moving cog.
  await page.evaluate(() => {
    const w = window as any;
    w.__touches = [];
    document.addEventListener(
      'pointerdown',
      () => {
        const cog = w.__taps.targets().find((t: any) => t.uuid === w.__movingCog);
        w.__touches.push({ busy: w.__riddle.getState().busy, cog: cog ? cog.world : null });
      },
      true,
    );
  });
}

/** The pillar whose top cog hovers lifted, once the scene has stood the same for a second; null if none does. */
async function liftedPillar(taps: Taps): Promise<number | null> {
  const end = Date.now() + 20_000;
  let last = -2;
  let since = Date.now();
  while (Date.now() < end) {
    const targets = await taps.targets();
    const over = PX.map((x, p) => (targets.some((t) => t.handlers.includes('onClick') && Math.hypot(t.world[0] - x, t.world[1] - LIFT, t.world[2]) < 0.25) ? p : -1)).filter((p) => p >= 0);
    const now = over.length === 1 ? over[0] : over.length === 0 ? -1 : 9;
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= 1000) return now < 0 ? null : now;
    await taps.page.waitForTimeout(150);
  }
  throw new Error(`the scene never came to rest after the touch (last seen: ${last})`);
}

/**
 * Plays `move` through the debug hook, holds one frame for STALL_MS as soon as its cog is seen lifting, and the moment
 * the game takes taps again makes one real touch at `at`. Says what came of it.
 */
async function stallThenTap(taps: Taps, move: Move, at: Point): Promise<Seen> {
  const page = taps.page;
  // The cog that moves: the top (smallest) of its pillar, resting on the others there.
  const before = (await page.evaluate(() => {
    const s = window.__riddle!.getState();
    return s.history[s.history.length - 1];
  })) as { peg: number[] };
  const on = before.peg.filter((p) => p === move.from).length;
  const rest: Vec3 = [PX[move.from], BASE + (on - 1) * T, 0];
  const cog = await taps.targetNear(rest, { handler: 'onClick', within: 0.05 });
  expect(cog, `the top cog of ${NAME[move.from]} listens`).toBeTruthy();

  await page.evaluate(
    ([m, hold, busyMs, uuid, restY]) => {
      const w = window as any;
      w.__touches = [];
      w.__movingCog = uuid;
      w.__stalled = false;
      const t0 = performance.now();
      const tick = () => {
        const c = w.__taps.targets().find((t: any) => t.uuid === uuid);
        if (c && c.world[1] > restY + 0.05) {
          // Seen lifting. One frame that takes `hold` ms, as a phone's can, if it is over before the move's lock lifts.
          if (performance.now() - t0 + hold < busyMs - 100) {
            const end = performance.now() + hold;
            while (performance.now() < end) {
              // busy
            }
            w.__stalled = true;
          }
          return;
        }
        if (performance.now() - t0 < busyMs) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      window.__riddle!.getState().play(m);
    },
    [move, STALL_MS, MOVE_MS, cog!.uuid, rest[1]] as const,
  );
  await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { polling: 5, timeout: 30_000 });
  await page.touchscreen.tap(at.x, at.y);
  const picked = await liftedPillar(taps);
  const { touches, stalled } = await page.evaluate(() => ({ touches: (window as any).__touches as { busy: boolean; cog: Vec3 | null }[], stalled: (window as any).__stalled as boolean }));
  expect(touches.length, 'one touch').toBe(1);
  return { stalled, late: !touches[0].busy, cogAtTouch: touches[0].cog, picked };
}

test('level 10: after a long frame mid-move, the cog has landed when taps are taken, and a tap on the first pillar lifts its cog', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the timing, not the layout');
  await open(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  const solution = level.moves as Move[];
  // Moves from the first pillar to the fourth (moves 2 and 5 of the solution); the first pillar still holds cogs after each.
  const checked = solution.map((_, i) => i).filter((i) => solution[i].from === TAPPED && solution[i].to === FAR);
  expect(checked.length, 'the solution carries a cog from the first pillar to the fourth twice or more').toBeGreaterThanOrEqual(2);

  // Pillars stand still: the first pillar's middle as drawn, where the level's player taps it.
  const pillar = await taps.targetNear([PX[TAPPED], 0, 0], { handler: 'onClick', within: 0.3 });
  expect(pillar, 'the first pillar listens').toBeTruthy();
  const middle = taps.middleOf(pillar!);

  for (const [i, m] of solution.slice(0, checked[1] + 1).entries()) {
    if (!checked.includes(i)) {
      await page.evaluate((mm) => window.__riddle!.getState().play(mm), m);
      await waitIdle(page);
      continue;
    }
    let seen: Seen | null = null;
    for (let tryNo = 1; tryNo <= TRIES; tryNo++) {
      seen = await stallThenTap(taps, m, middle);
      testInfo.annotations.push({
        type: `move ${i + 1}, try ${tryNo}`,
        description: `long frame ${seen.stalled ? 'held' : 'not held'}; tap on ${NAME[TAPPED]} ${seen.late ? 'after' : 'before'} the lock lifted; moving cog at the touch: ${seen.cogAtTouch ? JSON.stringify(seen.cogAtTouch.map((n) => Math.round(n * 100) / 100)) : '?'}; lifted: ${seen.picked === null ? 'none' : NAME[seen.picked]}`,
      });
      // Put the lifted cog back by a tap on its own pillar, so the solution can go on.
      if (seen.picked !== null) {
        const back = await taps.targetNear([PX[seen.picked], 0, 0], { handler: 'onClick', within: 0.3 });
        const p = taps.middleOf(back!);
        await page.touchscreen.tap(p.x, p.y);
        expect(await liftedPillar(taps), 'the lifted cog went back down').toBeNull();
      }
      if (seen.stalled && seen.late) break;
      // Not the case asked for: take the move back and try again.
      await page.evaluate(() => window.__riddle!.getState().undo());
      await page.waitForTimeout(800);
      await waitIdle(page);
    }
    expect(seen!.stalled && seen!.late, `move ${i + 1}: a long frame while the cog lifted, then a touch after the lock lifted, in one of ${TRIES} tries`).toBe(true);
    // The cog kept to the move's clock: by the time the lock lifted it was over the pillar it lands on. Counted from
    // the frame each leg ended in, it was still gliding towards it, a third of a pillar's gap or more away.
    expect(Math.abs(seen!.cogAtTouch![0] - PX[FAR]), `move ${i + 1}: when the finger came down, the moving cog was over ${NAME[FAR]}, where it lands`).toBeLessThan(0.05);
    expect(seen!.picked, `move ${i + 1}, a long frame, then a tap on ${NAME[TAPPED]}: its top cog is lifted`).toBe(TAPPED);
  }
});
