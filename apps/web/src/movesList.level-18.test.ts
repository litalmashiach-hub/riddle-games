import { solve, type RiddleRules } from '@riddle/engine';
import logJam from '@riddle/level-18-log-jam';
import { type Move, type State } from '@riddle/level-18-log-jam/rules';
import timberTangle from '@riddle/level-27-timber-tangle';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 18, Log Jam, and level 27, Timber Tangle, which shares its rules (see movesList.test.ts
 * for level 1). A button names the log, the way it slides, how far and the cells it ends on; the line after each
 * move says where the raft is, what lies between it and the gap, and the slides left; the map says the whole pond.
 * The words are held by hand, then read back by a listener written here, apart from the game, that knows only the
 * rules card and the map's first two lines, and wins each level from the words alone.
 */

const SIZE = 6;
const ROW = 2; // the raft's row, as the map's second line says: "row 3"
const BAR_WORDS = /^(Undo|Redo|Restart|Hint)\b/;

// ---- A listener: what a player can know from the words alone. ----

interface Log {
  name: string;
  axis: 'h' | 'v';
  line: number;
  len: number;
  /** Its first cell along its line, from 0. */
  at: number;
}

/** "columns 2 and 3" or "rows 4 to 6": the first cell (from 0) and the length. */
function hearSpan(words: string, axis: 'h' | 'v'): { at: number; len: number } {
  const m = words.match(/^(columns|rows) (\d) (and|to) (\d)$/);
  expect(m, words).not.toBeNull();
  expect(m![1], words).toBe(axis === 'h' ? 'columns' : 'rows');
  const a = Number(m![2]);
  const b = Number(m![4]);
  expect(m![3], words).toBe(b - a === 1 ? 'and' : 'to');
  return { at: a - 1, len: b - a + 1 };
}

/** A name says which way a log lies and on which line: "the back log in column 6", "the long log in row 1". */
function hearName(name: string): { axis: 'h' | 'v'; line: number; len?: number } {
  if (name === 'the duck raft') return { axis: 'h', line: ROW };
  const m = name.match(/^the ((?:left|right|back|front|middle) )?(long )?log in (row|column) (\d)$/);
  expect(m, name).not.toBeNull();
  return { axis: m![3] === 'row' ? 'h' : 'v', line: Number(m![4]) - 1, len: m![2] ? 3 : 2 };
}

/** Reads the map's piece lines ("The log in column 2: rows 5 and 6.") into the pond. */
function hearPond(map: string[]): Log[] {
  const logs = map.slice(2 + SIZE).map((line) => {
    const m = line.match(/^(.+): (.+)\.$/);
    expect(m, line).not.toBeNull();
    const name = m![1][0].toLowerCase() + m![1].slice(1);
    const { axis, line: ln, len } = hearName(name);
    const span = hearSpan(m![2], axis);
    if (len) expect(span.len, line).toBe(len);
    return { name, axis, line: ln, ...span };
  });
  expect(new Set(logs.map((l) => l.name)).size).toBe(logs.length);
  return logs;
}

const cellsOf = (l: Log, at = l.at) => Array.from({ length: l.len }, (_, k) => (l.axis === 'h' ? [l.line, at + k] : [at + k, l.line]));
function gridOf(logs: Log[]): (Log | null)[] {
  const g: (Log | null)[] = new Array(SIZE * SIZE).fill(null);
  for (const l of logs) for (const [r, c] of cellsOf(l)) {
    expect(g[r * SIZE + c], `${l.name} overlaps`).toBeNull();
    g[r * SIZE + c] = l;
  }
  return g;
}

/** The rows of the map, as the listener would say them from its own pond. */
function rowsOf(logs: Log[]): string[] {
  const g = gridOf(logs);
  return Array.from({ length: SIZE }, (_, r) => {
    const runs: string[] = [];
    for (let c = 0; c < SIZE; ) {
      let e = c;
      while (e + 1 < SIZE && g[r * SIZE + e + 1] === g[r * SIZE + c]) e++;
      runs.push(`${e === c ? `column ${c + 1}` : `columns ${c + 1} ${e === c + 1 ? 'and' : 'to'} ${e + 1}`}, ${g[r * SIZE + c]?.name ?? 'open water'}`);
      c = e + 1;
    }
    const end = r === 0 ? ', at the back' : r === SIZE - 1 ? ', at the front' : r === ROW ? ', the gap at its right end' : '';
    return `Row ${r + 1}${end}: ${runs.join('; ')}.`;
  });
}

