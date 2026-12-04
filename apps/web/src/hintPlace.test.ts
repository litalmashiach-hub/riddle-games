import { describe, expect, it } from 'vitest';
import { CLEAR_GAP, clearOf, FIT_STEP, fitClear, liftClear, placeClear, sideRoom, type Box } from './hintPlace';

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

describe('liftClear', () => {
  // Level 1 on an iPad at 1024 by 768, at the largest text size: the toast's own place, and "Row across".
  const toast = box(303, 588, 721, 660);
  const row = box(423, 586, 601, 631);

  it('leaves the toast where it is when it covers nothing', () => {
    expect(liftClear(box(398, 640, 626, 684), [row], 80)).toBe(0);
    expect(liftClear(toast, [], 80)).toBe(0);
  });

  it('lifts it over a scene button it would cover, with a gap', () => {
    const lift = liftClear(toast, [row], 80);
    expect(lift).toBe(toast.bottom - row.top + CLEAR_GAP);
    expect(toast.bottom - lift).toBeLessThanOrEqual(row.top - CLEAR_GAP);
  });

  it('does not move for a button it only comes near', () => {
    expect(liftClear(box(0, 100, 100, 140), [box(104, 100, 200, 140)], 0)).toBe(0);
    expect(liftClear(box(0, 100, 100, 140), [box(0, 140, 100, 180)], 0)).toBe(0);
    expect(liftClear(box(0, 100, 100, 140), [box(0, 139, 100, 180)], 0)).toBe(1 + CLEAR_GAP);
  });

  it('steps over a second button that the first lift runs into', () => {
    const upper = box(400, 520, 600, 560);
    const lift = liftClear(toast, [row, upper], 80);
    expect(toast.bottom - lift).toBeLessThanOrEqual(upper.top - CLEAR_GAP);
  });

  it('never lifts it past the top of its room; then it takes the place that covers least', () => {
    // Over "Row across" it fits, but there it would cover a big button above, and it can't go higher: it stays.
    expect(liftClear(toast, [row, box(300, 80, 720, 560)], 80)).toBe(0);
    // A small button above: lifted over "Row across", it covers less of that one than it did of "Row across".
    expect(liftClear(toast, [row, box(400, 80, 420, 560)], 80)).toBe(toast.bottom - row.top + CLEAR_GAP);
    // No room at all: it does not move.
    expect(liftClear(toast, [row], 560)).toBe(0);
  });

  it('pays no mind to buttons off to the side', () => {
    expect(liftClear(toast, [box(0, 600, 200, 640), box(800, 600, 1000, 640)], 80)).toBe(0);
  });
});

describe('placeClear', () => {
  // Level 5 at 667 by 375, at the largest text size: the toast's own place, the four name labels on the left,
  // the Cross button below them on the right, and the top of the room under the top bar.
  const toast = box(128, 238, 539, 338);
  const labels = [box(113, 169, 182, 191), box(70, 144, 152, 166), box(55, 119, 138, 141), box(91, 94, 217, 116)];
  const cross = box(253, 247, 414, 292);
  const room = { left: CLEAR_GAP, right: 667 - CLEAR_GAP };
  const at = (p: { lift: number; shift: number }) => box(toast.left + p.shift, toast.top - p.lift, toast.right + p.shift, toast.bottom - p.lift);
  const over = (a: Box, b: Box) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);

  it('only lifts, as liftClear does, where a lift clears every button', () => {
    expect(placeClear(toast, [cross], 66, room)).toEqual({ lift: liftClear(toast, [cross], 66), shift: 0 });
    expect(placeClear(toast, [], 66, room)).toEqual({ lift: 0, shift: 0 });
  });

  it('steps aside where no lift clears them all, and then covers none', () => {
    const p = placeClear(toast, [...labels, cross], 66, room);
    expect(p.shift).not.toBe(0);
    for (const b of [...labels, cross]) expect(over(at(p), b)).toBe(false);
    expect(at(p).left).toBeGreaterThanOrEqual(room.left);
    expect(at(p).right).toBeLessThanOrEqual(room.right);
    expect(at(p).top).toBeGreaterThanOrEqual(66);
  });

  it('stays in the middle when no place clears them all', () => {
    const wall = box(0, 66, 667, 375);
    expect(placeClear(toast, [wall], 66, room).shift).toBe(0);
  });
});

