import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Target, type Vec3 } from '../harness';
import { slot as birdSlot } from '../../../levels/07-jealous-couples/src/places';
import { nameOf, type Bird } from '../../../levels/07-jealous-couples/src/rules';

/**
 * Levels 1, 2 and 7: one long frame during a crossing, then a real tap on the rider who has just arrived, the moment
 * the game takes taps again. Real touches on the 3D scene (docs/real-tap-tests.md), judged by where everything that
 * listens was when the finger came down and by what the tap picked, never by how long anything took.
 *
 * A phone can hold one frame for half a second or more (a shader compiled on first use, memory being freed, the app
 * coming back from the background). A rider's move is several legs (level 1 and 2: ride in the boat, hop off; level 7:
 * hop in, fly, hop home, the second rider a little after the first), and each leg used to count from the frame the
 * one before ended in: one frame of 650 ms pushed the rest of the path that much later, and the rider was still in
 * the air for up to half a second after the game took taps again (found by a frame-by-frame probe of the first update
 * after level 10's same fault, #347). A tap aimed at where the rider stands then met nothing, or the boat. The paths now
 * keep to the move's own clock, as levels 6 and 10 do: by the time the lock lifts, everyone stands where they stop.
 *
 * Each level plays its solution through the debug hook up to one crossing with a rider. That crossing is played once
 * as it is, to see where everything comes to rest, and taken back. Then it is played again with one frame of 650 ms
 * at a set time into it, and the moment the game takes taps again a real tap goes to the rider's place. The touch
 * counts only if it came after the lock lifted (one held by the game for after the move proves nothing here), and the
 * move is tried again if not.
 */

/** How long the one long frame lasts. */
const STALL_MS = 650;
/** A try where the long frame or the touch after the lock did not come about tells nothing: try again, at most so often. */
const TRIES = 3;
/** How far (scene units) a listening thing may be from where it comes to rest, at the touch. */
const AT_REST = 0.05;

/**
 * Drawn in software, as on the test machines, one frame of a scene takes 50 to 100 ms, and a touch then waits that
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

type Side = 'L' | 'R';
const sign = (s: Side) => (s === 'L' ? -1 : 1);

interface Case {
  id: string;
  /** The button the level puts on the page to make a crossing; its words name who is in the boat. */
  go: RegExp;
  /** When, into the crossing, the long frame comes: while the riders ride (level 7) or as they hop off (1 and 2). */
  stallAt: number;
  /** The solution's move to check, by its index, and the rider to tap after it. */
  pick(moves: any[]): { index: number; rider: string };
  /** The rider's figure where it stands after the crossing. */
  figure(taps: Taps, rider: string, after: any): Promise<Target | null>;
  /** Where a person taps that figure. */
  aim(taps: Taps, figure: Target, rider: string): Promise<Point>;
  /** The words of the go button once the tapped rider is in the boat. */
  picked(rider: string): string;
}

/** Level 1's and 2's places on the right bank (mirrored on the left), from their Scene.tsx (SLOTS), as their players have them. */
const BANK_1: Record<string, { x: number; z: number }> = { wolf: { x: 4.1, z: -0.3 }, sheepA: { x: 3.9, z: 1.4 }, sheepB: { x: 5.0, z: 0.8 } };
const BANK_2: Record<string, { x: number; z: number }> = { wolf: { x: 4.3, z: -0.7 }, goat: { x: 3.8, z: 1.4 }, cabbage: { x: 4.85, z: 0.45 } };
const onBank = (slots: Record<string, { x: number; z: number }>) => (taps: Taps, rider: string, after: any) => {
  const s = slots[rider];
  // The bank's ground height comes from a props package: the place is given at height 0 and the nearest figure taken.
  return taps.targetNear([sign(after[rider]) * s.x, 0, s.z], { handler: 'onClick', within: 1.2 });
};
const firstPassenger = (moves: any[]) => {
  const index = moves.findIndex((m) => m.passenger);
  return { index, rider: moves[index].passenger as string };
};

