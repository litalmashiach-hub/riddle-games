import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { MAX_MOVES, SLOTS, START, carry, gapAt, isSorted, kindOf, rowText as text, rules, type Slot, type State } from './rules';

/** A row from its picture: O a pumpkin, I a pear, _ an empty place. The things are numbered as they come. */
const row = (picture: string): Slot[] => {
  let pumpkins = 0;
  let pears = 0;
  return [...picture].map((c) => (c === '_' ? null : c === 'O' ? 2 * pumpkins++ : 2 * pears++ + 1));
};

describe('Pumpkin Shuffle', () => {
  it('is solvable in the advertised number of moves, and no fewer', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBe(4);
    const end = sol!.moves.reduce((s, m) => rules.apply(s, m), rules.initialState);
    expect(rules.status(end).kind).toBe('won');
    // No fewer: every row that three moves can make is tried, and none is sorted.
    let layer = [START];
    for (let n = 1; n < 4; n++) {
      layer = layer.flatMap((r) => rules.legalMoves({ row: r, moves: 0 }).map((m) => carry(r, m.at)));
      expect(layer.some(isSorted), `sorted in ${n} moves`).toBe(false);
    }
  });

  it("Tait's own four moves win it", () => {
    let s: State = rules.initialState;
    const seen = [text(s.row)];
    for (const at of [1, 4, 7, 0]) {
      s = rules.apply(s, { at });
      seen.push(text(s.row));
    }
    expect(seen).toEqual(['OIOIOIOI__', 'O__IOIOIIO', 'OOII__OIIO', 'OOIIIIO__O', '__IIIIOOOO']);
    expect(isSorted(s.row)).toBe(true);
    expect(s.moves).toBe(4);
  });

  it('carries two neighbours into the gap without swapping them', () => {
    expect(text(carry(row('OIOIOIOI__'), 1))).toBe('O__IOIOIIO');
    expect(text(carry(row('O__IOIOIIO'), 4))).toBe('OOII__OIIO');
    expect(gapAt(row('O__IOIOIIO'))).toBe(1);
    expect(START).toHaveLength(SLOTS);
    // The start is untouched.
    expect(text(START)).toBe('OIOIOIOI__');
    expect([0, 1, 6, 7].map(kindOf)).toEqual(['pumpkin', 'pear', 'pumpkin', 'pear']);
  });

  it('there is always exactly one gap, two places wide', () => {
    const seen = new Set<string>();
    const todo = [START];
    while (todo.length) {
      const r = todo.pop()!;
      if (seen.has(text(r))) continue;
      seen.add(text(r));
      expect(r.filter((c) => c === null)).toHaveLength(2);
      expect(gapAt(r)).toBeGreaterThanOrEqual(0);
      for (const m of rules.legalMoves({ row: r, moves: 0 })) todo.push(carry(r, m.at));
    }
    expect(seen.size).toBeGreaterThan(100);
  });

  it('offers every pair of neighbours, and only those', () => {
    expect(rules.legalMoves(rules.initialState).map((m) => m.at)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(rules.legalMoves({ row: row('O__IOIOIIO'), moves: 1 }).map((m) => m.at)).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('knows a sorted row: four and four, shoulder to shoulder, wherever the gap is', () => {
    expect(isSorted(row('IIIIOOOO__'))).toBe(true);
    expect(isSorted(row('__OOOOIIII'))).toBe(true);
    expect(isSorted(row('OOOO__IIII'))).toBe(false);
    expect(isSorted(row('OOIIOOII__'))).toBe(false);
    expect(isSorted(START)).toBe(false);
  });

  it('loses when Nutkin nods off', () => {
    let s = rules.initialState;
    // Back and forth: the pair from the left end into the gap, and back again.
    for (let i = 0; i < MAX_MOVES; i++) {
      expect(rules.status(s).kind).toBe('playing');
      s = rules.apply(s, { at: i % 2 === 0 ? 0 : 8 });
    }
    expect(text(s.row)).toBe(text(START));
    expect(rules.status(s)).toEqual({ kind: 'lost', reason: 'After 10 moves Nutkin had eaten all his snacks and nodded off. Zzz!' });
  });

  it('still counts a win on the very last move', () => {
    let s = rules.initialState;
    for (let i = 0; i < MAX_MOVES - 4; i++) s = rules.apply(s, { at: i % 2 === 0 ? 0 : 8 });
    expect(text(s.row)).toBe(text(START));
    for (const at of [1, 4, 7, 0]) s = rules.apply(s, { at });
    expect(s.moves).toBe(MAX_MOVES);
    expect(rules.status(s).kind).toBe('won');
  });

  it('gives a hint a player can follow', () => {
    expect(rules.describeMove({ at: 1 }, rules.initialState)).toBe('Move the pear and the pumpkin from places 2 and 3 into the gap');
    expect(rules.describeMove({ at: 7 }, { row: row('O__IOIOIIO'), moves: 1 })).toBe('Move the two pears from places 8 and 9 into the gap');
    expect(rules.describeState!(rules.initialState)).toBe('From the left: pumpkin, pear, pumpkin, pear, pumpkin, pear, pumpkin, pear, gap, gap. 10 moves left.');
  });
});
