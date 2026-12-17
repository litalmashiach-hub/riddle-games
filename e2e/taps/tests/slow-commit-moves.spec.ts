import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Target, type Vec3 } from '../harness';
import { PLAYERS } from '../players';
import type { Animal as FarmAnimal, Move as FarmMove, State as FarmState } from '../../../levels/01-wolf-two-sheep/src/rules';
import { slot } from '../../../levels/05-bridge-and-torch/src/layout';
import { EXPLORERS, MINUTES, NAMES, type Explorer, type Move as BridgeMove, type State as BridgeState } from '../../../levels/05-bridge-and-torch/src/rules';
import { target as landingPad, type Move as FrogMove, type State as FrogState } from '../../../levels/13-leapfrog-lagoon/src/rules';
import { JAM as JAM_18, type Jam, type Move as LogMove, type State as LogState } from '../../../levels/18-log-jam/src/rules';
import { jam as JAM_27 } from '../../../levels/27-timber-tangle/src/rules';

/**
 * Levels 5, 13, 18, 23 and 27 (and level 1, below): one slow frame right after the scene has drawn a move, then a real tap on the piece
 * that has just moved, the moment the game takes taps again. Real touches on the 3D scene (docs/real-tap-tests.md),
 * judged by where everything that listens was when the finger came down and by what the tap picked, never by how long
 * anything took.
 *
 * A phone can hold one frame for half a second or more (a shader compiled on first use, memory being freed). The
 * game's lock counts from the moment the move is made. These levels used to start the move's animation (level 5's
 * crossing, the frogs' hop or leap in 13 and 23, a log's slide in 18 and 27) in an effect, after the drawing that
 * brought the move: a slow frame between that drawing and the effect put the whole animation that much later, and a
 * frog was still in the air, a log still sliding, the walkers still on the bridge, when the game took taps again (found
 * by a frame-by-frame probe of the first update, after the same kind of fix in other levels). A tap
 * aimed at where the piece stops then met nothing, or the wrong thing. The animations now count from the drawing that
 * brought the move, as the lock does.
 *
 * Each case plays its solution through the debug hook up to a move of a piece that a tap can then pick (or, for a
 * frog, that refuses the tap with its head shake). That move is played once as it is, to see where everything comes to rest, and taken back. Then it is played
 * again with the page held for a while inside the scene's drawing of it (after the drawing, before its effects run),
 * and the moment the game takes taps again a real tap goes to the moved piece's place. The touch counts only if it came
 * after the lock lifted and the hold came about, and the move is tried again if not.
 *
 * Level 1: its passenger's ride and the boat already counted from the drawing that brought the move, so a hold after
 * that drawing did it no harm. But the 3D scene is drawn in a task of its own, after the page, and a hold before that
 * drawing put the whole ride that much later all the same: with 0.1 s to spare, the passenger was still on the boat's
 * edge, about to hop off, when the game took taps again, and a tap where it stops met nothing. Its case makes the move
 * as a person does, a tap on the animal and one on the Row button, and holds the page in the first drawing of the 3D
 * scene after the move is made: the one that takes the animal out of the boat's seat, before the move is drawn. The
 * ride now counts from the move itself (SceneProps.movedAt), as the lock does.
 */

/** A try where the hold or the touch after the lock did not come about tells nothing: try again, at most so often. */
const TRIES = 3;
/** How far (scene units, along the ground) a listening thing may be from where it comes to rest, at the touch. */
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
 * After READ_SCENE: when `__holdNextDrawing` is set, the next commit of the 3D scene (React's, the one that draws the
 * move just made) holds the page that long, after the scene has rendered and before its effects run. When
 * `__holdOnMove` is set, the next move made arms `__holdNextDrawing` (the store watch in the test sets it up).
 */