/** The rules card: a log slides any distance along its line, never through another. One button per slide. */
function slides(logs: Log[]): { log: number; to: number; label: string }[] {
  const g = gridOf(logs);
  const out: { log: number; to: number; label: string }[] = [];
  logs.forEach((l, i) => {
    for (const d of [-1, 1]) {
      for (let to = l.at + d; to >= 0 && to + l.len <= SIZE; to += d) {
        const lead = d < 0 ? to : to + l.len - 1;
        const [r, c] = l.axis === 'h' ? [l.line, lead] : [lead, l.line];
        if (g[r * SIZE + c]) break;
        const dir = l.axis === 'h' ? (d > 0 ? 'right' : 'left') : d > 0 ? 'down' : 'up';
        const unit = l.axis === 'h' ? 'columns' : 'rows';
        const span = l.len === 2 ? `${unit} ${to + 1} and ${to + 2}` : `${unit} ${to + 1} to ${to + l.len}`;
        out.push({ log: i, to, label: `Slide ${l.name} ${dir} ${Math.abs(to - l.at)}, to ${span}` });
      }
    }
  });
  return out;
}

/** The line after a move, as the listener would say it. */
function lineOf(logs: Log[], left: number): string {
  const raft = logs.find((l) => l.name === 'the duck raft')!;
  const g = gridOf(logs);
  const inWay: string[] = [];
  for (let c = raft.at + 2; c < SIZE; c++) {
    const l = g[ROW * SIZE + c];
    if (l && !inWay.includes(l.name)) inWay.push(l.name);
  }
  const way = inWay.length ? ` Between it and the gap: ${inWay.length < 2 ? inWay[0] : `${inWay.slice(0, -1).join(', ')} and ${inWay.at(-1)}`}.` : ' Nothing lies between it and the gap.';
  return `The raft is on columns ${raft.at + 1} and ${raft.at + 2} of row 3.${raft.at === SIZE - 2 ? '' : way}${left > 0 ? ` ${left} ${left === 1 ? 'slide' : 'slides'} left.` : ''}`;
}
const pondKey = (logs: Log[]) => logs.map((l) => l.at).join(',');
const moved = (logs: Log[], i: number, to: number) => logs.map((l, k) => (k === i ? { ...l, at: to } : l));

/** The listener's own search, on its own pond: the fewest slides that bring the raft to the gap. */
function plan(start: Log[]): string[] {
  const raft = start.findIndex((l) => l.name === 'the duck raft');
  const back = new Map<string, { from: string; label: string; pond: Log[] }>([[pondKey(start), { from: '', label: '', pond: start }]]);
  let frontier = [start];
  while (frontier.length) {
    const next: Log[][] = [];
    for (const p of frontier) {
      if (p[raft].at === SIZE - 2) {
        const path: string[] = [];
        for (let k = pondKey(p); back.get(k)!.from !== ''; k = back.get(k)!.from) path.unshift(back.get(k)!.label);
        return path;
      }
      for (const s of slides(p)) {
        const q = moved(p, s.log, s.to);
        if (back.has(pondKey(q))) continue;
        back.set(pondKey(q), { from: pondKey(p), label: s.label, pond: q });
        next.push(q);
      }
    }
    frontier = next;
  }
  throw new Error('the listener found no way out');
}

// ---- The game's side. ----

function reachable(r: RiddleRules<State, Move>): State[] {
  const seen = new Set([r.key(r.initialState)]);
  const out: State[] = [];
  let frontier = [r.initialState];
  while (frontier.length) {
    const next: State[] = [];
    for (const s of frontier) {
      out.push(s);
      if (r.status(s).kind !== 'playing') continue;
      for (const m of r.legalMoves(s)) {
        const t = r.apply(s, m);
        if (seen.has(r.key(t))) continue;
        seen.add(r.key(t));
        next.push(t);
      }
    }
    frontier = next;
  }
  return out;
}

