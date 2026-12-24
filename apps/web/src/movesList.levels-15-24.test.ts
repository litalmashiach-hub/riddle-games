import { solve, type RiddleRules } from '@riddle/engine';
import slipperyPond from '@riddle/level-15-slippery-pond';
import { DIRS, POND, SIZE, type Dir, type Move, type PondPuzzle, type State } from '@riddle/level-15-slippery-pond/rules';
import frostyMaze, { pond as FROSTY } from '@riddle/level-24-frosty-maze';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 15, Slippery Pond, and level 24, Frosty Maze, which is the same scene and rules on
 * another pond (see movesList.test.ts for level 1). A slide goes on until something stops it, so a player plans
 * from the whole pond: the list carries its map in words (`describeMap`). These tests hold the words by hand,
 * check every line against the pond in every position Pip can reach, and win each level as a listener would:
 * from the words alone, knowing only the rules card, with no look at the board itself.
 */

const r = slipperyPond.rules as RiddleRules<State, Move>;
const labels = (s: State, rr: RiddleRules<State, Move> = r) => moveChoices(rr, s).map((c) => c.label);
const BAR_WORDS = /^(Undo|Redo|Restart|Hint)\b/;
const LABEL: Record<Dir, string> = { up: 'Slide up, toward the back', down: 'Slide down, toward the front', left: 'Slide left', right: 'Slide right' };

/** Every cell Pip can stand on while still playing, and the ends one slide past them. */
function positions(r: RiddleRules<State, Move>): { playing: State[]; ended: State[] } {
  const seen = new Set<string>();
  const playing: State[] = [];
  const ended: State[] = [];
  const todo = [r.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (seen.has(r.key(s))) continue;
    seen.add(r.key(s));
    if (r.status(s).kind !== 'playing') ended.push(s);
    else {
      playing.push(s);
      for (const m of r.legalMoves(s)) todo.push(r.apply(s, m));
    }
  }
  return { playing, ended };
}

// ---- A listener: what a player can know from the words alone. ----

type Thing = 'rock' | 'snow' | 'hole' | 'basket';
const THING: Record<string, Thing> = { 'a rock': 'rock', 'a snow drift': 'snow', 'an ice hole': 'hole', 'the basket of fish': 'basket' };
interface Heard {
  rows: number;
  cols: number;
  /** What lies in each cell that isn't plain ice, keyed "row,column" (both from 1). */
  cells: Map<string, Thing>;
  pip: { row: number; col: number };
  /** Each way's line: the first thing in a straight line from Pip, and the ice before it. */
  looks: Record<Dir, { what: string; ice: number }>;
}

const WAY_WORDS: Record<string, Dir> = { 'Up, toward the back': 'up', 'Down, toward the front': 'down', Left: 'left', Right: 'right' };

/** Reads the map's lines back into a pond. Fails the test on any line that doesn't read as expected. */
function hear(lines: string[]): Heard {
  const [dims, ...rest] = lines;
  const d = dims.match(/^The pond has (\d+) rows, from row 1 at the back to row (\d+) at the front, and (\d+) columns, from left to right\. A snowy rim runs all round it\.$/);
  expect(d, dims).not.toBeNull();
  const rows = Number(d![1]);
  const cols = Number(d![3]);
  const cells = new Map<string, Thing>();
  let pip: Heard['pip'] | undefined;
  for (let i = 0; i < rows; i++) {
    const line = rest[i];
    const m = line.match(/^Row (\d+)(?:, at the back|, at the front)?: (.*)\.$/);
    expect(m, line).not.toBeNull();
    expect(Number(m![1])).toBe(i + 1);
    if (m![2] === 'all ice') continue;
    for (const part of m![2].split('; ')) {
      const t = part.match(/^column (\d+), (Pip on a snow drift|Pip|a rock|a snow drift|an ice hole|the basket of fish)$/);
      expect(t, part).not.toBeNull();
      const col = Number(t![1]);
      if (t![2].startsWith('Pip')) {
        expect(pip, 'Pip said once').toBeUndefined();
        pip = { row: i + 1, col };
        if (t![2] === 'Pip on a snow drift') cells.set(`${i + 1},${col}`, 'snow');
      } else cells.set(`${i + 1},${col}`, THING[t![2]]);
    }
  }
  expect(pip, 'Pip on the map').toBeDefined();
  const looks = {} as Heard['looks'];
  const ways = rest.slice(rows);
  expect(ways.length).toBe(4);
  for (const line of ways) {
    const w = line.match(/^(Up, toward the back|Down, toward the front|Left|Right) from Pip: (the rim|(?:a rock|a snow drift|an ice hole|the basket of fish) on row \d+, column \d+), (right beside Pip|after (\d+) tiles? of ice)\.$/);
    expect(w, line).not.toBeNull();
    looks[WAY_WORDS[w![1]]] = { what: w![2], ice: w![4] ? Number(w![4]) : 0 };
  }
  return { rows, cols, cells, pip: pip!, looks };
}

