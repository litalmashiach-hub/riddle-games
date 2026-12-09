import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import { raftProblem, rules, type Move, type State } from './rules';

const play = (moves: Move[], from: State = rules.initialState) => moves.reduce((s, m) => rules.apply(s, m), from);

describe('Family Crossing', () => {
  it('is solvable in the advertised number of crossings', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(17);
    const end = play(sol!.moves);
    expect(rules.status(end).kind).toBe('won');
  });

  it('only lets Dad, Mom or the guard steer', () => {
    expect(raftProblem(['thief'])).toMatch(/steer/);
    expect(raftProblem(['sonA', 'daughterA'])).toMatch(/steer/);
    expect(raftProblem(['guard', 'thief'])).toBeNull();
  });

  it('keeps the raft itself safe', () => {
    expect(raftProblem(['father', 'daughterA'])).not.toBeNull();
    expect(raftProblem(['mother', 'sonB'])).not.toBeNull();
    expect(raftProblem(['father', 'thief'])).not.toBeNull();
    const moves = rules.legalMoves(rules.initialState);
    expect(moves.every((m) => m.riders.length <= 2 && raftProblem(m.riders) === null)).toBe(true);
  });

  it('loses when the guard leaves the thief with the family', () => {
    const s = play([{ riders: ['guard'] }]);
    expect(rules.status(s)).toMatchObject({ kind: 'lost' });
  });

  it('loses when Dad is left with a daughter and no Mom', () => {
    // Mom leaves with one daughter, so Dad stays behind with the other one.
    const s = play([{ riders: ['mother', 'daughterA'] }]);
    expect(rules.status(s).kind).toBe('lost');
  });

  it('names the children in a loss as the tags do, one or both, as the scene shows them', () => {
    const start = rules.initialState;
    const reason = (s: State) => {
      const st = rules.status(s);
      return st.kind === 'lost' ? st.reason : '';
    };
    // Dad and one daughter on the near bank, Mom away: one daughter.
    expect(reason(play([{ riders: ['mother', 'daughterA'] }]))).toBe('Dad was left with a daughter without Mom. His terrible jokes made her cry!');
    // Both daughters with Dad, Mom away (set up directly: the guard has taken the thief and Mom across).
    const dadBoth: State = { ...start, mother: 'R', guard: 'R', thief: 'R', raft: 'R' };
    expect(reason(dadBoth)).toBe('Dad was left with both daughters without Mom. His terrible jokes made them cry!');
    // Mom with one son, Dad away; then with both sons.
    const momOne: State = { ...start, father: 'R', sonA: 'R', daughterA: 'R', daughterB: 'R', guard: 'R', thief: 'R', raft: 'R' };
    expect(reason(momOne)).toBe('Mom was left with a son without Dad. He ran wild and she lost her temper!');
    const momBoth: State = { ...start, father: 'R', daughterA: 'R', daughterB: 'R', guard: 'R', thief: 'R', raft: 'R' };
    expect(reason(momBoth)).toBe('Mom was left with both sons without Dad. They ran wild and she lost her temper!');
    // No loss line says "boys" or "girls": the tags say Son and Daughter.
    for (const s of [dadBoth, momOne, momBoth]) expect(reason(s)).not.toMatch(/boys|girls/);
  });

  it('is fine to send the guard and the thief over first', () => {
    const s = play([{ riders: ['guard', 'thief'] }]);
    expect(rules.status(s).kind).toBe('playing');
  });
});
