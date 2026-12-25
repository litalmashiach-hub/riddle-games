import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { cellPos as pondCell } from '../../../levels/15-slippery-pond/src/layout';

/**
 * Levels 4, 10, 15 and 19: a move made by a tap that the game held while the move before still played, then a slow
 * task before the scene draws it. Real touches on the 3D scene (docs/real-tap-tests.md); judged by where the pieces
 * stand in the first frame drawn after the game takes taps again, never by how long anything took.
 *
 * A tap made during a move is held, and let go once the move is over (packages/fx/src/heldTaps.tsx). It is let go from
 * an effect, so the move it makes is drawn a task later than one a touch makes, and the game locks for the move before
 * that. A phone can be busy for half a second or more in between (a slow frame: a shader compiled on first use, memory
 * being freed). These levels counted the move's animation from that drawing (levels 4 and 10) or from the effects after
 * it (15's slide, 19's stone): the whole move then started that much later than the lock, and a disc was in the air, a
 * cog gliding, the otter sliding, a stone half way, when the game took taps again. A frame-by-frame probe of the first
 * update found it in every move of the four levels. Now the session stamps when it makes each move (movedAt), and the
 * animations count from that stamp, as the lock does.
 *
 * Each case plays its solution through the debug hook up to the checked move, sees where every piece comes to rest after
 * it, and goes back two moves. Then it redoes the move before (which locks taps, as any move does), and while that plays
 * sends the checked move's own touches, back to back, as raw touch events (a Playwright tap here can take longer than a
 * move). The game holds them, and makes the move as the move before ends; as it locks for it, a task holds the page,
 * before the scene can draw the move. A try counts only if a touch came while the move before played, the move was made
 * from the held tap (not from a touch's own event), and the hold came about; the move is tried again if not.
 */

/** A try where the hold or the held tap did not come about tells nothing: try again, at most so often. */
const TRIES = 4;
/** How long the page is held as the game locks for the held move: shorter than the move. */
const HOLD_MS = 650;
/** How far (scene units) a piece may be from where it comes to rest, in the first frame drawn once taps are taken again. */
const AT_REST = 0.05;

/** As in ride-long-frame.spec.ts: three.js lays the scene out each frame, but draws nothing, so frames come fast. */
const NO_DRAWING = () => {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext] as any[]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
      if (typeof C.prototype[name] === 'function') C.prototype[name] = function () {};
    }
  }
};

/**
 * After READ_SCENE: keeps the 3D roots, so the test can read the open level's scene (`__scene`), and runs
 * `__afterFrame` once each animation frame's callbacks (the scene's own frame among them) have run.
 */
const SCENE_AND_FRAMES = () => {
  const w = window as any;
  const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const prev = hook.onCommitFiberRoot.bind(hook);
  const roots = new Set<any>();
  hook.onCommitFiberRoot = (id: number, root: any) => {
    prev(id, root);
    if (typeof root?.containerInfo?.getState !== 'function') return;
    roots.add(root);
    // The first drawing of the scene once the game takes taps again (see `__onFreeDrawing`).
    const f = w.__onFreeDrawing;
    w.__onFreeDrawing = null;
    f?.();
  };
  w.__scene = () => {
    let open: any = null;
    for (const r of roots) {
      const st = r.containerInfo.getState();
      if (st.scene && st.internal?.active !== false && st.gl?.domElement?.isConnected) open = st;
    }
    return open?.scene ?? null;
  };
  const orig = window.requestAnimationFrame.bind(window);
  let queue = new Map<number, FrameRequestCallback>();
  let next = 1;
  let scheduled = false;
  w.__afterFrame = null;
  window.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = next++;
    queue.set(id, cb);
    if (!scheduled) {
      scheduled = true;
      orig((ts) => {
        scheduled = false;
        const q = queue;
        queue = new Map();
        for (const f of q.values()) f(ts);
        if (w.__afterFrame) {
          w.__afterFrame();
          if (!scheduled) window.requestAnimationFrame(() => {});
        }
      });
    }
    return id;
  };
  window.cancelAnimationFrame = (id: number) => {
    queue.delete(id);
  };
};

/** From the levels' scenes (and e2e/taps/players). */
const PEG_X = [-2.7, 0, 2.7];
const PX = [-3.75, -1.25, 1.25, 3.75];
const TILE = (cell: number): Vec3 => [((cell % 3) - 1) * 1.06, 0.6, (Math.floor(cell / 3) - 1) * 1.06];

interface Case {
  id: string;
  /** What moves: said in the failure message. */
  pieces: string;
  /** The screen points of a move's touches, read with the scene at rest before it. */
  touches(taps: Taps, move: any, before: any, after: any): Promise<Point[]>;
  /**
   * The checked move, by its index in the solution (`states[i]` is before move i): not the first, so that the move
   * before can play while its touches are made. Left out: the second.
   */
  pick?(states: any[]): number;
}

async function listening(taps: Taps, at: Vec3, within: number, clear = false): Promise<Point> {
  const t = await taps.targetNear(at, { handler: 'onClick', within });
  expect(t, `something listens at ${JSON.stringify(at)}`).toBeTruthy();
  return clear ? taps.clearMiddleOf(t!) : taps.middleOf(t!);
}

