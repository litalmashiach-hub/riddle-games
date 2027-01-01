import { useLayoutEffect, type RefObject } from 'react';

/**
 * Where the hint toast goes, so that it never lies over a button of the level's scene (docs/larger-text.md).
 *
 * The toast sits just above the bottom bar. Several levels pin their own button ("Row across", "Cross")
 * just above that bar too. At the standard text size the two keep apart, but grown words make the toast
 * taller, and on an iPad its top then reaches the scene's button and hides it while the hint shows.
 *
 * So, while the toast is up, it is lifted just as far as it takes to clear every button it would cover,
 * with a small gap. Nothing moves where nothing is covered, so the standard size is as it was.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /**
   * Room the toast keeps above and below this box, in CSS pixels: nearer than that, it counts as lying over it.
   * Left out, only lying over some of it does (`fitClear` gives the scene's buttons `BUTTON_ROOM` where it can).
   */
  keep?: number;
}

/** The gap kept between the toast and a button it steps over, in CSS pixels. */
export const CLEAR_GAP = 8;

/**
 * The room the toast keeps, where it can, from a scene button above or below it, in CSS pixels (`fitClear`). At the
 * largest text size on a small phone held sideways, level 5's toast after the second crossing took words just small
 * enough to fit under the "Pick" button, and came to rest with its top on the button's bottom edge, 0 pixels apart:
 * clear, but cramped, with nothing to spare. Level 11's under "Cast off" rested 0.13 pixels apart, and level 9's
 * under "Pick" 2.91. Under `CLEAR_GAP`, so a toast lifted or stepped over a button keeps it already.
 */
export const BUTTON_ROOM = 3;

/**
 * How far below its place the toast is drawn as it springs in and as it leaves (PlayScreen's `y`), in CSS pixels.
 * It passes over all of that, so the place it keeps clear reaches that far down: else, lifted to just above a
 * button, it would slide onto it for its first and last moments, and longer on a busy phone (level 5's "Pick"
 * button at the largest text size, on an iPad and on a small phone held sideways). It never goes past either end
 * (`HINT_SPRING`), so that is all the room it moves in.
 */
export const HINT_SLIDE = 20;

/**
 * How the toast springs in and out over `HINT_SLIDE`: damped just enough that it never passes its end, so it stays
 * inside the place kept clear above. The motion library's own spring for a move (stiffness 500, damping 25) went
 * past each end by 2.4 px for a tenth of a second: at the largest text size on a small phone held sideways, level
 * 5's toast, resting flush under the "Pick" button after the second crossing, rode up over its bottom edge. The same
 * stiffness, critically damped, never goes past, and comes to rest in 250 ms (the old one in 295). The turn-your-phone
 * tip slides on it too (PlayScreen's `TIP_MOTION`).
 */
export const HINT_SPRING = { type: 'spring', stiffness: 500, damping: 2 * Math.sqrt(500), restSpeed: 10 } as const;

/** The toast's fade as it springs in and out: the motion library's own for opacity, kept as it was. */
export const HINT_FADE = { duration: 0.3, ease: [0.25, 0.1, 0.35, 1] } as const;

/**
 * True when `a` lies over some of `b`, or comes nearer above or below it than `b` keeps (`Box.keep`). Only touching,
 * or near, is no cover otherwise: then the toast keeps its place.
 */
const overlaps = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > -(b.keep ?? 0);

const covered = (a: Box, buttons: Box[]) =>
  buttons.reduce((sum, b) => sum + Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)), 0);

/**
 * How far to lift the toast (pixels, upwards) from its own place `toast` so that it covers none of `buttons`.
 * It goes up past each button it covers, in turn, to `gap` above it; a toast that only comes near a button stays put. It never goes above `highest` (the top of the room it may
 * use, under the top bar): if clearing every button would take it there, it takes the place it reached on the
 * way, its own place included, that covers the least of them.
 */
export function liftClear(toast: Box, buttons: Box[], highest: number, gap = CLEAR_GAP): number {
  const at = (lift: number) => ({ ...toast, top: toast.top - lift, bottom: toast.bottom - lift });
  const tried = [0];
  let lift = 0;
  // Each pass clears at least one more button, so this ends.
  for (let pass = 0; pass <= buttons.length; pass++) {
    const hit = buttons.filter((b) => overlaps(at(lift), b));
    if (!hit.length) return lift;
    const next = lift + Math.max(...hit.map((b) => at(lift).bottom - b.top + gap));
    if (toast.top - next < highest) break;
    lift = next;
    tried.push(lift);
  }
  // No place clears them all: the least covered, and of equals the lowest.
  return tried.reduce((best, l) => (covered(at(l), buttons) < covered(at(best), buttons) ? l : best), 0);
}

/**
 * Where to put the toast so that it covers none of `buttons`: `lift` pixels up, as `liftClear` gives, and `shift`
 * pixels to the side (right is positive). It moves sideways only when no lift alone clears every button, as on a
 * small phone at the largest text size, where the explorers' labels in level 5 fill the room above its Cross
 * button. Then it tries each place just beside a button, kept inside `room` (the left and right ends it may use),
 * and takes the one that clears them all with the shortest step aside, and of equals the smallest lift. If none
 * does, it stays in the middle, at the lift `liftClear` gives.
 */
export function placeClear(toast: Box, buttons: Box[], highest: number, room: { left: number; right: number }, gap = CLEAR_GAP): { lift: number; shift: number } {
  const at = (shift: number, lift: number) => ({ left: toast.left + shift, right: toast.right + shift, top: toast.top - lift, bottom: toast.bottom - lift });
  const clears = (shift: number, lift: number) => !buttons.some((b) => overlaps(at(shift, lift), b));
  const lift = liftClear(toast, buttons, highest, gap);
  if (clears(0, lift)) return { lift, shift: 0 };
  const shifts = new Set<number>();
  for (const b of buttons) {
    shifts.add(Math.round(b.right + gap - toast.left));
    shifts.add(Math.round(b.left - gap - toast.right));
  }
  let best: { lift: number; shift: number } | null = null;
  for (const shift of shifts) {
    if (shift === 0 || toast.left + shift < room.left || toast.right + shift > room.right) continue;
    const moved = at(shift, 0);
    const l = liftClear(moved, buttons, highest, gap);
    if (!clears(shift, l)) continue;
    if (!best || Math.abs(shift) < Math.abs(best.shift) || (Math.abs(shift) === Math.abs(best.shift) && l < best.lift)) best = { lift: l, shift };
  }
  return best ?? { lift, shift: 0 };
}

/** True when the toast `toast`, placed as `p` says, covers none of `buttons`. */
export const clearOf = (toast: Box, p: { lift: number; shift: number }, buttons: Box[]) =>
  !buttons.some((b) => overlaps({ left: toast.left + p.shift, right: toast.right + p.shift, top: toast.top - p.lift, bottom: toast.bottom - p.lift }, b));

