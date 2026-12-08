import { describe, expect, it } from 'vitest';
import { ClickGuard, LiftPress } from './pressOnLift';

/**
 * One touch is one move, however its click comes: the order of events, played through the page's real ClickGuard
 * and LiftPress onto a stand-in of level 14's lily pads, where every tap on a pad is a move.
 *
 * The stand-in does what the scene does with a touch (Clickable.tsx): a pad takes the lift as a tap, and a click
 * that gets past the guard goes, as the 3D layer sends it, to a pad that lay under the latest press on the scene
 * and lies under the click. Beside the scene there is a button of the page (Undo), which acts on its click alone.
 *
 * How the clicks carry their touch: "same", its own pointer number (Chromium, iOS 18.2 and later); "none", no number
 * (iOS and Safari before 18.2, a plain mouse event); "one", the number 1, a number that is not the touch's.
 */

type Spot = 'A' | 'B' | 'sky' | 'undo';
type Kind = 'same' | 'none' | 'one';
/** d: the finger goes down, u: it lifts, c: the browser's click for it comes. The number is the touch's, from 1. */
type Step = `${'d' | 'u' | 'c'}${number}`;

/** A page element stand-in: it holds only itself, as the canvas and a button do. */
class El extends EventTarget {
  contains(other: unknown) {
    return other === this;
  }
}

/** Sends an event to the page's own listeners (where the guard listens), aimed at `on`. Says whether it was stopped. */
function dispatch(page: EventTarget, type: string, on: EventTarget, init: { pointerId?: number; detail?: number }) {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, 'target', { value: on });
  if (init.pointerId !== undefined) Object.defineProperty(e, 'pointerId', { value: init.pointerId });
  if (init.detail !== undefined) Object.defineProperty(e, 'detail', { value: init.detail });
  let reached = false;
  const seen = () => (reached = true);
  page.addEventListener(type, seen);
  page.dispatchEvent(e);
  page.removeEventListener(type, seen);
  return { e, reached };
}

/** Plays touches in a given order of events, and counts what the game did. */
function play(spots: Spot[], steps: Step[], kind: Kind) {
  const page = new EventTarget();
  const guard = new ClickGuard(page);
  const canvas = new El();
  const undoButton = new El();
  const pads = { A: new LiftPress(), B: new LiftPress() };
  // The pads under the latest press on the scene: the 3D layer sends a click only to those.
  let underLatest: Spot[] = [];
  const counted = { moves: 0, undos: 0, stopped: 0 };
  // Touches are numbered like iOS's, new for each, and never 1.
  const idOf = (n: number) => 1000 + n;

  for (const step of steps) {
    const n = Number(step.slice(1));
    const spot = spots[n - 1];
    const id = idOf(n);
    const on = spot === 'undo' ? undoButton : canvas;
    const pad = spot === 'A' || spot === 'B' ? pads[spot] : null;
    if (step[0] === 'd') {
      dispatch(page, 'pointerdown', on, { pointerId: id });
      if (on === canvas) underLatest = pad ? [spot] : [];
      if (pad) {
        // Clickable's onPointerDown.
        pad.press({ pointerId: id, clientX: 0, clientY: 0 });
        guard.watch(pad);
      }
    } else if (step[0] === 'u') {
      // The scene has the lift before the page's own listeners on the way up.
      if (pad) {
        // Clickable's onPointerUp.
        const lift = { target: canvas, pointerId: id, clientX: 0, clientY: 0 };
        const was = pad.lift(lift);
        if (was !== 'none') {
          guard.holdOffClick(lift);
          if (was === 'tap') counted.moves++;
        }
      }
      dispatch(page, 'pointerup', on, { pointerId: id });
    } else {
      const pointerId = kind === 'same' ? id : kind === 'one' ? 1 : undefined;
      const { e, reached } = dispatch(page, 'click', on, { pointerId, detail: 1 });
      if (!reached || e.defaultPrevented) {
        counted.stopped++;
        continue;
      }
      if (on === undoButton) counted.undos++;
      // The 3D layer: a pad under this click that lay under the latest press on the scene. Clickable's onClick taps it.
      else if (pad && underLatest.includes(spot)) counted.moves++;
    }
  }
  return counted;
}

/**
 * The 46 patterns of the 5 December look at the late-click fix, each in the order of events that run recorded on
 * level 14 (its touch numbers made 1, 2, 3), and the orders the same patterns took on the launch branch where they
 * differed. Chromium sometimes sent no click for the second of two quick touches: those rows have fewer clicks.
 */
