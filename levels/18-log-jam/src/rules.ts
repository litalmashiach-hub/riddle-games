import type { RiddleRules } from '@riddle/engine';

/** The pond is a 6 x 6 grid. Rows run back (0) to front (5), columns left (0) to right (5). */
export const SIZE = 6;
/** The duck raft floats in this row. The gap in the bank is at its right end. */
export const EXIT_ROW = 2;

export interface Piece {
  /** 'h' slides left/right along its row, 'v' slides back/forward along its column. */
  axis: 'h' | 'v';
  len: 2 | 3;
  /** The row of an 'h' piece, or the column of a 'v' piece. Never changes. */
  line: number;
  /** A little character or decoration riding on this log (pure looks). */
  rider?: 'frog' | 'snail' | 'mushrooms' | 'flowers';
}

/**
 * Piece 0 is Dottie's raft. The rest are logs. An original layout, checked by the
 * tests to need exactly `BEST_MOVES` slides.
 */
export const PIECES: Piece[] = [
  { axis: 'h', len: 2, line: EXIT_ROW },
  { axis: 'v', len: 2, line: 1 },
  { axis: 'v', len: 2, line: 5 },
  { axis: 'v', len: 2, line: 5, rider: 'mushrooms' },
  { axis: 'v', len: 2, line: 0 },
  { axis: 'v', len: 3, line: 4, rider: 'mushrooms' },
  { axis: 'h', len: 2, line: 4 },
  { axis: 'v', len: 3, line: 2, rider: 'frog' },
  { axis: 'h', len: 2, line: 0 },
  { axis: 'h', len: 2, line: 0, rider: 'snail' },
  { axis: 'h', len: 2, line: 5, rider: 'flowers' },
];

/** Where each piece starts: the column of an 'h' piece's left end, or the row of a 'v' piece's back end. */
export const START: number[] = [0, 4, 1, 3, 3, 1, 2, 1, 3, 1, 2];

/** Dottie's patience: after this many slides she tries to waddle home over the logs. */
export const PATIENCE = 50;

export interface State {
  /** Left column (h) or back row (v) of every piece. */
  pos: number[];
  moves: number;
}

/** Slide one piece to a new position. Any distance along its line counts as one move. */
export interface Move {
  piece: number;
  to: number;
}

/** The cells a piece covers when its start is at `p`. */
export function cells(piece: Piece, p: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < piece.len; k++) out.push(piece.axis === 'h' ? [piece.line, p + k] : [p + k, piece.line]);
  return out;
}

/** One jam: its pieces, where they start, Dottie's patience and the rules that follow. */
export interface Jam {
  pieces: Piece[];
  start: number[];
  patience: number;
  /** Grid of piece indexes (-1 = open water). */
  grid(pos: number[]): number[];
  /** Every position piece `i` can slide to from here (not counting where it is). */
  reach(pos: number[], i: number): number[];
  /** The raft is home when it touches the gap at the right edge. */
  isFree(pos: number[]): boolean;
  rules: RiddleRules<State, Move>;
}

/** Builds a jam. Piece 0 is always the raft, a two-cell piece lying in EXIT_ROW, so the scene's gap fits every jam. */
export function makeJam(pieces: Piece[], start: number[], patience: number): Jam {
  if (pieces[0].axis !== 'h' || pieces[0].line !== EXIT_ROW || pieces[0].len !== 2) throw new Error('piece 0 must be the raft in the exit row');

  function grid(pos: number[]): number[] {
    const g = new Array(SIZE * SIZE).fill(-1);
    pieces.forEach((pc, i) => cells(pc, pos[i]).forEach(([r, c]) => (g[r * SIZE + c] = i)));
    return g;
  }

  function reach(pos: number[], i: number): number[] {
    const g = grid(pos);
    const pc = pieces[i];
    const out: number[] = [];
    for (const d of [-1, 1]) {
      let p = pos[i];
      for (;;) {
        const np = p + d;
        if (np < 0 || np + pc.len > SIZE) break;
        const lead = d < 0 ? np : np + pc.len - 1;
        const [r, c] = pc.axis === 'h' ? [pc.line, lead] : [lead, pc.line];
        if (g[r * SIZE + c] !== -1) break;
        p = np;
        out.push(p);
      }
    }
    return out;
  }

  const isFree = (pos: number[]) => pos[0] === SIZE - pieces[0].len;

  const name = (i: number) => (i === 0 ? 'the duck raft' : pieces[i].len === 3 ? 'the long log' : 'the log');

  const rules: RiddleRules<State, Move> = {
    initialState: { pos: start, moves: 0 },

    legalMoves(s) {
      const out: Move[] = [];
      pieces.forEach((_, i) => reach(s.pos, i).forEach((to) => out.push({ piece: i, to })));
      return out;
    },

    apply(s, m) {
      const pos = s.pos.slice();
      pos[m.piece] = m.to;
      return { pos, moves: s.moves + 1 };
    },

    status(s) {
      if (isFree(s.pos)) return { kind: 'won' };
      if (s.moves >= patience) return { kind: 'lost', reason: `Dottie ran out of patience after ${patience} slides and tried to hop home over the logs. Splash!` };
      return { kind: 'playing' };
    },

    // The move counter is left out: the solver only cares where the logs are.
    key: (s) => s.pos.join(','),

    describeMove(m, s) {
      const pc = pieces[m.piece];
      const d = m.to - s.pos[m.piece];
      const steps = Math.abs(d);
      const dir = pc.axis === 'h' ? (d > 0 ? 'right' : 'left') : d > 0 ? 'down' : 'up';
      const where = pc.axis === 'h' ? `in row ${pc.line + 1}` : `in column ${pc.line + 1}`;
      const what = m.piece === 0 ? 'the duck raft' : `${name(m.piece)} ${where}`;
      return `Slide ${what} ${dir} ${steps} space${steps > 1 ? 's' : ''}`;
    },
  };

  return { pieces, start, patience, grid, reach, isFree, rules };
}