/** The rules card, as a listener plays it: slide until a rock or the rim stops Pip; stop on snow; fall in a hole. */
const GO: Record<Dir, [number, number]> = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
function listenSlide(p: Heard, from: { row: number; col: number }, dir: Dir): { row: number; col: number; end: 'rim' | Thing; steps: number } {
  let { row, col } = from;
  let steps = 0;
  for (;;) {
    const nr = row + GO[dir][0];
    const nc = col + GO[dir][1];
    if (nr < 1 || nc < 1 || nr > p.rows || nc > p.cols) return { row, col, end: 'rim', steps };
    const here = p.cells.get(`${nr},${nc}`);
    if (here === 'rock') return { row, col, end: 'rock', steps };
    row = nr;
    col = nc;
    steps++;
    if (here) return { row, col, end: here, steps };
  }
}

const sayCell = (s: State) => `row ${s.y + 1}, column ${s.x + 1}`;

describe('the moves list (level 15)', () => {
  it('says the pond, row by row, and what lies each way from Pip, in words written out by hand', () => {
    expect(r.describeState!(r.initialState)).toBe('Pip is on row 7, column 4, on the ice.');
    expect(r.describeMap!(r.initialState)).toEqual([
      'The pond has 7 rows, from row 1 at the back to row 7 at the front, and 7 columns, from left to right. A snowy rim runs all round it.',
      'Row 1, at the back: column 2, a rock; column 5, the basket of fish; column 7, an ice hole.',
      'Row 2: column 4, a rock; column 6, a rock.',
      'Row 3: column 1, an ice hole; column 2, a snow drift.',
      'Row 4: column 6, a rock.',
      'Row 5: column 4, a rock; column 7, a rock.',
      'Row 6: column 1, a rock.',
      'Row 7, at the front: column 2, an ice hole; column 4, Pip.',
      'Up, toward the back from Pip: a rock on row 5, column 4, after 1 tile of ice.',
      'Down, toward the front from Pip: the rim, right beside Pip.',
      'Left from Pip: an ice hole on row 7, column 2, after 1 tile of ice.',
      'Right from Pip: the rim, after 3 tiles of ice.',
    ]);
    // A button names only the way, as the glowing arrows show the ways Pip can go: down is against the rim.
    expect(labels(r.initialState)).toEqual(['Slide up, toward the back', 'Slide left', 'Slide right']);
  });

  it('wins by its buttons\' names in 7 slides, and says where Pip is after each', () => {
    const names = ['Slide up, toward the back', 'Slide left', 'Slide up, toward the back', 'Slide up, toward the back', 'Slide right', 'Slide up, toward the back', 'Slide right'];
    let s = r.initialState;
    const said = names.map((name, i) => {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}"; there are: ${labels(s).join(' | ')}`).toBeDefined();
      s = r.apply(s, pick!.move);
      return spokenState(r, s, r.status(s), i + 1, 'slides');
    });
    expect(said).toEqual([
      'Pip is on row 6, column 4, on the ice.',
      'Pip is on row 6, column 2, on the ice.',
      'Pip is on row 3, column 2, on a snow drift.',
      'Pip is on row 2, column 2, on the ice.',
      'Pip is on row 2, column 3, on the ice.',
      'Pip is on row 1, column 3, on the ice.',
      'Solved in 7 slides!',
    ]);
  });

  it('a loss says where Pip fell in, never the loss card\'s reason', () => {
    const splash = r.apply(r.initialState, { dir: 'left' });
    const st = r.status(splash);
    expect(st.kind).toBe('lost');
    const said = spokenState(r, splash, st, 1, 'slides');
    expect(said).toBe('Pip fell into the ice hole on row 7, column 2.');
    expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
  });
});

