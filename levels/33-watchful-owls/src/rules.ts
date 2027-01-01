import type { RiddleRules } from '@riddle/engine';

/**
 * Five Watchful Owls: the queens puzzle (Max Bezzel, 1848, for eight queens on a chessboard) on a field of
 * five by five tree stumps.
 *
 * An owl watches along its row, its column and both diagonals, as far as the field goes. Five owls must each
 * get a stump where no other owl is watching. Old Grandpa Hoot is asleep on his stump and stays there; seat
 * the other four. An owl you seated can be lifted off again, which costs a move.
 *
 * With Grandpa Hoot where he is, only two seatings work.
 *
 * Stumps are numbered by cell: row * SIZE + column. Row 0 is the row nearest the player ("row 1" in words),
 * column 0 is the left one ("A").
 */
export const SIZE = 5;
export const OWLS = 5;
/** Grandpa Hoot: column B, the back row. */
export const FIXED = 4 * SIZE + 1;

export interface State {
  /** Cells with an owl, sorted, Grandpa Hoot's included. */
  owls: number[];
}

/** Seat an owl on an empty stump, or lift the owl that sits there. */
export interface Move {
  cell: number;
}

export const rowOf = (cell: number) => Math.floor(cell / SIZE);
export const colOf = (cell: number) => cell % SIZE;
/** "B5": the column's letter, then the row counted from the player. */
export const cellName = (cell: number) => `${'ABCDE'[colOf(cell)]}${rowOf(cell) + 1}`;

/** True if an owl on `a` sees a stump `b` (another one). */
export function sees(a: number, b: number): boolean {
  if (a === b) return false;
  const dr = Math.abs(rowOf(a) - rowOf(b));
  const dc = Math.abs(colOf(a) - colOf(b));
  return dr === 0 || dc === 0 || dr === dc;
}

/** The owl that watches this stump, if any: the first one, for a refusal's words. */
export const watcher = (s: State, cell: number) => s.owls.find((o) => sees(o, cell));
export const hasOwl = (s: State, cell: number) => s.owls.includes(cell);

export const rules: RiddleRules<State, Move> = {
  initialState: { owls: [FIXED] },
  legalMoves: (s) => {
    const out: Move[] = [];
    for (let cell = 0; cell < SIZE * SIZE; cell++) {
      if (hasOwl(s, cell) ? cell !== FIXED : watcher(s, cell) === undefined) out.push({ cell });
    }
    return out;
  },
  apply: (s, m) => ({ owls: hasOwl(s, m.cell) ? s.owls.filter((o) => o !== m.cell) : [...s.owls, m.cell].sort((a, b) => a - b) }),
  status: (s) => (s.owls.length === OWLS ? { kind: 'won' } : { kind: 'playing' }),
  key: (s) => s.owls.join(','),
  describeMove: (m, s) => (hasOwl(s, m.cell) ? `Lift the owl off ${cellName(m.cell)}` : `Seat an owl on ${cellName(m.cell)}`),
  moveGroups: [
    { name: 'Lift an owl', has: (m: Move, s: State) => hasOwl(s, m.cell) },
    ...Array.from({ length: SIZE }, (_, row) => ({ name: `Row ${row + 1}`, has: (m: Move) => rowOf(m.cell) === row })),
  ],
  // The moves list's words (apps/web/src/movesList.ts), for VoiceOver. Spoken after every move: where the owls sit,
  // Grandpa Hoot first, and how many stumps are still free of every owl's gaze.
  describeState: (s) => {
    const seated = s.owls.filter((o) => o !== FIXED).map(cellName);
    const free = rules.legalMoves(s).filter((m) => !hasOwl(s, m.cell)).length;
    const where = seated.length ? `Grandpa Hoot on ${cellName(FIXED)}. ${seated.length === 1 ? 'An owl' : 'Owls'} on ${seated.join(', ')}.` : `Grandpa Hoot on ${cellName(FIXED)}. No other owl yet.`;
    return `${where} ${free === 0 ? 'No stump is unwatched' : free === 1 ? '1 stump is unwatched' : `${free} stumps are unwatched`}.`;
  },
  describeMap: () => [
    'Twenty-five stumps: columns A to E from the left, rows 1 to 5 from the front.',
    `Grandpa Hoot sleeps on ${cellName(FIXED)}, in the back row.`,
    'An owl watches its whole row, its whole column and both diagonals.',
  ],
};
