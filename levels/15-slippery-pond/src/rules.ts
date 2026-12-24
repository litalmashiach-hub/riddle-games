import type { RiddleRules } from '@riddle/engine';

/**
 * The frozen pond, row 0 is the far side (away from the camera), row 6 is nearest.
 *   .  ice        R  rock (stops the otter in front of it)
 *   S  snow drift (the otter plows in and stops on it)
 *   H  ice hole (the otter falls in: splash!)
 *   G  fish basket (the goal; the otter stops when it bumps into it)
 *   O  where the otter starts (plain ice)
 * The pond's snowy rim stops the otter too.
 */
export const BOARD = [
  '.R..G.H', //
  '...R.R.',
  'HS.....',
  '.....R.',
  '...R..R',
  'R......',
  '.H.O...',
];

export const SIZE = BOARD.length;
export type Cell = '.' | 'R' | 'S' | 'H' | 'G';
export type Dir = 'up' | 'down' | 'left' | 'right';
export const DIRS: Dir[] = ['up', 'down', 'left', 'right'];
export const STEP: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export interface State {
  x: number;
  y: number;
}
export interface Move {
  dir: Dir;
}

/** What stopped a slide. */
export type Stopper = 'rock' | 'edge' | 'snow' | 'hole' | 'basket';

export interface Slide {
  to: State;
  /** Cells travelled. 0 means the otter cannot move that way. */
  steps: number;
  stopper: Stopper;
}

/**
 * A slide's name, the same in the hint and on the moves list's button, so a VoiceOver player hears one name for
 * one slide. Up and down say which way that is on the pond, as the rules card has no "up". No arrow sign: VoiceOver
 * reads "⬆" as "upwards black arrow".
 */
export const slideName = (dir: Dir) => `Slide ${dir}${dir === 'up' ? ', toward the back' : dir === 'down' ? ', toward the front' : ''}`;

/** One pond: its board, where things are on it, and its rules. */
export interface PondPuzzle {
  board: string[];
  start: State;
  basket: State;
  cellAt(x: number, y: number): Cell;
  /** Every cell of a given kind, for the scene. */
  cellsOf(kind: Cell): State[];
  /** Where the otter ends up if it slides from `s` in direction `dir`. */
  slide(s: State, dir: Dir): Slide;
  rules: RiddleRules<State, Move>;
}

/** Builds a pond from a board drawn like `BOARD` above. Every pond is SIZE by SIZE, so the scene fits them all. */
export function makePond(board: string[]): PondPuzzle {
  if (board.length !== SIZE || board.some((row) => row.length !== SIZE)) throw new Error(`a pond is ${SIZE} by ${SIZE}`);

  const cellAt = (x: number, y: number): Cell => {
    const c = board[y][x];
    return (c === 'O' ? '.' : c) as Cell;
  };

  function find(ch: string): State {
    for (let y = 0; y < SIZE; y++) {
      const x = board[y].indexOf(ch);
      if (x >= 0) return { x, y };
    }
    throw new Error(`no ${ch} on the board`);
  }

  function cellsOf(kind: Cell): State[] {
    const out: State[] = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (cellAt(x, y) === kind) out.push({ x, y });
    return out;
  }

  function slide(s: State, dir: Dir): Slide {
    const [dx, dy] = STEP[dir];
    let x = s.x;
    let y = s.y;
    let steps = 0;
    for (;;) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) return { to: { x, y }, steps, stopper: 'edge' };
      const c = cellAt(nx, ny);
      if (c === 'R') return { to: { x, y }, steps, stopper: 'rock' };
      x = nx;
      y = ny;
      steps++;
      if (c === 'S') return { to: { x, y }, steps, stopper: 'snow' };
      if (c === 'H') return { to: { x, y }, steps, stopper: 'hole' };
      if (c === 'G') return { to: { x, y }, steps, stopper: 'basket' };
    }
  }

  const start = find('O');
  const rules: RiddleRules<State, Move> = {
    initialState: start,
    legalMoves: (s) => DIRS.filter((dir) => slide(s, dir).steps > 0).map((dir) => ({ dir })),
    apply: (s, m) => slide(s, m.dir).to,
    status: (s) => {
      const c = cellAt(s.x, s.y);
      if (c === 'H') return { kind: 'lost', reason: 'Splash! The otter slid straight into an ice hole. Brrr!' };
      if (c === 'G') return { kind: 'won' };
      return { kind: 'playing' };
    },
    key: (s) => `${s.x},${s.y}`,
    describeMove: (m) => slideName(m.dir),
  };

  return { board, start, basket: find('G'), cellAt, cellsOf, slide, rules };
}