const HOLD_IN_DRAWING = () => {
  const w = window as any;
  const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const prev = hook.onCommitFiberRoot.bind(hook);
  w.__holdNextDrawing = 0;
  w.__holdOnMove = 0;
  w.__held = false;
  hook.onCommitFiberRoot = (id: number, root: any) => {
    prev(id, root);
    if (!w.__holdNextDrawing || typeof root?.containerInfo?.getState !== 'function') return;
    const end = performance.now() + w.__holdNextDrawing;
    w.__holdNextDrawing = 0;
    while (performance.now() < end) {
      // one slow frame
    }
    w.__held = true;
  };
};

interface Case {
  id: string;
  /** How long the page is held: shorter than the move, so the lock lifts after the hold, not during it. */
  holdMs: number;
  /**
   * Makes the move by real taps, as a person does, in place of the debug hook; the page is then held in the first
   * drawing of the 3D scene after the move is made, whatever that drawing brings. Left out, the move goes through the
   * debug hook, and the page is held in the drawing of the move itself.
   */
  move?(taps: Taps, move: any, state: any, index: number): Promise<unknown>;
  /**
   * The solution's move to check, by its index: one whose piece a tap can reach once it stops. `after[i]` lists the
   * moves allowed after move `i`.
   */
  pick(moves: any[], states: any[], after: any[][]): number;
  /** The moved piece's figure where it stands after move `index`, and where a person taps it. */
  figure(taps: Taps, moves: any[], states: any[], index: number): Promise<Target | null>;
  /** Whether the tap at the moment taps came back picked the moved piece. */
  picked(taps: Taps, moves: any[], states: any[], index: number, after: any[][], aim: Point): Promise<{ ok: boolean; what: string }>;
}

// ---- Levels 13 and 23: the frogs ----
const padGap = (pads: number) => Math.min(1.42, 10.1 / (pads - 1));
const padPlace = (i: number, pads: number): Vec3 => [(i - (pads - 1) / 2) * padGap(pads), 0.07, 0];
const frogs = (id: string): Case => ({
  id,
  holdMs: 650,
  // A frog that has just moved can never move again at once (the empty pad is behind it), so a tap on it is refused:
  // it shakes its head under a "Can't hop!" bubble. The longest move, a leap, is the one to check.
  pick: (moves: FrogMove[], states: FrogState[]) => moves.findIndex((m, i) => i + 1 < moves.length - 1 && Math.abs(landingPad(states[i], m.from)! - m.from) === 2),
  figure: (taps, moves: FrogMove[], states: FrogState[], i) => {
    const pads = states[i].length;
    return taps.targetNear(padPlace(landingPad(states[i], moves[i].from)!, pads), { handler: 'onClick', within: padGap(pads) / 2 });
  },
  // The tap reached the frog that has just landed if the refusal's bubble shows over it, and no frog moved.
  picked: async (taps, _moves, _states, i, _after, aim) => {
    const bubble = await taps.page
      .waitForFunction(() => {
        const el = [...document.querySelectorAll('div')].find((d) => !d.children.length && d.textContent === "Can't hop!");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.left + r.width / 2;
      }, undefined, { timeout: 5000 })
      .then((h) => h.jsonValue() as Promise<number>)
      .catch(() => null);
    const moved = (await taps.page.evaluate(() => window.__riddle!.getState().moves.length)) > i + 1;
    if (moved) return { ok: false, what: 'another frog moved' };
    if (bubble == null) return { ok: false, what: 'the tap reached no frog' };
    return { ok: Math.abs(bubble - aim.x) < 40, what: `"Can't hop!" over x ${Math.round(bubble)} (tapped at x ${Math.round(aim.x)})` };
  },
});

