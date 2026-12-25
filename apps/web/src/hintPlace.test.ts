import { spring } from 'motion';
import { describe, expect, it } from 'vitest';
import { BUTTON_ROOM, CLEAR_GAP, clearOf, COVER_WORTH, coverOf, firstSeat, FIT_STEP, fitClear, HINT_SLIDE, HINT_SPRING, KEEP_LOW, LANE_LINES, lanesBeside, liftClear, placeClear, REGROW_MOVED, regrowDue, sameBoxes, seatClear, seatHolds, seatLeast, seatSpare, SEEK_EVERY, SETTLE, sideRoom, SPARE_LINES, sparings, STEADY, strayedFrom, TALL_LINES, underFoot, worseThan, type Box, type Laid, type Lane, type Seat } from './hintPlace';

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

describe('HINT_SPRING', () => {
  // The places above keep clear the band the toast rests in and `HINT_SLIDE` below it, and no more: as it springs in
  // and out it must stay inside that band. The library's own spring went 2.4 px past each end, over level 5's "Pick"
  // button at the largest text size on a small phone held sideways.
  for (const [from, to] of [[HINT_SLIDE, 0], [0, HINT_SLIDE]]) {
    it(`goes from ${from} to ${to} without going past either end, and comes to rest`, () => {
      const run = spring({ ...HINT_SPRING, keyframes: [from, to] });
      let t = 0;
      for (let step = run.next(t); ; step = run.next((t += 1))) {
        expect(step.value).toBeGreaterThanOrEqual(0);
        expect(step.value).toBeLessThanOrEqual(HINT_SLIDE);
        if (step.done) break;
        expect(t).toBeLessThan(1000);
      }
    });
  }
});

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

