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

/**
 * iOS moves a touch's click onto a button near the finger ("touch adjustment"): on iOS 16 and 17 with no number of
 * its touch. Here a tap on pad A whose click lands on a name label beside the scene ("A>label"), a tap on the label
 * itself ("label"), which toggles on its click alone as a name label does, Undo, and a tap that goes down on Undo's
 * icon and whose click the browser aims at the Undo button around it ("icon"). Same orders as above.
 */
type MovedSpot = 'A' | 'A>label' | 'label' | 'undo' | 'icon';

/** A page element stand-in that may sit inside another, as Undo's icon sits inside the Undo button. */
class Nested extends EventTarget {
  constructor(private readonly parent?: Nested) {
    super();
  }
  contains(other: unknown): boolean {
    for (let n = other as Nested | undefined; n instanceof Nested; n = n.parent) if (n === this) return true;
    return false;
  }
}

/** What a play of touches did: moves, label toggles and Undos, and where in the order a moved click got through. */
interface MovedPlay {
  moves: number;
  labels: number;
  undos: number;
  /** The places in the order of the moved clicks that got through onto the label. */
  movedThrough: number[];
}

function playMoved(spots: MovedSpot[], steps: Step[], kind: Kind): MovedPlay {
  const page = new EventTarget();
  const guard = new ClickGuard(page);
  const canvas = new Nested();
  const label = new Nested();
  const undoButton = new Nested();
  const undoIcon = new Nested(undoButton);
  const pad = new LiftPress();
  const counted: MovedPlay = { moves: 0, labels: 0, undos: 0, movedThrough: [] };
  const idOf = (n: number) => 1000 + n;
  let underLatest = false;
  steps.forEach((step, place) => {
    const n = Number(step.slice(1));
    const spot = spots[n - 1];
    const id = idOf(n);
    const onPad = spot === 'A' || spot === 'A>label';
    const downOn = onPad ? canvas : spot === 'label' ? label : spot === 'icon' ? undoIcon : undoButton;
    if (step[0] === 'd') {
      dispatch(page, 'pointerdown', downOn, { pointerId: id });
      if (downOn === canvas) underLatest = onPad;
      if (onPad) {
        pad.press({ pointerId: id, clientX: 0, clientY: 0 });
        guard.watch(pad);
      }
    } else if (step[0] === 'u') {
      if (onPad) {
        const lift = { target: canvas, pointerId: id, clientX: 0, clientY: 0 };
        const was = pad.lift(lift);
        if (was !== 'none') {
          guard.holdOffClick(lift);
          if (was === 'tap') counted.moves++;
        }
      }
      dispatch(page, 'pointerup', downOn, { pointerId: id });
    } else {
      const pointerId = kind === 'same' ? id : kind === 'one' ? 1 : undefined;
      const clickOn = spot === 'A>label' ? label : spot === 'icon' ? undoButton : downOn;
      const { e, reached } = dispatch(page, 'click', clickOn, { pointerId, detail: 1 });
      if (!reached || e.defaultPrevented) return;
      if (spot === 'A>label') counted.movedThrough.push(place);
      if (clickOn === undoButton) counted.undos++;
      else if (clickOn === label) counted.labels++;
      else if (underLatest) counted.moves++;
    }
  });
  return counted;
}

/**
 * The two limits of clicks with no number, where the order of events cannot tell a moved click from a tap's own.
 *
 * One: a moved click comes after a new press has begun (the wait for it is over: the guard lets any click off the
 * scene through then, and what it was taken for is then out of turn too).
 */
function afterNextPress(spots: MovedSpot[], order: Step[]): boolean {
  const at = (s: Step) => order.indexOf(s);
  return spots.some((x, i) => {
    const n = i + 1;
    return x === 'A>label' && at(`c${n}`) >= 0 && at(`d${n + 1}`) >= 0 && at(`c${n}`) > at(`d${n + 1}`);
  });
}

/**
 * Two: the events seen up to the moved click at `place` fit a world in which it is the own click of a tap on the
 * label. Every click so far is then the own click of a touch that lifted before it, in turn (each of a later touch
 * than the click before), landing where that touch's click can land (a label's on the label, Undo's on Undo, a pad's
 * on the scene or, moved, on a button beside it, the label or Undo), and this one a label tap's. A long press on the label, which brings no
 * click, followed at once by a tap whose click iOS moves onto the label is so; but not once a click of a later
 * touch than the label's has come.
 */
