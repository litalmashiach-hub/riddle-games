import { solve, type RiddleRules } from '@riddle/engine';
import moonbeamMaze, { LAYOUT } from '@riddle/level-26-moonbeam-maze';
import { trace, type Move, type State } from '@riddle/level-17-moonbeam-mirrors/rules';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 26, Moonbeam Maze: level 17's rules and words (see movesList.level-17.test.ts) on a
 * fuller pond, with eleven crystals, five flowers, two rocks and the toad right beside the way in. These tests
 * hold level 26's own words by hand, check every line against this pond in every position it can reach, and win
 * the level as a listener would: from the map's words alone, with no look at the rules' layout, then by the
 * buttons' names.
 */

const r = moonbeamMaze.rules as RiddleRules<State, Move>;
const labels = (s: State) => moveChoices(r, s).map((c) => c.label);
const BAR_WORDS = /^(Undo|Redo|Restart|Hint)\b/;

/** Every position the level can reach, and the ends one turn past the playing ones. */
function positions(): { playing: State[]; ended: State[] } {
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

type Side = 'left' | 'right' | 'back' | 'front';
type Heading = 'right' | 'left' | 'to the back' | 'to the front';
interface Heard {
  rows: number;
  cols: number;
  /** Where the beam comes in, and which way it heads. */
  entry: { side: Side; line: 'row' | 'column'; n: number };
  /** What lies in each cell, keyed "row,column" (both from 1). */
  cells: Map<string, { kind: 'flower'; lit: boolean } | { kind: 'crystal'; lean: 'right' | 'left' } | { kind: 'toad' } | { kind: 'rock' }>;
  /** For each lean, which side of a crystal a beam leaves by, for the side it came in by. */
  bounce: Record<'right' | 'left', Record<Side, Side>>;
  /** The beam's way as the map says it: the crystals it bounces off, and how it ends. */
  path: { crystals: string[]; end: string; lit: number; of: number };
}

/** Reads the map's lines back into a pond. Fails the test on any line that doesn't read as expected. */
function hear(lines: string[]): Heard {
  const [dims, entry, ...rest] = lines;
  const d = dims.match(/^The pond has (\d+) rows, from row 1 at the back to row (\d+) at the front, and (\d+) columns, from left to right\.$/);
  expect(d, dims).not.toBeNull();
  const rows = Number(d![1]);
  const cols = Number(d![3]);
  const e = entry.match(/^The moonbeam comes in from the (left|right|back|front) on (row|column) (\d+)\.$/);
  expect(e, entry).not.toBeNull();
  const cells: Heard['cells'] = new Map();
  for (let i = 0; i < rows; i++) {
    const line = rest[i];
    const m = line.match(/^Row (\d+)(?:, at the back|, at the front)?: (.*)\.$/);
    expect(m, line).not.toBeNull();
    expect(Number(m![1])).toBe(i + 1);
    if (m![2] === 'open water') continue;
    for (const thing of m![2].split('; ')) {
      const t = thing.match(/^column (\d+), (a flower, (lit|dark)|a crystal that leans (right|left)|the sleeping toad|a rock)$/);
      expect(t, thing).not.toBeNull();
      const key = `${i + 1},${t![1]}`;
      if (t![3]) cells.set(key, { kind: 'flower', lit: t![3] === 'lit' });
      else if (t![4]) cells.set(key, { kind: 'crystal', lean: t![4] as 'right' | 'left' });
      else if (t![2] === 'the sleeping toad') cells.set(key, { kind: 'toad' });
      else cells.set(key, { kind: 'rock' });
    }
  }
  const key = rest[rows];
  const k = key.match(
    /^A crystal that leans right bounces the beam between its (\w+) and (\w+) sides, and between its (\w+) and (\w+) sides\. One that leans left bounces it between its (\w+) and (\w+) sides, and between its (\w+) and (\w+) sides\.$/,
  );
  expect(k, key).not.toBeNull();
  const pairs = (a: string, b: string, c: string, e2: string) => ({ [a]: b, [b]: a, [c]: e2, [e2]: c }) as Record<Side, Side>;
  const beam = rest[rows + 1].match(/^The beam now: (.*), and (.*)\. Lit: (\d+) of (\d+) flowers?\.$/);
  expect(beam, rest[rows + 1]).not.toBeNull();
  const crystals = [...beam![1].matchAll(/off the crystal on row (\d+), column (\d+)/g)].map((x) => `${x[1]},${x[2]}`);
  expect(rest.length).toBe(rows + 2);
  return {
    rows,
    cols,
    entry: { side: e![1] as Side, line: e![2] as 'row' | 'column', n: Number(e![3]) },
    cells,
    bounce: { right: pairs(k![1], k![2], k![3], k![4]), left: pairs(k![5], k![6], k![7], k![8]) },
    path: { crystals, end: beam![2], lit: Number(beam![3]), of: Number(beam![4]) },
  };
}

const STEP: Record<Heading, [number, number]> = { right: [0, 1], left: [0, -1], 'to the back': [-1, 0], 'to the front': [1, 0] };
/** A beam heading this way comes into a cell by this side. */
const IN_BY: Record<Heading, Side> = { right: 'left', left: 'right', 'to the back': 'front', 'to the front': 'back' };
const OUT_TO: Record<Side, Heading> = { left: 'left', right: 'right', back: 'to the back', front: 'to the front' };

/** The listener's own beam, worked out from the heard pond and one set of leans. */
function listen(p: Heard, leans: Map<string, 'right' | 'left'>) {
  let heading: Heading = OUT_TO[{ left: 'right', right: 'left', back: 'front', front: 'back' }[p.entry.side] as Side];
  let [row, col] = p.entry.line === 'row' ? [p.entry.n, p.entry.side === 'left' ? 0 : p.cols + 1] : [p.entry.side === 'back' ? 0 : p.rows + 1, p.entry.n];
  const lit = new Set<string>();
  const seen = new Set<string>();
  for (;;) {
    row += STEP[heading][0];
    col += STEP[heading][1];
    if (row < 1 || col < 1 || row > p.rows || col > p.cols) return { lit, end: 'edge' };
    const key = `${row},${col}`;
    const here = p.cells.get(key);
    if (here?.kind === 'toad') return { lit, end: 'toad' };
    if (here?.kind === 'rock') return { lit, end: 'rock' };
    if (here?.kind === 'flower') lit.add(key);
    if (here?.kind === 'crystal') {
      if (seen.has(key + heading)) return { lit, end: 'loop' };
      seen.add(key + heading);
      heading = OUT_TO[p.bounce[leans.get(key)!][IN_BY[heading]]];
    }
  }
}

const leansOf = (p: Heard) => new Map([...p.cells].flatMap(([k, v]) => (v.kind === 'crystal' ? [[k, v.lean] as const] : [])));
const flowerCount = (p: Heard) => [...p.cells.values()].filter((v) => v.kind === 'flower').length;
const turnsLeft = (line: string) => Number(line.match(/(\d+) turns? left\.$/)?.[1] ?? 0);

describe('the moves list (level 26)', () => {
  it('says the pond, row by row, and the beam\'s way, in words written out by hand', () => {
    expect(r.describeState!(r.initialState)).toBe('Lit: 0 of 5 flowers. The beam leaves the pond on the left. 14 turns left.');
    expect(r.describeMap!(r.initialState)).toEqual([
      'The pond has 5 rows, from row 1 at the back to row 5 at the front, and 5 columns, from left to right.',
      'The moonbeam comes in from the left on row 3.',
      'Row 1, at the back: column 1, a rock; column 2, a crystal that leans left; column 3, a flower, dark; column 4, a crystal that leans right; column 5, a rock.',
      'Row 2: column 1, the sleeping toad; column 2, a crystal that leans right; column 3, a flower, dark; column 4, a flower, dark; column 5, a crystal that leans right.',
      'Row 3: column 1, a crystal that leans left; column 3, a crystal that leans left; column 4, a crystal that leans left.',
      'Row 4: column 1, a crystal that leans right; column 3, a crystal that leans right; column 4, a flower, dark; column 5, a crystal that leans left.',
      'Row 5, at the front: column 1, a flower, dark; column 3, a crystal that leans left.',
      'A crystal that leans right bounces the beam between its left and back sides, and between its front and right sides. One that leans left bounces it between its left and front sides, and between its back and right sides.',
      'The beam now: in from the left on row 3, heading right, then off the crystal on row 3, column 1 to the front, then off the crystal on row 4, column 1 left, and leaves the pond on the left. Lit: 0 of 5 flowers.',
    ]);
    // The beam meets two crystals at the start, both right beside the toad: turning either would wake him. The
    // other nine lie off the beam, and their buttons say only the turn. Buttons come in the level's own order of
    // crystals, each naming its row and column.
    expect(labels(r.initialState)).toEqual([
      'Turn the crystal on row 4, column 1 to lean left: the beam would hit the toad',
      'Turn the crystal on row 5, column 3 to lean right',
      'Turn the crystal on row 3, column 3 to lean right',
      'Turn the crystal on row 2, column 5 to lean left',
      'Turn the crystal on row 3, column 1 to lean right: the beam would hit the toad',
      'Turn the crystal on row 3, column 4 to lean right',
      'Turn the crystal on row 1, column 4 to lean left',
      'Turn the crystal on row 4, column 5 to lean right',
      'Turn the crystal on row 1, column 2 to lean right',
      'Turn the crystal on row 4, column 3 to lean left',
      'Turn the crystal on row 2, column 2 to lean left',
    ]);
  });

  it('wins by its buttons\' names, in nine turns, each line said after it true to the pond', () => {
    const names = [
      'Turn the crystal on row 5, column 3 to lean right',
      'Turn the crystal on row 3, column 3 to lean right',
      'Turn the crystal on row 4, column 1 to lean left: 1 of 5 flowers would be lit',
      'Turn the crystal on row 2, column 5 to lean left',
      'Turn the crystal on row 3, column 4 to lean right: 1 of 5 flowers would be lit',
      'Turn the crystal on row 1, column 4 to lean left: 2 of 5 flowers would be lit',
      'Turn the crystal on row 4, column 5 to lean right',
      'Turn the crystal on row 2, column 2 to lean left',
      'Turn the crystal on row 1, column 2 to lean right: 5 of 5 flowers would be lit',
    ];
    let s = r.initialState;
    const said = names.map((name, i) => {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}"; there are: ${labels(s).join(' | ')}`).toBeDefined();
      s = r.apply(s, pick!.move);
      return spokenState(r, s, r.status(s), i + 1, 'turns');
    });
    expect(said).toEqual([
      'Lit: 0 of 5 flowers. The beam leaves the pond on the left. 13 turns left.',
      'Lit: 0 of 5 flowers. The beam leaves the pond on the left. 12 turns left.',
      'Lit: 1 of 5 flowers. The beam leaves the pond at the front. 11 turns left.',
      'Lit: 1 of 5 flowers. The beam leaves the pond at the front. 10 turns left.',
      'Lit: 1 of 5 flowers. The beam stops at the rock on row 1, column 5. 9 turns left.',
      'Lit: 2 of 5 flowers. The beam leaves the pond at the back. 8 turns left.',
      'Lit: 2 of 5 flowers. The beam leaves the pond at the back. 7 turns left.',
      'Lit: 2 of 5 flowers. The beam leaves the pond at the back. 6 turns left.',
      'Solved in 9 turns!',
    ]);
  });

  it('a loss says where the beam was left, never the loss card\'s reason, and no count of turns', () => {
    for (const mirror of [0, 4]) {
      const toad = r.apply(r.initialState, { mirror });
      expect(r.status(toad).kind).toBe('lost');
      expect(spokenState(r, toad, r.status(toad), 1, 'turns')).toBe('Lit: 0 of 5 flowers. The beam hits the toad.');
    }
    let set = r.initialState;
    for (let i = 0; i < LAYOUT.maxTurns; i++) set = r.apply(set, { mirror: 1 });
    expect(r.status(set).kind).toBe('lost');
    expect(spokenState(r, set, r.status(set), 14, 'turns')).toBe('Lit: 0 of 5 flowers. The beam leaves the pond on the left.');
  });

  const { playing, ended } = positions();

  it('in every position, the map, the state line and every button are true to the puzzle', () => {
    expect(playing.length).toBeGreaterThan(4000);
    const faults: string[] = [];
    const where = (c: { c: number; r: number }) => `${c.r + 1},${c.c + 1}`;
    for (const s of playing) {
      const t = trace(s, LAYOUT);
      const p = hear(r.describeMap!(s));
      // The pond as heard is the pond as it is: every flower, crystal (with its lean), rock and the toad, and nothing else.
      const want = new Map<string, unknown>();
      LAYOUT.flowers.forEach((f, i) => want.set(where(f), { kind: 'flower', lit: t.lit.includes(i) }));
      LAYOUT.mirrors.forEach((m, i) => want.set(where(m), { kind: 'crystal', lean: s.tilts[i] === '/' ? 'right' : 'left' }));
      LAYOUT.rocks.forEach((k) => want.set(where(k), { kind: 'rock' }));
      want.set(where(LAYOUT.toad), { kind: 'toad' });
      if (JSON.stringify([...p.cells].sort()) !== JSON.stringify([...want].sort())) faults.push(`map at ${r.key(s)}`);
      // The beam's way as said is the beam's way: the same crystals in order, and the same flowers lit.
      if (p.path.crystals.join(' ') !== t.bounced.map((i) => where(LAYOUT.mirrors[i])).join(' ')) faults.push(`path at ${r.key(s)}: ${p.path.crystals}`);
      if (p.path.lit !== t.lit.length || p.path.of !== LAYOUT.flowers.length) faults.push(`lit at ${r.key(s)}`);
      // And the listener, working the beam out from the words, gets what the rules get.
      const heard = listen(p, leansOf(p));
      if (heard.lit.size !== t.lit.length || heard.end !== t.end) faults.push(`listener at ${r.key(s)}: ${heard.end} vs ${t.end}`);
      const line = spokenState(r, s, r.status(s), 1, 'turns');
      if (!line.startsWith(`Lit: ${t.lit.length} of 5 flowers. The beam `) || turnsLeft(line) !== LAYOUT.maxTurns - s.turns) faults.push(`line: ${line}`);
      if (line.length > 100 || /undefined|NaN|Oh no/.test(line)) faults.push(`line: ${line}`);
      // Each button names its crystal and the lean it would get, and, in the beam, what the turn would do.
      const l = labels(s);
      if (l.length !== LAYOUT.mirrors.length || new Set(l).size !== l.length) faults.push(`buttons at ${r.key(s)}`);
      for (const [i, c] of moveChoices(r, s).entries()) {
        const m = LAYOUT.mirrors[c.move.mirror];
        if (c.move.mirror !== i || BAR_WORDS.test(c.label)) faults.push(`button ${c.label}`);
        const name = `Turn the crystal on row ${m.r + 1}, column ${m.c + 1} to lean ${s.tilts[i] === '/' ? 'left' : 'right'}`;
        const after = r.apply(s, c.move);
        const ta = trace(after, LAYOUT);
        const tail = !t.bounced.includes(i) ? '' : ta.end === 'toad' ? ': the beam would hit the toad' : `: ${ta.lit.length} of 5 flowers would be lit`;
        if (c.label !== name + tail) faults.push(`button ${c.label}, wanted ${name + tail}`);
        // A crystal off the beam changes nothing the beam does; the list says nothing it would.
        if (!t.bounced.includes(i) && JSON.stringify(ta) !== JSON.stringify(t)) faults.push(`off-beam turn moved the beam at ${r.key(s)}`);
      }
      if (faults.length > 10) break;
    }
    expect(faults).toEqual([]);
  }, 60_000);

  it('every end is said: a win by the count, a loss by where the beam was left', () => {
    expect(ended.length).toBeGreaterThan(0);
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 9, 'turns');
      if (st.kind === 'won') expect(said).toBe('Solved in 9 turns!');
      else {
        expect(said).toBe(r.describeState!(s));
        expect(said).toMatch(/^Lit: \d of 5 flowers\. The beam [^.]+\.$/);
        expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
      }
    }
  });

  it('a listener wins it from the words alone: the map, the state line and the buttons\' names', () => {
    // The listener knows only the words: it plans on the pond it heard, and presses buttons by their names.
    const start = hear(r.describeMap!(r.initialState));
    const of = flowerCount(start);
    const budget = turnsLeft(r.describeState!(r.initialState));
    const crystals = [...leansOf(start).keys()];
    // Breadth first over which crystals to turn: each turn flips one lean; the toad must never be hit on the way.
    type Plan = { leans: Map<string, 'right' | 'left'>; turns: string[] };
    let frontier: Plan[] = [{ leans: leansOf(start), turns: [] }];
    const seen = new Set<string>([JSON.stringify([...leansOf(start)])]);
    let plan: Plan | undefined;
    for (let depth = 0; depth < budget && !plan; depth++) {
      const next: Plan[] = [];
      for (const p of frontier) {
        for (const c of crystals) {
          const leans = new Map(p.leans);
          leans.set(c, leans.get(c) === 'right' ? 'left' : 'right');
          const k = JSON.stringify([...leans]);
          if (seen.has(k)) continue;
          seen.add(k);
          const beam = listen(start, leans);
          if (beam.end === 'toad') continue;
          const q = { leans, turns: [...p.turns, c] };
          if (beam.lit.size === of) {
            plan = q;
            break;
          }
          next.push(q);
        }
        if (plan) break;
      }
      frontier = next;
    }
    expect(plan, 'a plan from the words').toBeDefined();
    expect(plan!.turns.length).toBe(moonbeamMaze.bestMoves);

    // Now play it, by the buttons' names alone, and check what is heard after each turn against the plan.
    let s = r.initialState;
    for (const [i, cell] of plan!.turns.entries()) {
      const [row, col] = cell.split(',');
      const pick = moveChoices(r, s).find((c) => c.label.startsWith(`Turn the crystal on row ${row}, column ${col} to lean `));
      expect(pick, `a button for the crystal on row ${row}, column ${col}`).toBeDefined();
      s = r.apply(s, pick!.move);
      const said = spokenState(r, s, r.status(s), i + 1, 'turns');
      if (i < plan!.turns.length - 1) {
        expect(said).toBe(`Lit: ${listen(start, leansOf(hear(r.describeMap!(s)))).lit.size} of 5 flowers. ${said.split('. ')[1]}. ${budget - i - 1} turns left.`);
        expect([...leansOf(hear(r.describeMap!(s)))]).toEqual([...leansOf(start)].map(([k, v]) => [k, plan!.turns.slice(0, i + 1).filter((t) => t === k).length % 2 ? (v === 'right' ? 'left' : 'right') : v]));
      } else expect(said).toBe(`Solved in ${i + 1} turns!`);
    }
    expect(r.status(s).kind).toBe('won');
  });

  it('the solver\'s winning moves are all on the list', () => {
    let s = r.initialState;
    for (const m of solve(r)!.moves) {
      const pick = moveChoices(r, s).find((c) => r.key(r.apply(s, c.move)) === r.key(r.apply(s, m)));
      expect(pick).toBeDefined();
      s = r.apply(s, pick!.move);
    }
    expect(r.status(s).kind).toBe('won');
  });
});
