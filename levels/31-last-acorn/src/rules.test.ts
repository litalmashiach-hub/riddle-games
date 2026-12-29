import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { ACORNS, START, left, nimSum, nutkinTakes, rules, type Move, type State } from './rules';

const play = (moves: Move[], from: State = rules.initialState) => moves.reduce((s, m) => rules.apply(s, m), from);

/** Every position that can come up, by walking every turn from the start. */
function reachable(): State[] {
  const seen = new Map<string, State>([[rules.key(rules.initialState), rules.initialState]]);
  const todo = [rules.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (rules.status(s).kind !== 'playing') continue;
    for (const m of rules.legalMoves(s)) {
      const t = rules.apply(s, m);
      if (seen.has(rules.key(t))) continue;
      seen.set(rules.key(t), t);
      todo.push(t);
    }
  }
  return [...seen.values()];
}

describe('The Last Acorn', () => {
  it('is won in the advertised number of turns, and no fewer', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBe(6);
    expect(rules.status(play(sol!.moves)).kind).toBe('won');
    // No shorter way: every line of five turns or fewer is tried, and none wins.
    let layer = [rules.initialState];
    for (let turn = 1; turn < level.bestMoves; turn++) {
      layer = layer.flatMap((s) => (rules.status(s).kind === 'playing' ? rules.legalMoves(s).map((m) => rules.apply(s, m)) : []));
      expect(layer.some((s) => rules.status(s).kind === 'won'), `a win in ${turn} turns`).toBe(false);
    }
  });

  it('starts with twelve acorns in rows of three, four and five, and a first turn that can win', () => {
    expect(START).toEqual([3, 4, 5]);
    expect(ACORNS).toBe(12);
    expect(nimSum(START)).not.toBe(0);
    expect(rules.legalMoves(rules.initialState)).toHaveLength(12);
  });

  it('only one first take keeps the win: two from the top row', () => {
    const winning = rules.legalMoves(rules.initialState).filter((m) => solve(rules, rules.apply(rules.initialState, m)));
    expect(winning).toEqual([{ row: 0, take: 2 }]);
  });

  it('Nutkin never misses a winning answer, and after a slip of yours no win is left', () => {
    for (const s of reachable()) {
      if (rules.status(s).kind !== 'playing') continue;
      for (const m of rules.legalMoves(s)) {
        const mine = s.rows.map((n, r) => (r === m.row ? n - m.take : n));
        if (left(mine) === 0) continue;
        const answer = nutkinTakes(mine);
        expect(answer.take).toBeGreaterThan(0);
        expect(answer.take).toBeLessThanOrEqual(mine[answer.row]);
        const after = rules.apply(s, m);
        // You left him a winning position: he takes it, and from there you can't win.
        if (nimSum(mine) !== 0) {
          expect(nimSum(after.rows)).toBe(0);
          expect(solve(rules, after)).toBeNull();
        } else {
          // You left him a hopeless one: he nibbles one acorn off the longest row, and you can still win.
          expect(answer).toEqual({ row: mine.indexOf(Math.max(...mine)), take: 1 });
          expect(solve(rules, after)).not.toBeNull();
        }
      }
    }
  });

  it('is lost when Nutkin takes the last acorn', () => {
    // Take the whole bottom row: Nutkin evens the other two, and whatever you do he gets the last one.
    const s = play([{ row: 2, take: 5 }, { row: 1, take: 3 }]);
    expect(s.rows).toEqual([0, 0, 0]);
    expect(s.last?.nutkin).toEqual({ row: 0, take: 3 });
    expect(rules.status(s)).toEqual({ kind: 'lost', reason: 'Nutkin took the last acorn and stuffed it in his cheek. Cheeky!' });
  });

  it('every line of play ends, in a win or a loss, and never takes more acorns than there are', () => {
    const all = reachable();
    expect(all.length).toBeGreaterThan(50);
    for (const s of all) {
      expect(s.rows.every((n, r) => n >= 0 && n <= START[r])).toBe(true);
      if (left(s.rows) === 0) expect(rules.status(s).kind).not.toBe('playing');
      else expect(rules.legalMoves(s).length).toBe(left(s.rows));
    }
    expect(all.some((s) => rules.status(s).kind === 'won')).toBe(true);
    expect(all.some((s) => rules.status(s).kind === 'lost')).toBe(true);
  });

  it('never changes the state it is given', () => {
    const s = rules.initialState;
    rules.apply(s, { row: 0, take: 2 });
    expect(s).toEqual({ rows: [3, 4, 5], last: null });
  });

  it('gives a hint a player can follow, and says what Nutkin did', () => {
    expect(rules.describeMove({ row: 0, take: 2 }, rules.initialState)).toBe('Take 2 acorns from the top row');
    expect(rules.describeMove({ row: 1, take: 1 }, rules.initialState)).toBe('Take 1 acorn from the middle row');
    expect(rules.describeMove({ row: 2, take: 5 }, rules.initialState)).toBe('Take the whole bottom row');
    expect(rules.describeState!(rules.initialState)).toBe('Top row: 3. Middle row: 4. Bottom row: 5.');
    expect(rules.describeState!(play([{ row: 0, take: 2 }]))).toBe('Nutkin took 1 from the bottom row. Top row: 1. Middle row: 4. Bottom row: 4.');
  });
});