/** How far the toast's words may shrink in one step, in CSS pixels, when it fits nowhere at its size. */
export const FIT_STEP = 2;

/**
 * Where to put the toast, and at what size of words, so that it covers none of `buttons`. Grown words make the
 * toast so big on a small phone held sideways that no place clears every button: in level 5 at 667 by 375, the
 * explorers' name labels above and the "Pick" button below leave no room for it. Then its words shrink, `FIT_STEP`
 * at a time, from `size` down to no less than `floor`, the standard size, until a place clears them all. `measure`
 * lays the toast out at a size and gives its own place there. If none clears them all, it keeps the floor, where it
 * covers least. Nothing changes where the toast fits at its own size.
 *
 * `readouts` are words the level lays over its scene that the player reads but doesn't tap, such as level 5's
 * "Torch time" clock. The toast keeps clear of them too where it can: it first looks for a place, at any size down
 * to the floor, that covers neither a button nor a readout. Only where there is none does it place itself as if
 * they weren't there, so a button is never covered to spare a readout.
 *
 * Last, where the place found lies nearer a button above or below it than `BUTTON_ROOM` (level 5's toast came to
 * rest on the "Pick" button's bottom edge), its words shrink one step where that gives it the room in the
 * same place, clear of all it was clear of. Else it stays where it was found, at the size found.
 */
export function fitClear(
  measure: (size: number) => Box,
  size: number,
  floor: number,
  buttons: Box[],
  highest: number,
  room: { left: number; right: number },
  gap = CLEAR_GAP,
  readouts: Box[] = [],
): { size: number; own: Box; lift: number; shift: number } {
  const fit = (avoid: Box[]) => {
    for (let s = size; ; s = Math.max(floor, s - FIT_STEP)) {
      const own = measure(s);
      const p = placeClear(own, avoid, highest, room, gap);
      if (clearOf(own, p, avoid) || s <= floor) return { size: s, own, ...p };
    }
  };
  // Then `BUTTON_ROOM` from the buttons above and below it, where the words one step smaller give it in the same place
  // (the toast keeps its bottom edge, so smaller words bring its top down): else the place found stays, as it was
  // before the room counted. The room is worth a step of the words the player chose, and never a move: looked for
  // anywhere, it lifted level 11's toast from under "Cast off" to over the scene, onto the people the hint names.
  const roomy = (placed: ReturnType<typeof fit>, avoid: Box[]) => {
    const kept = [...buttons.map((b) => ({ left: b.left, top: b.top, right: b.right, bottom: b.bottom, keep: BUTTON_ROOM })), ...avoid];
    if (clearOf(placed.own, placed, kept) || placed.size <= floor) return placed;
    const size = Math.max(floor, placed.size - FIT_STEP);
    const own = measure(size);
    return clearOf(own, placed, kept) ? { ...placed, size, own } : placed;
  };
  if (readouts.length) {
    const all = [...buttons, ...readouts];
    const placed = fit(all);
    if (clearOf(placed.own, placed, all)) return roomy(placed, readouts);
  }
  return roomy(fit(buttons), []);
}

/** A strip of the screen, from `left` to `right`, that the toast may lay its words out in. */
export interface Lane {
  left: number;
  right: number;
}

/** The most lines the toast may take in a lane beside something: more make a tall, narrow column of words. */
export const LANE_LINES = 3;

/**
 * The most lines in a lane where nothing else is left: on a small phone at the largest text size, two marks of Hint
 * across a board that fills the screen leave a corner only (level 29 at 667 by 375). Twice the usual: a block of
 * small words beside the board, still read at a glance.
 */
export const TALL_LINES = 6;

/** The narrowest lane worth laying the words out in, in widths of the words' own size. */
export const LANE_EMS = 6;

/**
 * How far the words may shrink before the toast leaves the bottom of the screen: to this share of their full size.
 * A hint a little smaller under the board reads better than a full-size one laid over the middle of it.
 */
export const KEEP_LOW = 0.75;

/**
 * The lanes beside each of `boxes`: from the left end of `room` to `gap` before the box, and from `gap` after it to
 * the right end. Widest first; none narrower than `least`, and none that is the whole room.
 */
export function lanesBeside(boxes: Box[], room: Lane, gap = CLEAR_GAP, least = 0): Lane[] {
  const out: Lane[] = [];
  const add = (left: number, right: number) => {
    const lane = { left: Math.max(room.left, Math.ceil(left)), right: Math.min(room.right, Math.floor(right)) };
    if (lane.right - lane.left < least || (lane.left <= room.left && lane.right >= room.right)) return;
    if (!out.some((o) => o.left === lane.left && o.right === lane.right)) out.push(lane);
  };
  for (const b of boxes) {
    add(room.left, b.left - gap);
    add(b.right + gap, room.right);
  }
  return out.sort((a, b) => b.right - b.left - (a.right - a.left) || a.left - b.left);
}

/** The toast as `measure` lays it out: its own place, and how many lines its words take. */
export interface Laid {
  own: Box;
  lines: number;
}

/** A place for the toast: the size of its words, the lane it is laid out in (null: its whole room), and how far it is lifted and stepped aside. */
export interface Seat {
  size: number;
  lane: Lane | null;
  own: Box;
  lift: number;
  shift: number;
}

/**
 * A place for the toast that covers none of `avoid`: the scene's buttons and, with them, what the hint itself
 * names, the gold marks of Hint in the scene and the row and column numbers its words count by (hintNamed.ts).
 * At the largest text sizes the toast is a third of a phone's screen held sideways, and where it stood it hid the
 * very crystal, number or jug it spoke of (level 17 on an iPhone; levels 2 and 3 on a small one).
 *
 * It looks, in this order, and takes the first place that covers nothing:
 *
 * 1. At the bottom, where the toast belongs, with its words at their size: in its whole room, then in a lane
 *    beside one of the things it must keep clear of (`lanesBeside`, widest first), where its words wrap. A lane
 *    counts only if the words take no more than `LANE_LINES` lines there.
 * 2. The same with the words a step smaller, and smaller, down to `KEEP_LOW` of their full size (`full`).
 * 3. Away from the bottom, from the size it began with down to `floor`, the standard size: lifted and stepped
 *    aside as `placeClear` does in its whole room, then lifted in a lane.
 * 4. Where all of that finds nothing: a taller block of words in a lane, up to `TALL_LINES` lines, at the bottom or
 *    lifted, under `highest`, at the largest size that has such a place.
 *
 * `measure` lays the toast out at a size, in a lane or (null) in its whole room, and gives its own place there
 * and its lines. Null when no place clears them all: the caller then keeps the place it had.
 *
 * `ways` is for `seatSpare` alone: the lanes to look in at a size, and the most lines of the taller block in 4.
 * Left out, they are the lanes beside each of `avoid` in `room`, and `TALL_LINES`.
 */