const RECORDED: { clicks: string; kind: Kind; pattern: string; want: number; order: string }[] = [];
const PATTERNS: Record<string, { spots: Spot[]; want: number }> = {
  'one tap': { spots: ['A'], want: 1 },
  'two quick taps, one pad': { spots: ['A', 'A'], want: 2 },
  'tap pad A, at once pad B': { spots: ['A', 'B'], want: 2 },
  'tap pad, at once open sky': { spots: ['A', 'sky'], want: 1 },
  'tap open sky, at once the pad': { spots: ['sky', 'A'], want: 1 },
  'three quick taps, one pad': { spots: ['A', 'A', 'A'], want: 3 },
};
// clicks | pattern | order, as recorded on pull request 201's head (46 rows).
const PR_201 = `
browser's own | one tap | d1 u1 c1
browser's own | two quick taps, one pad | d1 u1 c1 d2 u2 c2
browser's own | tap pad A, at once pad B | d1 u1 c1 d2 u2 c2
browser's own | tap pad, at once open sky | d1 u1 c1 d2 u2 c2
browser's own | tap open sky, at once the pad | d1 u1 c1 d2 u2 c2
browser's own | three quick taps, one pad | d1 u1 c1 d2 u2 c2 d3 u3 c3
same 600 | one tap | d1 u1 c1
same 600 | two quick taps, one pad | d1 u1 c1 d2 u2 c2
same 600 | tap pad A, at once pad B | d1 u1 d2 u2 c1 c2
same 600 | tap pad, at once open sky | d1 u1 d2 u2 c1 c2
same 600 | tap open sky, at once the pad | d1 u1 d2 u2 c1
same 600 | three quick taps, one pad | d1 u1 c1 d2 u2 d3 u3 c2 c3
same 3000 | one tap | d1 u1 c1
same 3000 | two quick taps, one pad | d1 u1 d2 u2 c1 c2
same 3000 | tap pad A, at once pad B | d1 u1 d2 u2 c1 c2
same 3000 | tap pad, at once open sky | d1 u1 d2 u2 c1 c2
same 3000 | tap open sky, at once the pad | d1 u1 d2 u2 c1
same 3000 | three quick taps, one pad | d1 u1 d2 u2 d3 u3 c1 c2 c3
none 600 | one tap | d1 u1 c1
none 600 | two quick taps, one pad | d1 u1 c1 d2 u2 c2
none 600 | tap pad A, at once pad B | d1 u1 c1 d2 u2 c2
none 600 | tap pad, at once open sky | d1 u1 c1 d2 u2 c2
none 600 | tap open sky, at once the pad | d1 u1 d2 u2 c1 c2
none 600 | three quick taps, one pad | d1 u1 c1 d2 u2 d3 u3 c2 c3
none 3000 | one tap | d1 u1 c1
none 3000 | two quick taps, one pad | d1 u1 d2 u2 c1 c2
none 3000 | tap pad A, at once pad B | d1 u1 d2 u2 c1 c2
none 3000 | tap pad, at once open sky | d1 u1 d2 u2 c1 c2
none 3000 | tap open sky, at once the pad | d1 u1 d2 u2 c1
none 3000 | three quick taps, one pad | d1 u1 d2 u2 d3 u3 c1 c2
one 600 | one tap | d1 u1 c1
one 600 | two quick taps, one pad | d1 u1 c1 d2 u2 c2
one 600 | tap pad A, at once pad B | d1 u1 c1 d2 u2 c2
one 600 | tap pad, at once open sky | d1 u1 c1 d2 u2 c2
one 600 | tap open sky, at once the pad | d1 u1 d2 u2 c1 c2
one 600 | three quick taps, one pad | d1 u1 d2 u2 d3 u3 c1 c2 c3
one 3000 | one tap | d1 u1 c1
one 3000 | two quick taps, one pad | d1 u1 d2 u2 c1 c2
one 3000 | tap pad A, at once pad B | d1 u1 d2 u2 c1 c2
one 3000 | tap pad, at once open sky | d1 u1 d2 u2 c1 c2
one 3000 | tap open sky, at once the pad | d1 u1 d2 u2 c1 c2
one 3000 | three quick taps, one pad | d1 u1 d2 u2 c1 d3 u3 c2 c3
same 1500 | one tap | d1 u1 c1
same 1500 | two quick taps, one pad | d1 u1 d2 u2 c1 c2
same 8000 | one tap | d1 u1 c1
same 8000 | two quick taps, one pad | d1 u1 d2 u2 c1 c2`;
// The orders that differed on the launch branch. The first "same 600" sky row is the 8 December recheck's new
// pattern: the sky's own click came, and was taken for the pad's, whose own late click then got through.
const LAUNCH = `
browser's own | tap open sky, at once the pad | d1 u1 c1 d2 u2
same 600 | tap pad A, at once pad B | d1 u1 c1 d2 u2 c2
same 600 | tap pad, at once open sky | d1 u1 c1 d2 u2 c2
same 600 | tap open sky, at once the pad | d1 u1 d2 u2 c1 c2
same 3000 | three quick taps, one pad | d1 u1 d2 u2 d3 u3 c1 c2
none 600 | tap pad A, at once pad B | d1 u1 d2 u2 c1 c2
none 3000 | tap open sky, at once the pad | d1 u1 d2 u2 c1 c2
none 3000 | three quick taps, one pad | d1 u1 d2 u2 d3 u3 c1 c2 c3
one 600 | tap pad A, at once pad B | d1 u1 d2 u2 c1 c2
one 600 | three quick taps, one pad | d1 u1 c1 d2 u2 d3 u3 c2
one 3000 | tap open sky, at once the pad | d1 u1 d2 u2 c1
one 3000 | three quick taps, one pad | d1 u1 d2 u2 d3 u3 c1 c2`;
for (const [from, rows] of [
  ['pull request 201', PR_201],
  ['launch branch', LAUNCH],
] as const) {
  for (const row of rows.trim().split('\n')) {
    const [clicks, pattern, order] = row.split(' | ');
    const kind: Kind = clicks.startsWith('none') ? 'none' : clicks.startsWith('one') ? 'one' : 'same';
    RECORDED.push({ clicks: `${clicks} (${from})`, kind, pattern, want: PATTERNS[pattern].want, order });
  }
}