const CASES: Case[] = [
  // Tap the pillar to lift from, then the pillar to put on: the second tap makes the move.
  { id: 'tower-of-hanoi', pieces: 'the disc', touches: async (taps, m) => [await listening(taps, [PEG_X[m.from], 0, 0], 0.3), await listening(taps, [PEG_X[m.to], 0, 0], 0.3)] },
  { id: 'four-pillar-tower', pieces: 'the cog', touches: async (taps, m) => [await listening(taps, [PX[m.from], 0, 0], 0.3), await listening(taps, [PX[m.to], 0, 0], 0.3)] },
  // A tap on the ice in line with the otter, where the slide ends: measured from where the otter stops the slide before.
  {
    id: 'slippery-pond',
    pieces: 'the otter',
    // The longest slide: the game locks every slide for as long as the longest takes, so a short one has time to spare.
    pick: (states) => {
      let best = 1;
      const len = (i: number) => Math.abs(states[i + 1].x - states[i].x) + Math.abs(states[i + 1].y - states[i].y);
      for (let i = 1; i < states.length - 2; i++) if (len(i) > len(best)) best = i;
      return best;
    },
    touches: async (taps, _m, _before, after) => {
      const p = await taps.screenOf(pondCell(after.x, after.y) as Vec3);
      return [{ x: p.x, y: p.y } as Point];
    },
  },
  // A tap on the stone next to the gap.
  { id: 'picture-tiles', pieces: 'the stone', touches: async (taps, m) => [await listening(taps, TILE(m.cell), 0.4, true)] },
];

async function touch(cdp: CDPSession, points: Point[]) {
  const sent: Promise<unknown>[] = [];
  for (const p of points) {
    sent.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }] }));
    sent.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
  }
  await Promise.all(sent);
}

/** Where every object of the scene stands now (by its place in a list kept in the page), as the last frame drew it. */
const snapshot = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    if (!w.__objs) {
      w.__objs = [];
      w.__scene().traverse((o: any) => w.__objs.push(o));
    }
    return (w.__objs as any[]).map((o) => {
      const e = o.matrixWorld.elements;
      return [e[12], e[13], e[14]] as Vec3;
    });
  });

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Waits until no object of the scene has moved for `quietMs`, ambient loops aside (`moving`). */
async function waitStill(page: Page, moving: Set<number>, quietMs = 600) {
  const end = Date.now() + 20_000;
  let last = await snapshot(page);
  let since = Date.now();
  while (Date.now() < end) {
    await page.waitForTimeout(100);
    const now = await snapshot(page);
    const stirred = now.flatMap((p, k) => (!moving.has(k) && dist(p, last[k]) > 0.001 ? [k] : []));
    if (stirred.length) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) return;
  }
  throw new Error('the scene never came to rest');
}

/** What moves of itself in a scene at rest (an idle character, a bobbing piece): looked at for two seconds. */
async function ambient(page: Page): Promise<Set<number>> {
  const first = await snapshot(page);
  const moving = new Set<number>();
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(200);
    (await snapshot(page)).forEach((p, k) => dist(p, first[k]) > 0.001 && moving.add(k));
  }
  return moving;
}

