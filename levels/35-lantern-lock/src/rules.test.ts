import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { LANTERNS, canSwitch, rules, whyNot, type State } from './rules';

const lit = (text: string) => [...text].map((c) => c === '1');

describe('Lantern Lock', () => {
  it('is solvable in the advertised number of switches, and no fewer', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBe(21);
    const end = sol!.moves.reduce((s, m) => rules.apply(s, m), rules.initialState);
    expect(end.lit).toEqual([true, true, true, true, true]);
    expect(rules.status(end).kind).toBe('won');
  });

  it('is one long path: every position has at most two switches, and all 32 are joined in a line', () => {
    // Walk on from the start, never going straight back: the walk passes the win after 21 switches and ends after 31.
    let prev: string | null = null;
    let s: State = rules.initialState;
    const walk = [rules.key(s)];
    for (;;) {
      const moves = rules.legalMoves(s);
      expect(moves.length).toBeGreaterThanOrEqual(1);
      expect(moves.length).toBeLessThanOrEqual(2);
      const on = moves.map((m) => rules.apply(s, m)).find((t) => rules.key(t) !== prev);
      if (!on) break;
      prev = rules.key(s);
      s = on;
      walk.push(rules.key(s));
    }
    expect(walk).toHaveLength(2 ** LANTERNS);
    expect(new Set(walk).size).toBe(2 ** LANTERNS);
    expect(walk[0]).toBe('00000');
    expect(walk.indexOf('11111')).toBe(21);
    expect(walk[walk.length - 1]).toBe('00001');
  });

  it('the first lantern can always be switched; another only behind one lit lantern with all before it dark', () => {
    expect(rules.legalMoves(rules.initialState)).toEqual([{ i: 0 }]);
    expect(canSwitch(lit('10000'), 1)).toBe(true);
    expect(canSwitch(lit('10000'), 2)).toBe(false);
    expect(canSwitch(lit('11000'), 2)).toBe(false);
    expect(canSwitch(lit('01000'), 2)).toBe(true);
    expect(canSwitch(lit('01100'), 2)).toBe(true);
    expect(canSwitch(lit('00010'), 4)).toBe(true);
    expect(canSwitch(lit('10010'), 4)).toBe(false);
    expect(rules.legalMoves({ lit: lit('01100') })).toEqual([{ i: 0 }, { i: 2 }]);
  });

  it('a switch lights a dark lantern and puts out a lit one, and leaves the others alone', () => {
    const s = rules.apply(rules.initialState, { i: 0 });
    expect(s.lit).toEqual(lit('10000'));
    expect(rules.apply(s, { i: 0 }).lit).toEqual(lit('00000'));
    expect(rules.apply(s, { i: 1 }).lit).toEqual(lit('11000'));
    expect(rules.initialState.lit).toEqual(lit('00000'));
  });

  it('cannot be lost', () => {
    const seen = new Set<string>();
    const todo = [rules.initialState];
    while (todo.length) {
      const s = todo.pop()!;
      if (seen.has(rules.key(s))) continue;
      seen.add(rules.key(s));
      expect(rules.status(s).kind).not.toBe('lost');
      if (rules.status(s).kind === 'playing') for (const m of rules.legalMoves(s)) todo.push(rules.apply(s, m));
    }
    // Every position up to the win; the ten beyond it on the line are never reached, as the level ends there.
    expect(seen.size).toBe(22);
  });

  it('says why a lantern only rattles', () => {
    expect(whyNot(lit('00000'), 1)).toBe('The lantern on its left must be lit');
    expect(whyNot(lit('11000'), 2)).toBe('The first lantern must be dark');
    expect(whyNot(lit('10100'), 3)).toBe('The first lantern must be dark');
    expect(whyNot(lit('01010'), 4)).toBe('The second lantern must be dark');
    expect(whyNot(lit('00100'), 4)).toBe('The lantern on its left must be lit');
  });

  it('gives a hint a player can follow', () => {
    expect(rules.describeMove({ i: 0 }, rules.initialState)).toBe('Light the first lantern');
    expect(rules.describeMove({ i: 0 }, { lit: lit('10000') })).toBe('Put out the first lantern');
    expect(rules.describeState!({ lit: lit('10100') })).toBe('From the left: lit, dark, lit, dark, dark.');
  });
});