// ---- Levels 18 and 27: the logs ----
const HALF = 3;
const FLOAT_Y = 0.1;
const cell = (k: number) => k - HALF + 0.5;
const RING_Y = 0.03;
const logCenter = (jam: Jam, s: LogState, piece: number): Vec3 => {
  const pc = jam.pieces[piece];
  const along = s.pos[piece] + pc.len / 2 - HALF;
  return pc.axis === 'h' ? [along, FLOAT_Y, cell(pc.line)] : [cell(pc.line), FLOAT_Y, along];
};
const logs = (id: string, jam: Jam): Case => ({
  id,
  holdMs: 400,
  pick: (moves: LogMove[], _states, after: LogMove[][]) => moves.findIndex((m, i) => i + 1 < moves.length && after[i].some((n) => n.piece === m.piece)),
  figure: (taps, moves: LogMove[], states: LogState[], i) => taps.targetNear(logCenter(jam, states[i + 1], moves[i].piece), { handler: 'onPointerDown', within: 0.4 }),
  // A tap on a log picks it, and lights a ring at each place it can slide to.
  picked: async (taps, moves: LogMove[], states: LogState[], i, after: LogMove[][]) => {
    const piece = moves[i].piece;
    const pc = jam.pieces[piece];
    const from = states[i + 1].pos[piece];
    const rings = after[i].filter((n) => n.piece === piece).map((n) => {
      const k = n.to > from ? n.to + pc.len - 1 : n.to;
      return pc.axis === 'h' ? [pc.line, k] : [k, pc.line];
    });
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      for (const [r, c] of rings) {
        if (await taps.targetNear([cell(c), RING_Y + 0.2, cell(r)], { handler: 'onClick', within: 0.3, visibleOnly: false })) return { ok: true, what: `log ${piece} picked` };
      }
      await taps.page.waitForTimeout(100);
    }
    return { ok: false, what: `no ring lit for log ${piece}` };
  },
});

// ---- Level 5: the explorers ----
/** The explorers whose name label is lit (the scene paints a picked explorer's label #ffd166), as the level's tap player reads them. */
async function pickedNow(page: Page): Promise<Explorer[]> {
  const labels = Object.fromEntries(EXPLORERS.map((e) => [e, `${NAMES[e]} · ${MINUTES[e]} min`]));
  return page.evaluate((labels) => {
    const lit: string[] = [];
    for (const d of document.querySelectorAll('div')) {
      if (d.children.length) continue;
      const who = Object.keys(labels).find((e) => labels[e] === d.textContent);
      if (who && /255, 209, 102|ffd166/i.test(d.style.background)) lit.push(who);
    }
    return lit;
  }, labels) as Promise<Explorer[]>;
}
/** The walker of move `i` who also walks in move `i + 1` (the one who brings the torch back). */
const walkerBack = (moves: BridgeMove[], i: number) => moves[i].walkers.find((w) => moves[i + 1]?.walkers.includes(w));
const bridge: Case = {
  id: 'bridge-and-torch',
  holdMs: 650,
  pick: (moves: BridgeMove[]) => moves.findIndex((_, i) => i + 1 < moves.length - 1 && walkerBack(moves, i) != null),
  figure: (taps, moves: BridgeMove[], states: BridgeState[], i) => {
    const e = walkerBack(moves, i)!;
    return taps.targetNear(slot(e, states[i + 1][e]), { handler: 'onClick', within: 0.1 });
  },
  picked: async (taps, moves: BridgeMove[], _states, i) => {
    const e = walkerBack(moves, i)!;
    const end = Date.now() + 5000;
    let lit: Explorer[] = [];
    while (Date.now() < end) {
      lit = await pickedNow(taps.page);
      if (lit.length) break;
      await taps.page.waitForTimeout(100);
    }
    return { ok: lit.length === 1 && lit[0] === e, what: lit.length ? `picked: ${lit.map((x) => NAMES[x]).join(', ')} (tapped: ${NAMES[e]})` : `nobody picked (tapped: ${NAMES[e]})` };
  },
};