const ROW_WORD = (y: number) => `row ${y + 1}`;
const at = (s: State) => `${ROW_WORD(s.y)}, column ${s.x + 1}`;
/** The words for each way, as the arrow keys go: up is toward the back of the pond, down toward the front. */
const WAY: Record<Dir, string> = { up: 'Up, toward the back', down: 'Down, toward the front', left: 'Left', right: 'Right' };
const THING: Record<Exclude<Cell, '.'>, string> = { R: 'a rock', S: 'a snow drift', H: 'an ice hole', G: 'the basket of fish' };

/**
 * The moves list's words (apps/web/src/movesList.ts), for a player who uses VoiceOver. See docs/voiceover.md.
 * The line spoken after each slide says where Pip is now, and on what. A button names only the way ("Slide up,
 * toward the back"), as a glowing arrow does: never where the slide ends. The map (`describeMap`) is the pond a
 * player who sees has in view: what lies on each row, and what lies in a straight line from Pip each way, as far as
 * the first thing that isn't plain ice. Kept apart from makePond so a level that reuses this pond's rules gets
 * the list only once its own words have been looked at, as level 24's have (apps/web/src/movesList.levels-15-24.test.ts).
 */
export function pondWords(pond: PondPuzzle): Pick<RiddleRules<State, Move>, 'describeState' | 'moveLabel' | 'describeMap'> {
  return {
    describeState(s) {
      const c = pond.cellAt(s.x, s.y);
      if (c === 'H') return `Pip fell into the ice hole on ${at(s)}.`;
      if (c === 'G') return `Pip reached the basket of fish on ${at(s)}.`;
      return `Pip is on ${at(s)}, ${c === 'S' ? 'on a snow drift' : 'on the ice'}.`;
    },
    moveLabel: ({ dir }) => slideName(dir),
    describeMap(s) {
      const lines = [`The pond has ${SIZE} rows, from row 1 at the back to row ${SIZE} at the front, and ${SIZE} columns, from left to right. A snowy rim runs all round it.`];
      for (let y = 0; y < SIZE; y++) {
        const things: string[] = [];
        for (let x = 0; x < SIZE; x++) {
          const c = pond.cellAt(x, y);
          const pip = s.x === x && s.y === y;
          if (pip) things.push(`column ${x + 1}, Pip${c === 'S' ? ' on a snow drift' : ''}`);
          else if (c !== '.') things.push(`column ${x + 1}, ${THING[c]}`);
        }
        const end = y === 0 ? ', at the back' : y === SIZE - 1 ? ', at the front' : '';
        lines.push(`Row ${y + 1}${end}: ${things.length ? things.join('; ') : 'all ice'}.`);
      }
      // What a player who sees takes in at a glance: each straight line from Pip, up to its first thing.
      for (const dir of DIRS) {
        const [dx, dy] = STEP[dir];
        let x = s.x + dx;
        let y = s.y + dy;
        let ice = 0;
        while (x >= 0 && y >= 0 && x < SIZE && y < SIZE && pond.cellAt(x, y) === '.') {
          ice++;
          x += dx;
          y += dy;
        }
        const off = x < 0 || y < 0 || x >= SIZE || y >= SIZE;
        const thing = off ? 'the rim' : `${THING[pond.cellAt(x, y) as Exclude<Cell, '.'>]} on ${at({ x, y })}`;
        const tiles = ice === 0 ? 'right beside Pip' : `after ${ice} ${ice === 1 ? 'tile' : 'tiles'} of ice`;
        lines.push(`${WAY[dir]} from Pip: ${thing}, ${tiles}.`);
      }
      return lines;
    },
  };
}

/** Level 15's own pond. */
export const POND = makePond(BOARD);
export const { cellAt, cellsOf, slide } = POND;
/** Level 15's rules, with the moves list's words. */
export const rules: RiddleRules<State, Move> = { ...POND.rules, ...pondWords(POND) };
export const START = POND.start;
export const BASKET = POND.basket;