function aLabelTapsOwn(spots: MovedSpot[], order: Step[], place: number): boolean {
  const where = (s: MovedSpot) => (s === 'A' || s === 'A>label' ? 'scene' : s === 'icon' ? 'undo' : s);
  const landed = (i: number) => {
    const s = spots[Number(order[i].slice(1)) - 1];
    return s === 'A>label' ? 'label' : where(s);
  };
  const clicks = order.flatMap((s, i) => (s[0] === 'c' && i <= place ? [i] : []));
  const liftAt = (t: number) => order.indexOf(`u${t}`);
  const fits = (k: number, after: number): boolean => {
    if (k === clicks.length) return true;
    const i = clicks[k];
    for (let t = after + 1; t <= spots.length; t++) {
      if (liftAt(t) > i) break;
      const from = where(spots[t - 1]);
      const ok = i === place ? from === 'label' : from === landed(i) || from === 'scene';
      if (ok && fits(k + 1, t)) return true;
    }
    return false;
  };
  return fits(0, 0);
}

/** Plays every order of up to four touches on `SPOTS`, and sorts what went wrong from what the order cannot tell. */
function playAllMoved(SPOTS: MovedSpot[], kind: Kind) {
  let cases = 0;
  let limits = 0;
  const wrong: string[] = [];
  for (let touches = 1; touches <= 4; touches++) {
    const all = SPOTS.length ** touches;
    for (let s = 0; s < all; s++) {
      const spots = Array.from({ length: touches }, (_, i) => SPOTS[Math.floor(s / SPOTS.length ** i) % SPOTS.length]);
      for (let c = 0; c < 2 ** touches; c++) {
        const came = Array.from({ length: touches }, (_, i) => !!(c & (1 << i)));
        for (const order of orders(touches, came)) {
          cases++;
          const got = playMoved(spots, order, kind);
          const want = {
            moves: spots.filter((x) => x === 'A' || x === 'A>label').length,
            labels: spots.filter((x, i) => x === 'label' && came[i]).length,
            undos: spots.filter((x, i) => (x === 'undo' || x === 'icon') && came[i]).length,
          };
          if (got.moves === want.moves && got.labels === want.labels && got.undos === want.undos) continue;
          // With no number, a moved click let through onto the label, in one of the two limits, is written down.
          const limit = kind === 'none' && got.moves === want.moves && got.undos === want.undos && got.labels > want.labels;
          const told = afterNextPress(spots, order) || got.movedThrough.every((place) => aLabelTapsOwn(spots, order, place));
          if (limit && told) limits++;
          else wrong.push(`${spots.join(',')}: ${order.join(' ')} gave ${JSON.stringify(got)}`);
        }
      }
    }
  }
  return { cases, limits, wrong };
}

describe('every order of up to four touches and their clicks, with a click moved onto a name label', () => {
  for (const kind of ['same', 'none'] as Kind[]) {
    it(`toggles the label only for a tap on it, and loses no tap: clicks with ${kind === 'same' ? 'their own number' : 'no number'}`, () => {
      const { cases, limits, wrong } = playAllMoved(['A', 'A>label', 'label', 'undo'], kind);
      // Before #344, with no number: 7699 orders let a moved click through before the next press. After it, a long
      // press on the label (no click) left the label open to every later moved click until 8 more presses without
      // one: 321 orders let a moved click through so, though a click of a later touch than the label's had come.
      // The launch version's hold (#343: a moved click taken for the last lift's leaves that lift's click owed until
      // the next press) leaves 1,323 fewer moved clicks through in the limits: 22,866 without it.
      expect(wrong.slice(0, 10), `${wrong.length} wrong of ${cases}`).toEqual([]);
      expect(limits).toBe(kind === 'none' ? 21_543 : 0);
      expect(cases).toBe(67_336);
    });
  }
});

describe("every order of up to four touches and their clicks, with Undo's click aimed at the button around its icon", () => {
  for (const kind of ['same', 'none'] as Kind[]) {
    it(`loses no Undo whose press went down on the icon: clicks with ${kind === 'same' ? 'their own number' : 'no number'}`, () => {
      const { cases, limits, wrong } = playAllMoved(['A', 'A>label', 'icon', 'undo'], kind);
      // Before this change, with no number, 6992 orders went wrong: an Undo whose press went down on its icon, and
      // whose click came on the button after a scene tap had lifted, was taken for that tap's moved click and lost.
      expect(wrong.slice(0, 10), `${wrong.length} wrong of ${cases}`).toEqual([]);
      // 21,845 in the limits without the launch version's hold (above).
      expect(limits).toBe(kind === 'none' ? 20_540 : 0);
      expect(cases).toBe(67_336);
    });
  }
});