describe('BUTTON_ROOM', () => {
  // A box that keeps room (`Box.keep`): nearer than that above or below it counts as lying over it.
  const button = { ...box(0, 100, 100, 140), keep: BUTTON_ROOM };
  const still = { lift: 0, shift: 0 };

  it('counts a toast that touches a box that keeps room, or comes nearer, as lying over it', () => {
    // Under it, touching its bottom edge, and a pixel short of its room.
    expect(clearOf(box(0, 140, 100, 180), still, [button])).toBe(false);
    expect(clearOf(box(0, 140 + BUTTON_ROOM - 1, 100, 180), still, [button])).toBe(false);
    // Above it, the toast's slide reaching down to its top.
    expect(clearOf(box(0, 60, 100, 100), still, [button])).toBe(false);
    // Its room apart, or more: clear. Beside it, the room is the steps' and lanes' (`CLEAR_GAP`), not this.
    expect(clearOf(box(0, 140 + BUTTON_ROOM, 100, 180), still, [button])).toBe(true);
    expect(clearOf(box(0, 56, 100, 100 - BUTTON_ROOM), still, [button])).toBe(true);
    expect(clearOf(box(100, 100, 200, 140), still, [button])).toBe(true);
    // A box that keeps none: only lying over it counts, as ever.
    expect(clearOf(box(0, 140, 100, 180), still, [box(0, 100, 100, 140)])).toBe(true);
  });

  it('is less than the gap a lift keeps, which lifts a toast near a box just clear of it', () => {
    expect(BUTTON_ROOM).toBeGreaterThan(0);
    expect(BUTTON_ROOM).toBeLessThan(CLEAR_GAP);
    expect(liftClear(box(0, 40, 100, 100), [button], 0)).toBe(CLEAR_GAP);
    expect(liftClear(box(0, 40, 100, 100), [box(0, 100, 100, 140)], 0)).toBe(0);
  });

  // Level 5 at 667 by 375, at the largest text size, after the second crossing, as measured in the game: the toast's
  // words take two lines down to 18 pixels, and at 20 its top came to rest on the "Pick" button's bottom edge, 0
  // pixels apart. The explorers' labels on both banks leave no place above or beside it.
  const labels = [box(55, 119, 217, 202), box(450, 104, 612, 175)];
  const pick = box(253, 245, 414, 287);
  const room = { left: CLEAR_GAP, right: 667 - CLEAR_GAP };
  // Its own place, its slide below it included (useLiftClear's `ownAt`).
  const twoLines = (size: number) => box(112, 363 - ((size > 16 ? 2 : 1) * size * 1.375 + 21), 523, 363 + HINT_SLIDE);

  it('in level 5 on a small phone, keeps the room under "Pick" with words a step smaller, where it rested flush', () => {
    const p = fitClear(twoLines, 32, 16, [...labels, pick], 66, room);
    expect(p).toMatchObject({ size: 18, lift: 0, shift: 0 });
    expect(p.own.top - pick.bottom).toBeGreaterThanOrEqual(BUTTON_ROOM);
    // Without the room it took 20, flush: the step the room asks.
    const flush = twoLines(20);
    expect(flush.top - pick.bottom).toBe(0);
    expect(clearOf(flush, still, [...labels, pick])).toBe(true);
    expect(clearOf(twoLines(22), still, [...labels, pick])).toBe(false);
  });

  it('keeps the place it found where the room would take the words more than a step smaller', () => {
    // One line of words: a step smaller lowers its top by under BUTTON_ROOM. A button across the whole room, with no
    // way over it under `highest`: the words shrink to 20, which rests on its bottom edge.
    const oneLine = (size: number) => box(112, 363 - (size * 1.375 + 21), 523, 363 + HINT_SLIDE);
    const bar = box(0, 280, 667, oneLine(20).top);
    const p = fitClear(oneLine, 32, 16, [bar], 270, room);
    expect(p).toEqual({ size: 20, own: oneLine(20), lift: 0, shift: 0 });
    expect(oneLine(18).top - bar.bottom).toBeLessThan(BUTTON_ROOM);
  });

  it('takes the room where it was found, never by lifting the toast over the button it rested against', () => {
    // Level 11 at 852 by 393, at the largest text size: the toast, one line, came to rest at 20 pixels with its top
    // 0.13 pixels under "Cast off". Lifted to the gap above the button it would fit under `highest` at 20, but not
    // at 24 or 22, so it was found under it; the room is had a step smaller, where it was.
    const castOff = box(302, 255, 550, 326);
    const oneLine = (size: number) => box(201 - (size - 20) * 9, 372 - (size * 1.5 + 16), 583 + (size - 20) * 9, 372 + HINT_SLIDE);
    const wide = { left: CLEAR_GAP, right: 852 - CLEAR_GAP };
    const p = fitClear(oneLine, 24, 16, [castOff], 180, wide);
    expect(p).toMatchObject({ size: 18, lift: 0, shift: 0 });
    expect(p.own.top - castOff.bottom).toBeGreaterThanOrEqual(BUTTON_ROOM);
    // Without the room it rested flush at 20; lifting over the button there was within reach.
    expect(oneLine(20).top).toBe(castOff.bottom);
    expect(liftClear(oneLine(20), [{ ...castOff, keep: BUTTON_ROOM }], 180)).toBeGreaterThan(0);
  });

  it('keeps clear of a readout it was clear of, as it takes the room', () => {
    const clock = box(238, 92, 429, 152);
    const p = fitClear(twoLines, 32, 16, [...labels, pick], 66, room, CLEAR_GAP, [clock]);
    expect(p).toEqual(fitClear(twoLines, 32, 16, [...labels, pick], 66, room));
    expect(clearOf(p.own, p, [clock])).toBe(true);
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

describe('lanesBeside', () => {
  const room = { left: 120, right: 665 };

  it('gives the room to the left and to the right of each box, a gap away, widest first', () => {
    const lanes = lanesBeside([box(510, 290, 530, 310)], room);
    expect(lanes).toEqual([
      { left: 120, right: 510 - CLEAR_GAP },
      { left: 530 + CLEAR_GAP, right: 665 },
    ]);
  });

  it('leaves out a lane narrower than the least, one that is the whole room, and one it already has', () => {
    expect(lanesBeside([box(510, 290, 530, 310)], room, CLEAR_GAP, 200)).toEqual([{ left: 120, right: 502 }]);
    // A box outside the room leaves the whole room on one side, which is no lane, and nothing on the other.
    expect(lanesBeside([box(700, 290, 720, 310)], room)).toEqual([]);
    expect(lanesBeside([box(510, 290, 530, 310), box(510, 100, 530, 120)], room, CLEAR_GAP, 200)).toHaveLength(1);
  });
});

describe('seatClear', () => {
  // Level 17 at 852 by 393, at the largest text size: the toast's room between the corner controls, the top of its
  // room under the top bar, and a toast whose words are 545 pixels long at 32 pixels and wrap in the room they get:
  // two lines in the whole room at that size, one from 30 pixels down.
  const room = { left: 120, right: 665 };
  const highest = 63;
  const measure = (size: number, lane: Lane | null): Laid => {
    const width = (lane ?? room).right - (lane ?? room).left;
    const long = (545 * size) / 32;
    const lines = Math.ceil(long / (width - 32));
    const wide = lines > 1 ? width : long + 32;
    const left = (lane ?? room).left + (width - wide) / 2;
    const height = lines * size * 1.5 + 16;
    return { own: box(left, 372 - height, left + wide, 372 + HINT_SLIDE), lines };
  };
  const over = (seat: Seat, b: Box) => !clearOf(seat.own, seat, [b]);

  it('stays where it is, at full size, when it covers nothing', () => {
    expect(seatClear(measure, 32, 16, [], highest, room)).toEqual({ size: 32, lane: null, own: measure(32, null).own, lift: 0, shift: 0 });
  });

  it('wraps beside a number it names at the front of the board, at full size and at the bottom', () => {
    // "Turn the crystal on row 1, column 5": column 5's number at the front, the ringed crystal and row 1's number at the back.
    const named = [box(540, 255, 562, 275), box(495, 60, 545, 125), box(548, 98, 568, 116)];
    expect(clearOf(measure(32, null).own, { lift: 0, shift: 0 }, named)).toBe(false);
    const seat = seatClear(measure, 32, 16, named, highest, room)!;
    expect(seat.size).toBe(32);
    expect(seat.lift).toBe(0);
    expect(seat.lane).toEqual({ left: 120, right: 540 - CLEAR_GAP });
    for (const b of named) expect(over(seat, b)).toBe(false);
  });

  it('takes words a little smaller at the bottom before it leaves the bottom', () => {
    // A ringed crystal in the front row with its column over it, its column's number under it and its row's number
    // at the right: no lane at the bottom holds the words in three lines until they are smaller.
    const named = [box(330, 180, 400, 270), box(355, 296, 377, 316), box(580, 250, 600, 270)];
    const seat = seatClear(measure, 32, 16, named, highest, room)!;
    expect(seat.lift).toBe(0);
    expect(seat.size).toBeLessThan(32);
    expect(seat.size).toBeGreaterThanOrEqual(32 * KEEP_LOW);
    for (const b of named) expect(over(seat, b)).toBe(false);
  });

  it('counts no lane where the words would take more than six lines', () => {
    const calls: (Lane | null)[] = [];
    const tall = (size: number, lane: Lane | null): Laid => {
      calls.push(lane);
      return { ...measure(size, lane), lines: lane ? TALL_LINES + 1 : 2 };
    };
    // A wall over the whole bottom and all the room above: nothing clears it, and no lane is taken.
    expect(seatClear(tall, 32, 16, [box(300, 63, 400, 372)], highest, room)).toBeNull();
    expect(calls.some((l) => l !== null)).toBe(true);
  });

  it('lifts the toast, or lifts it in a lane, where the bottom has no place down to three quarters of the size', () => {
    // Named things right across the bottom, and open room above them.
    const named = [box(120, 300, 665, 330)];
    const seat = seatClear(measure, 32, 16, named, highest, room)!;
    expect(seat.size).toBe(32);
    expect(seat.lift).toBeGreaterThan(0);
    expect(over(seat, named[0])).toBe(false);
    expect(seat.own.top - seat.lift).toBeGreaterThanOrEqual(highest);
  });

  it('takes a taller block of small words in a lane where nothing else is left', () => {
    // Level 29 at 667 by 375, before move 4: "Leap the spotted blue cricket from the front middle toadstool to the
    // second left one" (its words until 1.1). Two ringed toadstools, each with its column, on a board that fills the
    // screen.
    const small = { left: 112, right: 523 };
    const lay = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? small).right - (lane ?? small).left;
      const long = (1486 * size) / 32;
      const lines = Math.ceil(long / (width - 32));
      const wide = lines > 1 ? width : long + 32;
      const left = (lane ?? small).left + (width - wide) / 2;
      const height = lines * size * 1.5 + 16;
      return { own: box(left, 363 - height, left + wide, 363 + HINT_SLIDE), lines };
    };
    const named = [box(232, 95, 287, 166), box(294, 170, 373, 311)];
    const seat = seatClear(lay, 28, 18, named, 50, small, CLEAR_GAP, 32)!;
    expect(seat).not.toBeNull();
    expect(seat.size).toBe(18);
    expect(seat.lane).toEqual({ left: 112, right: 294 - CLEAR_GAP });
    const lines = lay(seat.size, seat.lane).lines;
    expect(lines).toBeGreaterThan(LANE_LINES);
    expect(lines).toBeLessThanOrEqual(TALL_LINES);
    expect(seat.own.top - seat.lift).toBeGreaterThanOrEqual(50);
    for (const b of named) expect(over(seat, b)).toBe(false);
  });

  it('never shrinks the words below the standard size, and says so when nothing clears', () => {
    const sizes: number[] = [];
    const seat = seatClear((s, l) => (sizes.push(s), measure(s, l)), 32, 16, [box(0, 0, 852, 393)], highest, room);
    expect(seat).toBeNull();
    expect(Math.min(...sizes)).toBe(16);
  });

  it('starts from the size the words have now, so they only ever shrink', () => {
    const sizes: number[] = [];
    seatClear((s, l) => (sizes.push(s), measure(s, l)), 24, 16, [box(120, 300, 665, 330)], highest, room, CLEAR_GAP, 32);
    expect(Math.max(...sizes)).toBe(24);
  });
});

describe('seatSpare and seatLeast', () => {
  // Level 29 at 667 by 375, at the largest text size, as measured: the toast's room between the corner controls and
  // the room out to the screen's edges where those controls end, the top of its room under the top bar, the Undo
  // column and the Hint button in the bottom corners, and the board, which fills the middle down to the bottom edge.
  const room = { left: 112, right: 523 };
  const wide = { left: 12, right: 655 };
  const highest = 64;
  const corners = [box(12, 215, 72, 367), box(535, 291, 655, 367)];
  const board = box(205, 64, 465, 340);
  // "Leap the striped amber cricket from the back left toadstool to the second right one" (its words until 1.1): 1486
  // pixels long at 32.
  const lay = (size: number, lane: Lane | null): Laid => {
    const width = (lane ?? room).right - (lane ?? room).left;
    const long = (1486 * size) / 32;
    const lines = Math.ceil(long / (width - 32));
    const wideBy = lines > 1 ? width : long + 32;
    const left = (lane ?? room).left + (width - wideBy) / 2;
    const height = lines * size * 1.5 + 16;
    return { own: box(left, 363 - height, left + wideBy, 363 + HINT_SLIDE), lines };
  };
  const placed = (seat: Seat) => box(seat.own.left + seat.shift, seat.own.top - seat.lift, seat.own.right + seat.shift, seat.own.bottom - seat.lift - HINT_SLIDE);
  const over = (a: Box, b: Box) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
  const area = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

  it('puts the words beside the board, lifted over a corner control out to the screen\'s edge, clear of everything', () => {
    // In its own place the toast lies over the board's front row.
    expect(over(placed({ size: 32, lane: null, own: lay(32, null).own, lift: 0, shift: 0 }), board)).toBe(true);
    const found = seatSpare(lay, 32, 16, corners, [board], highest, room, wide, CLEAR_GAP, 32)!;
    expect(found.clear).toBe(true);
    const at = placed(found.at);
    expect(over(at, board)).toBe(false);
    for (const c of corners) expect(over(at, c)).toBe(false);
    expect(at.top).toBeGreaterThanOrEqual(highest);
    expect(at.left).toBeGreaterThanOrEqual(wide.left);
    expect(at.right).toBeLessThanOrEqual(wide.right);
    // Beside the board, not between the corner controls: it reaches past where its room ends.
    expect(found.at.lane).not.toBeNull();
    expect(found.at.lane!.left < room.left || found.at.lane!.right > room.right).toBe(true);
    // A narrow block of words, more lines than a lane takes elsewhere, never smaller than the standard size.
    expect(lay(found.at.size, found.at.lane).lines).toBeGreaterThan(LANE_LINES);
    expect(lay(found.at.size, found.at.lane).lines).toBeLessThanOrEqual(SPARE_LINES);
    expect(found.at.size).toBeGreaterThanOrEqual(16);
  });

  it('keeps the words at the bottom, at their full size, where a lane there clears the pieces', () => {
    // A short hint, and a narrow stack in the middle: the lane beside it at the bottom holds the words.
    const short = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? room).right - (lane ?? room).left;
      const long = (300 * size) / 32;
      const lines = Math.ceil(long / (width - 32));
      const wideBy = lines > 1 ? width : long + 32;
      const left = (lane ?? room).left + (width - wideBy) / 2;
      const height = lines * size * 1.5 + 16;
      return { own: box(left, 363 - height, left + wideBy, 363 + HINT_SLIDE), lines };
    };
    const stack = box(340, 20, 420, 370);
    const found = seatSpare(short, 32, 16, corners, [stack], highest, room, wide, CLEAR_GAP, 32)!;
    expect(found.clear).toBe(true);
    expect(found.at.size).toBe(32);
    expect(found.at.lift).toBe(0);
    expect(over(placed(found.at), stack)).toBe(false);
  });

  it('where no place clears the pieces, takes the one clear of everything else that covers the least of them', () => {
    // Pieces from edge to edge, highest at the middle: no place is clear of them.
    const pieces = [box(12, 64, 655, 300), box(150, 64, 520, 367)];
    const found = seatSpare(lay, 32, 16, corners, pieces, highest, room, wide, CLEAR_GAP, 32)!;
    expect(found.clear).toBe(false);
    const at = placed(found.at);
    for (const c of corners) expect(over(at, c)).toBe(false);
    expect(at.top).toBeGreaterThanOrEqual(highest);
    // It covers less of them than the toast in its own place at full size does.
    const cover = (b: Box) => pieces.reduce((sum, p) => sum + area(b, p), 0);
    expect(cover(at)).toBeLessThan(cover(placed({ size: 32, lane: null, own: lay(32, null).own, lift: 0, shift: 0 })));
    // And no less than the least of every place it could have taken: none of those covers less. The pieces reach
    // from edge to edge, so no lane lies beside them: the places are in the toast's whole room.
    expect(seatLeast(lay, 32, 16, corners, pieces, highest, () => [])).toEqual(found.at);
    // Where a lane does lie beside them, it is looked at too: the least is never more than in the whole room alone.
    const lanes = (s: number) => lanesBeside([...corners, ...pieces], wide, CLEAR_GAP, 6 * s);
    const inLanes = seatLeast(lay, 32, 16, corners, pieces, highest, lanes)!;
    expect(cover(placed(inLanes))).toBeLessThanOrEqual(cover(at));
  });

  it('for the board as measured (`low`), takes the least covering place at the bottom only, never lifted', () => {
    // A board that fills the screen, as level 15's ice on an iPad, and Hint's ring at the bottom in the middle, which
    // the toast never covers: the only place clear of the ring is lifted over it, into the board. `low` takes none
    // there, so the caller places the toast as before, at the bottom.
    const pieces = [box(12, 64, 655, 330)];
    const ring = box(300, 320, 360, 367);
    const short = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? room).right - (lane ?? room).left;
      const wideBy = (300 * size) / 32 + 32;
      const left = (lane ?? room).left + (width - wideBy) / 2;
      return { own: box(left, 363 - size * 1.5 - 16, left + wideBy, 363 + HINT_SLIDE), lines: 1 };
    };
    const lifted = seatSpare(short, 32, 16, [...corners, ring], pieces, highest, room, wide, CLEAR_GAP, 32)!;
    expect(lifted.clear).toBe(false);
    expect(lifted.at.lift).toBeGreaterThan(0);
    expect(seatSpare(short, 32, 16, [...corners, ring], pieces, highest, room, wide, CLEAR_GAP, 32, true)).toBeNull();
    // Where the bottom has a place clear of the ring, `low` takes it.
    const low = seatSpare(short, 32, 16, corners, pieces, highest, room, wide, CLEAR_GAP, 32, true)!;
    expect(low.clear).toBe(false);
    expect(low.at.lift).toBe(0);
  });

  it('on a board that fills an iPad, keeps off the small pieces and keeps its words whole, over the board\'s rim', () => {
    // Level 15 at 1024 by 768, at the largest text, as measured: the ice, a little under 60 % of the screen, the two
    // arrows the player taps to slide left or right, and Hint's ring round the up arrow, which the toast never covers.
    // "Slide up, toward the back": one line of 524 pixels at 36.
    const ipad = { left: 8, right: 1016 };
    const ice = box(99, 119, 925, 682);
    const arrows = [box(390, 567, 472, 652), box(552, 567, 634, 652)];
    const ring = box(460, 488, 565, 570);
    const hint = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? ipad).right - (lane ?? ipad).left;
      const long = (470 * size) / 36;
      const lines = Math.ceil(long / (width - 54));
      const wideBy = lines > 1 ? width : long + 54;
      const left = (lane ?? ipad).left + (width - wideBy) / 2;
      const height = lines * size * 1.5 + 18;
      return { own: box(left, 660 - height, left + wideBy, 660 + HINT_SLIDE), lines };
    };
    const found = seatSpare(hint, 36, 18, [ring], [ice, ...arrows], 112, ipad, ipad, CLEAR_GAP, 36, true)!;
    expect(found.clear).toBe(false);
    const at = placed(found.at);
    // Clear of both arrows and the ring, at the bottom, its words at the size the player chose: over the ice's rim alone.
    for (const a of [...arrows, ring]) expect(over(at, a)).toBe(false);
    expect(found.at.lift).toBe(0);
    expect(found.at.size).toBe(36);
    expect(over(at, ice)).toBe(true);
    // Counted in square pixels, the smallest words in the middle hid less, over both arrows: by share they hide more.
    const middle = { size: 18, lane: null, own: hint(18, null).own, lift: 0, shift: 0 };
    expect(arrows.some((a) => over(placed(middle), a))).toBe(true);
    expect(coverOf(middle.own, middle, [ice, ...arrows])).toBeGreaterThan(coverOf(found.at.own, found.at, [ice, ...arrows]));
  });

  it('takes smaller words where no place is clear only if they hide a tenth of a piece less (`COVER_WORTH`)', () => {
    // One piece over the whole screen under the top bar, and a short hint: smaller words hide less of it, never a
    // tenth of it less.
    const short = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? room).right - (lane ?? room).left;
      const long = (300 * size) / 32;
      const lines = Math.ceil(long / (width - 32));
      const wideBy = lines > 1 ? width : long + 32;
      const left = (lane ?? room).left + (width - wideBy) / 2;
      return { own: box(left, 363 - lines * size * 1.5 - 16, left + wideBy, 363 + HINT_SLIDE), lines };
    };
    const ground = box(0, 64, 667, 380);
    const found = seatSpare(short, 32, 16, [], [ground], highest, room, room, CLEAR_GAP, 32, true)!;
    expect(found.clear).toBe(false);
    expect(found.at.size).toBe(32);
    // A small piece the full-size words hide more than half of: smaller words beside it are taken.
    const low = box(300, 280, 360, 330);
    const freed = seatSpare(short, 32, 16, [], [ground, low], highest, room, room, CLEAR_GAP, 32, true)!;
    expect(freed.at.size).toBeLessThan(32);
    expect(over(placed(freed.at), low)).toBe(false);
    expect(COVER_WORTH).toBe(0.1);
  });

  it('in a lane, lifts on past a piece its slide only passes over, where that hides less (`seatLeast`)', () => {
    // Level 17 in an iPad's smallest window (486 by 375), at the largest text, before move 4, as the play screen saw it:
    // the Hint button in the bottom right corner, the numbers of row 5 and column 1, which the hint names, the board's
    // crystals and the cards of row 4's number and of column 1's. "Turn the crystal on row 5, column 1 to lean left" takes 126 pixels in the lane beside the row
    // numbers, 170 in the narrower one past their gap.
    const hint = box(354, 291, 474, 367);
    const row5 = box(350, 250, 370, 270);
    const row4 = box(342, 214, 365, 236);
    const column1 = box(141, 300, 164, 322);
    const named1 = box(145, 303, 160, 319);
    const crystals = box(120, 120, 340, 280);
    const pieces = [crystals, row4, column1];
    const besideRows = { left: 360, right: 474 };
    const pastGap = { left: 374, right: 474 };
    const lay = (_size: number, lane: Lane | null): Laid => {
      if (!lane) return { own: box(112, 303, 342, 363 + HINT_SLIDE), lines: 3 };
      const height = lane.left === besideRows.left ? 126 : 170;
      return { own: box(lane.left, 363 - height, lane.right, 363 + HINT_SLIDE), lines: 5 };
    };
    const atRest = (seat: Seat) => box(seat.own.left, seat.own.top - seat.lift, seat.own.right, seat.own.bottom - HINT_SLIDE - seat.lift);
    // Lifted over the Hint button and named row 5 alone, the words lay over the corner of row 4's card. Past the gap
    // they are too tall to rise above row 5 under the top bar (76): no place is clear.
    const found = seatLeast(lay, 16, 16, [hint, row5, named1], pieces, 76, () => [besideRows, pastGap])!;
    expect(found.lane).toEqual(besideRows);
    const at = atRest(found);
    expect(over(at, row4)).toBe(false);
    expect(coverOf(found.own, found, pieces)).toBe(0);
    // Its slide still keeps clear of what it never covers, and it stays under the top bar.
    expect(clearOf(found.own, found, [hint, row5, named1])).toBe(true);
    expect(at.top).toBeGreaterThanOrEqual(76);
    expect(at.bottom).toBeLessThanOrEqual(row4.top - CLEAR_GAP);
    // Where row 5 isn't named, the lane past the gap covers nothing lifted over the Hint button, as before: it stays,
    // though the lane beside the rows, lifted on past row 4's card, would cover nothing too.
    const before = seatLeast(lay, 16, 16, [hint, named1], pieces, 76, () => [besideRows, pastGap])!;
    expect(before.lane).toEqual(pastGap);
    expect(before.lift).toBe(liftClear(lay(16, pastGap).own, [hint], 76));
  });

  it('counts the play screen\'s controls under the toast\'s own place as none of its neighbours (`underFoot`)', () => {
    // On an iPad the controls stand in one row under the toast: its own place ends at 660, the glass panel starts at 666.
    expect(underFoot(box(250, 666, 774, 752), 660)).toBe(true);
    expect(underFoot(box(250, 660, 774, 752), 660)).toBe(true);
    // Sideways on a phone they stand beside it, on its row.
    expect(underFoot(box(12, 215, 72, 367), 363)).toBe(false);
  });

  it('keeps the place round the buttons where the least-covering place covers more of the pieces (`worseThan`)', () => {
    // Level 21 in an iPad's smallest window (486 by 375), as the play screen saw it: the place at the bottom lay over a
    // corner of the front row; the place clear of the named mark, lifted beside the board, over half of three at the back.
    const pieces = [box(149, 102, 210, 162), box(215, 102, 271, 162), box(276, 102, 337, 162), box(137, 144, 206, 212), box(280, 131, 353, 212), box(116, 183, 202, 275), box(206, 183, 280, 275), box(284, 183, 370, 275)];
    const before: Seat = { size: 16, lane: null, own: box(112, 259, 342, 383), lift: 0, shift: 0 };
    const lifted: Seat = { size: 16, lane: { left: 289, right: 474 }, own: box(289, 237, 474, 383), lift: 100, shift: 0 };
    expect(coverOf(before.own, before, pieces)).toBeCloseTo(0.47, 1);
    expect(coverOf(lifted.own, lifted, pieces)).toBeCloseTo(1.96, 1);
    expect(worseThan(lifted, before, pieces)).toBe(true);
    // Beside the board, clear of every piece: taken.
    const beside: Seat = { size: 16, lane: { left: 378, right: 474 }, own: box(378, 137, 474, 383), lift: 100, shift: 0 };
    expect(worseThan(beside, before, pieces)).toBe(false);
    // Of equals, the least-covering place is taken.
    expect(worseThan(before, before, pieces)).toBe(false);
    // What the place round the buttons hides of what the hint names weighs `NAME_WEIGHT` pieces a thing: the edge of
    // the named cricket's mark (2 pixels, 0.05 of it) against more than a piece more, kept...
    expect(worseThan(lifted, before, pieces, [box(200, 220, 260, 261)])).toBe(true);
    // ...two thirds of it, or the whole of it, against that: the place clear of it stands, though it hides more pieces.
    expect(worseThan(lifted, before, pieces, [box(200, 240, 260, 300)])).toBe(false);
    expect(worseThan(lifted, before, pieces, [box(150, 300, 200, 340)])).toBe(false);
    // A place round the buttons wholly over a named ring and over no piece gives way to one that hides fewer than
    // NAME_WEIGHT pieces.
    const overRing: Seat = { ...before, own: box(0, 300, 100, 383) };
    expect(coverOf(overRing.own, overRing, pieces)).toBe(0);
    expect(worseThan(lifted, overRing, pieces, [box(10, 300, 90, 340)])).toBe(false);
  });

  it('keeps the largest words that have a place clear of the pieces, in a taller block beside them', () => {
    // A board that stops just above the toast's own place: one short line of small words fits under it, and a
    // block of words at full size fits beside it.
    const near = box(250, 64, 420, 300);
    const text = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? wide).right - (lane ?? wide).left;
      const long = (800 * size) / 32;
      const lines = Math.ceil(long / (width - 32));
      const wideBy = lines > 1 ? width : long + 32;
      const left = (lane ?? wide).left + (width - wideBy) / 2;
      const height = lines * size * 1.5 + 16;
      return { own: box(left, 363 - height, left + wideBy, 363 + HINT_SLIDE), lines };
    };
    const found = seatSpare(text, 32, 16, [], [near], highest, wide, wide, CLEAR_GAP, 32)!;
    expect(found.clear).toBe(true);
    expect(found.at.size).toBe(32);
    expect(found.at.lane).not.toBeNull();
    expect(text(32, found.at.lane).lines).toBeGreaterThan(LANE_LINES);
    expect(over(placed(found.at), near)).toBe(false);
    // Looked for as for any other level, the words would shrink to fit under the board.
    const smaller = seatClear(text, 32, 16, [near], highest, wide, CLEAR_GAP, 32)!;
    expect(smaller.size).toBeLessThan(32);
    expect(smaller.lane).toBeNull();
  });

  it('keeps the words at the bottom between a corner control and the pieces, or the ring at their foot, the gap from each', () => {
    // Level 22 at 667 by 375, at the standard size: the glass panel round Undo, Redo and Restart at the left, the
    // stack in the middle down to the bottom edge, and a short hint.
    const panel = box(12, 215, 72, 367);
    const stack = box(236, 12, 472, 372);
    const short = (size: number, lane: Lane | null): Laid => {
      const width = (lane ?? room).right - (lane ?? room).left;
      const long = (190 * size) / 16;
      const lines = Math.ceil(long / (width - 32));
      const wideBy = lines > 1 ? width : long + 32;
      const left = (lane ?? room).left + (width - wideBy) / 2;
      const height = lines * size * 1.5 + 16;
      return { own: box(left, 363 - height, left + wideBy, 363 + HINT_SLIDE), lines };
    };
    const found = seatSpare(short, 16, 16, [panel, box(535, 291, 655, 367)], [stack], highest, { left: 73, right: 594 }, wide, CLEAR_GAP, 16)!;
    expect(found.clear).toBe(true);
    expect(found.at.lift).toBe(0);
    expect(found.at.lane).toEqual({ left: panel.right + CLEAR_GAP, right: stack.left - CLEAR_GAP });
    // With Hint's ring round the foot of the stack, wider than it: between the panel and the ring.
    const ring = box(200, 330, 508, 372);
    const ringed = seatSpare(short, 16, 16, [panel, box(535, 291, 655, 367), ring], [stack], highest, { left: 73, right: 594 }, wide, CLEAR_GAP, 16)!;
    expect(ringed.clear).toBe(true);
    expect(ringed.at.lift).toBe(0);
    expect(ringed.at.lane).toEqual({ left: panel.right + CLEAR_GAP, right: ring.left - CLEAR_GAP });
  });

  it('measures each layout once', () => {
    const asked = new Map<string, number>();
    const counted = (size: number, lane: Lane | null) => {
      const key = `${size} ${lane?.left} ${lane?.right}`;
      asked.set(key, (asked.get(key) ?? 0) + 1);
      return lay(size, lane);
    };
    seatSpare(counted, 32, 16, corners, [board], highest, room, wide, CLEAR_GAP, 32);
    expect(asked.size).toBeGreaterThan(0);
    expect(Math.max(...asked.values())).toBe(1);
  });

  it('never covers what it must not, to spare a piece', () => {
    // A named thing right where the only free place beside the board would be: it is never covered.
    const named = box(480, 64, 655, 290);
    const left = box(12, 64, 200, 210);
    const found = seatSpare(lay, 32, 16, [...corners, named, left], [board], highest, room, wide, CLEAR_GAP, 32);
    if (found) {
      const at = placed(found.at);
      expect(over(at, named)).toBe(false);
      expect(over(at, left)).toBe(false);
      for (const c of corners) expect(over(at, c)).toBe(false);
    }
    // Where nothing at all is clear of it, there is no place: the caller keeps the place it had.
    expect(seatSpare(lay, 32, 16, [box(0, 0, 667, 375)], [board], highest, room, wide, CLEAR_GAP, 32)).toBeNull();
  });
});

