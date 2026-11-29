import { solve } from '@riddle/engine';
import wolfTwoSheep from '@riddle/level-01-wolf-two-sheep';
import { describe, expect, it } from 'vitest';
import { LEVELS } from './levels';
import { hasMovesList, moveChoices, spokenState } from './movesList';

const rules = wolfTwoSheep.rules;
const labels = (s: unknown) => moveChoices(rules, s).map((c) => c.label);

describe('the moves list (level 1)', () => {
  it('names each move once, in words that sound like no other button on the screen', () => {
    // The two sheep are one button: either one leads to the same position.
    expect(labels(rules.initialState)).toEqual(['Cross alone', 'Take the wolf across', 'Take a sheep across']);
    const there = rules.apply(rules.initialState, { passenger: 'wolf' });
    expect(labels(there)).toEqual(['Cross back alone', 'Bring the wolf back']);
    // Never the scene's own button's name, "Row across" or "Row back", nor one of the bottom bar's.
    for (const l of [...labels(rules.initialState), ...labels(there)]) expect(l).not.toMatch(/^(Row|Undo|Redo|Restart|Hint)\b/);
  });

  it('says who is on each bank, short enough to hear after every move', () => {
    expect(rules.describeState!(rules.initialState)).toBe('Near bank: the boat, the wolf and both sheep. Far bank: nobody.');
    const s = rules.apply(rules.initialState, { passenger: 'wolf' });
    expect(rules.describeState!(s)).toBe('Near bank: both sheep. Far bank: the boat and the wolf.');
  });

  it('wins level 1 by its own buttons alone, and every state line along the way is short', () => {
    let state = rules.initialState;
    const sol = solve(rules)!;
    for (const m of sol.moves) {
      // The move is on the list, under the words of the move the solver made.
      const pick = moveChoices(rules, state).find((c) => rules.key(rules.apply(state, c.move)) === rules.key(rules.apply(state, m)));
      expect(pick, `a button for ${rules.describeMove(m, state)}`).toBeDefined();
      state = rules.apply(state, pick!.move);
      const said = spokenState(rules, state, rules.status(state), 0, 'crossings');
      expect(said.length, said).toBeLessThanOrEqual(80);
    }
    expect(rules.status(state).kind).toBe('won');
    expect(spokenState(rules, state, rules.status(state), 7, 'crossings')).toBe('Solved in 7 crossings!');
  });

  it('says how a loss came about', () => {
    const s = rules.apply(rules.initialState, { passenger: 'sheepA' });
    expect(spokenState(rules, s, rules.status(s), 1, 'crossings')).toBe('Oh no! Near bank: the wolf and a sheep. Far bank: the boat and a sheep.');
  });

  it('every button of level 1, in every position, has words of its own', () => {
    const seen = new Set<string>();
    const todo = [rules.initialState];
    while (todo.length) {
      const s = todo.pop()!;
      if (seen.has(rules.key(s)) || rules.status(s).kind !== 'playing') continue;
      seen.add(rules.key(s));
      const l = labels(s);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      for (const m of rules.legalMoves(s)) todo.push(rules.apply(s, m));
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it('is on the levels that have been looked at, and no other', () => {
    expect(LEVELS.filter((e) => e.level && hasMovesList(e.level.rules)).map((e) => e.number)).toEqual([1, 8, 10, 13, 14, 23]);
  });
});
