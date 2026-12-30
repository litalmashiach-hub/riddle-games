/*
 * Where a refusal note goes (RefusalMark.tsx): the plain sums, kept apart from three.js and the page so they
 * can be tested on their own.
 *
 * The note is first tried above the piece, then beside it and below it. Where each of those covers something
 * the player must still see (a Hint mark, a level's own mark of where a move can go, a button of the scene or
 * the HUD, or a HUD panel), it is also tried pushed just clear of each thing it covers, and a little further off. The first place that covers nothing wins; if every
 * place covers something, the wider search (`room`) looks over the whole screen for the free place nearest the
 * piece. Where the screen has no free place for the note as it is drawn, it is tried in other shapes (`shapes`):
 * on one line, and narrower, on more lines; the first shape that finds a free place, near or anywhere, wins. Only
 * where no shape has one does the near place that covers least stand, in the note's own shape. Every place is kept
 * wholly on the screen.
 */

/** A box on the screen, in pixels: left, top, right, bottom. */
export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** A place for the note: its bottom middle, in pixels. */
export interface Spot {
  x: number;
  y: number;
}

/** The least gap, in pixels, between the note and the screen's edge. */
export const EDGE = 8;
/** The gap, in pixels, kept between the note and a thing it steps aside from. */
export const CLEAR = 4;
/** The gap, in pixels, between the note and its piece when it goes beside or below it. */
const GAP = 10;

export const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

/** The note's box when its bottom middle is at `s`. */
export const noteBox = (s: Spot, w: number, h: number): Box => ({ l: s.x - w / 2, r: s.x + w / 2, t: s.y - h, b: s.y });

/** A box grown by `by` pixels on every side. */
export const grow = (b: Box, by: number): Box => ({ l: b.l - by, t: b.t - by, r: b.r + by, b: b.b + by });

/**
 * Every place to try, best first. `top` is the piece's top middle (where the note's bottom sits by default),
 * `foot` how far down the screen its foot is; `w` and `h` the note's size; `width` and `height` the screen's;
 * `things` what the note must leave in view, each already grown by its clearance.
 */
export function spots(top: Spot, foot: number, w: number, h: number, width: number, height: number, things: Box[]): Spot[] {
  const fit = (x: number, y: number): Spot => ({
    x: Math.min(Math.max(x, EDGE + w / 2), Math.max(EDGE + w / 2, width - EDGE - w / 2)),
    y: Math.min(Math.max(y, EDGE + h), Math.max(EDGE + h, height - EDGE)),
  });
  const first = [
    fit(top.x, top.y),
    fit(top.x + GAP + w / 2, top.y + h / 2),
    fit(top.x - GAP - w / 2, top.y + h / 2),
    fit(top.x, foot + h + GAP),
  ];
  const more: Spot[] = [];
  for (const s of first) {
    const box = noteBox(s, w, h);
    for (const t of things) {
      if (!overlap(box, t)) continue;
      // Just clear of it, to each side, keeping the other axis.
      more.push(fit(t.l - w / 2, s.y), fit(t.r + w / 2, s.y), fit(s.x, t.t), fit(s.x, t.b + h));
    }
  }
  // A little further off: higher, and sideways along the top.
  for (const dx of [-w / 2, w / 2, -w, w]) more.push(fit(top.x + dx, top.y));
  more.push(fit(top.x, top.y - h - GAP), fit(top.x - w / 2, top.y - h - GAP), fit(top.x + w / 2, top.y - h - GAP));
  // Near ones first, so the note stays as close to its piece as it can.
  const d = (s: Spot) => (s.x - first[0].x) ** 2 + (s.y - first[0].y) ** 2;
  more.sort((a, b) => d(a) - d(b));
  const out: Spot[] = [];
  for (const s of [...first, ...more]) if (!out.some((o) => Math.abs(o.x - s.x) < 0.5 && Math.abs(o.y - s.y) < 0.5)) out.push(s);
  return out;
}

