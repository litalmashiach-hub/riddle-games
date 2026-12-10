import { describe, expect, it } from 'vitest';
import { BUBBLE_GAP, bubbleUnder, liftApart } from './Bubble';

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