export function seatClear(
  measure: (size: number, lane: Lane | null) => Laid,
  size: number,
  floor: number,
  avoid: Box[],
  highest: number,
  room: Lane,
  gap = CLEAR_GAP,
  full = size,
  ways: { lanes?: (size: number) => Lane[]; tall?: number } = {},
): Seat | null {
  const still = { lift: 0, shift: 0 };
  const sizes: number[] = [];
  for (let s = size; ; s = Math.max(floor, s - FIT_STEP)) {
    sizes.push(s);
    if (s <= floor) break;
  }
  const lanes = ways.lanes ?? ((s: number) => lanesBeside(avoid, room, gap, LANE_EMS * s));
  const tall = ways.tall ?? TALL_LINES;
  // In a lane beside one thing, the toast keeps the gap at its sides from every other one too.
  const apart = avoid.map((b) => ({ left: b.left - gap, top: b.top, right: b.right + gap, bottom: b.bottom }));
  // At the bottom: the whole room, then a lane, down to a little smaller.
  for (const s of sizes) {
    if (s < full * KEEP_LOW && s < size) break;
    const whole = measure(s, null);
    if (clearOf(whole.own, still, avoid)) return { size: s, lane: null, own: whole.own, ...still };
    for (const lane of lanes(s)) {
      const laid = measure(s, lane);
      if (laid.lines <= LANE_LINES && clearOf(laid.own, still, apart)) return { size: s, lane, own: laid.own, ...still };
    }
  }
  // Away from the bottom: lifted, stepped aside, or lifted in a lane, down to the standard size.
  for (const s of sizes) {
    const whole = measure(s, null);
    const p = placeClear(whole.own, avoid, highest, room, gap);
    if (clearOf(whole.own, p, avoid)) return { size: s, lane: null, own: whole.own, ...p };
    for (const lane of lanes(s)) {
      const laid = measure(s, lane);
      if (laid.lines > LANE_LINES) continue;
      const lifted = { lift: liftClear(laid.own, avoid, highest, gap), shift: 0 };
      if (clearOf(laid.own, lifted, apart)) return { size: s, lane, own: laid.own, ...lifted };
    }
  }
  // Nothing yet: a taller block of words in a lane, at the bottom or lifted.
  for (const s of sizes) {
    for (const lane of lanes(s)) {
      const laid = measure(s, lane);
      if (laid.lines <= LANE_LINES || laid.lines > tall) continue;
      for (const p of [still, { lift: liftClear(laid.own, avoid, highest, gap), shift: 0 }]) {
        if (laid.own.top - p.lift >= highest && clearOf(laid.own, p, apart)) return { size: s, lane, own: laid.own, ...p };
      }
    }
  }
  return null;
}

/**
 * A box of something the hint names (hintNamed.ts). `given`: not one of Hint's own marks nor a painted number,
 * but a box a level gives for a thing the words name and Hint draws no mark on (level 8's other flask and its
 * three plates, level 10's pillars, level 22's pancakes). `spare`: nothing the words name, but pieces a level asks
 * them to keep off all the same (`HintSpare`: level 22's stack, each of level 29's toadstools), where a place allows
 * it (`seatSpare`).
 */
export interface NamedBox extends Box {
  given?: boolean;
  spare?: boolean;
  /** A spare box of the board as measured (hintNamed.ts, `boardBoxes`), not one the level gives. */
  measured?: boolean;
}

/**
 * What a place for the toast is asked to keep clear of, besides the scene's buttons and Hint's own marks and
 * numbers, which every place clears: the boxes levels give for other things the words name (`given`), and the
 * readouts (`readouts`).
 */
export interface Sparing {
  given: boolean;
  readouts: boolean;
  /**
   * Only where a level gives a `HintSpare`: 'clear', the place keeps off its pieces too; 'least', no place does,
   * and this one covers the least of them (`seatSpare`).
   */
  spares?: 'clear' | 'least';
}

/**
 * The places to look for, strictest first, where the toast as placed round the buttons covers something the hint
 * names. `named` is how many boxes the hint names in all, `own` how many of them are Hint's own marks and numbers,
 * `readouts` how many readouts are up.
 *
 * 1. Clear of everything.
 * 2. Clear of everything named: a button is never covered to spare a readout, nor is what the hint names.
 * 3. Clear of Hint's own marks and numbers, and of the readouts: where the boxes the levels give leave no place
 *    at all (level 8 with the scene turned, on a small phone at the largest text: seven boxes across the screen),
 *    the toast still keeps off the gold band and the ring. It used to fall back to its place round the buttons
 *    alone there, which lay over all three plates and the band of the very flask Hint pointed at.
 * 4. Clear of Hint's own marks and numbers.
 *
 * 3 and 4 only where some box is a level's own and some is Hint's: else they are 1 and 2 again, or ask nothing.
 */
export function sparings(named: number, own: number, readouts: number): Sparing[] {
  const out: Sparing[] = [{ given: true, readouts: true }];
  if (readouts > 0) out.push({ given: true, readouts: false });
  if (own > 0 && own < named) {
    out.push({ given: false, readouts: true });
    if (readouts > 0) out.push({ given: false, readouts: false });
  }
  return out;
}

/** The first of `order` that `find` has a place for, with that place. Null where it has none for any. */
export function firstSeat<T>(order: Sparing[], find: (sparing: Sparing) => T | null): { at: T; sparing: Sparing } | null {
  for (const sparing of order) {
    const at = find(sparing);
    if (at) return { at, sparing };
  }
  return null;
}

/**
 * The most lines the toast may take in a lane beside a level's pieces (`seatSpare`): a narrow block of words at the
 * side of the board reads better than words laid over its front row (level 29's long hints, on a small phone at the
 * largest text size, beside the board).
 */
export const SPARE_LINES = 8;

/** The lanes of `lists`, each once, widest first. */
const laneSet = (...lists: Lane[][]) => {
  const out: Lane[] = [];
  for (const lane of lists.flat()) if (!out.some((o) => o.left === lane.left && o.right === lane.right)) out.push(lane);
  return out.sort((a, b) => b.right - b.left - (a.right - a.left) || a.left - b.left);
};

/**
 * How much of `spares` the toast `own`, placed as `p`, hides: for each piece, the share of it the toast lies over,
 * added up (a piece hidden whole counts 1). Its slide in and out is left out. Counted by share, not by square pixels:
 * a board that fills an iPad's screen (level 15's ice at 1024 by 768) is one piece, and in square pixels a sliver of
 * its rim weighed more than half of each of the arrows the player taps to slide, so the least-covering place was
 * the smallest words laid over the arrows.
 */