/** The first spot that covers nothing; else the one that covers least. `cost` is what a spot covers, in square pixels. */
export function pick(list: Spot[], cost: (s: Spot) => number): { spot: Spot; index: number; covered: number } {
  let best = { spot: list[0], index: 0, covered: Infinity };
  for (const [index, spot] of list.entries()) {
    const covered = cost(spot);
    if (covered < best.covered) best = { spot, index, covered };
    if (covered === 0) break;
  }
  return best;
}

/** How far apart, in pixels, the places of the wider search lie (`room`). */
export const ROOM_STEP = 8;

/**
 * Where no place near the piece is free (a grown note on a small screen can be half its width), the wider
 * search: every place on the screen, `ROOM_STEP` pixels apart, whose note box meets none of `things` (each
 * already grown by its clearance) and leaves the piece itself in view (`piece`, its box from top to foot),
 * nearest the piece's top first. Empty when the screen has no such room; then the near place that covers
 * least still stands.
 *
 * Besides that grid, every place whose note box lies flush against a thing's edge (or the screen's) on both axes
 * is tried, so a gap narrower than the grid's step is still found: if the screen has any free place, one of these
 * is free too (slide a free note left until it meets something, then up). Level 9 at the largest text size on a
 * standard iPhone needs this: its time tags leave a free band only 4 pixels tall for the note's top, which the
 * grid stepped over, and the note fell back on a place over Undo.
 */
export function room(top: Spot, piece: Box, w: number, h: number, width: number, height: number, things: Box[]): Spot[] {
  const out: (Spot & { d: number })[] = [];
  const x0 = EDGE + w / 2;
  const x1 = width - EDGE - w / 2;
  const y0 = EDGE + h;
  const y1 = height - EDGE;
  if (x1 < x0 || y1 < y0) return [];
  const avoid = [piece, ...things];
  const xs: number[] = [];
  for (let x = x0; x < x1; x += ROOM_STEP) xs.push(x);
  xs.push(x1);
  const ys: number[] = [];
  for (let y = y0; y < y1; y += ROOM_STEP) ys.push(y);
  ys.push(y1);
  // Flush against each thing: the note's left side at its right, its right side at its left; its top at its
  // bottom, its bottom at its top (a spot is the note's bottom middle).
  for (const t of avoid) {
    for (const x of [t.r + w / 2, t.l - w / 2]) if (x >= x0 && x <= x1) xs.push(x);
    for (const y of [t.b + h, t.t]) if (y >= y0 && y <= y1) ys.push(y);
  }
  for (const y of ys)
    for (const x of xs) {
      const box = noteBox({ x, y }, w, h);
      if (avoid.some((t) => overlap(box, t) > 0)) continue;
      out.push({ x, y, d: (x - top.x) ** 2 + (y - top.y) ** 2 });
    }
  out.sort((a, b) => a.d - b.d);
  return out.map(({ x, y }) => ({ x, y }));
}

/** A shape for the note's words: on one line (`nowrap`), or wrapped within `max` pixels. */
export interface Shape {
  wrap: 'normal' | 'nowrap';
  /** The note's widest, in pixels; null for no limit (one line). */
  max: number | null;
}

/**
 * The note's shapes, its own first (`grown`: the player's text is larger, so its words wrap within `max` pixels;
 * else one line), then the others to try where the screen has no free place for it: one line, then narrower, on
 * more lines, down to half its width. Level 9 at the largest text on an 852 by 393 iPhone needs one: its grown time
 * tags, the hint's words and the HUD leave no room two lines tall, but a band one line tall between the tags and
 * Cross. A shape too narrow for its longest word is left out where it is measured (RefusalMark.tsx).
 */
export function shapes(grown: boolean, max: number): Shape[] {
  const own: Shape = grown ? { wrap: 'normal', max } : { wrap: 'nowrap', max: null };
  const out: Shape[] = [own];
  if (grown) out.push({ wrap: 'nowrap', max: null });
  for (const f of [0.8, 0.65, 0.5]) out.push({ wrap: 'normal', max: Math.round(max * f) });
  return out;
}
