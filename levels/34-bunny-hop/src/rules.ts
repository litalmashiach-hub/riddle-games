import type { RiddleRules } from '@riddle/engine';

/**
 * Bunny Hop: peg solitaire (played since the 1600s) on the triangle of fifteen holes.
 *
 * Fourteen bunnies sit in a triangle of fifteen burrows; the top burrow is empty. A bunny leaps over a
 * neighbour into the empty burrow straight behind it, along any of the triangle's lines, and the bunny that
 * was leapt over hops off home to bed. Go on until a single bunny is left. If two or more are left and none
 * can leap, the level is lost.
 *
 * Burrows are numbered 1 to 15, row by row from the top, left to right:
 *
 *         1
 *        2 3
 *       4 5 6
 *      7 8 9 10
 *    11 12 13 14 15
 *
 * In the code they are 0 to 14, and a position is a bit mask: bit i set = a bunny sits in burrow i.
 */
export const ROWS = 5;
export const BURROWS = (ROWS * (ROWS + 1)) / 2;
export const index = (row: number, col: number) => (row * (row + 1)) / 2 + col;
export const rowOf = (i: number) => Math.floor((Math.sqrt(8 * i + 1) - 1) / 2);
export const colOf = (i: number) => i - index(rowOf(i), 0);

export interface Move {
  from: number;
  over: number;
  to: number;
}

export interface State {
  /** Bit i set = a bunny sits in burrow i. */
  bunnies: number;
  /** Which bunny sits in each burrow (bunnies are numbered by the burrow they start in), or -1. The scene follows each one by it. */
  who: number[];
}

const inside = (row: number, col: number) => row >= 0 && row < ROWS && col >= 0 && col <= row;
/** The six ways across the triangle: along a row, and along the two slanted lines. */
const WAYS: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1]];

/** Every leap the board allows, whoever sits where. */
export const LEAPS: Move[] = [];
for (let from = 0; from < BURROWS; from++) {
  for (const [dr, dc] of WAYS) {
    const r = rowOf(from);
    const c = colOf(from);
    if (inside(r + 2 * dr, c + 2 * dc)) LEAPS.push({ from, over: index(r + dr, c + dc), to: index(r + 2 * dr, c + 2 * dc) });
  }
}

export const START = ((1 << BURROWS) - 1) & ~1;
export const has = (bunnies: number, i: number) => ((bunnies >> i) & 1) === 1;
export const count = (bunnies: number) => Array.from({ length: BURROWS }, (_, i) => i).filter((i) => has(bunnies, i)).length;
export const leapsFrom = (bunnies: number) => LEAPS.filter((m) => has(bunnies, m.from) && has(bunnies, m.over) && !has(bunnies, m.to));
const list = (xs: number[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export const rules: RiddleRules<State, Move> = {
  initialState: { bunnies: START, who: Array.from({ length: BURROWS }, (_, i) => (has(START, i) ? i : -1)) },
  legalMoves: (s) => leapsFrom(s.bunnies),
  apply: (s, m) => ({
    bunnies: (s.bunnies & ~(1 << m.from) & ~(1 << m.over)) | (1 << m.to),
    who: s.who.map((b, i) => (i === m.to ? s.who[m.from] : i === m.from || i === m.over ? -1 : b)),
  }),
  status: (s) => {
    const n = count(s.bunnies);
    if (n === 1) return { kind: 'won' };
    if (leapsFrom(s.bunnies).length === 0) return { kind: 'lost', reason: `No bunny can leap, and ${n} are still up. They are too far apart!` };
    return { kind: 'playing' };
  },
  key: (s) => String(s.bunnies),
  describeMove: (m) => `Leap from burrow ${m.from + 1} over ${m.over + 1} into ${m.to + 1}`,
  // The moves list's words (apps/web/src/movesList.ts), for VoiceOver. Spoken after every leap: how many bunnies are
  // up, and the shorter of the two lists, the empty burrows or the ones with a bunny.
  describeState: (s) => {
    const all = Array.from({ length: BURROWS }, (_, i) => i);
    const full = all.filter((i) => has(s.bunnies, i)).map((i) => i + 1);
    const empty = all.filter((i) => !has(s.bunnies, i)).map((i) => i + 1);
    const n = `${full.length} ${full.length === 1 ? 'bunny' : 'bunnies'}`;
    return empty.length < full.length ? `${n} up. Empty ${empty.length === 1 ? 'burrow' : 'burrows'}: ${list(empty)}.` : `${n} up, in ${full.length === 1 ? 'burrow' : 'burrows'} ${list(full)}.`;
  },
  describeMap: () => [
    'Fifteen burrows in a triangle, numbered row by row from the top, left to right.',
    'The top row: burrow 1.',
    'The second row: burrows 2 and 3.',
    'The third row: burrows 4, 5 and 6.',
    'The fourth row: burrows 7, 8, 9 and 10.',
    'The bottom row: burrows 11, 12, 13, 14 and 15.',
    'A leap goes along a row, or along a slanted line: 1, 2, 4, 7, 11 is one, and 1, 3, 6, 10, 15 another.',
  ],
};
