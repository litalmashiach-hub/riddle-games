import { nextHint, solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { cells, grid, PATIENCE, PIECES, reach, rules, SIZE, START } from './rules';

describe('Log Jam', () => {
  it('starts with every piece inside the pond and no overlaps', () => {
    const covered = PIECES.flatMap((p, i) => cells(p, START[i]));
    for (const [r, c] of covered) {
      expect(r).toBeGreaterThanOrEqual(0);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(SIZE);
      expect(c).toBeLessThan(SIZE);
    }
    expect(new Set(covered.map(([r, c]) => r * SIZE + c)).size).toBe(covered.length);
    expect(grid(START).filter((g) => g >= 0).length).toBe(covered.length);
  });

  it('is solvable in exactly the advertised number of slides', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBeLessThan(PATIENCE);
  });

  it('lets logs slide any distance but never through each other', () => {
    // The raft starts boxed in by the long log in column 3, which is itself stuck between two logs.
    expect(reach(START, 0)).toEqual([]);
    expect(reach(START, 7)).toEqual([]);
    // The long log in column 5 can slide down one or two spaces in one go.
    expect(reach(START, 5)).toEqual([2, 3]);
    for (const m of rules.legalMoves(rules.initialState)) {
      const next = rules.apply(rules.initialState, m);
      const covered = PIECES.flatMap((p, i) => cells(p, next.pos[i]));
      expect(new Set(covered.map(([r, c]) => r * SIZE + c)).size).toBe(covered.length);
    }
  });

  it('runs out of patience after too many slides', () => {
    let s = rules.initialState;
    const m = rules.legalMoves(s)[0];
    const back = { piece: m.piece, to: s.pos[m.piece] };
    for (let i = 0; i < PATIENCE; i++) s = rules.apply(s, i % 2 === 0 ? m : back);
    expect(rules.status(s).kind).toBe('lost');
  });

  it('describes hint moves in plain words', () => {
    const sol = solve(rules)!;
    expect(rules.describeMove(sol.moves[0], rules.initialState)).toMatch(/^Slide .+ (left|right|up|down) \d space/);
  });
  // It walks every position the player can reach: some seconds on a busy machine, past the 5-second default.
  it("names each log in the hint exactly as the moves list does, for every move the hint can give", () => {
    // The hint is spoken (describeMove) and the moves list's buttons are read (moveLabel): a VoiceOver player must
    // hear one name for one log in both, also where two logs share a line ("the back log in column 6").
    // Every hint is a legal move, so every legal move from every position the player can reach is checked.
    const hintName = (t: string) => /^Slide (.+) (?:left|right|up|down) \d+ spaces?$/.exec(t)?.[1];
    const listName = (t: string) => /^Slide (.+) (?:left|right|up|down) \d+, to /.exec(t)?.[1];
    const seen = new Set([rules.key(rules.initialState)]);
    const queue = [rules.initialState];
    let checked = 0;
    while (queue.length) {
      const s = queue.pop()!;
      if (rules.status(s).kind !== 'playing') continue;
      for (const m of rules.legalMoves(s)) {
        const said = hintName(rules.describeMove(m, s));
        expect(said, rules.describeMove(m, s)).toBeDefined();
        expect(said).toBe(listName(rules.moveLabel!(m, s)));
        checked++;
        const next = rules.apply(s, { ...m });
        const k = rules.key(next);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push({ ...next, moves: 0 });
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // The lines with two logs, by name, in the hint's own words.
    const s = rules.initialState;
    expect(rules.describeMove({ piece: 2, to: 0 }, s)).toBe('Slide the back log in column 6 up 1 space');
    expect(rules.describeMove({ piece: 3, to: 4 }, s)).toBe('Slide the front log in column 6 down 1 space');
    expect(rules.describeMove({ piece: 8, to: 4 }, s)).toBe('Slide the right log in row 1 right 1 space');
    expect(rules.describeMove({ piece: 9, to: 0 }, s)).toBe('Slide the left log in row 1 left 1 space');
    expect(rules.describeMove(nextHint(rules, s)!, s)).toMatch(/^Slide the .+ (?:left|right|up|down) \d+ spaces?$/);
  }, 60_000);
});
