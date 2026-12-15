import { describe, expect, it } from 'vitest';
import { BUBBLE_GAP, bubbleUnder, frameSteps, liftApart } from './Bubble';

const meet = (a: { x: number; y: number; w: number; h: number }, b: typeof a, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

describe('liftApart', () => {
  it('leaves a lone bubble, and bubbles apart already, where they are', () => {
    expect(liftApart([{ x: 100, y: 100, w: 80, h: 36 }])).toEqual([0]);
    expect(liftApart([{ x: 100, y: 100, w: 80, h: 36 }, { x: 300, y: 104, w: 80, h: 36 }])).toEqual([0, 0]);
  });

  it('lifts the higher of two meeting bubbles over the lower one, with the gap to spare', () => {
    const boxes = [
      { x: 100, y: 90, w: 140, h: 38 },
      { x: 120, y: 110, w: 140, h: 38 },
    ];
    const lift = liftApart(boxes);
    expect(lift[1]).toBe(0);
    expect(boxes[0].y + lift[0] + boxes[0].h).toBe(110 - BUBBLE_GAP);
  });

  it('untangles a stack of three, like two hearts and a shout over one group', () => {
    const boxes = [0, 1, 2].map((i) => ({ x: 200 + i * 10, y: 200 - i * 5, w: 60, h: 36 }));
    const lift = liftApart(boxes);
    const after = boxes.map((b, i) => ({ ...b, y: b.y + lift[i] }));
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(meet(after[i], after[j], BUBBLE_GAP - 0.01)).toBe(false);
  });

  it('never lifts a bubble off the top of the screen', () => {
    const lift = liftApart([
      { x: 100, y: 8, w: 80, h: 36 },
      { x: 110, y: 20, w: 80, h: 36 },
    ]);
    expect(8 + lift[0]).toBeGreaterThanOrEqual(6);
  });

  it('puts what a bubble stepped over lower when the top of the screen stops it short, so the two keep apart', () => {
    // Level 14 at 667 by 375 at the largest text size, with Reduce Motion on: "Zzz…" over "*yaaawn*".
    const boxes = [
      { x: 173, y: 70.7, w: 203, h: 68 },
      { x: 272, y: 30, w: 124, h: 68 },
    ];
    const lift = liftApart(boxes);
    const after = boxes.map((b, i) => ({ ...b, y: b.y + lift[i] }));
    expect(after[1].y).toBeGreaterThanOrEqual(6);
    expect(meet(after[0], after[1], BUBBLE_GAP - 0.01)).toBe(false);
    expect(after[0].y).toBeCloseTo(6 + 68 + BUBBLE_GAP);
  });

  it('puts a whole stack lower, and leaves a bubble it did not step over where it is', () => {
    const boxes = [
      { x: 100, y: 60, w: 80, h: 40 },
      { x: 110, y: 40, w: 80, h: 40 },
      { x: 120, y: 20, w: 80, h: 40 },
      { x: 400, y: 100, w: 80, h: 40 },
    ];
    const lift = liftApart(boxes);
    const after = boxes.map((b, i) => ({ ...b, y: b.y + lift[i] }));
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(meet(after[i], after[j], BUBBLE_GAP - 0.01)).toBe(false);
    expect(Math.min(...after.map((a) => a.y))).toBeGreaterThanOrEqual(6);
    expect(lift[0]).toBeGreaterThan(0);
    expect(lift[3]).toBe(0);
  });

  /** Where the bubbles lie after liftApart. */
  const settled = (boxes: { x: number; y: number; w: number; h: number }[], top = 6) => {
    const lift = liftApart(boxes, BUBBLE_GAP, top);
    return boxes.map((b, i) => ({ ...b, y: b.y + lift[i] }));
  };
  /** Every pair that comes nearer than the gap (less a hair for rounding), by their places in `boxes`. */
  const meeting = (after: { x: number; y: number; w: number; h: number }[]) => {
    const out: string[] = [];
    for (let i = 0; i < after.length; i++) for (let j = i + 1; j < after.length; j++) if (meet(after[i], after[j], BUBBLE_GAP - 0.01)) out.push(`${i} meets ${j}`);
    return out;
  };

  it('keeps four bubbles stacked near the top apart, also from one that none of them stepped over', () => {
    // A separate check's case: the bubble at 54 went down by what the top one lacked, onto the one at 100.
    const boxes = [
      { x: 100, y: 100, w: 80, h: 40 },
      { x: 100, y: 54, w: 80, h: 40 },
      { x: 100, y: 30, w: 80, h: 40 },
      { x: 100, y: 20, w: 80, h: 40 },
    ];
    const after = settled(boxes);
    expect(meeting(after)).toEqual([]);
    expect(Math.min(...after.map((a) => a.y))).toBeGreaterThanOrEqual(6);
    // Each keeps its place: the one drawn lowest is still lowest, the highest still highest.
    expect(after.map((a) => a.y)).toEqual([...after.map((a) => a.y)].sort((a, b) => b - a));
  });

  it('keeps a stack of mixed heights near the top apart', () => {
    const boxes = [
      { x: 150, y: 90, w: 203, h: 68 },
      { x: 180, y: 40, w: 124, h: 30 },
      { x: 120, y: 24, w: 90, h: 52 },
      { x: 200, y: 10, w: 160, h: 36 },
      { x: 160, y: 4, w: 70, h: 24 },
    ];
    const after = settled(boxes);
    expect(meeting(after)).toEqual([]);
    for (const [i, a] of after.entries()) expect(a.y).toBeGreaterThanOrEqual(Math.min(boxes[i].y, 6));
  });

  it('moves a bubble low on the screen down only as far as the stack pushed down above it takes', () => {
    const boxes = [
      { x: 100, y: 30, w: 80, h: 40 },
      { x: 110, y: 14, w: 80, h: 40 },
      { x: 120, y: 8, w: 80, h: 40 },
      // Low on the screen, clear of the stack as drawn.
      { x: 105, y: 120, w: 80, h: 40 },
      // Low on the screen too, but off to the side: nothing comes near it.
      { x: 500, y: 300, w: 80, h: 40 },
    ];
    const after = settled(boxes);
    expect(meeting(after)).toEqual([]);
    expect(Math.min(...after.map((a) => a.y))).toBeGreaterThanOrEqual(6);
    // The stack needs 6 + 3 × 40 + 2 × 6 = 138 pixels from the top: the low bubble goes just under it.
    expect(after[3].y).toBeCloseTo(6 + 3 * 40 + 3 * BUBBLE_GAP);
    expect(after[4].y).toBe(300);
  });

  it('leaves a bubble drawn above the top margin where it is, and keeps the rest off it', () => {
    const boxes = [
      { x: 100, y: 2, w: 80, h: 30 },
      { x: 110, y: 20, w: 80, h: 30 },
      { x: 120, y: 40, w: 80, h: 30 },
    ];
    const after = settled(boxes);
    expect(meeting(after)).toEqual([]);
    for (const [i, a] of after.entries()) expect(a.y).toBeGreaterThanOrEqual(Math.min(boxes[i].y, 6));
  });

  it('keeps any heap of bubbles apart, and none off the top, whatever their order and sizes', () => {
    // A small fixed random walk, so a failure can be played again.
    let seed = 20261215;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let round = 0; round < 500; round++) {
      const n = 2 + Math.floor(rand() * 6);
      const boxes = Array.from({ length: n }, () => ({
        x: 100 + Math.round(rand() * 160),
        y: Math.round(rand() * 160),
        w: 50 + Math.round(rand() * 160),
        h: 20 + Math.round(rand() * 50),
      }));
      const after = settled(boxes);
      expect(meeting(after), JSON.stringify(boxes)).toEqual([]);
      for (const [i, a] of after.entries()) expect(a.y, JSON.stringify(boxes)).toBeGreaterThanOrEqual(Math.min(boxes[i].y, 6) - 1e-9);
    }
  });
});