const CASES: Case[] = [
  {
    id: 'wolf-two-sheep',
    go: /Row across|Row back/,
    stallAt: 1900,
    pick: firstPassenger,
    figure: onBank(BANK_1),
    aim: async (taps, f) => taps.middleOf(f),
    picked: (r) => (r === 'wolf' ? 'with wolf' : 'with sheep'),
  },
  {
    id: 'wolf-goat-cabbage',
    go: /Row across|Row back/,
    stallAt: 1900,
    pick: firstPassenger,
    figure: onBank(BANK_2),
    // The goat's head is drawn over the cabbage's middle in some frames (see the level's player): tap the clear part.
    aim: (taps, f) => taps.clearMiddleOf(f),
    picked: (r) => `with ${r}`,
  },
  {
    id: 'jealous-couples',
    go: /Fly/,
    stallAt: 300,
    // A flight with two riders: the second one hops home last, with the least time to spare.
    pick: (moves) => {
      const index = moves.findIndex((m) => m.riders.length === 2);
      return { index, rider: moves[index].riders[1] as string };
    },
    figure: (taps, rider, after) => taps.targetNear(birdSlot(rider as Bird, after.at[rider]), { handler: 'onClick', within: 0.1 }),
    // The birds stand in a bunch: tap the part of the bird the screen shows (see the level's player).
    aim: (taps, f, rider) => taps.visibleMiddleOf(f, nameOf(rider as Bird)),
    picked: (r) => nameOf(r as Bird),
  },
];

interface Seen {
  /** True if the long frame was held during the crossing, before the lock lifted. */
  stalled: boolean;
  /** True if the touch came after the move's lock lifted. */
  late: boolean;
  /** Every listening thing, where it was when the finger came down. */
  atTouch: { uuid: string; world: Vec3 }[];
  /** What the go button read once the scene had answered the touch. */
  goReads: string;
}

