import type { RiddleRules } from '@riddle/engine';

/**
 * The Last Acorn: the game of Nim (an old game of rows of counters; Charles Bouton worked out how to win it in 1901).
 *
 * Acorns lie in three rows. You and Nutkin the squirrel take turns. On a turn, take as many acorns as you
 * like, but all from one row. Whoever takes the very last acorn wins it.
 *
 * Nutkin always answers at once, and he never misses a winning reply: after every turn of yours he either
 * leaves you a hopeless position, or, if you left him one, nibbles a single acorn off the longest row and hopes
 * for a slip. So one move here is your turn together with his answer.
 */
export const ROW_NAMES = ['top', 'middle', 'bottom'] as const;
export const START: number[] = [3, 4, 5];
export const ACORNS = START.reduce((a, b) => a + b, 0);

/** Take `take` acorns from row `row` (0 is the top row). */
export interface Move {
  row: number;
  take: number;
}

export interface State {
  /** Acorns left in each row, after Nutkin's answer. */
  rows: number[];
  /** What you took last turn, and Nutkin's answer to it (null if you took the last acorn). Null at the start. */
  last: { you: Move; nutkin: Move | null } | null;
}

export const left = (rows: number[]) => rows.reduce((a, b) => a + b, 0);
const takeFrom = (rows: number[], m: Move) => rows.map((n, r) => (r === m.row ? n - m.take : n));
/** Zero exactly when whoever moves next cannot win against perfect play. */
export const nimSum = (rows: number[]) => rows.reduce((a, b) => a ^ b, 0);

/** Nutkin's answer: the winning take if there is one (the first row that has it), else one acorn off the longest row. */
export function nutkinTakes(rows: number[]): Move {
  const x = nimSum(rows);
  if (x !== 0) {
    const row = rows.findIndex((n) => (n ^ x) < n);
    return { row, take: rows[row] - (rows[row] ^ x) };
  }
  return { row: rows.indexOf(Math.max(...rows)), take: 1 };
}

/** The rows as they stand between your take and Nutkin's answer. */
export const afterYou = (s: State, m: Move) => takeFrom(s.rows, m);

const acorns = (n: number) => (n === 1 ? '1 acorn' : `${n} acorns`);

export const rules: RiddleRules<State, Move> = {
  initialState: { rows: START, last: null },
  legalMoves: (s) => s.rows.flatMap((n, row) => Array.from({ length: n }, (_, i) => ({ row, take: i + 1 }))),
  apply: (s, m) => {
    const mine = takeFrom(s.rows, m);
    if (left(mine) === 0) return { rows: mine, last: { you: m, nutkin: null } };
    const nutkin = nutkinTakes(mine);
    return { rows: takeFrom(mine, nutkin), last: { you: m, nutkin } };
  },
  status: (s) => {
    if (left(s.rows) > 0) return { kind: 'playing' };
    if (s.last && !s.last.nutkin) return { kind: 'won' };
    return { kind: 'lost', reason: 'Nutkin took the last acorn and stuffed it in his cheek. Cheeky!' };
  },
  // Nutkin's answer is part of the key: two takes that leave the same rows are still two moves a player can tell apart.
  key: (s) => `${s.rows.join(',')}|${s.last?.nutkin ? `${s.last.nutkin.row}:${s.last.nutkin.take}` : '-'}`,
  describeMove: (m, s) => (m.take === s.rows[m.row] ? `Take the whole ${ROW_NAMES[m.row]} row` : `Take ${acorns(m.take)} from the ${ROW_NAMES[m.row]} row`),
  moveGroups: ROW_NAMES.map((name, row) => ({ name: `${name[0].toUpperCase()}${name.slice(1)} row`, has: (m: Move) => m.row === row })),
  // The moves list's words (apps/web/src/movesList.ts), for VoiceOver. Spoken after every turn: what Nutkin took in
  // answer, then the acorns left in each row. On a loss it says what he took last; the card says what that means.
  describeState: (s) => {
    const n = s.last?.nutkin;
    const answer = n ? `Nutkin took ${n.take} from the ${ROW_NAMES[n.row]} row. ` : '';
    if (n && left(s.rows) === 0) return `Nutkin took the last ${n.take === 1 ? 'acorn' : `${n.take} acorns`}, from the ${ROW_NAMES[n.row]} row.`;
    return `${answer}Top row: ${s.rows[0]}. Middle row: ${s.rows[1]}. Bottom row: ${s.rows[2]}.`;
  },
};
