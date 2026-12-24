import { describe, expect, it } from 'vitest';
import { toLines, wholeLinesHeight } from './wholeLines';

/** Lines 40 high with words 38 high in them, after a padding of 12: the how-to box at the largest text size. */
const grid = (n: number) => Array.from({ length: n }, (_, i) => ({ top: 13 + i * 40, bottom: 51 + i * 40 }));

describe('wholeLinesHeight', () => {
  it('ends the box between the last line that fits and the next', () => {
    // Room for three lines and a part of the fourth (133 to 171): the edge goes between the third and the fourth.
    expect(wholeLinesHeight(grid(9), 153)).toBe(132);
    expect(wholeLinesHeight(grid(9), 137)).toBe(132);
  });

  it('never gives more than the room', () => {
    for (let room = 51; room < 400; room++) {
      const h = wholeLinesHeight(grid(9), room)!;
      expect(h).toBeLessThanOrEqual(room);
      // No line runs through the edge.
      for (const l of grid(9)) expect(l.top < h && l.bottom > h, `room ${room}, line at ${l.top}`).toBe(false);
    }
  });

  it('keeps the room when every line fits, and says so when none does', () => {
    expect(wholeLinesHeight(grid(3), 200)).toBe(200);
    expect(wholeLinesHeight(grid(3), 40)).toBeNull();
    expect(wholeLinesHeight([], 100)).toBeNull();
  });

  it('holds where two lines touch or overlap', () => {
    const tight = [{ top: 0, bottom: 42 }, { top: 40, bottom: 82 }, { top: 80, bottom: 122 }];
    expect(wholeLinesHeight(tight, 100)).toBe(82);
  });
});

describe('toLines', () => {
  it('joins the pieces of one line and sorts the lines', () => {
    expect(toLines([{ top: 53, bottom: 91 }, { top: 13, bottom: 51 }, { top: 14, bottom: 50 }, { top: 0, bottom: 0 }])).toEqual([
      { top: 13, bottom: 51 },
      { top: 53, bottom: 91 },
    ]);
  });
});