// ---- Level 1: the wolf and the two sheep ----
/** Where each animal stands on the right bank (mirrored on the left), as in the level's scene and tap player. */
const FARM_SLOTS: Record<FarmAnimal, { x: number; z: number }> = { wolf: { x: 4.1, z: -0.3 }, sheepA: { x: 3.9, z: 1.4 }, sheepB: { x: 5.0, z: 0.8 } };
const farmRow = (page: Page) => page.getByRole('button', { name: /Row across|Row back/ });
const farm: Case = {
  id: 'wolf-two-sheep',
  holdMs: 650,
  move: (taps, m, state, i) => PLAYERS['wolf-two-sheep'].move(taps, m, state, i),
  // The first crossing with a passenger: once it lands, the farmer is on its bank, so a tap on it puts it back in the boat.
  pick: (moves: FarmMove[]) => moves.findIndex((m, i) => m.passenger != null && i + 1 < moves.length),
  figure: (taps, moves: FarmMove[], states: FarmState[], i) => {
    const a = moves[i].passenger!;
    const s = FARM_SLOTS[a];
    return taps.targetNear([(states[i + 1][a] === 'L' ? -1 : 1) * s.x, 0, s.z], { handler: 'onClick', within: 1.2 });
  },
  // A tap on the animal seats it: the Row button then says it rows "with wolf" (or "with sheep"), and no move is made.
  picked: async (taps, moves: FarmMove[], _states, i) => {
    const want = moves[i].passenger === 'wolf' ? 'with wolf' : 'with sheep';
    const seated = await farmRow(taps.page)
      .filter({ hasText: want })
      .waitFor({ state: 'visible', timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    const moved = (await taps.page.evaluate(() => window.__riddle!.getState().moves.length)) > i + 1;
    if (moved) return { ok: false, what: 'the tap made a move (the boat rowed)' };
    const reads = ((await farmRow(taps.page).textContent().catch(() => null)) ?? '').trim();
    return { ok: seated, what: seated ? `seated: the Row button reads "${reads}"` : `the tap seated nothing: the Row button reads "${reads}"` };
  },
};

const CASES: Case[] = [farm, bridge, frogs('leapfrog-lagoon'), logs('log-jam', JAM_18), frogs('frog-parade'), logs('timber-tangle', JAM_27)];

/** Waits until nothing that listens has moved for `quietMs`. */
async function waitStill(taps: Taps, quietMs = 600) {
  const end = Date.now() + 20_000;
  let last = '';
  let since = Date.now();
  while (Date.now() < end) {
    const now = JSON.stringify((await taps.targets()).map((t) => [t.world[0], t.world[2]].map((n) => Math.round(n * 1000))));
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) return;
    await taps.page.waitForTimeout(100);
  }
  throw new Error('the scene never came to rest');
}

for (const c of CASES) {
  const level = LEVELS.find((l) => l.id === c.id)!;
  test(`level ${level.number}: after a slow frame as a move is drawn, the moved piece has stopped when taps are taken, and a tap there picks it`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the timing, not the layout');
    await page.addInitScript(NO_DRAWING);
    await page.addInitScript(READ_SCENE);
    await page.addInitScript(HOLD_IN_DRAWING);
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
      document.addEventListener('pointerdown', () => w.__touches.push({ busy: w.__riddle.getState().busy, at: w.__taps.targets().map((t: any) => ({ uuid: t.uuid, world: t.world })) }), true);
    });
    // A move made by taps arms the hold the moment it is made: the next drawing of the 3D scene holds the page.
    await page.evaluate(() => {
      const w = window as any;
      const store = w.__riddle;
      let busy = store.getState().busy;
      store.subscribe((s: any) => {
        if (s.busy && !busy && w.__holdOnMove) {
          w.__holdNextDrawing = w.__holdOnMove;
          w.__holdOnMove = 0;
        }
        busy = s.busy;
      });
    });
    const taps = new Taps(page, level, page.viewportSize()!);

    const moves = level.moves as any[];
    // The states along the solution, by the level's own rules: states[i] is before move i.
    // after[i] lists the moves allowed once move i is made.
    const { states, after } = await page.evaluate((ms) => {
      const r = window.__riddle!.getState().level.rules;
      const out = [r.initialState];
      for (const m of ms) out.push(r.apply(out[out.length - 1], m));
      return { states: out as any[], after: out.slice(1).map((s) => r.legalMoves(s)) as any[][] };
    }, moves);
    const index = c.pick(moves, states, after);
    expect(index, 'the solution has a move to check').toBeGreaterThanOrEqual(0);
    for (const m of moves.slice(0, index + 1)) {
      await page.evaluate((mm) => window.__riddle!.getState().play(mm), m);
      await waitIdle(page);
    }

    // The move as it is: where everything comes to rest, and where a person taps the moved piece then.
    await waitStill(taps);
    const rest = new Map((await taps.targets()).map((t) => [t.uuid, t.world]));
    const figure = await c.figure(taps, moves, states, index);
    expect(figure, 'the moved piece listens where it stops').toBeTruthy();
    const aim: Point = taps.middleOf(figure!);

    let last = '';
    for (let tryNo = 1; tryNo <= TRIES; tryNo++) {
      await page.evaluate(() => window.__riddle!.getState().undo());
      await waitIdle(page);
      await waitStill(taps);
      if (c.move) {
        await page.evaluate((hold) => {
          const w = window as any;
          w.__held = false;
          w.__holdOnMove = hold;
        }, c.holdMs);
        await c.move(taps, moves[index], states[index], index);
        expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'the taps made the move').toBe(index + 1);
        // The move's own touches are not the one that is judged.
        await page.evaluate(() => {
          (window as any).__touches = [];
        });
      } else {
        await page.evaluate(
          ([m, hold]) => {
            const w = window as any;
            w.__touches = [];
            w.__held = false;
            w.__holdNextDrawing = hold;
            w.__riddle.getState().play(m);
          },
          [moves[index], c.holdMs] as const,
        );
      }
      await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { polling: 5, timeout: 30_000 });
      await page.touchscreen.tap(aim.x, aim.y);
      const verdict = await c.picked(taps, moves, states, index, after, aim);
      const { touches, held } = await page.evaluate(() => ({ touches: (window as any).__touches as { busy: boolean; at: { uuid: string; world: Vec3 }[] }[], held: (window as any).__held as boolean }));
      expect(touches.length, 'one touch').toBe(1);
      const off = touches[0].at.map((t) => ({ uuid: t.uuid, d: rest.has(t.uuid) ? Math.hypot(t.world[0] - rest.get(t.uuid)![0], t.world[2] - rest.get(t.uuid)![2]) : Infinity }));
      const worst = off.reduce((a, b) => (b.d > a.d ? b : a), { uuid: '', d: 0 });
      const name = worst.uuid === figure!.uuid ? 'the moved piece' : worst.uuid ? 'another piece' : 'none';
      last = `slow frame ${held ? 'held' : 'not held'}; touch ${touches[0].busy ? 'before' : 'after'} the lock lifted; farthest from its resting place at the touch: ${name} ${worst.d.toFixed(2)}; ${verdict.what}`;
      testInfo.annotations.push({ type: `try ${tryNo}`, description: last });
      if (held && !touches[0].busy) {
        // Counted from the drawing that brought the move, the piece had stopped by the time the lock lifted. Counted from
        // the effect, the hold put its whole move that much later, and it was still on its way.
        expect(worst.d, `when the finger came down, everything that listens stood where it comes to rest (farthest: ${name}, ${worst.d.toFixed(2)} away)`).toBeLessThan(AT_REST);
        expect(verdict.ok, `a slow frame, then a tap on the moved piece: ${verdict.what}`).toBe(true);
        return;
      }
      // Not a fair try: take back a move the tap made, if any; the next try takes back the checked move itself.
      await waitIdle(page);
      if ((await page.evaluate(() => window.__riddle!.getState().moves.length)) > index + 1) {
        await page.evaluate(() => window.__riddle!.getState().undo());
        await waitIdle(page);
      }
    }
    throw new Error(`a slow frame as the move was drawn, then a touch after the lock lifted, in none of ${TRIES} tries: ${last}`);
  });
}