describe('sparings and firstSeat', () => {
  it('asks for a place clear of everything, and of everything named where a readout is up, as before', () => {
    // Only marks of Hint's own (every level but 8, 10 and 22), with and without a readout.
    expect(sparings(2, 2, 0)).toEqual([{ given: true, readouts: true }]);
    expect(sparings(2, 2, 1)).toEqual([{ given: true, readouts: true }, { given: true, readouts: false }]);
    // Only boxes a level gives, and no mark of Hint's: nothing more to keep off than the buttons.
    expect(sparings(3, 0, 1)).toEqual([{ given: true, readouts: true }, { given: true, readouts: false }]);
    expect(sparings(0, 0, 0)).toEqual([{ given: true, readouts: true }]);
  });

  it("then asks, where a level gives boxes beside Hint's own marks, for a place clear of the marks at least", () => {
    expect(sparings(7, 2, 0)).toEqual([{ given: true, readouts: true }, { given: false, readouts: true }]);
    expect(sparings(7, 2, 1)).toEqual([{ given: true, readouts: true }, { given: true, readouts: false }, { given: false, readouts: true }, { given: false, readouts: false }]);
  });

  it('takes the first that has a place, and says which', () => {
    const order = sparings(7, 2, 1);
    const asked: string[] = [];
    const found = firstSeat(order, (sp) => {
      asked.push(`${sp.given} ${sp.readouts}`);
      return !sp.given ? 'a place' : null;
    });
    expect(found).toEqual({ at: 'a place', sparing: { given: false, readouts: true } });
    expect(asked).toEqual(['true true', 'true false', 'false true']);
    expect(firstSeat(order, () => null)).toBeNull();
    expect(firstSeat(order, () => 'first')).toEqual({ at: 'first', sparing: { given: true, readouts: true } });
  });

  // Level 8 at 667 by 375 at the largest text size, the scene turned to the right: three plates across the
  // screen, the gold band round the plate of the flask Hint points at, and the two flasks the words name over
  // them. The toast is 440 wide at 32 pixels and never under 230 at 16.
  const room = { left: 96, right: 560 };
  const highest = 63;
  const measure = (size: number, lane: Lane | null): Laid => {
    const width = (lane ?? room).right - (lane ?? room).left;
    const long = (408 * size) / 32;
    const lines = Math.ceil(long / (width - 32));
    const wide = lines > 1 ? width : long + 32;
    const left = (lane ?? room).left + (width - wide) / 2;
    const height = lines * size * 1.5 + 16;
    return { own: box(left, 341 - height, left + wide, 341 + HINT_SLIDE), lines };
  };
  const band = box(150, 268, 262, 322);
  const ring = box(140, 300, 290, 350);
  const plates = [box(154, 272, 258, 318), box(292, 272, 396, 318), box(430, 272, 534, 318)];
  const flasks = [box(160, 70, 250, 268), box(420, 110, 540, 268)];
  const named = [band, ring, ...plates, ...flasks];

  it("keeps off Hint's band and ring where the level's boxes leave no place clear of everything", () => {
    // No place clears all seven: as it was, the toast then stood as placed round the buttons, over the band.
    expect(seatClear(measure, 32, 16, named, highest, room)).toBeNull();
    expect(clearOf(measure(32, null).own, { lift: 0, shift: 0 }, [band])).toBe(false);
    const found = firstSeat(sparings(named.length, 2, 0), (sp) => seatClear(measure, 32, 16, sp.given ? named : [band, ring], highest, room));
    expect(found?.sparing).toEqual({ given: false, readouts: true });
    const seat = found!.at;
    expect(clearOf(seat.own, seat, [band, ring])).toBe(true);
    // The plate of the flask Hint points at lies inside the band: it is clear too.
    expect(clearOf(seat.own, seat, [plates[0]])).toBe(true);
    expect(seat.size).toBeGreaterThanOrEqual(16);
    expect(seat.own.top - seat.lift).toBeGreaterThanOrEqual(highest);
  });

  it('changes nothing where a place clears everything', () => {
    const open = [band, ring, plates[0], flasks[0]];
    const strict = seatClear(measure, 32, 16, open, highest, room);
    expect(strict).not.toBeNull();
    expect(firstSeat(sparings(open.length, 2, 0), (sp) => seatClear(measure, 32, 16, sp.given ? open : [band, ring], highest, room))).toEqual({ at: strict, sparing: { given: true, readouts: true } });
  });
});

