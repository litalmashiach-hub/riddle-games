import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { BURROWS, LEAPS, START, colOf, count, has, index, rowOf, rules, type State } from './rules';

describe('Bunny Hop', () => {
  it('is solvable in the advertised number of leaps, and no fewer', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    // Fourteen bunnies, and every leap sends exactly one home: thirteen leaps leave one, never fewer or more.
    expect(level.bestMoves).toBe(13);
    let s = rules.initialState;
    for (const [i, m] of sol!.moves.entries()) {
      expect(rules.status(s).kind).toBe('playing');
      s = rules.apply(s, m);
      expect(count(s.bunnies)).toBe(14 - (i + 1));
    }
    expect(rules.status(s).kind).toBe('won');
  });

  it('starts with fourteen bunnies and the top burrow empty', () => {
    expect(BURROWS).toBe(15);
    expect(count(START)).toBe(14);
    expect(has(START, 0)).toBe(false);
    expect(rules.legalMoves(rules.initialState).map((m) => rules.describeMove(m, rules.initialState))).toEqual(['Leap from burrow 4 over 2 into 1', 'Leap from burrow 6 over 3 into 1']);
  });

  it('numbers the burrows row by row', () => {
    expect([0, 1, 2, 3, 5, 6, 10, 14].map(rowOf)).toEqual([0, 1, 1, 2, 2, 3, 4, 4]);
    expect([0, 1, 2, 3, 5, 6, 10, 14].map(colOf)).toEqual([0, 0, 1, 0, 2, 0, 0, 4]);
    expect(index(4, 4)).toBe(14);
  });

  it('allows the thirty-six leaps of the triangle: straight lines, over a neighbour', () => {
    expect(LEAPS).toHaveLength(36);
    for (const m of LEAPS) {
      const dr = rowOf(m.to) - rowOf(m.from);
      const dc = colOf(m.to) - colOf(m.from);
      expect([[0, 2], [0, -2], [2, 0], [-2, 0], [2, 2], [-2, -2]]).toContainEqual([dr, dc]);
      expect(rowOf(m.over) * 2).toBe(rowOf(m.from) + rowOf(m.to));
      expect(colOf(m.over) * 2).toBe(colOf(m.from) + colOf(m.to));
    }
  });

  it('a leap needs a bunny to leap over and an empty burrow to land in', () => {
    const s = rules.apply(rules.initialState, { from: 3, over: 1, to: 0 });
    expect(has(s.bunnies, 0)).toBe(true);
    expect(has(s.bunnies, 1)).toBe(false);
    expect(has(s.bunnies, 3)).toBe(false);
    for (const m of rules.legalMoves(s)) {
      expect(has(s.bunnies, m.from) && has(s.bunnies, m.over) && !has(s.bunnies, m.to)).toBe(true);
    }
    expect(rules.initialState.bunnies).toBe(START);
    // Each bunny is followed by the burrow it started in: 4 leapt to the top, 2 went home.
    expect(s.who.slice(0, 5)).toEqual([3, -1, 2, -1, 4]);
  });

  it('is lost when two or more are left and none can leap', () => {
    // The quickest way to get stuck, found by search: every position is tried, nearest first.
    const seen = new Set<number>([START]);
    let layer: State[] = [rules.initialState];
    let stuck: State | undefined;
    let leaps = 0;
    while (!stuck && layer.length) {
      leaps++;
      const next: State[] = [];
      for (const s of layer) {
        for (const m of rules.legalMoves(s)) {
          const t = rules.apply(s, m);
          if (seen.has(t.bunnies)) continue;
          seen.add(t.bunnies);
          if (rules.status(t).kind === 'lost') stuck ??= t;
          next.push(t);
        }
      }
      layer = next;
    }
    expect(stuck).toBeDefined();
    expect(rules.legalMoves(stuck!)).toEqual([]);
    const n = count(stuck!.bunnies);
    expect(n).toBe(14 - leaps);
    expect(n).toBeGreaterThan(1);
    expect(rules.status(stuck!)).toEqual({ kind: 'lost', reason: `No bunny can leap, and ${n} are still up. They are too far apart!` });
  });

  it('says where the bunnies are in few words', () => {
    expect(rules.describeState!(rules.initialState)).toBe('14 bunnies up. Empty burrow: 1.');
    const s = rules.apply(rules.initialState, { from: 3, over: 1, to: 0 });
    expect(rules.describeState!(s)).toBe('13 bunnies up. Empty burrows: 2 and 4.');
    expect(rules.describeState!({ bunnies: 0b100000000010001, who: [] })).toBe('3 bunnies up, in burrows 1, 5 and 15.');
    expect(rules.describeState!({ bunnies: 1 << 12, who: [] })).toBe('1 bunny up, in burrow 13.');
  });
});
