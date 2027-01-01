import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { rules, TORCH_MINUTES, torchTimeSpoken, type Move, type State } from './rules';

const run = (moves: Move[]) => moves.reduce<State>((s, m) => rules.apply(s, m), rules.initialState);

describe('Bridge and Torch', () => {
  it('is solvable in the advertised number of crossings, within 17 minutes', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBe(5);
    const end = run(sol!.moves);
    expect(rules.status(end).kind).toBe('won');
    expect(end.time).toBe(TORCH_MINUTES);
  });

  it('pairs walk at the slower pace', () => {
    const s = rules.apply(rules.initialState, { walkers: ['juno', 'mo'] });
    expect(s.time).toBe(10);
    expect(s.torch).toBe('R');
  });

  it('loses with the obvious "fastest escorts everyone" plan (19 minutes)', () => {
    const end = run([
      { walkers: ['pip', 'mo'] },
      { walkers: ['pip'] },
      { walkers: ['pip', 'bram'] },
      { walkers: ['pip'] },
      { walkers: ['pip', 'juno'] },
    ]);
    expect(end.time).toBe(19);
    expect(rules.status(end)).toEqual({
      kind: 'lost',
      reason: 'That took 19 minutes, but the torch only lasts 17. Try sending the two slowest together, but not on the first trip.',
    });
  });

  it('gives a true tip after a loss: every win sends the two slowest together, and none on the first trip', () => {
    const trips: number[] = [];
    const walk = (s: State, line: Move[]) => {
      const { kind } = rules.status(s);
      if (kind === 'won') trips.push(line.findIndex((m) => m.walkers.includes('bram') && m.walkers.includes('mo')));
      if (kind === 'playing') for (const m of rules.legalMoves(s)) walk(rules.apply(s, m), [...line, m]);
    };
    walk(rules.initialState, []);
    expect(trips).toHaveLength(2);
    expect(Math.min(...trips)).toBeGreaterThan(0);
  });

  it('says the real time taken when the torch runs out', () => {
    const end = run([{ walkers: ['juno', 'mo'] }, { walkers: ['juno'] }, { walkers: ['bram', 'juno'] }]);
    expect(end.time).toBe(17);
    expect(rules.status(end).kind).toBe('playing');
    const over = rules.apply(end, { walkers: ['juno'] });
    expect(over.time).toBe(19);
    const status = rules.status(over);
    expect(status.kind === 'lost' && status.reason).toMatch(/^That took 19 minutes, but the torch only lasts 17\./);
  });

  it('puts the torch, not the crossings, on the rules card as the way to three stars', () => {
    expect(level.instructions).toContain('Who carries the torch back matters most.');
    expect(level.starLine).toBe('Get everyone over before the torch burns out, with no hint, for three stars.');
  });

  it('names the torch clock for a screen reader in the words the moves list ends its line with', () => {
    expect(torchTimeSpoken(0)).toBe('Torch time: 0 of 17 minutes');
    expect(torchTimeSpoken(13)).toBe('Torch time: 13 of 17 minutes');
    const after = rules.apply(rules.initialState, { walkers: ['pip', 'juno'] });
    expect(rules.describeState!(rules.initialState).endsWith(` ${torchTimeSpoken(0)}.`)).toBe(true);
    expect(rules.describeState!(after).endsWith(` ${torchTimeSpoken(2)}.`)).toBe(true);
  });

  it('only offers moves from the torch side, with one or two walkers', () => {
    const s = rules.apply(rules.initialState, { walkers: ['pip', 'juno'] });
    const moves = rules.legalMoves(s);
    expect(moves).toHaveLength(3);
    for (const m of moves) for (const w of m.walkers) expect(s[w]).toBe('R');
  });
});