async function open(page: Page, id: string, number: number, title: string) {
  await page.addInitScript(NO_DRAWING);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${id}`);
  await waitForSession(page, id);
  await passRulesCard(page, title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  // Each touch, as the game stood when the finger came down: was the move's lock on, and where was everything that listens.
  await page.evaluate(() => {
    const w = window as any;
    w.__touches = [];
    document.addEventListener(
      'pointerdown',
      () => {
        w.__touches.push({ busy: w.__riddle.getState().busy, at: w.__taps.targets().map((t: any) => ({ uuid: t.uuid, world: t.world })) });
      },
      true,
    );
  });
}

/** Waits until nothing that listens has moved for `quietMs`. */
async function waitStill(taps: Taps, quietMs = 600) {
  const end = Date.now() + 20_000;
  let last = '';
  let since = Date.now();
  while (Date.now() < end) {
    const now = JSON.stringify((await taps.targets()).map((t) => t.world.map((n) => Math.round(n * 1000))));
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) return;
    await taps.page.waitForTimeout(100);
  }
  throw new Error('the scene never came to rest');
}

/**
 * Plays `move` through the debug hook, holds one frame for STALL_MS at `stallAt` ms into it, and the moment the game
 * takes taps again makes one real touch at `at`. Says what came of it.
 */
async function stallThenTap(taps: Taps, c: Case, move: unknown, at: Point): Promise<Seen> {
  const page = taps.page;
  const busyMs = await page.evaluate(() => (window as any).__riddle.getState().level.moveDurationMs as number);
  await page.evaluate(
    ([m, hold, stallAt, busyMs]) => {
      const w = window as any;
      w.__touches = [];
      w.__stalled = false;
      const t0 = performance.now();
      const tick = () => {
        if (performance.now() - t0 >= stallAt) {
          // One frame that takes `hold` ms, as a phone's can, if it is over before the move's lock lifts.
          if (performance.now() - t0 + hold < busyMs - 60) {
            const end = performance.now() + hold;
            while (performance.now() < end) {
              // busy
            }
            w.__stalled = true;
          }
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      w.__riddle.getState().play(m);
    },
    [move, STALL_MS, c.stallAt, busyMs] as const,
  );
  await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { polling: 5, timeout: 30_000 });
  await page.touchscreen.tap(at.x, at.y);
  await waitStill(taps);
  const goReads = ((await page.getByRole('button', { name: c.go }).textContent().catch(() => null)) ?? '').trim();
  const { touches, stalled } = await page.evaluate(() => ({ touches: (window as any).__touches as { busy: boolean; at: { uuid: string; world: Vec3 }[] }[], stalled: (window as any).__stalled as boolean }));
  expect(touches.length, 'one touch').toBe(1);
  return { stalled, late: !touches[0].busy, atTouch: touches[0].at, goReads };
}

for (const c of CASES) {
  const level = LEVELS.find((l) => l.id === c.id)!;
  test(`level ${level.number}: after a long frame mid-crossing, everyone stands still when taps are taken, and a tap on the rider who arrived picks them`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the timing, not the layout');
    await open(page, level.id, level.number, level.title);
    const taps = new Taps(page, level, page.viewportSize()!);
    const moves = level.moves as any[];
    const { index, rider } = c.pick(moves);
    expect(index, 'the solution has a crossing with the rider asked for').toBeGreaterThanOrEqual(0);
    for (const m of moves.slice(0, index)) {
      await page.evaluate((mm) => window.__riddle!.getState().play(mm), m);
      await waitIdle(page);
    }

    // The crossing as it is: where everything that listens comes to rest, and where a person taps the rider then.
    await page.evaluate((mm) => window.__riddle!.getState().play(mm), moves[index]);
    await waitIdle(page);
    await waitStill(taps);
    const rest = new Map((await taps.targets()).map((t) => [t.uuid, t.world]));
    const after = await page.evaluate(() => {
      const s = window.__riddle!.getState();
      return s.history[s.history.length - 1];
    });
    const figure = await c.figure(taps, rider, after);
    expect(figure, `${rider} listens where they stand after the crossing`).toBeTruthy();
    const aim = await c.aim(taps, figure!, rider);

    let seen: Seen | null = null;
    for (let tryNo = 1; tryNo <= TRIES; tryNo++) {
      await page.evaluate(() => window.__riddle!.getState().undo());
      await waitIdle(page);
      await waitStill(taps);
      seen = await stallThenTap(taps, c, moves[index], aim);
      const off = seen.atTouch.map((t) => ({ uuid: t.uuid, d: rest.has(t.uuid) ? Math.hypot(...(t.world.map((n, k) => n - rest.get(t.uuid)![k]) as Vec3)) : Infinity }));
      const worst = off.reduce((a, b) => (b.d > a.d ? b : a), { uuid: '', d: 0 });
      testInfo.annotations.push({
        type: `try ${tryNo}`,
        description: `long frame ${seen.stalled ? 'held' : 'not held'}; tap on ${rider} ${seen.late ? 'after' : 'before'} the lock lifted; farthest from its resting place at the touch: ${worst.uuid === figure!.uuid ? rider : worst.uuid ? 'another figure' : 'none'} ${worst.d.toFixed(2)}; go button: "${seen.goReads}"`,
      });
      if (seen.stalled && seen.late) {
        // Kept to the move's clock, everyone had come to rest by the time the lock lifted. Counted from the frame each
        // leg ended in, the rider was still in the air, a whole figure's height or more from where they stop.
        expect(worst.d, `when the finger came down, everything that listens stood where it comes to rest (farthest: ${worst.uuid === figure!.uuid ? rider : 'another figure'}, ${worst.d.toFixed(2)} away)`).toBeLessThan(AT_REST);
        expect(seen.goReads, `a long frame, then a tap on ${rider}: ${rider} is in the boat`).toContain(c.picked(rider));
        return;
      }
    }
    expect(seen!.stalled && seen!.late, `a long frame during the crossing, then a touch after the lock lifted, in one of ${TRIES} tries`).toBe(true);
  });
}
