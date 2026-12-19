import type { RiddleRules } from '@riddle/engine';

/**
 * Cricket Swap (the "four knights" puzzle, first written down by Paolo Guarini in 1512).
 *
 * Nine toadstools stand in a 3 x 3 square. Two amber crickets sit on the back corners and two blue crickets
 * on the front corners. A cricket leaps like a chess knight: two toadstools straight and one to the side,
 * and only onto an empty toadstool. Make the two colours swap sides.
 *
 * The middle toadstool can never be reached, so the other eight really form one ring, and the crickets
 * chase each other around it. Seeing that ring is the trick.
 *
 * Cells are numbered row by row: 0 1 2 is the back row (far from the camera), 6 7 8 the front row.
 */
export const SIZE = 3;
export const CELLS = SIZE * SIZE;
export type Colour = 'A' | 'B';
/** Each team is named by its mark and its colour: the marks tell the teams apart for a player who cannot tell the colours apart. */
export const COLOUR_NAME: Record<Colour, string> = { A: 'striped amber', B: 'spotted blue' };

export interface State {
  /** One character per cell: 'A' amber cricket, 'B' blue cricket, '.' empty. */
  board: string;
}

export interface Move {
  from: number;
  to: number;
}

export const START = 'A.A...B.B';
export const GOAL = 'B.B...A.A';

/** A patch of toadstools and who sits where. Level 21 uses `BOARD`; a level that reuses this scene brings its own. */
export interface Board {
  cols: number;
  rows: number;
  start: string;
  goal: string;
  /** Toadstools nobody can land on (they hold a firefly jar). */
  jars: number[];
}
export const BOARD: Board = { cols: SIZE, rows: SIZE, start: START, goal: GOAL, jars: [4] };

/** The cells a cricket on `cell` could leap to, like a chess knight. */
export function leaps(cell: number, board: Board = BOARD): number[] {
  const r = Math.floor(cell / board.cols);
  const c = cell % board.cols;
  const out: number[] = [];
  for (let to = 0; to < board.cols * board.rows; to++) {
    const dr = Math.abs(Math.floor(to / board.cols) - r);
    const dc = Math.abs((to % board.cols) - c);
    if (dr * dc === 2 && !board.jars.includes(to)) out.push(to);
  }
  return out;
}

/** Empty toadstools the cricket on `cell` can leap to right now. */
export const freeLeaps = (s: State, cell: number, board: Board = BOARD) => (s.board[cell] === '.' ? [] : leaps(cell, board).filter((to) => s.board[to] === '.'));

const ROW = ['back', 'middle', 'front'];
/**
 * Level 29's four rows. "Second" and "third" alone left a player asking second from which end (first-time player's
 * walk of 1.1, on the hint "to the second right one"), so the two middle rows say which end they lie nearer: the
 * mid-back row next to the back row, the mid-front row next to the front row. Kept short, for the hint to fit.
 */
const ROW4 = ['back', 'mid-back', 'mid-front', 'front'];
const COL = ['left', 'middle', 'right'];
export const cellName = (cell: number, board: Board = BOARD) => `${(board.rows === 4 ? ROW4 : ROW)[Math.floor(cell / board.cols)]} ${COL[cell % board.cols]}`;

/** The swap on any board. */
export function makeRules(board: Board): RiddleRules<State, Move> {
  return {
    initialState: { board: board.start },
    legalMoves: (s) => {
      const out: Move[] = [];
      for (let from = 0; from < board.cols * board.rows; from++) for (const to of freeLeaps(s, from, board)) out.push({ from, to });
      return out;
    },
    apply: (s, m) => {
      const b = s.board.split('');
      b[m.to] = b[m.from];
      b[m.from] = '.';
      return { board: b.join('') };
    },
    status: (s) => (s.board === board.goal ? { kind: 'won' } : { kind: 'playing' }),
    key: (s) => s.board,
    describeMove: (m, s) => `Leap the ${COLOUR_NAME[s.board[m.from] as Colour]} cricket from the ${cellName(m.from, board)} toadstool to the ${cellName(m.to, board)} one`,
  };
}

/** "a", "a and b", "a, b and c". */
const inWords = (parts: string[], last = 'and') => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${last} ${parts[parts.length - 1]}`);
const ROW_WORDS = (board: Board) => (board.rows === 4 ? ROW4 : ROW);
/** A toadstool's name in the list's words: "back left", and the 3 by 3 patch's centre just "middle". */
const toadstool = (cell: number, board: Board) => cellName(cell, board).replace(/^middle middle$/, 'middle');
const cellsOf = (line: string, colour: Colour) => [...line].flatMap((c, i) => (c === colour ? [i] : []));

/**
 * The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. See docs/voiceover.md.
 * The line spoken after each leap says where every cricket sits, team by team ("Striped amber crickets: back left
 * and back right. Spotted blue crickets: front left and front right."), as a player who sees has the patch in view.
 * A button is the hint's own words, naming the cricket and the two toadstools: never whether the leap helps.
 * The patch never changes, so the map in words (`describeMap`) says once what the eye sees of it: its rows, the
 * jar, each team's home toadstools and where a leap from each toadstool lands, as the L on the rules card makes it.
 * Level 29 brings its own patch.
 */
export function cricketWords(board: Board): Pick<RiddleRules<State, Move>, 'describeState' | 'describeMap'> {
  const team = (line: string, colour: Colour) => {
    const at = cellsOf(line, colour).map((c) => toadstool(c, board));
    return `${COLOUR_NAME[colour][0].toUpperCase()}${COLOUR_NAME[colour].slice(1)} crickets: ${inWords(at)}.`;
  };
  return {
    describeState: (s) => `${team(s.board, 'A')} ${team(s.board, 'B')}`,
    describeMap() {
      const rows = ROW_WORDS(board).slice(0, board.rows);
      const lines = [`The patch has ${board.rows} rows of ${board.cols} toadstools: the ${inWords(rows)} rows, each with a left, middle and right toadstool.`];
      for (const j of board.jars) lines.push(`The ${toadstool(j, board)} toadstool holds the firefly jar: nobody can land there.`);
      for (const colour of ['B', 'A'] as Colour[])
        lines.push(`Home for the ${COLOUR_NAME[colour]} crickets: ${inWords(cellsOf(board.goal, colour).map((c) => toadstool(c, board)))}.`);
      for (let cell = 0; cell < board.cols * board.rows; cell++) {
        if (board.jars.includes(cell)) continue;
        lines.push(`From ${toadstool(cell, board)}, a leap lands on ${inWords(leaps(cell, board).map((c) => toadstool(c, board)), 'or')}.`);
      }
      return lines;
    },
  };
}

/** Level 21's rules, with the moves list's words. */
export const rules: RiddleRules<State, Move> = { ...makeRules(BOARD), ...cricketWords(BOARD) };