export const coverOf = (own: Box, p: { lift: number; shift: number }, spares: Box[]) => {
  const at = { left: own.left + p.shift, right: own.right + p.shift, top: own.top - p.lift, bottom: own.bottom - HINT_SLIDE - p.lift };
  return spares.reduce((sum, b) => {
    const area = (b.right - b.left) * (b.bottom - b.top);
    return area > 0 ? sum + covered(at, [b]) / area : sum;
  }, 0);
};

/** Two covers closer than this (a thousandth of one piece) are the same: of equals, the place found first is kept. */
const COVER_SAME = 0.001;

/**
 * How much less smaller words must hide, in shares of a piece (`coverOf`), to be taken over larger ones where no place
 * is clear: a tenth of a piece. Else the words keep the larger size the player chose, as where a place is clear.
 * On an iPad the words over the rim of level 15's ice hid 6 % of it at the largest size and 2 % at half that size;
 * the half size read worse and freed nothing the player taps.
 */
export const COVER_WORTH = 0.1;

/**
 * How many pieces one thing the hint names weighs, in `worseThan`: the hint is about it, so the place round the
 * buttons is kept over part of it only where the place clear of it hides several pieces more.
 */
export const NAME_WEIGHT = 4;

/**
 * True when `least`, the place that covers the least of `spares` of those clear of what the toast never covers
 * (`seatLeast`), covers more of them than `before`, the place round the buttons alone, with what `before` hides of
 * `names` (what the hint names) counted `NAME_WEIGHT` times over: there the toast keeps that place, as it did before
 * the pieces counted. In an iPad's smallest window (486 by 375) the place at the bottom lay over the very edge of the
 * gold mark on the cricket the hint names, and the place clear of it was lifted beside the board over its back row:
 * level 21's long hints hid half of three toadstools there, against a corner of the front row at the bottom. In level
 * 29 the place at the bottom hid a third of the named cricket's box and 2.5 pieces; the lifted one, 6.8 pieces. A
 * place round the buttons that lies over a whole named thing is kept only against more than `NAME_WEIGHT` pieces.
 */
export const worseThan = (least: Seat, before: Seat, spares: Box[], names: Box[] = []) =>
  coverOf(least.own, least, spares) > coverOf(before.own, before, spares) + NAME_WEIGHT * coverOf(before.own, before, names) + COVER_SAME;

/**
 * A place for the toast where a level asks it to keep off pieces its words don't name (`HintSpare`: the stack of
 * pancakes in level 22, each toadstool of the board in level 29). Those pieces fill the middle of the screen down to
 * its bottom edge, so the toast's own place lies over the bottom pancake and the front row of crickets. Only such a
 * level comes here: in every other the toast is placed as before.
 *
 * `hard` is what it never covers: the scene's buttons, what the hint names, the readouts, and the play screen's own
 * controls in the corners (`corners` in `useLiftClear`). `spares` are the pieces. `room` is the toast's room between
 * the corner controls, and `wide` the room up to the screen's safe edges: lifted over a corner control, beside the
 * pieces, the toast may use that.
 *
 * 1. The largest words that have a place clear of all of them: at each size, from `size` down to `floor`, the places
 *    `seatClear` looks at (at the bottom, then lifted, then a taller block of up to `SPARE_LINES` lines), in lanes
 *    beside the pieces taken as one block, out to the edge of `room` and of `wide` (over the corner controls, lifted
 *    over them), or between two of those (a corner control and the pieces, at the bottom). Larger words
 *    beside the pieces read better than small ones under them: the player chose that size.
 * 2. Where none is clear of the pieces: the place, clear of all of `hard`, that covers the least of them (`seatLeast`).
 *    `low`, for the board as measured (hintNamed.ts, `boardBoxes`): in its whole room only at the bottom, where the
 *    toast belongs; lifted only in a lane. Lifted in its whole room, the place that covers the least of a board that
 *    fills an iPad's screen lay over its middle (level 15's ice at 1024 by 768), where the play is; at the bottom it
 *    covers the board's near rim at most. Here the lanes
 *    beside each piece count too, not only those beside the pieces as one block, and a cover is the share of each
 *    piece hidden (`coverOf`): on an iPad the toast stands beside the arrows over the ice's rim, its words whole.
 *
 * Each layout is measured once (a measure lays the page out anew): the same size in the same lane is not measured
 * twice. Null where no place is clear even of `hard`: the caller then places the toast as it did before.
 */
export function seatSpare(
  measure: (size: number, lane: Lane | null) => Laid,
  size: number,
  floor: number,
  hard: Box[],
  spares: Box[],
  highest: number,
  room: Lane,
  wide: Lane,
  gap = CLEAR_GAP,
  full = size,
  low = false,
): { at: Seat; clear: boolean } | null {
  const all = [...hard, ...spares];
  // The pieces as one block: a lane that runs over it is clear of them nowhere at the bottom, where they reach.
  const block = spares.length
    ? { left: Math.min(...spares.map((b) => b.left)), top: Math.min(...spares.map((b) => b.top)), right: Math.max(...spares.map((b) => b.right)), bottom: Math.max(...spares.map((b) => b.bottom)) }
    : null;
  const beside = (lane: Lane) => !block || lane.right <= block.left - gap || lane.left >= block.right + gap;
  const edges = block ? [block, ...hard] : hard;
  // And the lanes between two of them, such as a corner control and the pieces, or the ring at their foot: at the
  // bottom, the toast may stand between the two, the gap from each.
  const between = (least: number) => {
    const out: Lane[] = [];
    for (const a of edges)
      for (const b of edges) {
        if (a.right > b.left) continue;
        const lane = { left: Math.ceil(a.right + gap), right: Math.floor(b.left - gap) };
        if (lane.left >= wide.left && lane.right <= wide.right && lane.right - lane.left >= least) out.push(lane);
      }
    return out;
  };
  const lanes = (s: number) => laneSet(lanesBeside(edges, room, gap, LANE_EMS * s), lanesBeside(edges, wide, gap, LANE_EMS * s), between(LANE_EMS * s)).filter(beside);
  const laid = new Map<string, Laid>();
  const lay = (s: number, lane: Lane | null) => {
    const key = lane ? `${s} ${lane.left} ${lane.right}` : `${s}`;
    let at = laid.get(key);
    if (!at) laid.set(key, (at = measure(s, lane)));
    return at;
  };
  for (let s = size; ; s = Math.max(floor, s - FIT_STEP)) {
    const clear = seatClear(lay, s, s, all, highest, wide, gap, full, { lanes, tall: SPARE_LINES });
    if (clear) return { at: clear, clear: true };
    if (s <= floor) break;
  }
  // Where none is clear, the places beside each piece are looked at too, not only beside them all: at the bottom of
  // a board that fills the screen, a lane beside the arrows hides only the board's rim (level 15 on an iPad).
  const least = seatLeast(lay, size, floor, hard, spares, highest, (s) => laneSet(lanes(s), lanesBeside(spares, wide, gap, LANE_EMS * s)), gap, low);
  return least ? { at: least, clear: false } : null;
}

