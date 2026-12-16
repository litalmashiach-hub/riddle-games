import { describe, expect, it } from 'vitest';
import * as now from './pressOnLift';
// The launch version's own tap code, as it stood at 8ce25a9, word for word (`git show 8ce25a9:packages/fx/src/
// pressOnLift.ts` gives the same bytes): what every order below is measured against.
import * as at8ce25a9 from './testing/pressOnLift.8ce25a9';

/**
 * One touch is one move, however its click comes: the order of events, played through the page's real ClickGuard
 * and LiftPress onto a stand-in of level 14's lily pads, where every tap on a pad is a move. (The model of the first
 * update's lateClickOrders.test.ts, played here through two versions of the tap code: this one and the launch's.)
 *
 * The stand-in does what the scene does with a touch (Clickable.tsx): a pad takes the lift as a tap, and a click
 * that gets past the guard goes, as the 3D layer sends it, to a pad that lay under the latest press on the scene
 * and lies under the click. Beside the scene there is a button of the page (Undo), which acts on its click alone.
 *
 * How the clicks carry their touch: "same", its own pointer number (Chromium, iOS 18.2 and later); "none", no number
 * (iOS and Safari before 18.2, a plain mouse event); "one", the number 1, a number that is not the touch's.
 */

type Version = typeof now;
const LAUNCH = at8ce25a9 as unknown as Version;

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

/** Plays touches in a given order of events through one version of the tap code, and counts what the game did. */
function play(v: Version, spots: Spot[], steps: Step[], kind: Kind) {
  const page = new EventTarget();
  const guard = new v.ClickGuard(page);
  const canvas = new El();
  const undoButton = new El();
  const pads = { A: new v.LiftPress(), B: new v.LiftPress() };
  // The pads under the latest press on the scene: the 3D layer sends a click only to those.
  let underLatest: Spot[] = [];
  const counted = { moves: 0, undos: 0 };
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
      if (!reached || e.defaultPrevented) continue;
      if (on === undoButton) counted.undos++;
      // The 3D layer: a pad under this click that lay under the latest press on the scene. Clickable's onClick taps it.
      else if (pad && underLatest.includes(spot)) counted.moves++;
    }
  }
  return counted;
}

/**
 * iOS moves a touch's click onto a button near the finger ("touch adjustment"): on iOS 16 and 17 with no number of
 * its touch. Here a tap on pad A whose click lands on a name label beside the scene ("A>label"), a tap on the label
 * itself ("label"), which toggles on its click alone as a name label does, and Undo.
 */
type MovedSpot = 'A' | 'A>label' | 'label' | 'undo';
function playMoved(v: Version, spots: MovedSpot[], steps: Step[], kind: Kind) {
  const page = new EventTarget();
  const guard = new v.ClickGuard(page);
  const canvas = new El();
  const label = new El();
  const undoButton = new El();
  const pad = new v.LiftPress();
  const counted = { moves: 0, labels: 0, undos: 0 };
  const idOf = (n: number) => 1000 + n;
  let underLatest = false;
  for (const step of steps) {
    const n = Number(step.slice(1));
    const spot = spots[n - 1];
    const id = idOf(n);
    const onPad = spot === 'A' || spot === 'A>label';
    const downOn = onPad ? canvas : spot === 'label' ? label : undoButton;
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
      const clickOn = spot === 'A>label' ? label : downOn;
      const { e, reached } = dispatch(page, 'click', clickOn, { pointerId, detail: 1 });
      if (!reached || e.defaultPrevented) continue;
      if (clickOn === undoButton) counted.undos++;
      else if (clickOn === label) counted.labels++;
      else if (underLatest) counted.moves++;
    }
  }
  return counted;
}

/** Every order in which touches, one finger after another, and the clicks that came for them can arrive. */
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