const f = frostyMaze.rules as RiddleRules<State, Move>;
const UP = LABEL.up;
const DOWN = LABEL.down;
const LEFT = LABEL.left;
const RIGHT = LABEL.right;

describe('the moves list (level 24)', () => {
  it('has the list, as level 15 has, on its own pond', () => {
    expect(f.describeState).toBeDefined();
    expect(f.describeMap).toBeDefined();
    expect(f.initialState).toEqual(FROSTY.start);
  });

  it('says its own pond, row by row, and what lies each way from Pip, in words written out by hand', () => {
    expect(f.describeState!(f.initialState)).toBe('Pip is on row 7, column 4, on the ice.');
    expect(f.describeMap!(f.initialState)).toEqual([
      'The pond has 7 rows, from row 1 at the back to row 7 at the front, and 7 columns, from left to right. A snowy rim runs all round it.',
      'Row 1, at the back: column 1, a rock; column 4, a rock.',
      'Row 2: column 1, a rock; column 4, a snow drift; column 7, a rock.',
      'Row 3: column 3, a rock; column 4, an ice hole; column 5, a snow drift; column 6, an ice hole.',
      'Row 4: column 1, a rock.',
      'Row 5: column 4, a rock; column 5, the basket of fish.',
      'Row 6: all ice.',
      'Row 7, at the front: column 1, an ice hole; column 3, a rock; column 4, Pip.',
      'Up, toward the back from Pip: a rock on row 5, column 4, after 1 tile of ice.',
      'Down, toward the front from Pip: the rim, right beside Pip.',
      'Left from Pip: a rock on row 7, column 3, right beside Pip.',
      'Right from Pip: the rim, after 3 tiles of ice.',
    ]);
    expect(labels(f.initialState, f)).toEqual([UP, RIGHT]);
  });

  it('wins by its buttons\' names in 15 slides, and says where Pip is after each', () => {
    const steps: [string, string][] = [
      [UP, 'Pip is on row 6, column 4, on the ice.'],
      [LEFT, 'Pip is on row 6, column 1, on the ice.'],
      [UP, 'Pip is on row 5, column 1, on the ice.'],
      [RIGHT, 'Pip is on row 5, column 3, on the ice.'],
      [UP, 'Pip is on row 4, column 3, on the ice.'],
      [LEFT, 'Pip is on row 4, column 2, on the ice.'],
      [UP, 'Pip is on row 1, column 2, on the ice.'],
      [RIGHT, 'Pip is on row 1, column 3, on the ice.'],
      [DOWN, 'Pip is on row 2, column 3, on the ice.'],
      [RIGHT, 'Pip is on row 2, column 4, on a snow drift.'],
      [RIGHT, 'Pip is on row 2, column 6, on the ice.'],
      [UP, 'Pip is on row 1, column 6, on the ice.'],
      [LEFT, 'Pip is on row 1, column 5, on the ice.'],
      [DOWN, 'Pip is on row 3, column 5, on a snow drift.'],
      [DOWN, 'Solved in 15 slides!'],
    ];
    let s = f.initialState;
    const said = steps.map(([name], i) => {
      const pick = moveChoices(f, s).find((c) => c.label === name);
      expect(pick, `a button "${name}"; there are: ${labels(s, f).join(' | ')}`).toBeDefined();
      s = f.apply(s, pick!.move);
      return spokenState(f, s, f.status(s), i + 1, 'slides');
    });
    expect(said).toEqual(steps.map(([, line]) => line));
    expect(steps.length).toBe(frostyMaze.bestMoves);
  });

  it('a loss says where Pip fell in, never the loss card\'s reason', () => {
    // Up to the rock, left to the rim, then down into the hole on row 7, column 1.
    let s = f.initialState;
    for (const dir of ['up', 'left', 'down'] as Dir[]) s = f.apply(s, { dir });
    const st = f.status(s);
    expect(st.kind).toBe('lost');
    const said = spokenState(f, s, st, 3, 'slides');
    expect(said).toBe('Pip fell into the ice hole on row 7, column 1.');
    expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
  });
});

