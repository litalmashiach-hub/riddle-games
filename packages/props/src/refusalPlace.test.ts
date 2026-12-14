import { describe, expect, it } from 'vitest';
import { EDGE, noteBox, overlap, pick, room, shapes, spots, type Box } from './refusalPlace';

const covers = (things: Box[], w: number, h: number) => (s: { x: number; y: number }) => things.reduce((sum, t) => sum + overlap(noteBox(s, w, h), t), 0);

describe('where a refusal note goes', () => {
  it('stays above the piece when nothing is there', () => {
    const list = spots({ x: 300, y: 200 }, 260, 120, 24, 667, 375, []);
    const { spot, index } = pick(list, covers([], 120, 24));
    expect(index).toBe(0);
    expect(spot).toEqual({ x: 300, y: 200 });
  });

  it('steps clear of a button it would cover, and stays near its piece', () => {
    // A column of buttons on the right of a small phone held sideways, like level 12's "Clues on".
    const button: Box = { l: 480, t: 150, r: 660, b: 190 };
    const w = 150;
    const h = 24;
    const top = { x: 470, y: 180 };
    const list = spots(top, 230, w, h, 667, 375, [button]);
    const { spot, covered } = pick(list, covers([button], w, h));
    expect(covered).toBe(0);
    expect(overlap(noteBox(spot, w, h), button)).toBe(0);
    // Left of the button, beside its piece: no further down than its own height.
    expect(spot.x + w / 2).toBeLessThanOrEqual(button.l);
    expect(Math.abs(spot.y - top.y)).toBeLessThanOrEqual(h);
  });

  it('keeps every place on the screen, also for a note wider than half of it', () => {
    const w = 400;
    const h = 60;
    const list = spots({ x: 20, y: 30 }, 80, w, h, 667, 375, [{ l: 0, t: 0, r: 300, b: 100 }]);
    for (const s of list) {
      const b = noteBox(s, w, h);
      expect(b.l).toBeGreaterThanOrEqual(EDGE - 1e-9);
      expect(b.t).toBeGreaterThanOrEqual(EDGE - 1e-9);
      expect(b.r).toBeLessThanOrEqual(667 - EDGE + 1e-9);
      expect(b.b).toBeLessThanOrEqual(375 - EDGE + 1e-9);
    }
  });

  it('takes the place that covers least when none is clear', () => {
    const wall: Box = { l: 0, t: 0, r: 667, b: 375 };
    const hole: Box = { l: 0, t: 0, r: 667, b: 100 };
    const w = 100;
    const h = 20;
    const list = spots({ x: 300, y: 200 }, 220, w, h, 667, 375, [wall]);
    const { covered } = pick(list, (s) => covers([wall], w, h)(s) - covers([hole], w, h)(s));
    expect(covered).toBe(0);
  });

  it('looks over the whole screen when nothing near the piece is free, and keeps off the piece', () => {
    // Level 5 on a phone held sideways at the largest text: a note half the screen wide, the explorer on the
    // left, the top bar's buttons along the top and the Cross button low in the middle.
    const W = 852;
    const H = 393;
    const w = 426;
    const h = 96;
    const things: Box[] = [
      { l: 8, t: 8, r: 210, b: 60 }, // home and score
      { l: 672, t: 8, r: 844, b: 70 }, // SD, sound, about
      { l: 340, t: 258, r: 512, b: 312 }, // Cross
      { l: 8, t: 230, r: 76, b: 385 }, // undo column
      { l: 716, t: 305, r: 844, b: 389 }, // Hint
      { l: 100, t: 95, r: 280, b: 180 }, // the explorers' name buttons
      { l: 330, t: 90, r: 520, b: 160 }, // a gold mark on the bridge
    ];
    const top = { x: 170, y: 175 };
    const piece: Box = { l: 154, t: 171, r: 186, b: 225 };
    const near = pick(spots(top, 225, w, h, W, H, things), covers(things, w, h));
    expect(near.covered).toBeGreaterThan(0);
    const free = room(top, piece, w, h, W, H, things);
    expect(free.length).toBeGreaterThan(0);
    const box = noteBox(free[0], w, h);
    for (const t of [...things, piece]) expect(overlap(box, t)).toBe(0);
    expect(box.l).toBeGreaterThanOrEqual(EDGE);
    expect(box.r).toBeLessThanOrEqual(W - EDGE);
    expect(box.t).toBeGreaterThanOrEqual(EDGE);
    expect(box.b).toBeLessThanOrEqual(H - EDGE);
    // The nearest free place comes first.
    const d = (s: { x: number; y: number }) => (s.x - top.x) ** 2 + (s.y - top.y) ** 2;
    for (const s of free.slice(1)) expect(d(s)).toBeGreaterThanOrEqual(d(free[0]));
  });

  it('finds a free band narrower than its grid step (level 9, largest text, standard iPhone)', () => {
    // What the note avoided there, read from the page (each box already grown by the clearance): the time tags
    // lifted over the figures, the top bar's buttons, Undo's column, Cross, Hint and the hint's words.
    const W = 852;
    const H = 393;
    const w = 426;
    const h = 96;
    const things: Box[] = [
      { l: 546, t: 158, r: 626, b: 187 }, // Zip's tag
      { l: 170, t: 125, r: 260, b: 154 }, // Mira's tag
      { l: 145, t: 98, r: 224, b: 127 }, // Bo's tag
      { l: 140, t: 70, r: 273, b: 99 }, // Granny Elm's tag
      { l: 222, t: 98, r: 312, b: 127 }, // Tuk's tag
      { l: 421, t: 256, r: 591, b: 309 }, // Cross
      { l: 8, t: 8, r: 62, b: 58 }, // home
      { l: 650, t: 8, r: 844, b: 58 }, // HD, sound, about
      { l: 62, t: 8, r: 209, b: 60 }, // the score card
      { l: 15, t: 236, r: 69, b: 286 }, // Undo
      { l: 15, t: 284, r: 69, b: 382 }, // Redo, Restart
      { l: 716, t: 305, r: 844, b: 389 }, // Hint
      { l: 110, t: 325, r: 710, b: 385 }, // the hint's words
    ];
    const top = { x: 207, y: 138 };
    const piece: Box = { l: 191, t: 134, r: 223, b: 233 };
    expect(pick(spots(top, 229, w, h, W, H, things), covers(things, w, h)).covered).toBeGreaterThan(0);
    // The only free places have the note's top between 58 and 62: no row of the 8-pixel grid lands there.
    const free = room(top, piece, w, h, W, H, things);
    expect(free.length).toBeGreaterThan(0);
    const box = noteBox(free[0], w, h);
    for (const t of [...things, piece]) expect(overlap(box, t)).toBe(0);
    expect(box.t).toBeGreaterThanOrEqual(58);
    expect(box.b).toBeLessThanOrEqual(158);
    expect(box.l).toBeGreaterThanOrEqual(312);
  });

  it('has a one-line shape that finds room where two lines find none (level 9, largest text, 852 by 393, after its tags spread apart)', () => {
    // Read from the page on the first update (each box already grown by the clearance): the grown time tags,
    // Cross, the top bar, Undo's column, Hint and the hint's words with its close button.
    const W = 852;
    const H = 393;
    const things: Box[] = [
      { l: 532, t: 142, r: 668, b: 184 }, // Zip's tag
      { l: 138, t: 109, r: 295, b: 151 }, // Mira's tag
      { l: 117, t: 67, r: 251, b: 109 }, // Bo's tag
      { l: 207, t: 18, r: 449, b: 60 }, // Granny Elm's tag
      { l: 283, t: 156, r: 439, b: 198 }, // Tuk's tag
      { l: 276, t: 253, r: 576, b: 312 }, // Cross
      { l: 8, t: 7, r: 62, b: 59 }, // home
      { l: 62, t: 8, r: 209, b: 60 }, // the score card
      { l: 650, t: 7, r: 844, b: 59 }, // HD, sound, about
      { l: 15, t: 235, r: 69, b: 383 }, // Undo, Redo, Restart
      { l: 716, t: 305, r: 844, b: 389 }, // Hint
      { l: 110, t: 325, r: 719, b: 385 }, // the hint's words and its close button
    ];
    const top = { x: 208, y: 187 };
    const piece: Box = { l: 192, t: 183, r: 228, b: 235 };
    // Two lines (426 by 96) and three (286 by 140): no free place anywhere.
    for (const [w, h] of [
      [426, 96],
      [286, 140],
    ])
      expect(room(top, piece, w, h, W, H, things)).toEqual([]);
    // One line (571 by 53): the band between the tags and Cross, right of the piece.
    const free = room(top, piece, 571, 53, W, H, things);
    expect(free.length).toBeGreaterThan(0);
    const box = noteBox(free[0], 571, 53);
    for (const t of [...things, piece]) expect(overlap(box, t)).toBe(0);
  });

  it('lists the note\'s own shape first, then one line, then narrower ones', () => {
    expect(shapes(true, 426)).toEqual([
      { wrap: 'normal', max: 426 },
      { wrap: 'nowrap', max: null },
      { wrap: 'normal', max: 341 },
      { wrap: 'normal', max: 277 },
      { wrap: 'normal', max: 213 },
    ]);
    // At the standard size the note is one line: the others wrap it.
    const plain = shapes(false, 426);
    expect(plain[0]).toEqual({ wrap: 'nowrap', max: null });
    expect(plain.slice(1).every((s) => s.wrap === 'normal' && s.max !== null && s.max < 426)).toBe(true);
  });

  it('finds no room when the screen has none', () => {
    expect(room({ x: 100, y: 100 }, { l: 0, t: 0, r: 0, b: 0 }, 300, 100, 320, 200, [{ l: 0, t: 0, r: 320, b: 200 }])).toEqual([]);
  });
});