describe('the late-click patterns of the 5 December look, in the orders they were recorded', () => {
  it('are all here: 46 rows, and 12 orders more', () => {
    expect(RECORDED.length).toBe(58);
  });

  for (const r of RECORDED) {
    it(`${r.clicks}, ${r.pattern} (${r.order}): ${r.want} move(s)`, () => {
      const got = play(PATTERNS[r.pattern].spots, r.order.split(' ') as Step[], r.kind);
      expect(got.moves).toBe(r.want);
    });
  }

  // Before this change 17 of these 58 made a stray move: the 11 rows that the look found wrong on pull request
  // 201's head, and 6 of the launch branch's orders. This one, the newest, is named on its own.
  it("the 8 December recheck's new pattern: same number, 600 ms late, open sky then at once the pad, both clicks late", () => {
    const got = play(['sky', 'A'], ['d1', 'u1', 'd2', 'u2', 'c1', 'c2'], 'same');
    expect(got).toEqual({ moves: 1, undos: 0, stopped: 1 });
  });
});

/** Every order in which `spots.length` touches, one finger after another, and the clicks that come for them can arrive. */
function* orders(touches: number, clickCame: boolean[]): Generator<Step[]> {
  // The fixed part: d1 u1 d2 u2 ... Each click comes after its own lift and after the click before it.
  const base: Step[] = [];
  for (let n = 1; n <= touches; n++) base.push(`d${n}`, `u${n}`);
  const clicks = clickCame.flatMap((came, i) => (came ? [i + 1] : []));
  function* place(at: number, k: number, sofar: Step[]): Generator<Step[]> {
    if (k === clicks.length) {
      yield [...sofar, ...base.slice(at)];
      return;
    }
    const n = clicks[k];
    // The click of touch n can come anywhere after u_n: before base[j] for j past u_n's place.
    const afterLift = base.indexOf(`u${n}`) + 1;
    for (let j = Math.max(at, afterLift); j <= base.length; j++) {
      yield* place(j, k + 1, [...sofar, ...base.slice(at, j), `c${n}`]);
    }
  }
  yield* place(0, 0, []);
}

describe('every order of up to four touches and their clicks', () => {
  const SPOTS: Spot[] = ['A', 'B', 'sky', 'undo'];
  for (const kind of ['same', 'none', 'one'] as Kind[]) {
    it(`gives one move for each touch on a pad, and an Undo for each click on Undo: clicks with ${kind === 'same' ? 'their own number' : kind === 'none' ? 'no number' : 'the number 1'}`, () => {
      let cases = 0;
      const wrong: string[] = [];
      for (let touches = 1; touches <= 4; touches++) {
        const all = SPOTS.length ** touches;
        for (let s = 0; s < all; s++) {
          const spots = Array.from({ length: touches }, (_, i) => SPOTS[Math.floor(s / SPOTS.length ** i) % SPOTS.length]);
          for (let c = 0; c < 2 ** touches; c++) {
            const came = Array.from({ length: touches }, (_, i) => !!(c & (1 << i)));
            for (const order of orders(touches, came)) {
              cases++;
              const got = play(spots, order, kind);
              const pads = spots.filter((x) => x === 'A' || x === 'B').length;
              const undos = spots.filter((x, i) => x === 'undo' && came[i]).length;
              if (got.moves !== pads || got.undos !== undos) wrong.push(`${spots.join(',')}: ${order.join(' ')} gave ${got.moves} moves, ${got.undos} undos`);
            }
          }
        }
      }
      // Before this change: 3566 wrong with their own number, 24684 with no number and 24684 with the number 1.
      expect(wrong.slice(0, 10), `${wrong.length} wrong of ${cases}`).toEqual([]);
      expect(cases).toBe(67_336);
    });
  }
});