describe('the moves list (level 18)', () => {
  const r = logJam.rules as RiddleRules<State, Move>;

  it('says the raft, what is in its way and the slides left, in words written out by hand', () => {
    expect(r.describeState!(r.initialState)).toBe(
      'The raft is on columns 1 and 2 of row 3. Between it and the gap: the long log in column 3, the long log in column 5 and the back log in column 6. 50 slides left.',
    );
    expect(moveChoices(r, r.initialState).map((c) => c.label)).toEqual([
      'Slide the log in column 2 up 1, to rows 4 and 5',
      'Slide the back log in column 6 up 1, to rows 1 and 2',
      'Slide the front log in column 6 down 1, to rows 5 and 6',
      'Slide the log in column 1 down 1, to rows 5 and 6',
      'Slide the long log in column 5 down 1, to rows 3 to 5',
      'Slide the long log in column 5 down 2, to rows 4 to 6',
      'Slide the log in row 5 right 1, to columns 4 and 5',
      'Slide the right log in row 1 right 1, to columns 5 and 6',
      'Slide the left log in row 1 left 1, to columns 1 and 2',
      'Slide the log in row 6 right 1, to columns 4 and 5',
      'Slide the log in row 6 right 2, to columns 5 and 6',
    ]);
    const map = r.describeMap!(r.initialState);
    expect(map.slice(0, 2)).toEqual([
      'The pond has 6 rows, from row 1 at the back to row 6 at the front, and 6 columns, from left to right. Up is toward the back.',
      "The gap in the bank is at the right end of row 3, the raft's row. Logs across a row slide left and right; logs along a column slide up and down.",
    ]);
    expect(map[2 + ROW]).toBe(
      'Row 3, the gap at its right end: columns 1 and 2, the duck raft; column 3, the long log in column 3; column 4, open water; column 5, the long log in column 5; column 6, the back log in column 6.',
    );
    expect(map).toContain('The long log in column 5: rows 2 to 4.');
  });

  it('a loss says only where the raft was left, with no count and never the loss card\'s reason', () => {
    // Slide one log back and forth until Dottie's patience runs out.
    let s = r.initialState;
    while (r.status(s).kind === 'playing') s = r.apply(s, { piece: 1, to: s.pos[1] === 4 ? 3 : 4 });
    const st = r.status(s);
    expect(st.kind).toBe('lost');
    const said = spokenState(r, s, st, s.moves, 'slides');
    expect(said).toBe('The raft is on columns 1 and 2 of row 3. Between it and the gap: the long log in column 3, the long log in column 5 and the back log in column 6.');
    expect(said).not.toContain(st.kind === 'lost' ? st.reason : '?');
    expect(spokenState(r, s, { kind: 'won' }, 20, 'slides')).toBe('Solved in 20 slides!');
  });
});

describe.each([
  ['level 18', logJam],
  ['level 27', timberTangle],
])('the moves list (%s)', (_, level) => {
  const r = level.rules as RiddleRules<State, Move>;

  it('every position has buttons of their own, and across 1,400 positions the map, the line and every button are true to the pond', () => {
    const faults: string[] = [];
    let most = 0;
    // Every position is read for its buttons; the listener reads back about 1,500 of them, spread evenly
    // from the start outward, to keep the test under half a minute.
    const all = reachable(r).filter((s) => r.status(s).kind === 'playing');
    const stride = Math.ceil(all.length / 1500);
    for (const [n, s] of all.entries()) {
      const names = moveChoices(r, s).map((c) => c.label);
      most = Math.max(most, names.length);
      if (new Set(names).size !== names.length) faults.push(`two buttons alike at ${r.key(s)}`);
      if (n % stride) continue;
      const map = r.describeMap!(s);
      const pond = hearPond(map);
      if (map.slice(2, 2 + SIZE).join('|') !== rowsOf(pond).join('|')) faults.push(`rows at ${r.key(s)}`);
      const left = Number(r.describeState!(s).match(/(\d+) slides? left\.$/)?.[1] ?? 0);
      if (r.describeState!(s) !== lineOf(pond, left)) faults.push(`line at ${r.key(s)}`);
      const labels = moveChoices(r, s).map((c) => c.label);
      if (labels.slice().sort().join('|') !== slides(pond).map((x) => x.label).sort().join('|')) faults.push(`buttons at ${r.key(s)}`);
      for (const l of labels) {
        if (BAR_WORDS.test(l)) faults.push(`bar word: ${l}`);
        if (l.length > 60) faults.push(`long: ${l}`);
      }
      // Every button does what it says.
      for (const c of moveChoices(r, s)) {
        const said = slides(pond).find((x) => x.label === c.label);
        // The map lists the pieces in the game's own order, so the listener's pond lines up with the game's.
        if (said && r.apply(s, c.move).pos.join(',') !== pondKey(moved(pond, said.log, said.to))) faults.push(`does not do ${c.label}`);
      }
    }
    expect(faults.slice(0, 10)).toEqual([]);
    // Up to 18 buttons in a position: a lot to swipe through, but each says its own log, way and cells.
    expect(most).toBeLessThanOrEqual(18);
  }, 120_000);

  it('a listener wins it from the words alone, in the fewest slides', () => {
    let s = r.initialState;
    const steps = plan(hearPond(r.describeMap!(s)));
    expect(steps.length).toBe(level.bestMoves);
    let left = Number(r.describeState!(s).match(/(\d+) slides left\.$/)![1]);
    for (const label of steps) {
      const choice = moveChoices(r, s).find((c) => c.label === label);
      expect(choice, label).toBeDefined();
      s = r.apply(s, choice!.move);
      left--;
      const st = r.status(s);
      if (st.kind === 'playing') expect(r.describeState!(s)).toBe(lineOf(hearPond(r.describeMap!(s)), left));
      else expect(st.kind).toBe('won');
    }
    expect(r.status(s).kind).toBe('won');
    expect(solve(r)!.moves.length).toBe(steps.length);
  }, 60_000);
});
