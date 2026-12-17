import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { pansLine } from '../players/12-twelve-coins';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 12: one long frame during a weighing, then a real tap on a weighed coin's place on the table the moment the
 * game takes taps again. Real touches on the 3D scene (docs/real-tap-tests.md), judged by where every coin was when the
 * finger came down and by what the tap did, never by how long anything took.
 *
 * After a weighing the coins fly back from the pans to their places on the table. They used to set off by their number
 * (coin 12 last, 2.8 s into a 3 s weighing), each from the frame that first saw its time come: the last ones were still
 * in the air for up to 0.2 s after the game took taps again, and one frame of 650 ms (a phone can hold one for a shader
 * compiled on first use, memory being freed, the app coming back) put their whole flight that much later. A tap on a
 * coin's place then met nothing, or a coin flying past (found by a frame-by-frame probe of every level of the first
 * update, after levels 1, 2, 4, 7, 9, 10 and 20 had the same fault). The coins now set off in turn among the weighed
 * coins, all back before the lock lifts, and keep to the move's own clock.
 *
 * The solution is played through the debug hook up to the weighing whose coins reach furthest into the row. That
 * weighing is played once as it is, to see where every coin comes to rest, and taken back. Then it is played again with
 * one frame of 650 ms just before the coins set off, and the moment the game takes taps again a real tap goes to the
 * place of the last weighed coin. The touch counts only if it came after the lock lifted (one held by the game for
 * after the move proves nothing here), and the weighing is tried again if not.
 */

const level = LEVELS.find((l) => l.id === 'twelve-coins')!;

/** How long the one long frame lasts. */
const STALL_MS = 650;
/** When, into the weighing, the long frame comes: just before the coins set off back (T_RETURN in the level is 2300). */
const STALL_AT = 2150;
/** A try where the long frame or the touch after the lock did not come about tells nothing: try again, at most so often. */
const TRIES = 3;
/** How far (scene units) a coin may be from where it comes to rest, at the touch. */
const AT_REST = 0.05;

/** As in level-10-long-frame.spec.ts: three.js lays the scene out each frame, but draws nothing, so frames come fast. */
const NO_DRAWING = () => {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext] as any[]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
      if (typeof C.prototype[name] === 'function') C.prototype[name] = function () {};
    }
  }
};

interface Weigh {
  kind: 'weigh';
  left: number[];
  right: number[];
}

interface Seen {
  /** True if the long frame was held during the weighing, before the lock lifted. */
  stalled: boolean;
  /** True if the touch came after the move's lock lifted. */
  late: boolean;
  /** Every listening thing, where it was when the finger came down. */
  atTouch: { uuid: string; world: Vec3 }[];
  /** What the line naming the coins on each pan read once the scene had answered the touch. */
  pans: string;
}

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

/** Plays `move` through the debug hook, holds one frame for STALL_MS at STALL_AT ms into it, and the moment the game takes taps again makes one real touch at `at`. */
async function stallThenTap(taps: Taps, move: Weigh, at: Point): Promise<Seen> {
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
    [move, STALL_MS, STALL_AT, busyMs] as const,
  );
  await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { polling: 5, timeout: 30_000 });
  await page.touchscreen.tap(at.x, at.y);
  await waitStill(taps);
  // The line naming the coins on each pan shows only while a coin is on one: no line, no coin was picked.
  const pans = ((await page.locator('.tc-pans').first().textContent({ timeout: 3000 }).catch(() => null)) ?? '(no coin on a pan)').trim();
  const { touches, stalled } = await page.evaluate(() => ({ touches: (window as any).__touches as { busy: boolean; at: { uuid: string; world: Vec3 }[] }[], stalled: (window as any).__stalled as boolean }));
  expect(touches.length, 'one touch').toBe(1);
  return { stalled, late: !touches[0].busy, atTouch: touches[0].at, pans };
}

test('level 12: after a long frame during a weighing, every coin is back in its place when taps are taken, and a tap there puts that coin on the left pan', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the timing, not the layout');
  await open(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  const moves = level.moves as (Weigh | { kind: 'accuse' })[];
  // The weighing whose coins reach furthest into the row: its last coin was the last to fly back.
  const weighings = moves.map((m, i) => ({ m, i })).filter((x): x is { m: Weigh; i: number } => x.m.kind === 'weigh');
  expect(weighings.length, 'the solution weighs').toBeGreaterThan(0);
  const { m: move, i: index } = weighings.reduce((a, b) => (Math.max(...b.m.left, ...b.m.right) > Math.max(...a.m.left, ...a.m.right) ? b : a));
  const coin = Math.max(...move.left, ...move.right);
  for (const m of moves.slice(0, index)) {
    await page.evaluate((mm) => window.__riddle!.getState().play(mm), m);
    await waitIdle(page);
  }

  // The weighing as it is: where every coin comes to rest, and where a person taps the last weighed coin then.
  await page.evaluate((mm) => window.__riddle!.getState().play(mm), move);
  await waitIdle(page);
  await waitStill(taps);
  const rest = new Map((await taps.targets()).map((t) => [t.uuid, t.world]));
  // Where coin i lies on the table: traySlot() in levels/12-twelve-coins/src/Scene.tsx (TABLE_Y 0.82, TABLE_Z 1.5 in Vault.tsx).
  const place: Vec3 = [((coin % 6) - 2.5) * 0.8, 0.82 + 0.13, 1.5 - 0.35 + Math.floor(coin / 6) * 0.72];
  const figure = await taps.targetNear(place, { handler: 'onClick', within: 0.1 });
  expect(figure, `coin ${coin + 1} listens in its place on the table after the weighing`).toBeTruthy();
  const aim = taps.middleOf(figure!);

  let seen: Seen | null = null;
  for (let tryNo = 1; tryNo <= TRIES; tryNo++) {
    await page.evaluate(() => window.__riddle!.getState().undo());
    await waitIdle(page);
    await waitStill(taps);
    seen = await stallThenTap(taps, move, aim);
    const off = seen.atTouch.map((t) => ({ uuid: t.uuid, d: rest.has(t.uuid) ? Math.hypot(...(t.world.map((n, k) => n - rest.get(t.uuid)![k]) as Vec3)) : Infinity }));
    const worst = off.reduce((a, b) => (b.d > a.d ? b : a), { uuid: '', d: 0 });
    const name = worst.uuid === figure!.uuid ? `coin ${coin + 1}` : worst.uuid ? 'another coin' : 'none';
    testInfo.annotations.push({
      type: `try ${tryNo}`,
      description: `long frame ${seen.stalled ? 'held' : 'not held'}; tap on coin ${coin + 1}'s place ${seen.late ? 'after' : 'before'} the lock lifted; farthest from its resting place at the touch: ${name} ${worst.d.toFixed(2)}; pans: "${seen.pans}"`,
    });
    if (seen.stalled && seen.late) {
      // Kept to the move's clock, every coin was back in its place by the time the lock lifted. Set off by number and
      // from the frame that saw its time come, the last coins were still flying back, a pan's width or more away.
      expect(worst.d, `when the finger came down, every coin lay where it comes to rest (farthest: ${name}, ${worst.d.toFixed(2)} away)`).toBeLessThan(AT_REST);
      expect(seen.pans, `a long frame, then a tap on coin ${coin + 1}'s place: that coin is on the left pan`).toMatch(pansLine([coin], []));
      return;
    }
  }
  expect(seen!.stalled && seen!.late, `a long frame during the weighing, then a touch after the lock lifted, in one of ${TRIES} tries`).toBe(true);
});