/** "rows 2 and 3", "columns 4 to 6": the cells a piece covers, counted from 1. */
function span(pc: Piece, p: number): string {
  const unit = pc.axis === 'h' ? 'columns' : 'rows';
  return pc.len === 2 ? `${unit} ${p + 1} and ${p + 2}` : `${unit} ${p + 1} to ${p + pc.len}`;
}

/**
 * Each piece's spoken name. A log is named by its line ("the log in column 2", "the long log in row 1"); where two
 * or more share a line they are told apart by their order along it ("the back log in column 6", "the right log in
 * row 1"). Logs on one line can never pass each other, so a name holds for the whole game.
 */
export function pieceNames(pieces: Piece[], start: number[]): string[] {
  return pieces.map((pc, i) => {
    if (i === 0) return 'the duck raft';
    const mates = pieces.map((q, j) => ({ q, j })).filter(({ q, j }) => j !== 0 && q.axis === pc.axis && q.line === pc.line);
    const where = pc.axis === 'h' ? `in row ${pc.line + 1}` : `in column ${pc.line + 1}`;
    let order = '';
    if (mates.length > 1) {
      const rank = mates.sort((a, b) => start[a.j] - start[b.j]).findIndex(({ j }) => j === i);
      const ends = pc.axis === 'h' ? ['left', 'right'] : ['back', 'front'];
      order = rank === 0 ? `${ends[0]} ` : rank === mates.length - 1 ? `${ends[1]} ` : mates.length === 3 ? 'middle ' : `number ${rank + 1} `;
    }
    return `the ${order}${pc.len === 3 ? 'long log' : 'log'} ${where}`;
  });
}

/**
 * The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. A button names the piece,
 * the way and how far it slides, and the cells it ends on ("Slide the log in column 2 down 2, to rows 5 and 6").
 * The line said after each move gives where the raft is, what lies between it and the gap, and the slides left;
 * the map gives the whole pond row by row, as a sighted player sees it. Nothing says which slide helps.
 * Kept beside makeJam, not in it, so each jam that uses it (18, 27) has had its own words looked at.
 */
export function jamWords(jam: Jam): Pick<RiddleRules<State, Move>, 'describeState' | 'moveLabel' | 'describeMap'> {
  const { pieces, start, patience } = jam;
  const names = pieceNames(pieces, start);
  const raft = pieces[0];
  const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  return {
    describeState(s) {
      const g = jam.grid(s.pos);
      const inWay: number[] = [];
      for (let c = s.pos[0] + raft.len; c < SIZE; c++) {
        const k = g[EXIT_ROW * SIZE + c];
        if (k !== -1 && !inWay.includes(k)) inWay.push(k);
      }
      const at = `The raft is on ${span(raft, s.pos[0])} of row ${EXIT_ROW + 1}.`;
      const way = jam.isFree(s.pos) ? '' : inWay.length ? ` Between it and the gap: ${list(inWay.map((k) => names[k]))}.` : ' Nothing lies between it and the gap.';
      const left = patience - s.moves;
      return left > 0 ? `${at}${way} ${left} ${left === 1 ? 'slide' : 'slides'} left.` : `${at}${way}`;
    },
    moveLabel(m, s) {
      const pc = pieces[m.piece];
      const d = m.to - s.pos[m.piece];
      const dir = pc.axis === 'h' ? (d > 0 ? 'right' : 'left') : d > 0 ? 'down' : 'up';
      const name = names[m.piece];
      return `Slide ${name} ${dir} ${Math.abs(d)}, to ${span(pc, m.to)}`;
    },
    describeMap(s) {
      const g = jam.grid(s.pos);
      const rows: string[] = [];
      for (let r = 0; r < SIZE; r++) {
        const runs: string[] = [];
        for (let c = 0; c < SIZE; ) {
          const k = g[r * SIZE + c];
          let e = c;
          while (e + 1 < SIZE && g[r * SIZE + e + 1] === k) e++;
          const cols = e === c ? `column ${c + 1}` : e === c + 1 ? `columns ${c + 1} and ${e + 1}` : `columns ${c + 1} to ${e + 1}`;
          runs.push(`${cols}, ${k === -1 ? 'open water' : names[k]}`);
          c = e + 1;
        }
        const end = r === 0 ? ', at the back' : r === SIZE - 1 ? ', at the front' : r === EXIT_ROW ? ', the gap at its right end' : '';
        rows.push(`Row ${r + 1}${end}: ${runs.join('; ')}.`);
      }
      return [
        `The pond has ${SIZE} rows, from row 1 at the back to row ${SIZE} at the front, and ${SIZE} columns, from left to right. Up is toward the back.`,
        `The gap in the bank is at the right end of row ${EXIT_ROW + 1}, the raft's row. Logs across a row slide left and right; logs along a column slide up and down.`,
        ...rows,
        ...pieces.map((pc, i) => `${names[i][0].toUpperCase()}${names[i].slice(1)}: ${span(pc, s.pos[i])}.`),
      ];
    },
  };
}

/** Level 18's own jam. */
export const JAM = makeJam(PIECES, START, PATIENCE);
export const { grid, reach, isFree } = JAM;
/** Level 18's rules, with the moves list's words. The jam's own rules stay as they were, for the scene. */
export const rules: RiddleRules<State, Move> = { ...JAM.rules, ...jamWords(JAM) };