describe('sameBoxes', () => {
  it('holds while each box is within the slack of its fellow', () => {
    expect(sameBoxes([box(10, 10, 30, 30)], [box(12, 9, 31, 33)], 3)).toBe(true);
    expect(sameBoxes([box(10, 10, 30, 30)], [box(14, 10, 30, 30)], 3)).toBe(false);
    expect(sameBoxes([box(10, 10, 30, 30)], [], 3)).toBe(false);
    expect(sameBoxes([], [], 3)).toBe(true);
  });
});

describe('seatHolds', () => {
  const ring = box(300, 200, 360, 260);
  const never = () => {
    throw new Error('the place was looked at');
  };

  it('does not even look at the place while nothing has moved more than the slack', () => {
    expect(seatHolds([ring], [box(300 + STEADY, 200, 360 + STEADY, 260)], never, 0)).toBe('steady');
  });

  it('looks at the place once something has moved, and keeps it while it still covers nothing', () => {
    expect(seatHolds([ring], [box(310, 200, 370, 260)], () => true, 0)).toBe('clear');
  });

  it('sees a scene dragged slowly under the toast: the slack counts from where the place was last seen clear', () => {
    // The ring slides right by 2 pixels a look, under the slack each time. The caller keeps `kept` on 'steady'.
    let kept = [ring];
    const seen: string[] = [];
    for (let x = 2; x <= 12; x += 2) {
      const now = [box(300 + x, 200, 360 + x, 260)];
      // The toast's place begins 8 pixels right of the ring: covered once the ring has moved more than that, and
      // seen to be within the slack after it.
      const holds = seatHolds(kept, now, () => 360 + x <= 368, 1000);
      seen.push(holds);
      if (holds === 'clear') kept = now;
    }
    expect(seen).toEqual(['steady', 'clear', 'steady', 'clear', 'steady', 'seek']);
  });

  it('waits a little between two searches while things move, and looks again when a mark comes or goes', () => {
    expect(seatHolds([ring], [box(400, 200, 460, 260)], () => false, SEEK_EVERY - 1)).toBe('wait');
    expect(seatHolds([ring], [box(400, 200, 460, 260)], () => false, SEEK_EVERY)).toBe('seek');
    expect(seatHolds([ring], [ring, box(500, 200, 560, 260)], () => false, SEEK_EVERY)).toBe('seek');
  });
});