/** Every one to four touches on `spots`, each with its click or without, in every order. */
function* everyOrder<S extends string>(SPOTS: S[]): Generator<{ spots: S[]; came: boolean[]; order: Step[] }> {
  for (let touches = 1; touches <= 4; touches++) {
    const all = SPOTS.length ** touches;
    for (let s = 0; s < all; s++) {
      const spots = Array.from({ length: touches }, (_, i) => SPOTS[Math.floor(s / SPOTS.length ** i) % SPOTS.length]);
      for (let c = 0; c < 2 ** touches; c++) {
        const came = Array.from({ length: touches }, (_, i) => !!(c & (1 << i)));
        for (const order of orders(touches, came)) yield { spots, came, order };
      }
    }
  }
}

const KIND_WORDS: Record<Kind, string> = { same: 'their own number', none: 'no number', one: 'the number 1' };

// What the launch version got right stays right: here, and in every version after it.
describe('every order of up to four touches and their clicks, against the launch version', () => {
  // Wrong in the launch version: these orders are its known limits (#201's late clicks), and stay as they were.
  const LAUNCH_WRONG: Record<Kind, number> = { same: 3_566, none: 24_684, one: 24_684 };
  for (const kind of ['same', 'none', 'one'] as Kind[]) {
    it(`loses no move and no Undo that the launch version got right: clicks with ${KIND_WORDS[kind]}`, () => {
      let cases = 0;
      let launchWrong = 0;
      const newlyWrong: string[] = [];
      for (const { spots, came, order } of everyOrder<Spot>(['A', 'B', 'sky', 'undo'])) {
        cases++;
        const want = {
          moves: spots.filter((x) => x === 'A' || x === 'B').length,
          undos: spots.filter((x, i) => x === 'undo' && came[i]).length,
        };
        const right = (got: typeof want) => got.moves === want.moves && got.undos === want.undos;
        const before = right(play(LAUNCH, spots, order, kind));
        const after = right(play(now, spots, order, kind));
        if (!before) launchWrong++;
        if (before && !after) newlyWrong.push(`${spots.join(',')}: ${order.join(' ')}`);
      }
      expect(newlyWrong.slice(0, 10), `${newlyWrong.length} of ${cases} orders newly wrong`).toEqual([]);
      expect(cases).toBe(67_336);
      // The launch version's own count, as the first update measured it on 8ce25a9 before its own fix.
      expect(launchWrong).toBe(LAUNCH_WRONG[kind]);
    });
  }

  // The look at #343's first head: on iOS 16 and 17, a tap on Undo whose click came only after the next tap on the
  // scene lost the Undo, and the scene tap's own click, let through, made a second move.
  it('keeps a button tap whose click comes after the next tap on the scene, with no number', () => {
    for (const order of ['d1 u1 d2 u2 c1', 'd1 u1 d2 u2 c1 c2']) {
      const steps = order.split(' ') as Step[];
      expect(play(LAUNCH, ['undo', 'A'], steps, 'none'), `${order}, the launch version`).toEqual({ moves: 1, undos: 1 });
      expect(play(now, ['undo', 'A'], steps, 'none'), order).toEqual({ moves: 1, undos: 1 });
    }
  });
});