describe('fitClear', () => {
  // Level 5 at 667 by 375, at the largest text size, after Pip and Juno cross: the toast takes two lines of 32-pixel
  // words above the bottom bar; the name labels lie on both banks above, and "Pick 1 or 2 explorers" below them.
  const labels = [box(55, 119, 217, 202), box(450, 104, 612, 175)];
  const pick = box(253, 247, 414, 292);
  const room = { left: CLEAR_GAP, right: 667 - CLEAR_GAP };
  // A toast whose words take one line up to 20 pixels, two above: 411 wide, its bottom at 363.
  const measure = (size: number) => {
    const lines = size > 20 ? 2 : 1;
    const height = lines * size * 1.375 + 16;
    return box(112, 363 - height, 523, 363);
  };

  it('keeps the size where the toast fits there', () => {
    const p = fitClear(measure, 32, 16, [], 66, room);
    expect(p).toEqual({ size: 32, own: measure(32), lift: 0, shift: 0 });
  });

  it('shrinks the words, a step at a time, only as far as it takes to clear every button', () => {
    const buttons = [...labels, pick];
    expect(clearOf(measure(32), placeClear(measure(32), buttons, 66, room), buttons)).toBe(false);
    const p = fitClear(measure, 32, 16, buttons, 66, room);
    expect(p.size).toBe(20);
    expect(clearOf(p.own, p, buttons)).toBe(true);
    // One step larger still covers a button.
    const larger = measure(p.size + FIT_STEP);
    expect(clearOf(larger, placeClear(larger, buttons, 66, room), buttons)).toBe(false);
  });

  it('never goes below the standard size', () => {
    const wall = box(0, 66, 667, 375);
    expect(fitClear(measure, 32, 16, [wall], 66, room).size).toBe(16);
    expect(fitClear(measure, 16, 16, [wall], 66, room).size).toBe(16);
  });

  describe('with readouts to keep clear of', () => {
    const buttons = [...labels, pick];
    // The torch clock, under the top bar in the middle.
    const clock = box(238, 92, 429, 152);

    it('changes nothing where the toast covers no readout', () => {
      expect(fitClear(measure, 32, 16, buttons, 66, room, CLEAR_GAP, [clock])).toEqual(fitClear(measure, 32, 16, buttons, 66, room));
      expect(fitClear(measure, 16, 16, [], 66, room, CLEAR_GAP, [clock])).toEqual({ size: 16, own: measure(16), lift: 0, shift: 0 });
    });

    it('takes a place clear of the readout and of every button where one exists', () => {
      const p = fitClear(measure, 32, 16, buttons, 66, room, CLEAR_GAP, [box(330, 160, 520, 240)]);
      const all = [...buttons, box(330, 160, 520, 240)];
      expect(clearOf(p.own, p, all)).toBe(true);
      expect(p.size).toBeGreaterThanOrEqual(16);
    });

    it('never covers a button to spare a readout: with no place clear of both, the readout is left aside', () => {
      // A readout as wide as the screen over all the room above the bottom bar.
      const wide = box(0, 66, 667, 375);
      const p = fitClear(measure, 32, 16, buttons, 66, room, CLEAR_GAP, [wide]);
      expect(p).toEqual(fitClear(measure, 32, 16, buttons, 66, room));
      expect(clearOf(p.own, p, buttons)).toBe(true);
    });
  });
});

describe('sideRoom', () => {
  // The largest iPhone held sideways, 956 by 440, with its safe area of 62 points at each side: the toast's own
  // rows, and the bottom corners' controls (Restart at the left, Hint at the right).
  const band = { top: 388, bottom: 448 };
  const restart = box(68, 368, 116, 412);
  const hint = box(804, 368, 894, 420);

  it('keeps the gap from the controls beside the toast on its rows', () => {
    expect(sideRoom(band, [restart, hint], 956)).toEqual({ left: 116 + CLEAR_GAP, right: 956 - 804 + CLEAR_GAP });
  });

  it('asks no room for a control above or below the toast', () => {
    expect(sideRoom(band, [box(68, 200, 116, 380), box(804, 450, 894, 500)], 956)).toEqual({ left: 0, right: 0 });
  });

  it('leaves out a control across the middle, which no room at the sides could clear', () => {
    expect(sideRoom(band, [box(400, 380, 560, 430)], 956)).toEqual({ left: 0, right: 0 });
  });
});
