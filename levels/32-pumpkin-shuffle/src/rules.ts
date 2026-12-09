import type { RiddleRules } from '@riddle/engine';

/**
 * Pumpkin Shuffle: Tait's counter puzzle (Peter Guthrie Tait, 1884).
 *
 * Four pumpkins and four pears stand in a row, turn and turn about, with two empty places at the right end.
 * The only move: pick two neighbours and carry them, side by side and without swapping them, into the two
 * empty places. Sort the row: the four of one kind together, the four of the other together, and no gap
 * between them. It can be done in four moves.
 *
 * Nutkin nibbles one of his ten snacks at every move. After MAX_MOVES moves they are gone, he nods off,
 * and the level is lost.
 */
export type Thing = 'pumpkin' | 'pear';
/** A place holds one of the eight things, by its number (0 to 7), or nothing. */
export type Slot = number | null;
export const SLOTS = 10;
export const THINGS = 8;
export const MAX_MOVES = 10;
/** Even numbers are pumpkins, odd ones pears: the row starts turn and turn about. */
export const kindOf = (id: number): Thing => (id % 2 === 0 ? 'pumpkin' : 'pear');
export const START: Slot[] = [0, 1, 2, 3, 4, 5, 6, 7, null, null];

export interface State {
  /** Which thing stands in each place, from the left. The scene follows each one by its number. */
  row: Slot[];
  moves: number;
}

/** Carry the two neighbours in places `at` and `at + 1` (counted from 0, from the left) into the gap. */
export interface Move {
  at: number;
}

/** The left place of the two empty neighbours. There is always exactly one such pair. */
export const gapAt = (row: Slot[]) => row.findIndex((s, i) => s === null && row[i + 1] === null);

export function carry(row: Slot[], at: number): Slot[] {
  const gap = gapAt(row);
  const next = [...row];
  next[gap] = row[at];
  next[gap + 1] = row[at + 1];
  next[at] = null;
  next[at + 1] = null;
  return next;
}

/** Sorted: the eight stand shoulder to shoulder, four of a kind and then four of the other. */
export function isSorted(row: Slot[]): boolean {
  const first = row.findIndex((s) => s !== null);
  const eight = row.slice(first, first + THINGS);
  if (eight.length < THINGS || eight.includes(null)) return false;
  const kinds = eight.map((id) => kindOf(id!));
  return kinds.slice(0, 4).every((k) => k === kinds[0]) && kinds.slice(4).every((k) => k === kinds[4]) && kinds[0] !== kinds[4];
}

/** The two things of a move, in words: "the pumpkin and the pear", "the two pears". */
export const pairWords = (a: Thing, b: Thing) => (a === b ? `the two ${a}s` : `the ${a} and the ${b}`);
/** The row as a test or a key writes it: O for a pumpkin (round), I for a pear (tall), _ for an empty place. */
export const rowText = (row: Slot[]) => row.map((id) => (id === null ? '_' : kindOf(id) === 'pumpkin' ? 'O' : 'I')).join('');

export const rules: RiddleRules<State, Move> = {
  initialState: { row: START, moves: 0 },
  legalMoves: (s) => {
    const out: Move[] = [];
    for (let at = 0; at < SLOTS - 1; at++) if (s.row[at] !== null && s.row[at + 1] !== null) out.push({ at });
    return out;
  },
  apply: (s, m) => ({ row: carry(s.row, m.at), moves: s.moves + 1 }),
  status: (s) => {
    if (isSorted(s.row)) return { kind: 'won' };
    if (s.moves >= MAX_MOVES) return { kind: 'lost', reason: `After ${MAX_MOVES} moves Nutkin had eaten all his snacks and nodded off. Zzz!` };
    return { kind: 'playing' };
  },
  // By kind, not by number: two rows that look alike are one position.
  key: (s) => `${rowText(s.row)}|${s.moves}`,
  describeMove: (m, s) => `Move ${pairWords(kindOf(s.row[m.at]!), kindOf(s.row[m.at + 1]!))} from places ${m.at + 1} and ${m.at + 2} into the gap`,
  // The moves list's words (apps/web/src/movesList.ts), for VoiceOver. Spoken after every move: the row from the
  // left, place by place, and the moves left. With none left the loss card says so: the line doesn't repeat it.
  describeState: (s) => {
    const left = MAX_MOVES - s.moves;
    const row = `From the left: ${s.row.map((id) => (id === null ? 'gap' : kindOf(id))).join(', ')}.`;
    return left > 0 ? `${row} ${left} ${left === 1 ? 'move' : 'moves'} left.` : row;
  },
};
