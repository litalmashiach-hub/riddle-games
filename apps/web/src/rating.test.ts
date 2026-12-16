import type { Progress } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import { afterWin, dayOf, daysFrom, RATING_ON, RATING_RULE, solvedCount, withAsk } from './rating';

/** Progress with riddles 1..n solved (two stars each), and the given rating marks. */
const solved = (n: number, marks: Partial<Progress> = {}): Progress => ({
  stars: Object.fromEntries(Array.from({ length: n }, (_, i) => [`level-${i + 1}`, 2])),
  ...marks,
});
/** The win of riddle `n + 1`, a new one, after riddles 1..n. */
const winNew = (before: Progress): Progress => ({ ...before, stars: { ...before.stars, [`level-${solvedCount(before) + 1}`]: 3 } });

describe('when the app asks for an App Store rating', () => {
  it('counts days on the device calendar', () => {
    expect(dayOf(new Date(2026, 11, 3, 23, 59))).toBe('2026-12-03');
    expect(dayOf(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01');
    expect(daysFrom('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysFrom('2026-12-03', '2026-12-17')).toBe(14);
    expect(daysFrom('2026-03-28', '2026-03-30')).toBe(2); // across a clock change
    expect(daysFrom('nonsense', '2026-12-03')).toBeNaN();
  });

  it('notes the day of the first win, and never asks on that day', () => {
    // A first-ever win: the day is noted, nothing asked.
    const first = afterWin(solved(0), winNew(solved(0)), '2026-12-03');
    expect(first.progress.firstWin).toBe('2026-12-03');
    expect(first.ask).toBe(false);
    // Five riddles solved on the first day: still nothing.
    const before = solved(4, { firstWin: '2026-12-03' });
    const fifth = afterWin(before, winNew(before), '2026-12-03');
    expect(solvedCount(fifth.progress)).toBe(RATING_RULE.firstAfter);
    expect(fifth.ask).toBe(false);
    // A player from before this version, with riddles solved and no day noted: the day is noted now, nothing asked.
    const older = solved(9);
    const tenth = afterWin(older, winNew(older), '2026-12-04');
    expect(tenth.progress.firstWin).toBe('2026-12-04');
    expect(tenth.ask).toBe(false);
  });

  it('asks after the fifth riddle solved, on a later day, and not before the fifth', () => {
    const four = solved(3, { firstWin: '2026-12-03' });
    expect(afterWin(four, winNew(four), '2026-12-04').ask, 'the fourth').toBe(false);
    const five = solved(4, { firstWin: '2026-12-03' });
    const r = afterWin(five, winNew(five), '2026-12-04');
    expect(r.ask, 'the fifth, the next day').toBe(true);
    expect(r.progress.firstWin).toBe('2026-12-03');
    const six = solved(5, { firstWin: '2026-12-03' });
    expect(afterWin(six, winNew(six), '2026-12-04').ask, 'the sixth, never asked yet').toBe(true);
  });

  it('never asks for a replay of a riddle already solved, even with more stars', () => {
    const p = solved(6, { firstWin: '2026-12-01' });
    const better = { ...p, stars: { ...p.stars, 'level-2': 3 } };
    expect(afterWin(p, better, '2026-12-04').ask).toBe(false);
    expect(afterWin(p, p, '2026-12-04').ask).toBe(false);
  });

  it('asks again only two weeks and five riddles later', () => {
    const asked = withAsk(solved(5, { firstWin: '2026-12-01' }), '2026-12-04');
    expect(asked.ratingAsked).toEqual({ day: '2026-12-04', solved: 5 });
    const at = (n: number, day: string) => {
      const before = { ...solved(n), firstWin: asked.firstWin, ratingAsked: asked.ratingAsked };
      return afterWin(before, winNew(before), day).ask;
    };
    expect(at(5, '2026-12-05'), 'the next riddle, the next day').toBe(false);
    expect(at(9, '2026-12-17'), 'five riddles more, 13 days later').toBe(false);
    expect(at(6, '2026-12-18'), 'one riddle more, 14 days later').toBe(false);
    expect(at(9, '2026-12-18'), 'five riddles more, 14 days later').toBe(true);
  });

  it('keeps a broken or missing day from ever asking', () => {
    const p = solved(6, { firstWin: 'yesterday' });
    expect(afterWin(p, winNew(p), '2026-12-04').ask).toBe(false);
    const q = solved(6, { firstWin: '2026-12-01', ratingAsked: { day: '?', solved: 1 } });
    expect(afterWin(q, winNew(q), '2026-12-30').ask).toBe(false);
  });

  it('is off in the website build, where these tests run', () => {
    expect(RATING_ON).toBe(false);
  });
});