describe('strayedFrom', () => {
  const ring = box(300, 200, 360, 260);

  it('tells a turn from a bob', () => {
    expect(REGROW_MOVED).toBeGreaterThan(STEADY);
    // A piece that bobs, more than the slack a place is kept by and less than a turn.
    expect(strayedFrom([ring], [box(300, 200 + REGROW_MOVED, 360, 260 + REGROW_MOVED)])).toBe(false);
    expect(strayedFrom([ring], [box(300, 201 + REGROW_MOVED, 360, 261 + REGROW_MOVED)])).toBe(true);
    // A quick turn carried the ring 80 pixels on.
    expect(strayedFrom([ring], [box(380, 200, 440, 260)])).toBe(true);
  });

  it('counts a mark that came or went, and words that never began anywhere', () => {
    expect(strayedFrom([ring], [ring, box(380, 200, 440, 260)])).toBe(true);
    expect(strayedFrom([ring], [])).toBe(true);
    expect(strayedFrom(null, [ring])).toBe(true);
    expect(strayedFrom([], [])).toBe(false);
  });
});

describe('regrowDue', () => {
  it('lets shrunken words begin at full size again once the scene has strayed and come to rest', () => {
    expect(regrowDue(true, SETTLE, true)).toBe(true);
    expect(regrowDue(true, 10 * SETTLE, true)).toBe(true);
  });

  it('waits until everything has stood still for the settling time', () => {
    expect(regrowDue(true, SETTLE - 1, true)).toBe(false);
    expect(regrowDue(true, 0, true)).toBe(false);
  });

  it('leaves words at their full size alone', () => {
    expect(regrowDue(false, 10 * SETTLE, true)).toBe(false);
  });

  it('does not search again where nothing strayed: small from the start in a scene that never moved, or a bob', () => {
    expect(regrowDue(true, 10 * SETTLE, false)).toBe(false);
  });

  it('sees a scene turned away and back: it strayed on the way, though it stands where the words first shrank', () => {
    // As the hook keeps it: `strayed` is set at any look where things stand elsewhere, and stays until the next search from full size.
    const ring = box(300, 200, 360, 260);
    let strayed = false;
    const due: boolean[] = [];
    for (const [x, stillFor] of [[0, 1000], [40, 0], [80, 0], [40, 0], [0, 0], [0, SETTLE]] as const) {
      if (strayedFrom([ring], [box(300 + x, 200, 360 + x, 260)])) strayed = true;
      due.push(regrowDue(true, stillFor, strayed));
    }
    expect(due).toEqual([false, false, false, false, false, true]);
  });
});