/**
 * What holds on both ponds, in every position Pip can reach. Level 24 has level 15's rules and words on another
 * pond (levels/24-frosty-maze), so the same listener, who knows only the rules card, must win it from the words.
 */
function pondChecks(r: RiddleRules<State, Move>, POND: PondPuzzle, bestMoves: number) {
  const { playing, ended } = positions(r);

  it('in every position, the map, the state line and every button are true to the pond', () => {
    expect(playing.length).toBeGreaterThan(10);
    const faults: string[] = [];
    const want = new Map<string, Thing>();
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const c = POND.cellAt(x, y);
        if (c !== '.') want.set(`${y + 1},${x + 1}`, ({ R: 'rock', S: 'snow', H: 'hole', G: 'basket' } as const)[c]);
      }
    for (const s of playing) {
      const p = hear(r.describeMap!(s));
      // The pond as heard is the pond as it is, and Pip is where Pip is.
      if (JSON.stringify([...p.cells].sort()) !== JSON.stringify([...want].sort())) faults.push(`map at ${r.key(s)}`);
      if (p.pip.row !== s.y + 1 || p.pip.col !== s.x + 1) faults.push(`Pip at ${r.key(s)}`);
      // Each way's line is the listener's own look along that line on the heard pond.
      for (const dir of DIRS) {
        const look = p.looks[dir];
        let row = p.pip.row + GO[dir][0];
        let col = p.pip.col + GO[dir][1];
        let ice = 0;
        while (row >= 1 && col >= 1 && row <= p.rows && col <= p.cols && !p.cells.get(`${row},${col}`)) {
          ice++;
          row += GO[dir][0];
          col += GO[dir][1];
        }
        const off = row < 1 || col < 1 || row > p.rows || col > p.cols;
        const what = off ? 'the rim' : new RegExp(`^\\w+ [\\w ]+ on row ${row}, column ${col}$`);
        if (look.ice !== ice || (typeof what === 'string' ? look.what !== what : !what.test(look.what))) faults.push(`look ${dir} at ${r.key(s)}: ${look.what}`);
        if (!off && THING[look.what.split(' on row')[0]] !== p.cells.get(`${row},${col}`)) faults.push(`look ${dir} at ${r.key(s)}: names ${look.what}`);
      }
      // The line says where Pip is, and on what.
      const line = spokenState(r, s, r.status(s), 1, 'slides');
      const onSnow = POND.cellAt(s.x, s.y) === 'S';
      if (line !== `Pip is on ${sayCell(s)}, ${onSnow ? 'on a snow drift' : 'on the ice'}.`) faults.push(`line: ${line}`);
      // A button for each way Pip can slide, in a fixed order (up, down, left, right), named by the way alone:
      // no button says where the slide ends, or whether it ends in a hole or at the basket.
      const choices = moveChoices(r, s);
      const ways = DIRS.filter((d) => POND.slide(s, d).steps > 0);
      if (JSON.stringify(choices.map((c) => c.move.dir)) !== JSON.stringify(ways)) faults.push(`buttons at ${r.key(s)}`);
      for (const c of choices) {
        if (c.label !== LABEL[c.move.dir] || BAR_WORDS.test(c.label)) faults.push(`button ${c.label}`);
        // And the listener foresees what each slide does, from the words: where Pip ends, and how.
        const heard = listenSlide(p, p.pip, c.move.dir);
        const to = r.apply(s, c.move);
        if (heard.row !== to.y + 1 || heard.col !== to.x + 1) faults.push(`slide ${c.move.dir} at ${r.key(s)}`);
        const st = r.status(to).kind;
        if ((heard.end === 'hole') !== (st === 'lost') || (heard.end === 'basket') !== (st === 'won')) faults.push(`end of ${c.move.dir} at ${r.key(s)}`);
      }
    }
    expect(faults).toEqual([]);
  });

  it('every end is said: a win by the count, a loss by the hole Pip fell into', () => {
    expect(ended.some((s) => r.status(s).kind === 'won')).toBe(true);
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 9, 'slides');
      if (st.kind === 'won') expect(said).toBe('Solved in 9 slides!');
      else expect(said).toBe(`Pip fell into the ice hole on ${sayCell(s)}.`);
    }
  });

  it('a listener wins it from the words alone, in the fewest slides', () => {
    // The listener plans on the pond it heard at the start, by the rules card, and presses buttons by their names.
    const start = hear(r.describeMap!(r.initialState));
    type Plan = { at: { row: number; col: number }; ways: Dir[] };
    const seen = new Set([`${start.pip.row},${start.pip.col}`]);
    let frontier: Plan[] = [{ at: start.pip, ways: [] }];
    let plan: Plan | undefined;
    while (frontier.length && !plan) {
      const next: Plan[] = [];
      for (const p of frontier) {
        for (const dir of ['up', 'down', 'left', 'right'] as Dir[]) {
          const to = listenSlide(start, p.at, dir);
          if (!to.steps || to.end === 'hole') continue;
          const q = { at: to, ways: [...p.ways, dir] };
          if (to.end === 'basket') plan = plan ?? q;
          const k = `${to.row},${to.col}`;
          if (seen.has(k)) continue;
          seen.add(k);
          next.push(q);
        }
      }
      frontier = next;
    }
    expect(plan, 'a plan from the words').toBeDefined();
    expect(plan!.ways.length).toBe(bestMoves);

    let s = r.initialState;
    for (const [i, dir] of plan!.ways.entries()) {
      const pick = moveChoices(r, s).find((c) => c.label === LABEL[dir]);
      expect(pick, `a button "${LABEL[dir]}"`).toBeDefined();
      s = r.apply(s, pick!.move);
      const said = spokenState(r, s, r.status(s), i + 1, 'slides');
      if (i < plan!.ways.length - 1) {
        // What is heard after each slide is where the listener's plan put Pip.
        const heardNow = hear(r.describeMap!(s));
        expect(said).toMatch(new RegExp(`^Pip is on row ${heardNow.pip.row}, column ${heardNow.pip.col}, on (the ice|a snow drift)\\.$`));
        expect([...hear(r.describeMap!(s)).cells].sort()).toEqual([...start.cells].sort());
      } else expect(said).toBe(`Solved in ${i + 1} slides!`);
    }
    expect(r.status(s).kind).toBe('won');
  });

  it('the solver\'s winning moves are all on the list', () => {
    let s = r.initialState;
    for (const m of solve(r)!.moves) {
      const pick = moveChoices(r, s).find((c) => c.move.dir === m.dir);
      expect(pick).toBeDefined();
      s = r.apply(s, pick!.move);
    }
    expect(r.status(s).kind).toBe('won');
    expect(POND.board.length).toBe(SIZE);
  });

  it('the hint names each slide exactly as its button does, for every move the hint can give', () => {
    // The hint is spoken (describeMove) and the moves list's buttons are read (moveLabel): a VoiceOver player must
    // hear one name for one slide in both. Every hint is a legal move, so every legal move from every position the
    // player can reach is checked.
    let checked = 0;
    for (const s of playing)
      for (const m of r.legalMoves(s)) {
        expect(r.describeMove(m, s)).toBe(LABEL[m.dir]);
        expect(r.describeMove(m, s)).toBe(r.moveLabel!(m, s));
        checked++;
      }
    expect(checked).toBeGreaterThan(playing.length);
  });
}

describe('the moves list in every position (level 15)', () => pondChecks(r, POND, slipperyPond.bestMoves));
describe('the moves list in every position (level 24)', () => pondChecks(frostyMaze.rules as RiddleRules<State, Move>, FROSTY, frostyMaze.bestMoves));