/**
 * Of the places `seatSpare` looks at, clear of all of `hard` and whole under `highest`, the one that covers the least
 * of `spares`: in its whole room or in one of `lanes` (at most `SPARE_LINES` lines there), at the bottom or lifted
 * over `hard` (in a lane, also lifted on past `spares` where that hides less), at any size from `size` down to `floor`. A cover is the share of each piece the toast hides, added up
 * (`coverOf`). Of equals, the one found first: the larger words, then the whole room, then the bottom. `low`: in its
 * whole room at the bottom only, so that it is never lifted across the middle of the board; in a lane it may be
 * lifted (level 29's long hints in an iPad's smallest window, beside the board over the Hint button). Null where none
 * is clear of `hard`.
 */
export function seatLeast(
  measure: (size: number, lane: Lane | null) => Laid,
  size: number,
  floor: number,
  hard: Box[],
  spares: Box[],
  highest: number,
  lanes: (size: number) => Lane[],
  gap = CLEAR_GAP,
  low = false,
): Seat | null {
  const apart = hard.map((b) => ({ left: b.left - gap, top: b.top, right: b.right + gap, bottom: b.bottom }));
  // Each hard box reaching `HINT_SLIDE` higher: against them the toast's box at rest stands for it with its slide.
  const hardUp = hard.map((b) => ({ ...b, top: b.top - HINT_SLIDE }));
  // Set inside `look`: typed by hand, else read as null once it returns.
  let best = null as { seat: Seat; cover: number } | null;
  const look = (lifts: (laid: Laid, lane: Lane | null) => number[]) => {
    for (let s = size; ; s = Math.max(floor, s - FIT_STEP)) {
      for (const lane of [null, ...lanes(s)]) {
        const laid = measure(s, lane);
        if (lane && laid.lines > SPARE_LINES) continue;
        for (const lift of new Set(lifts(laid, lane))) {
          const p = { lift, shift: 0 };
          if (laid.own.top - lift < highest || !clearOf(laid.own, p, lane ? apart : hard)) continue;
          const cover = coverOf(laid.own, p, spares);
          if (!best || cover < best.cover - (s < best.seat.size ? COVER_WORTH : COVER_SAME)) best = { seat: { size: s, lane, own: laid.own, ...p }, cover };
        }
      }
      if (s <= floor) break;
    }
  };
  look((laid, lane) => (low && !lane ? [0] : [0, liftClear(laid.own, hard, highest, gap)]));
  // Then, in a lane, lifted on past the pieces as well as `hard`: the pieces by the toast at rest, `hard` by the toast
  // with its slide. At rest it may hide none of them where its slide in passes over their edge, which `coverOf`
  // leaves out. In an iPad's smallest window (486 by 375), level 17's long hint "Turn the crystal on row 5, column 1
  // to lean left", lifted beside the row numbers just clear of row 5's, which it names, lay over the corner of row
  // 4's card; 8 pixels higher it covers none. Looked at after all the rest, it is taken only where it covers less than
  // every one of those, so a place that already covered nothing stays as it was.
  look((laid, lane) => (lane ? [liftClear({ ...laid.own, bottom: laid.own.bottom - HINT_SLIDE }, [...hardUp, ...spares], highest, gap)] : []));
  return best?.seat ?? null;
}

/** True when the two lists hold as many boxes, each within `slack` pixels of its fellow: nothing has moved. */
export function sameBoxes(a: Box[], b: Box[], slack: number): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => Math.abs(x.left - b[i].left) <= slack && Math.abs(x.right - b[i].right) <= slack && Math.abs(x.top - b[i].top) <= slack && Math.abs(x.bottom - b[i].bottom) <= slack);
}

/**
 * How much room the toast must leave at its left and right, in CSS pixels, so that it keeps `gap` from the play
 * screen's own controls beside it. Held sideways on a phone, those sit in the two bottom corners (Undo, Redo and
 * Restart on the left, Hint on the right), on the toast's own row. How far in they reach depends on the phone:
 * on an iPhone with a notch or a Dynamic Island they stand in from the edge by its safe area (62 points on the
 * largest iPhone), and with Larger Text they are wider. So the room is measured, not set: a long hint that fits on
 * one line would else run up against the Hint button. Only `controls` whose height meets `band` (the toast's own
 * rows as laid out) count; one on the left half of `width` sets the left room, one on the right half the
 * right room. 0 where none does: the page's own padding stands.
 */
export function sideRoom(band: { top: number; bottom: number }, controls: Box[], width: number, gap = CLEAR_GAP): { left: number; right: number } {
  const room = { left: 0, right: 0 };
  for (const c of controls) {
    if (Math.min(band.bottom, c.bottom) - Math.max(band.top, c.top) <= 0) continue;
    // A control across the middle can't be cleared by room at the sides (none sits there on a phone held sideways).
    if (c.left < width / 2 && c.right > width / 2) continue;
    if (c.right <= width / 2) room.left = Math.max(room.left, Math.ceil(c.right + gap));
    else room.right = Math.max(room.right, Math.ceil(width - c.left + gap));
  }
  return room;
}

/**
 * True when `control` stands wholly below `foot`, the bottom of the toast's own place: the toast never goes lower
 * than that, so the place it keeps clear of needn't hold it (the play screen's controls in one row under the toast,
 * on an iPad). Its slide in and out passes over the control's top, as at every size.
 */
export const underFoot = (control: Box, foot: number) => control.top >= foot - 0.5;

export const seen = (e: Element) => {
  const r = e.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  for (let p: Element | null = e; p; p = p.parentElement) {
    const c = getComputedStyle(p);
    if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return false;
  }
  return true;
};

/** The box of `el` as laid out, leaving out every transform: the toast's spring in and out changes nothing here. */
function laidOut(el: HTMLElement): Box {
  let left = 0;
  let top = 0;
  // The play screen fills the window and never scrolls, so the offsets add up to the place in the window.
  for (let at: HTMLElement | null = el; at; at = at.offsetParent as HTMLElement | null) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
}

/**
 * How far a thing the toast keeps clear of may move, in CSS pixels, from where the toast's place was last seen clear
 * of it, before the place is looked at again.
 */
export const STEADY = 3;

/**
 * The least time between two searches for a place, in milliseconds, while what the toast keeps clear of is moving
 * (the player drags the scene round with a hint up): a search lays the words out many times over.
 */
export const SEEK_EVERY = 250;