for (const c of CASES) {
  const level = LEVELS.find((l) => l.id === c.id)!;
  test(`level ${level.number}: a move from a held tap, with a slow task before it is drawn, is over when taps are taken again`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the timing, not the layout');
    await page.addInitScript(NO_DRAWING);
    await page.addInitScript(READ_SCENE);
    await page.addInitScript(SCENE_AND_FRAMES);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);
    const taps = new Taps(page, level, page.viewportSize()!);
    const cdp = await page.context().newCDPSession(page);
    const moves = level.moves as any[];
    // The states along the solution, by the level's own rules: states[i] is before move i.
    const states = await page.evaluate((ms) => {
      const r = window.__riddle!.getState().level.rules;
      const out = [r.initialState];
      for (const m of ms) out.push(r.apply(out[out.length - 1], m));
      return out as any[];
    }, moves);
    const index = c.pick?.(states) ?? 1;
    const [before, after] = [states[index], states[index + 1]];

    // Where every piece comes to rest after the checked move, and what an ambient loop moves (two looks apart).
    for (const m of moves.slice(0, index + 1)) {
      await page.evaluate((mm) => window.__riddle!.getState().play(mm), m);
      await waitIdle(page);
    }
    await page.waitForTimeout(1500);
    const rest = await snapshot(page);
    const moving = await ambient(page);
    await page.evaluate(() => window.__riddle!.getState().undo());
    await waitIdle(page);
    await waitStill(page, moving);
    // The pieces: what the checked move carries from one place to another.
    const from = await snapshot(page);
    // The outermost object that the move carries along the ground (a disc, a cog, the otter, a stone), not its parts,
    // which can also move of themselves (the otter breathes); and nothing that moves of itself at rest (the guardian of
    // level 4 and Tock in level 10 turn to watch the move, slowly, by design).
    const parents = await page.evaluate(() => ((window as any).__objs as any[]).map((o) => ((window as any).__objs as any[]).indexOf(o.parent)));
    const carried = (k: number) => k >= 0 && Math.hypot(rest[k][0] - from[k][0], rest[k][2] - from[k][2]) > 0.3;
    const pieces = rest.flatMap((_, k) => (carried(k) && !carried(parents[k]) && !moving.has(k) ? [k] : []));
    expect(pieces.length, `the move carries ${c.pieces}`).toBeGreaterThan(0);
    const points = await c.touches(taps, moves[index], before, after);

    // Each touch: was a move's lock on as the finger came down. As the game locks for the checked move: how it was made,
    // and a task that holds the page before the scene can draw it. In the first frame drawn once taps are taken again: the pieces.
    await page.evaluate(
      ([armFor, hold, pieces]) => {
        const w = window as any;
        const store = w.__riddle;
        let busy = store.getState().busy;
        w.__downs = [];
        document.addEventListener('pointerdown', () => w.__downs.push(w.__riddle.getState().busy), true);
        store.subscribe((s: any) => {
          if (s.busy && !busy && s.moves.length === armFor && s.future.length === 0 && w.__armed) {
            w.__armed = false;
            w.__madeIn = (window.event as Event | undefined)?.type ?? 'none';
            const ch = new MessageChannel();
            ch.port1.onmessage = () => {
              const end = performance.now() + hold;
              while (performance.now() < end) {
                // a slow task
              }
              w.__held = true;
            };
            ch.port2.postMessage(0);
            w.__locked = true;
          }
          if (!s.busy && busy && w.__locked) {
            w.__locked = false;
            // The scene takes taps again once it is drawn with the lock lifted: until then it still has the move busy, and a
            // tap is held (heldTaps.tsx). After a slow task the lock can lift before the scene has drawn the move at all.
            // So the pieces are read in the first frame after that drawing.
            w.__onFreeDrawing = () => {
              w.__afterFrame = () => {
                w.__afterFrame = null;
                w.__atUnlock = (pieces as number[]).map((k) => {
                  const e = w.__objs[k].matrixWorld.elements;
                  return [e[12], e[13], e[14]];
                });
              };
              window.requestAnimationFrame(() => {});
            };
          }
          busy = s.busy;
        });
      },
      [index + 1, HOLD_MS, pieces] as const,
    );

    let last = '';
    for (let tryNo = 1; tryNo <= TRIES; tryNo++) {
      // Back to before the move before, with both to redo.
      while ((await page.evaluate(() => window.__riddle!.getState().moves.length)) > index - 1) {
        await page.evaluate(() => window.__riddle!.getState().undo());
        await waitIdle(page);
      }
      await waitStill(page, moving);
      await page.evaluate(() => {
        const w = window as any;
        Object.assign(w, { __downs: [], __armed: true, __held: false, __locked: false, __madeIn: null, __atUnlock: null, __onFreeDrawing: null });
        w.__riddle.getState().redo();
      });
      await touch(cdp, points);
      await page.waitForFunction(() => (window as any).__atUnlock != null, undefined, { timeout: 15_000 }).catch(() => {});
      const r = await page.evaluate(() => {
        const w = window as any;
        return { downs: w.__downs as boolean[], held: w.__held as boolean, madeIn: w.__madeIn as string | null, at: w.__atUnlock as Vec3[] | null, moves: w.__riddle.getState().moves.length };
      });
      const fromHeldTap = r.madeIn != null && !/pointer|touch|click|mouse/.test(r.madeIn);
      const worst = r.at ? Math.max(...r.at.map((p, j) => dist(p, rest[pieces[j]]))) : NaN;
      last = `touches during the move before: ${r.downs.filter(Boolean).length} of ${r.downs.length}; move made ${r.madeIn == null ? 'not at all' : fromHeldTap ? 'from the held tap' : `in a ${r.madeIn} event`}; slow task ${r.held ? 'held' : 'not held'}; farthest piece from its rest in the first frame drawn once taps were taken again: ${worst.toFixed(2)}`;
      testInfo.annotations.push({ type: `try ${tryNo}`, description: last });
      if (fromHeldTap && r.held && r.downs.some(Boolean) && r.at) {
        expect(worst, `in the first frame after the game took taps again, ${c.pieces} stood where it comes to rest (${worst.toFixed(2)} away)`).toBeLessThan(AT_REST);
        return;
      }
      // Not a fair try: back to the checked move made, for the next try to take it back.
      await waitIdle(page);
      await page.waitForTimeout(1000);
      const n = await page.evaluate(() => window.__riddle!.getState().moves.length);
      if (n < index + 1) {
        for (const m of moves.slice(n, index + 1)) {
          await page.evaluate((mm) => window.__riddle!.getState().play(mm), m);
          await waitIdle(page);
        }
      }
      while ((await page.evaluate(() => window.__riddle!.getState().moves.length)) > index + 1) {
        await page.evaluate(() => window.__riddle!.getState().undo());
        await waitIdle(page);
      }
    }
    throw new Error(`a move from a held tap, with a slow task before it was drawn, in none of ${TRIES} tries: ${last}`);
  });
}