describe('bubbleUnder', () => {
  it('leaves a bubble that is low enough already where it is', () => {
    expect(bubbleUnder([300, 400], 300, 45, 19)).toEqual([300, 400]);
  });

  it('drops a bubble that would meet what it is under, just far enough to keep the gap', () => {
    // Level 14 at 1024 by 768: "Blub!" drawn 31 pixels under the middle of "SPLOOSH!", which reaches 45 down.
    const [x, y] = bubbleUnder([452, 295], 264, 45, 19);
    expect(x).toBe(452);
    expect(y - 19).toBe(264 + 45 + BUBBLE_GAP);
  });
});

describe('frameSteps', () => {
  /** Plays `frames` frames in which each bubble of `order` steps once, as the renderer calls their useFrame. */
  const play = (step: (b: string) => void, order: string[], frames: number) => {
    for (let f = 0; f < frames; f++) for (const b of order) step(b);
  };

  it('settles once a frame, after the last bubble has stepped, frame after frame', () => {
    const live = new Set(['a', 'b']);
    const at: string[] = [];
    let last = '';
    const step = frameSteps(live, () => at.push(last));
    play((b) => ((last = b), step(b)), ['a', 'b'], 30);
    expect(at).toEqual(Array(30).fill('b'));
  });

  it('keeps settling every frame for a bubble that comes later, with no clock to tell the frames apart', () => {
    // With Reduce Motion on the scene's clock stands still: frames are known only by the bubbles' own steps.
    const live = new Set(['a']);
    let settles = 0;
    const step = frameSteps(live, () => settles++);
    play(step, ['a'], 50);
    live.add('b');
    settles = 0;
    play(step, ['a', 'b'], 20);
    expect(settles).toBe(20);
  });

  it('goes on settling when a bubble goes away, and leaves out bubbles not yet counted as shown', () => {
    const live = new Set(['a', 'b', 'c']);
    let settles = 0;
    const step = frameSteps(live, () => settles++);
    play(step, ['a', 'b', 'c'], 3);
    live.delete('b');
    play(step, ['a', 'c'], 4);
    // 'd' steps the frame it mounts, before it is added to `live`.
    play(step, ['a', 'c', 'd'], 1);
    live.add('d');
    play(step, ['a', 'c', 'd'], 2);
    expect(settles).toBe(3 + 4 + 1 + 2);
  });
});