/**
 * Whether the toast keeps the place it has, found when what it keeps clear of stood at `kept`, now that it stands
 * at `avoid`:
 *
 * - 'steady': nothing has moved more than `STEADY` from `kept`. The place is not even looked at: a mark's pulse or
 *   a piece that bobs moves nothing.
 * - 'clear': things have moved, and the place still covers none of them (`stillClear` says). The caller takes
 *   `avoid` as the new `kept`, and only then: were it taken on every steady look, a scene dragged slowly under the
 *   toast, under `STEADY` a frame, would never be seen to move.
 * - 'wait': it covers something now, but the last search was under `SEEK_EVERY` ago (`sinceSought`, milliseconds).
 * - 'seek': time to look for a new place.
 */
export function seatHolds(kept: Box[], avoid: Box[], stillClear: () => boolean, sinceSought: number): 'steady' | 'clear' | 'wait' | 'seek' {
  if (sameBoxes(kept, avoid, STEADY)) return 'steady';
  if (stillClear()) return 'clear';
  return sinceSought < SEEK_EVERY ? 'wait' : 'seek';
}

/**
 * How long what the toast keeps clear of must have stood still, in milliseconds, before words that shrank during
 * this hint try their full size again.
 */
export const SETTLE = 400;

/**
 * How far something the toast keeps clear of must have moved, in CSS pixels, from where the words last began at
 * their full size, for them to try it again: the scene was turned, the ring went on to another piece. Well over
 * what a piece bobs by, so a bob can't make the words grow and shrink in turn.
 */
export const REGROW_MOVED = 4 * STEADY;

/**
 * True when what the toast keeps clear of stands otherwise now (`avoid`) than where its words last began at their
 * full size (`begun`): one of them more than `REGROW_MOVED` away, or more or fewer of them. `begun` null: they
 * never began anywhere.
 */
export function strayedFrom(begun: Box[] | null, avoid: Box[]): boolean {
  return !begun || !sameBoxes(begun, avoid, REGROW_MOVED);
}

/**
 * Whether the toast's words, smaller now than their full size, look for a place afresh from the full size.
 *
 * During one hint a search for a place begins at the size the words have, so a scene turned quickly under the
 * toast shrinks them a step at a time as it runs after the ring, and they stayed small until the hint went, though
 * the scene had long come to rest with room for them. So, once everything the toast keeps clear of has stood still
 * for `SETTLE` (`stillFor`, milliseconds), the words begin once more at full size: but only if things have
 * `strayed` since they last did (`strayedFrom`, at any moment since, so a scene turned away and back counts).
 * Where nothing ever strayed, the same search would only find the same place again.
 */
export function regrowDue(shrunk: boolean, stillFor: number, strayed: boolean): boolean {
  return shrunk && stillFor >= SETTLE && strayed;
}

/**
 * Keeps the toast `pill` clear of the scene's own buttons: the page elements that a level lays over its canvas,
 * inside `root`'s canvas holder. It keeps clear, too, where it can, of the readouts there that carry
 * `data-hint-avoid` (`fitClear`). It lifts the pill's holder by its bottom margin, and writes the lift in pixels to
 * the holder's `data-hint-lift` for the tests. Checked when the toast comes up, before it is first drawn, and then
 * once a frame while it is up, since a scene button can follow the camera and the window. Where no lift clears
 * them all, it steps the holder aside (its left and right), and writes that to `data-hint-shift`. Where no place
 * clears them all at the toast's size of words, the words shrink until one does, never below the standard size
 * (`fitClear`): the pill's font size is set, and `data-hint-fit` on the holder holds it in pixels. While things move
 * under one hint the words only ever shrink, so it does not flicker between two sizes as the camera moves; once they
 * have strayed and come to rest, the words begin at full size again and take the largest size that fits there
 * (`regrowDue`), keeping the place they have where that is no larger. Each new hint starts
 * at full size (`asks` counts them: a second ask brings a new hint while the toast is still up), and so does a
 * change of the text size setting while it is up. The margin is set here, not through React, so each check sees
 * the place the last one gave. The toast rises no higher than just under `topBar`. First, each check gives the
 * holder room at its sides to clear the play screen's own `controls` beside the toast (`sideRoom`): its padding
 * there, never less than the page's own, is written to `data-hint-sides`.
 *
 * Last, what the hint itself names (`named` gives the boxes, hintNamed.ts): where the place found so far covers
 * none of it, nothing changes. Where it does, the toast takes the place `seatClear` finds, clear of the buttons and
 * of what it names: at the bottom in a lane beside it, its words a little smaller, or lifted. The lane is the
 * holder's padding, written to `data-hint-lane` (its left and right ends on the page). It keeps that place while
 * nothing it keeps clear of has moved more than `STEADY` from where the place was last seen clear, and then for as
 * long as it still covers nothing, so a mark's pulse or a piece that bobs can't make it hop. Covered (the player
 * drags the scene under it), it looks for a new place, at most every `SEEK_EVERY`; on a screen turned or resized
 * it begins afresh, at full size. Once everything has stood still for `SETTLE`, the place is looked at once more:
 * within `STEADY` a mark can slide a little way under the toast and stop there. If so, it takes a new place where
 * one clears everything, and else stays. Where no place clears them all, it takes one that at least keeps clear of
 * Hint's own marks and numbers (`sparings`), and looks again whenever things move; where there is none of those
 * either, it stays as placed round the buttons.
 */