describe('every order of up to four touches and their clicks, with a click moved onto a name label', () => {
  // With no number, the launch version lets every moved click through (level 5's wrong pick on iOS 16 and 17), and
  // its late-click limits stay; with the touch's own number it gets every order right.
  const LAUNCH_WRONG: Partial<Record<Kind, number>> = { same: 0, none: 49_028 };
  // Orders that the launch version got wrong and this one gets right: 9,360 with no number. (The first update's guard
  // gets more right; none may get fewer.)
  const NEWLY_RIGHT: Partial<Record<Kind, number>> = { same: 0, none: 9_360 };
  for (const kind of ['same', 'none'] as Kind[]) {
    it(`loses no move, label tap or Undo that the launch version got right: clicks with ${KIND_WORDS[kind]}`, () => {
      let cases = 0;
      let launchWrong = 0;
      let newlyRight = 0;
      const newlyWrong: string[] = [];
      for (const { spots, came, order } of everyOrder<MovedSpot>(['A', 'A>label', 'label', 'undo'])) {
        cases++;
        const want = {
          moves: spots.filter((x) => x === 'A' || x === 'A>label').length,
          labels: spots.filter((x, i) => x === 'label' && came[i]).length,
          undos: spots.filter((x, i) => x === 'undo' && came[i]).length,
        };
        const right = (got: typeof want) => got.moves === want.moves && got.labels === want.labels && got.undos === want.undos;
        const before = right(playMoved(LAUNCH, spots, order, kind));
        const after = right(playMoved(now, spots, order, kind));
        if (!before) launchWrong++;
        if (before && !after) newlyWrong.push(`${spots.join(',')}: ${order.join(' ')}`);
        if (!before && after) newlyRight++;
      }
      expect(newlyWrong.slice(0, 10), `${newlyWrong.length} of ${cases} orders newly wrong`).toEqual([]);
      expect(cases).toBe(67_336);
      expect(launchWrong).toBe(LAUNCH_WRONG[kind]);
      expect(newlyRight, `${newlyRight} newly right`).toBeGreaterThanOrEqual(NEWLY_RIGHT[kind]!);
    });
  }

  // Level 5 on the iPhone 15 Pro Max, iOS 17.5: Grandpa Mo tapped, and the click, with no number, moved onto Pip's
  // name label 12 points away, unpicked Pip. Every order in which each click comes before the next press, and each
  // tap on the label has its own click, leaves the label alone and counts every move, label tap and Undo. (A click
  // that comes after the next press is the launch version's known limit with no number: it is told from nothing,
  // and may be taken for a later touch's.)
  it('lets no click moved onto a name label before the next press toggle it, and loses no tap, with no number', () => {
    expect(playMoved(LAUNCH, ['A>label'], ['d1', 'u1', 'c1'], 'none'), 'the launch version').toEqual({ moves: 1, labels: 1, undos: 0 });
    expect(playMoved(now, ['A>label'], ['d1', 'u1', 'c1'], 'none')).toEqual({ moves: 1, labels: 0, undos: 0 });
    let cases = 0;
    let launchToggled = 0;
    let withMovedClick = 0;
    const toggled: string[] = [];
    for (const { spots, came, order } of everyOrder<MovedSpot>(['A', 'A>label', 'label', 'undo'])) {
      const at = (s: Step) => order.indexOf(s);
      // Each click before the next press, and each tap on the label with its own click.
      const inTime = spots.every((_, i) => !came[i] || at(`d${i + 2}`) < 0 || at(`c${i + 1}`) < at(`d${i + 2}`));
      if (!spots.includes('A>label') || !inTime || spots.some((x, i) => x === 'label' && !came[i])) continue;
      cases++;
      const want = {
        moves: spots.filter((x) => x === 'A' || x === 'A>label').length,
        labels: spots.filter((x, i) => x === 'label' && came[i]).length,
        undos: spots.filter((x, i) => x === 'undo' && came[i]).length,
      };
      if (spots.some((x, i) => x === 'A>label' && came[i])) withMovedClick++;
      if (playMoved(LAUNCH, spots, order, 'none').labels !== want.labels) launchToggled++;
      // And every move and Undo too.
      const got = playMoved(now, spots, order, 'none');
      if (JSON.stringify(got) !== JSON.stringify(want)) toggled.push(`${spots.join(',')}: ${order.join(' ')} gave ${JSON.stringify(got)}`);
    }
    expect(toggled.slice(0, 10), `${toggled.length} of ${cases} orders`).toEqual([]);
    expect(cases).toBe(2_020);
    // Those with a moved click that came: the launch version let every one of them through.
    expect(withMovedClick).toBe(1_246);
    expect(launchToggled).toBe(withMovedClick);
  });
});
