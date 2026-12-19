import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { canMove, rules } from './rules';

describe('Tower of Hanoi', () => {
  it('is solvable in the advertised number of moves', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBe(15);
  });

  it('never offers a bigger disc onto a smaller one', () => {
    const s = rules.apply(rules.initialState, { from: 0, to: 1 });
    expect(canMove(s, 0, 1)).toBe(false);
    expect(rules.legalMoves(s)).not.toContainEqual({ from: 0, to: 1 });
    expect(canMove(s, 0, 2)).toBe(true);
  });

  it('does not mutate the state', () => {
    const before = JSON.stringify(rules.initialState);
    rules.apply(rules.initialState, { from: 0, to: 2 });
    expect(JSON.stringify(rules.initialState)).toBe(before);
  });

  it('names a disc in a hint as its button does: by its number, where it is neither the smallest nor the biggest', () => {
    // The moves list's buttons fall back to these words: a VoiceOver player who hears the hint finds its button by ear.
    expect(rules.moveLabel).toBeUndefined();
    expect(rules.describeMove({ from: 0, to: 1 }, rules.initialState)).toBe('Move the smallest disc to the middle pillar');
    expect(rules.describeMove({ from: 0, to: 2 }, { pegs: [[4, 3, 2], [1], []] })).toBe('Move disc 2 to the right pillar');
    expect(rules.describeMove({ from: 0, to: 2 }, { pegs: [[4], [3, 2, 1], []] })).toBe('Move the biggest disc to the right pillar');
    // The discs carry no numbers, so the rules card says how they count.
    expect(level.instructions.join(' ')).toContain('disc 1 is the smallest');
  });

  it('is won only with the full tower on the right pillar', () => {
    expect(rules.status({ pegs: [[], [4, 3, 2, 1], []] }).kind).toBe('playing');
    expect(rules.status({ pegs: [[], [], [4, 3, 2, 1]] }).kind).toBe('won');
  });
});