export function useLiftClear(
  shown: boolean,
  asks: number,
  pill: RefObject<HTMLElement | null>,
  root: RefObject<HTMLElement | null>,
  topBar: RefObject<HTMLElement | null>,
  controls?: RefObject<HTMLElement | null>,
  named?: RefObject<(() => NamedBox[]) | null>,
) {
  useLayoutEffect(() => {
    if (!shown) return;
    let frame = 0;
    // The place found clear of what the hint names, and what it kept clear of then.
    // `view` is the screen it was found on, `sought` when, `sparing` what it keeps clear of besides the buttons and
    // Hint's own marks (`sparings`: no readout where none could be spared, no box of a level's where none could).
    let seat: { avoid: Box[]; at: Seat | null; view: string; sought: number; sparing: Sparing } | null = null;
    // Where what the toast keeps clear of last moved to, and when (`looked`: the place was looked at once more since
    // it came to rest there); where it stood when the words last began at their full size, and whether it has
    // strayed from there at any moment since (`regrowDue`); and the screen the hint was last placed on.
    let rest: { at: Box[]; since: number; looked: boolean } | null = null;
    let begun: Box[] | null = null;
    let strayed = false;
    let screen: string | null = null;
    // Back to full size: the words as the page lays them out, and their full size measured afresh.
    const fresh = (el: HTMLElement, holder: HTMLElement) => {
      el.style.fontSize = '';
      delete holder.dataset.hintFull;
      delete holder.dataset.hintFit;
      seat = null;
      rest = null;
      begun = null;
      strayed = false;
    };
    if (pill.current?.parentElement) fresh(pill.current, pill.current.parentElement);
    const check = () => {
      const el = pill.current;
      const holder = el?.parentElement;
      const scene = root.current?.querySelector('canvas')?.parentElement?.parentElement;
      if (el && holder) {
        // The text size setting changed while the hint is up: its full size is not the one remembered.
        const growNow = document.documentElement.dataset.textGrow ?? '1';
        if (holder.dataset.hintGrow !== undefined && holder.dataset.hintGrow !== growNow) fresh(el, holder);
        holder.dataset.hintGrow = growNow;
        // The screen was turned or resized: the words' own size and all the places are another screen's.
        const screenNow = `${window.innerWidth} ${window.innerHeight}`;
        if (screen !== null && screen !== screenNow) fresh(el, holder);
        screen = screenNow;
      }
      if (el && holder && scene) {
        const now = Number(holder.dataset.hintLift) || 0;
        const nowShift = Number(holder.dataset.hintShift) || 0;
        // Its own place: where it would be with no lift and no step aside. The holder's margin and its left and
        // right are all that move it here. It reaches down by the slide it springs in and out with.
        const ownAt = () => {
          const box = laidOut(el);
          return { left: box.left - nowShift, right: box.right - nowShift, top: box.top + now, bottom: box.bottom + now + HINT_SLIDE };
        };
        // Room at the sides first, clear of the play screen's own corner controls on the toast's row (`sideRoom`):
        // the holder's padding, never less than the page gives it. The words wrap inside it.
        holder.style.paddingLeft = '';
        holder.style.paddingRight = '';
        const corner = controls?.current ? [...controls.current.querySelectorAll('button')].filter(seen).map((b) => b.getBoundingClientRect()) : [];
        const pad = getComputedStyle(holder);
        // Its own rows as laid out, without the slide: below the toast, in the bar under it on a tall screen, the
        // controls are no neighbours at its sides.
        const rows = ownAt();
        const side = sideRoom({ top: rows.top, bottom: rows.bottom - HINT_SLIDE }, corner, window.innerWidth);
        // The page's own padding, read once: the style object goes on reading the holder as it is changed below.
        const pageLeft = parseFloat(pad.paddingLeft) || 0;
        const pageRight = parseFloat(pad.paddingRight) || 0;
        const padLeft = Math.max(side.left, pageLeft);
        const padRight = Math.max(side.right, pageRight);
        // The holder's padding: a lane's two ends, or (null) the whole room between the corner controls.
        const within = (lane: Lane | null) => {
          holder.style.paddingLeft = lane ? `${lane.left}px` : side.left > pageLeft ? `${padLeft}px` : '';
          holder.style.paddingRight = lane ? `${window.innerWidth - lane.right}px` : side.right > pageRight ? `${padRight}px` : '';
        };
        within(null);
        // Not the toast's own close button: the toast doesn't step aside from itself.
        const buttons = [...scene.querySelectorAll('button')].filter((b) => seen(b) && !el.contains(b)).map((b) => b.getBoundingClientRect());
        // Words the level marks as read, not tapped (`data-hint-avoid`): kept clear of where a place allows it.
        const readouts = [...scene.querySelectorAll('[data-hint-avoid]')].filter(seen).map((b) => b.getBoundingClientRect());
        const highest = (topBar.current?.getBoundingClientRect().bottom ?? 0) + CLEAR_GAP;
        const room = { left: Math.max(CLEAR_GAP, side.left), right: window.innerWidth - Math.max(CLEAR_GAP, side.right) };
        // The size of its words now, their full size, and the standard size they never shrink below.
        const now0 = parseFloat(getComputedStyle(el).fontSize);
        const grow = Number(document.documentElement.dataset.textGrow) || 1;
        holder.dataset.hintFull ??= String(now0);
        const full = parseFloat(holder.dataset.hintFull);
        const least = Math.round(full / grow);
        const sized = (s: number) => void (el.style.fontSize = s === full ? '' : `${s}px`);
        // The place round the buttons alone, as before the hint's own names counted, with words of `size` at most.
        const legacy = (size: number): Seat => ({
          lane: null,
          ...fitClear(
            (s) => {
              sized(s);
              // In its whole room: a lane it has just left is not its width.
              within(null);
              return ownAt();
            },
            size,
            Math.min(size, least),
            buttons,
            highest,
            room,
            CLEAR_GAP,
            readouts,
          ),
        });
        // What the hint itself names: where the place round the buttons covers some of it, a place clear of that
        // too (`seatClear`). Once found, that place is kept while nothing it keeps clear of has moved more than
        // `STEADY` from where it was last seen clear, and after that for as long as it still covers nothing: a
        // mark that bobs with its piece can't make the toast hop from place to place. While things move (the
        // player turns the scene under the toast), it looks for a new place at most every `SEEK_EVERY`.
        const boxes = named?.current?.() ?? [];
        // The pieces a level asks the words to keep off, though they don't name them (`HintSpare`: levels 22 and 29),
        // or, grown, the board as measured (hintNamed.ts, `boardBoxes`). Where there are none (every level at the
        // standard size but those), everything below is as it was before they counted.
        const spares = boxes.filter((n) => n.spare);
        const names = spares.length ? boxes.filter((n) => !n.spare) : boxes;
        // Hint's own marks and the numbers its words name, without the boxes levels give for other named things.
        const own = names.filter((n) => !n.given);
        const minded = [...buttons, ...names, ...readouts];
        const avoid = spares.length ? [...minded, ...spares] : minded;
        // Beside the pieces, the toast may rise over the play screen's own controls in the bottom corners, out to the
        // screen's safe edges, where those controls end (the bottom bar's padding): they are things it never covers,
        // kept apart from by the gap its room keeps from them at its sides. Each as the player sees it: the glass
        // panel round Undo, Redo and Restart, not the buttons in it, so a lane beside it keeps the gap from the panel.
        // Only those beside the toast's own row or above its foot: on an iPad the controls stand in one row across the
        // middle, under the toast, and the toast is laid out just above them. It never sits lower than its own place, so
        // it can't cover them; only its slide in passes over their top, as it always has. Counted, they barred every
        // place at the bottom (`seatLeast`'s `low`), and the toast fell back to its place round the buttons alone,
        // over level 15's ice at 1024 by 768 (`underFoot`).
        const bar = spares.length ? controls?.current : null;
        const corners = bar ? [...bar.children].filter(seen).map((c) => c.getBoundingClientRect()).filter((c) => !underFoot(c, rows.bottom - HINT_SLIDE)) : [];
        const wide = (() => {
          if (!bar) return room;
          const r = bar.getBoundingClientRect();
          const c = getComputedStyle(bar);
          return { left: Math.min(room.left, Math.ceil(r.left + (parseFloat(c.paddingLeft) || 0))), right: Math.max(room.right, Math.floor(r.right - (parseFloat(c.paddingRight) || 0))) };
        })();
        // What a place keeps clear of, by its sparing, and the part of that it is never moved onto (no readout).
        const hardBy = (sp: Sparing) => [...buttons, ...(sp.given ? names : own)];
        const sparedBy = (sp: Sparing) => [
          ...(sp.given && sp.readouts ? minded : [...hardBy(sp), ...(sp.readouts ? readouts : [])]),
          ...(sp.spares === 'clear' ? [...spares, ...corners] : []),
        ];
        const lines = () => {
          const c = getComputedStyle(el);
          const line = parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.5;
          return Math.max(1, Math.round((el.offsetHeight - (parseFloat(c.paddingTop) || 0) - (parseFloat(c.paddingBottom) || 0)) / line));
        };
        const lay = (s: number, lane: Lane | null) => {
          sized(s);
          within(lane);
          return { own: ownAt(), lines: lines() };
        };
        // A lane is in the screen's own pixels: turned or resized, the place is looked for afresh.
        const view = `${window.innerWidth} ${window.innerHeight}`;
        if (seat && seat.view !== view) seat = null;
        // The place for words of `size` at most: the one it has, while that holds, or a new one.
        const seek = (size: number): Seat => {
          const floor = Math.min(size, least);
          let keep = false;
          if (seat && (names.length || spares.length)) {
            const at = seat.at;
            // A place that spares only Hint's own marks covers something named: it holds while nothing moves, and
            // once things move a better place is looked for, as where no place was found at all.
            // So does one that covers the least of a level's pieces: once they move, a place clear of them may be free.
            const spared = seat.sparing.spares === 'least' ? [...sparedBy(seat.sparing), ...spares] : seat.sparing.given ? sparedBy(seat.sparing) : [...buttons, ...names];
            const holds = seatHolds(seat.avoid, avoid, () => !!at && clearOf(lay(at.size, at.lane).own, at, spared), performance.now() - seat.sought);
            keep = holds !== 'seek';
            // Seen clear where things are now: from here they may move by `STEADY` again.
            if (holds === 'clear') seat.avoid = avoid;
          }
          if (keep && seat?.at) return { ...seat.at, own: lay(seat.at.size, seat.at.lane).own };
          let placed = legacy(size);
          const heeded = spares.length ? [...names, ...spares] : names;
          if (keep || (heeded.length && !clearOf(placed.own, placed, heeded))) {
            if (!keep) {
              // A level's pieces first, where it gives them: a place clear of everything and of them too, else the one
              // that covers the least of them (`seatSpare`).
              const spared = spares.length ? seatSpare(lay, size, floor, [...minded, ...corners], spares, highest, room, wide, CLEAR_GAP, full, spares.some((b) => b.measured)) : null;
              // Where none is clear of them, the place that covers the least of them is taken only where it covers less
              // of them than the place round the buttons, what that place hides of what the hint names weighed in: else
              // that place stays, as before they counted (`worseThan`).
              const worse = !!spared && !spared.clear && worseThan(spared.at, placed, spares, names);
              // Clear of everything; else of everything named (a button is never covered to spare a readout, nor is
              // what the hint names); else, at the least, of Hint's own marks and numbers (`sparings`).
              const found = worse
                ? null
                : spared
                ? { at: spared.at, sparing: { given: true, readouts: true, spares: spared.clear ? ('clear' as const) : ('least' as const) } }
                : firstSeat(sparings(names.length, own.length, readouts.length), (sp) => seatClear(lay, size, floor, sparedBy(sp), highest, room, CLEAR_GAP, full));
              seat = { avoid, at: found?.at ?? null, view, sought: performance.now(), sparing: found?.sparing ?? { given: true, readouts: true } };
            }
            if (seat?.at) placed = { ...seat.at, own: lay(seat.at.size, seat.at.lane).own };
            else {
              // No place clears them all: as it was placed round the buttons.
              sized(placed.size);
              within(null);
            }
          } else {
            seat = null;
            sized(placed.size);
            within(null);
          }
          return placed;
        };
        // A new search for words of `size` at most, taken only where `good` says so: else the place it had stays.
        const retry = (size: number, good: (p: Seat) => boolean): Seat | null => {
          const had = seat;
          seat = null;
          const p = seek(size);
          if (good(p)) return p;
          seat = had;
          return null;
        };
        const at = performance.now();
        if (!rest || !sameBoxes(rest.at, avoid, STEADY)) rest = { at: avoid, since: at, looked: false };
        const stillFor = at - rest.since;
        const hard = [...buttons, ...names];
        let placed: Seat | null = null;
        // Shrunk, and everything has strayed and come to rest: the words begin at full size again (`regrowDue`).
        // The new place is taken only where the words are larger there and it covers no button and nothing the hint
        // names, nor a readout that the place before spared: else the toast keeps the place it has and does not hop.
        if (now0 >= full) {
          begun = avoid;
          strayed = false;
        } else if (strayedFrom(begun, avoid)) strayed = true;
        if (regrowDue(now0 < full, stillFor, strayed)) {
          begun = avoid;
          strayed = false;
          const keeps = seat?.at ? sparedBy(seat.sparing) : hard;
          placed = retry(full, (p) => p.size > now0 + 0.01 && clearOf(p.own, p, keeps));
        }
        // Come to rest: the place it keeps is looked at once more. The slack it is kept by lets a mark slide a
        // little way under the toast unseen, and stop there (the scene held still in the middle of a turn). It
        // leaves that place only for one that covers no button and nothing the hint names.
        if (!placed && seat?.at && !rest.looked && stillFor >= SETTLE) {
          rest.looked = true;
          const never = hardBy(seat.sparing);
          if (!clearOf(lay(seat.at.size, seat.at.lane).own, seat.at, sparedBy(seat.sparing))) placed = retry(now0, (p) => clearOf(p.own, p, never));
        }
        placed ??= seek(now0);
        if (placed.lane) holder.dataset.hintLane = `${placed.lane.left} ${placed.lane.right}`;
        else delete holder.dataset.hintLane;
        holder.dataset.hintSides = placed.lane ? `${placed.lane.left} ${window.innerWidth - placed.lane.right}` : `${padLeft} ${padRight}`;
        if (placed.size !== full) holder.dataset.hintFit = String(placed.size);
        else delete holder.dataset.hintFit;
        const want = Math.round(placed.lift);
        const shift = Math.round(placed.shift);
        if (want !== now) {
          holder.style.marginBottom = want ? `${want}px` : '';
          holder.dataset.hintLift = String(want);
        }
        if (shift !== nowShift) {
          holder.style.left = shift ? `${shift}px` : '';
          holder.style.right = shift ? `${-shift}px` : '';
          holder.dataset.hintShift = String(shift);
        }
      }
      frame = requestAnimationFrame(check);
    };
    check();
    return () => cancelAnimationFrame(frame);
  }, [shown, asks, pill, root, topBar, controls, named]);
}
