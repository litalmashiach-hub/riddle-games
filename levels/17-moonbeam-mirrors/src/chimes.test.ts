import type { RiddleRules } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import { LAYOUT as MAZE_LAYOUT, rules as mazeRules } from '../../26-moonbeam-maze/src/rules';
import { beamChimes, quietAfter, type Counts } from './chimes';
import { beamPath, sharedLength } from './layout';
import { LAYOUT, rules, type Layout, type Move, type State } from './rules';

/**
 * The chimes of the beam, frame by frame, as the scene draws them (Scene.tsx): an Undo puts the level back as it was,
 * with no chime, also when it takes back the first turn and the beam grows again from the lantern. That case used to
 * ping each crystal on the beam a fifth of a second after the Undo, on a phone drawing at full speed.
 */

/** The scene's quick regrow from the lantern, after a restart or an undo back to the first turn (Scene.tsx). */
const REGROW_SPEED = 26;

interface Beam {
  reveal: number;
  litFlowers: boolean[];
  litMirrors: boolean[];
  quiet: boolean;
}

/** The beam settled on `state`, as after the level opened and its opening beam has grown. */
function settled(state: State, layout: Layout): Beam {
  const path = beamPath(state, layout);
  const beam: Beam = { reveal: path.total, litFlowers: layout.flowers.map(() => false), litMirrors: layout.mirrors.map(() => false), quiet: false };
  beamChimes({ reveal: path.total, total: path.total, flowerAt: path.flowerAt, mirrorAt: path.mirrorAt, litFlowers: beam.litFlowers, litMirrors: beam.litMirrors, over: false, dark: false, growing: false, quiet: false });
  return beam;
}

/** Frames drawn every `dt` seconds while the beam on `state` grows from `from` at `speed`; returns the chimes heard. */
function grow(beam: Beam, state: State, layout: Layout, from: number, speed: number, dt: number, delay = 0) {
  const path = beamPath(state, layout);
  let blooms = 0;
  let pings = 0;
  for (let t = 0; ; t += dt) {
    const growing = t < delay + (path.total - from) / speed;
    beam.reveal = t < delay ? Math.min(beam.reveal, from) : Math.min(path.total, from + (t - delay) * speed);
    const out = beamChimes({ reveal: beam.reveal, total: path.total, flowerAt: path.flowerAt, mirrorAt: path.mirrorAt, litFlowers: beam.litFlowers, litMirrors: beam.litMirrors, over: false, dark: false, growing, quiet: beam.quiet });
    blooms += out.blooms.length;
    pings += out.pings;
    beam.quiet = out.quiet;
    if (!growing && beam.reveal >= path.total) return { blooms, pings };
  }
}

const LEVELS: [string, Layout, RiddleRules<State, Move>][] = [
  ['Moonbeam Mirrors (17)', LAYOUT, rules],
  ['Moonbeam Maze (26)', MAZE_LAYOUT, mazeRules],
];
/** A phone at full speed, and the simulator's capped rate in the Safari-engine check. */
const RATES = [1 / 60, 1 / 6];

describe.each(LEVELS)('%s: chimes of the beam', (_, layout, levelRules) => {
  const start = levelRules.initialState;
  const first = levelRules.legalMoves(start)[0];
  const after = levelRules.apply(start, first);
  const counts = (moves: number, resets = 0): Counts => ({ moves, resets });

  it('the opening beam bounces off a crystal, so a regrow from the lantern would ping', () => {
    expect(beamPath(start, layout).mirrorAt.some(Number.isFinite)).toBe(true);
  });

  it.each(RATES)('an Undo of the first turn regrows the beam from the lantern without a chime (frame every %f s)', (dt) => {
    const beam = settled(start, layout);
    // The first turn: the beam is cut back to what the two beams share, and the turn's own growth begins.
    beam.quiet = quietAfter(counts(0), counts(1), beam.quiet);
    expect(beam.quiet).toBe(false);
    const shared = sharedLength(beamPath(start, layout), beamPath(after, layout));
    grow(beam, after, layout, shared, 9, dt, 0.38);
    // Undo, back to the first turn: the scene regrows the beam from the lantern.
    beam.quiet = quietAfter(counts(1), counts(0), beam.quiet);
    expect(beam.quiet).toBe(true);
    beam.reveal = 0;
    expect(grow(beam, start, layout, 0, REGROW_SPEED, dt)).toEqual({ blooms: 0, pings: 0 });
    expect(beam.quiet, 'the quiet relight ends once the beam is back in full').toBe(false);
  });

  it.each(RATES)('an Undo that comes before the turn has drawn (a loss taken back at once) is silent too (frame every %f s)', (dt) => {
    const beam = settled(start, layout);
    beam.quiet = quietAfter(counts(0), counts(1), beam.quiet);
    const shared = sharedLength(beamPath(start, layout), beamPath(after, layout));
    // A frame or two of the turn: the beam is cut back, the crystals beyond go dark.
    beam.reveal = Math.min(beam.reveal, shared);
    beamChimes({ reveal: beam.reveal, total: beamPath(after, layout).total, flowerAt: beamPath(after, layout).flowerAt, mirrorAt: beamPath(after, layout).mirrorAt, litFlowers: beam.litFlowers, litMirrors: beam.litMirrors, over: false, dark: false, growing: true, quiet: beam.quiet });
    beam.quiet = quietAfter(counts(1), counts(0), beam.quiet);
    beam.reveal = 0;
    expect(grow(beam, start, layout, 0, REGROW_SPEED, dt)).toEqual({ blooms: 0, pings: 0 });
  });

  it('a Restart regrows the beam from the lantern with its chimes, as when the level opens', () => {
    const beam = settled(after, layout);
    beam.quiet = quietAfter(counts(1, 0), counts(0, 1), beam.quiet);
    expect(beam.quiet).toBe(false);
    beam.reveal = 0;
    const heard = grow(beam, start, layout, 0, REGROW_SPEED, 1 / 60);
    expect(heard.pings).toBeGreaterThan(0);
  });

  it('a new turn straight after an Undo chimes as always, even before the beam was back in full', () => {
    expect(quietAfter(counts(2), counts(1), false)).toBe(true);
    // The quiet relight is still on (the beam not yet back), and the player turns a crystal.
    expect(quietAfter(counts(1), counts(2), true)).toBe(false);
  });

  it('an Undo later in the level snaps the beam back, with no chime', () => {
    const second = levelRules.legalMoves(after).find((m) => levelRules.status(levelRules.apply(after, m)).kind === 'playing')!;
    const two = levelRules.apply(after, second);
    const beam = settled(two, layout);
    beam.quiet = quietAfter(counts(2), counts(1), beam.quiet);
    // Snapped: the whole beam at once, nothing growing.
    expect(grow(beam, after, layout, beamPath(after, layout).total, REGROW_SPEED, 1 / 60)).toEqual({ blooms: 0, pings: 0 });
  });
});

describe('the quiet relight', () => {
  it('is turned on by an Undo only', () => {
    expect(quietAfter({ moves: 3, resets: 0 }, { moves: 2, resets: 0 }, false)).toBe(true);
    expect(quietAfter({ moves: 3, resets: 0 }, { moves: 0, resets: 1 }, false)).toBe(false);
    expect(quietAfter({ moves: 2, resets: 0 }, { moves: 3, resets: 0 }, false)).toBe(false);
    expect(quietAfter({ moves: 2, resets: 0 }, { moves: 2, resets: 0 }, true)).toBe(true);
  });
});
