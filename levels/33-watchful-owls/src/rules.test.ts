import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { FIXED, OWLS, SIZE, cellName, rules, sees, type State } from './rules';

/** Every way to seat five owls that don't see each other, by trying each column in each row. */
function seatings(): number[][] {
  const out: number[][] = [];
  const place = (row: number, cells: number[]) => {
    if (row === SIZE) return void out.push(cells);
    for (let col = 0; col < SIZE; col++) {
      const cell = row * SIZE + col;
      if (cells.every((c) => !sees(c, cell))) place(row + 1, [...cells, cell]);
    }
  };
  place(0, []);
  return out;
}

describe('Five Watchful Owls', () => {
  it('is solvable in the advertised number of moves, and no fewer', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    // Four owls are missing, and a move seats one at most.
    expect(level.bestMoves).toBe(OWLS - 1);
    const end = sol!.moves.reduce((s, m) => rules.apply(s, m), rules.initialState);
    expect(rules.status(end).kind).toBe('won');
    for (const a of end.owls) for (const b of end.owls) expect(sees(a, b)).toBe(false);
  });

  it('has ten seatings on an empty field, and two with Grandpa Hoot where he sleeps', () => {
    const all = seatings();
    expect(all).toHaveLength(10);
    const withHoot = all.filter((cells) => cells.includes(FIXED));
    expect(withHoot.map((cells) => cells.map(cellName).join(' '))).toEqual(['D1 A2 C3 E4 B5', 'E1 C2 A3 D4 B5']);
    expect(withHoot).toHaveLength(2);
    expect(cellName(FIXED)).toBe('B5');
  });

  it('an owl sees along its row, its column and both diagonals, and not itself', () => {
    const from = 2 * SIZE + 2; // C3, the middle
    const seen = Array.from({ length: SIZE * SIZE }, (_, c) => c).filter((c) => sees(from, c)).map(cellName);
    expect(seen).toEqual(['A1', 'C1', 'E1', 'B2', 'C2', 'D2', 'A3', 'B3', 'D3', 'E3', 'B4', 'C4', 'D4', 'A5', 'C5', 'E5']);
    expect(sees(from, from)).toBe(false);
  });

  it('offers only stumps that no owl watches, and never lifts Grandpa Hoot', () => {
    const first = rules.legalMoves(rules.initialState).map((m) => cellName(m.cell));
    expect(first).toEqual(['A1', 'C1', 'D1', 'E1', 'A2', 'C2', 'D2', 'A3', 'C3', 'E3', 'D4', 'E4']);
    const s = rules.apply(rules.initialState, { cell: 3 });
    expect(s.owls).toEqual([3, FIXED]);
    const next = rules.legalMoves(s).map((m) => rules.describeMove(m, s));
    expect(next).toEqual(['Lift the owl off D1', 'Seat an owl on A2', 'Seat an owl on A3', 'Seat an owl on C3', 'Seat an owl on E3', 'Seat an owl on E4']);
  });

  it('lifting an owl puts things back, and costs a move', () => {
    const s = rules.apply(rules.initialState, { cell: 0 });
    expect(rules.apply(s, { cell: 0 })).toEqual(rules.initialState);
    expect(rules.initialState).toEqual({ owls: [FIXED] });
  });

  it('can always be finished: from every position there is a way to win', () => {
    const seen = new Set<string>();
    const todo: State[] = [rules.initialState];
    let dead = 0;
    while (todo.length) {
      const s = todo.pop()!;
      if (seen.has(rules.key(s))) continue;
      seen.add(rules.key(s));
      if (rules.status(s).kind !== 'playing') continue;
      if (!solve(rules, s)) dead++;
      for (const m of rules.legalMoves(s)) todo.push(rules.apply(s, m));
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(dead).toBe(0);
  });

  it('gives a hint a player can follow', () => {
    expect(rules.describeMove({ cell: 3 }, rules.initialState)).toBe('Seat an owl on D1');
    expect(rules.describeState!(rules.initialState)).toBe('Grandpa Hoot on B5. No other owl yet. 12 stumps are unwatched.');
    expect(rules.describeState!(rules.apply(rules.initialState, { cell: 3 }))).toBe('Grandpa Hoot on B5. An owl on D1. 5 stumps are unwatched.');
  });
});
