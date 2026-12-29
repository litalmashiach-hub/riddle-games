import { solve } from '@riddle/engine';
import { describe, expect, it } from 'vitest';
import level from './index';
import { candidates, fakeLine, learn, revealFake, rules, type Move, type State } from './rules';

const weigh = (left: number[], right: number[]): Move => ({ kind: 'weigh', left, right });
const play = (moves: Move[], s: State = rules.initialState) => moves.reduce((st, m) => rules.apply(st, m), s);

describe('The Twelve Coins', () => {
  it('is solvable in 3 weighings plus the accusation', () => {
    const sol = solve(rules);
    expect(sol).not.toBeNull();
    expect(sol!.moves.length).toBe(level.bestMoves);
    expect(level.bestMoves).toBe(4);
    expect(sol!.moves.slice(0, 3).every((m) => m.kind === 'weigh')).toBe(true);
    const end = play(sol!.moves);
    expect(rules.status(end).kind).toBe('won');
  });

  it("the revealed coin's line agrees with the loss card", () => {
    const accuse = (coin: number, heavy: boolean): Move => ({ kind: 'accuse', coin, heavy });
    // A guess with no weighing: the vault shows another answer that fits, and the coin only says it could be.
    const guess = play([accuse(0, true)]);
    expect(revealFake(guess)).toEqual({ coin: 0, heavy: false });
    expect(fakeLine(guess)).toBe('Hehe! I could just as well be lighter!');
    expect(rules.status(guess)).toMatchObject({ reason: expect.stringContaining('could just as well be coin 1, lighter') });
    expect(fakeLine(play([accuse(0, false)]))).toBe('Hehe! I could just as well be heavier!');
    // Another coin is shown: it says it could be the one.
    const other = play([weigh([0, 1, 2, 3], [4, 5, 6, 7]), accuse(0, true)]);
    expect(revealFake(other)!.coin).not.toBe(0);
    expect(fakeLine(other)).toMatch(/^Hehe! It could just as well be me, (heavier|lighter)!$/);
    // Proven by the weighings, then named wrongly: the coin says what it was, as the card does.
    let s = play([weigh([0, 1, 2, 3], [4, 5, 6, 7])]);
    s = play([weigh([0, 1, 2], [8, 9, 10])], s);
    s = play([weigh([8], [9])], s);
    expect(candidates(s.know)).toHaveLength(1);
    const real = candidates(s.know)[0];
    const wrong = play([accuse(real.coin, !real.heavy)], s);
    expect(fakeLine(wrong)).toBe(`Hehe! I was ${real.heavy ? 'heavier' : 'lighter'}!`);
    expect(rules.status(wrong)).toMatchObject({ reason: `Right coin, wrong weight! Coin ${real.coin + 1} was ${real.heavy ? 'heavier' : 'lighter'}.` });
  });

  it('never offers a fourth weighing', () => {
    const s = play([weigh([0], [1]), weigh([2], [3]), weigh([4], [5])]);
    expect(rules.legalMoves(s).some((m) => m.kind === 'weigh')).toBe(false);
  });

  it('a weak first weighing (1 against 1) can no longer be solved', () => {
    const s = play([weigh([0], [1])]);
    expect(solve(rules, s)).toBeNull();
  });

  it('learns from a tilt', () => {
    const k = learn(rules.initialState.know, [0, 1, 2, 3], [4, 5, 6, 7], 'left');
    expect(k.slice(0, 4).every((x) => x === 'H')).toBe(true);
    expect(k.slice(4, 8).every((x) => x === 'L')).toBe(true);
    expect(k.slice(8).every((x) => x === 'G')).toBe(true);
    expect(candidates(k).length).toBe(8);
  });

  it('the classic strategy always wins, whatever the vault answers', () => {
    // 1234 v 5678 first. Follow-ups chosen from the result, as a player would.
    let s = play([weigh([0, 1, 2, 3], [4, 5, 6, 7])]);
    // Solver from here must still finish in 2 weighings + accusation.
    const rest = solve(rules, s);
    expect(rest).not.toBeNull();
    expect(rest!.moves.length).toBe(3);
    s = play(rest!.moves, s);
    expect(rules.status(s).kind).toBe('won');
  });

  it('a lucky guess is punished, with the real fake revealed', () => {
    const s = play([weigh([0, 1, 2, 3], [4, 5, 6, 7])]);
    const c = candidates(s.know)[0];
    const st = rules.status(rules.apply(s, { kind: 'accuse', coin: c.coin, heavy: c.heavy }));
    expect(st.kind).toBe('lost');
    if (st.kind === 'lost') expect(st.reason).toMatch(/coin \d+/i);
  });

  const reasonOf = (s: State, coin: number, heavy: boolean) => {
    const st = rules.status(rules.apply(s, { kind: 'accuse', coin, heavy }));
    return st.kind === 'lost' ? st.reason : `(${st.kind})`;
  };

  it('a coin named with no weighing is told that it was a guess, and never that it was the right coin', () => {
    const heavier = reasonOf(rules.initialState, 0, true);
    const lighter = reasonOf(rules.initialState, 0, false);
    expect(heavier).toBe('A guess is not a proof! Your weighings still fit 24 answers. It could just as well be coin 1, lighter.');
    expect(lighter).toBe('A guess is not a proof! Your weighings still fit 24 answers. It could just as well be coin 1, heavier.');
  });

  it('while more than one answer fits, no loss line calls a coin right or says what the fake "was"', () => {
    // Every naming, after every run of up to three weighings of a seeded sample: 24 namings each.
    const rnd = (() => { let x = 11; return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648); })();
    let unproven = 0;
    let proven = 0;
    for (let game = 0; game < 120; game++) {
      let s = rules.initialState;
      for (let w = 0; w <= 3; w++) {
        const c = candidates(s.know);
        for (let coin = 0; coin < 12; coin++)
          for (const heavy of [true, false]) {
            const st = rules.status(rules.apply(s, { kind: 'accuse', coin, heavy }));
            if (c.length > 1) {
              unproven++;
              expect(st.kind).toBe('lost');
              if (st.kind !== 'lost') continue;
              expect(st.reason).not.toMatch(/Right coin|Wrong coin| was /);
              expect(st.reason).toContain(`still fit ${c.length} answers`);
              // A naming that the weighings still allow is a guess; one that they rule out is told so.
              const open = c.some((x) => x.coin === coin && x.heavy === heavy);
              expect(st.reason.startsWith(open ? 'A guess is not a proof!' : 'Your weighings already rule that out!')).toBe(true);
              // The answer it names as one that could be is one that still fits, and not the one named.
              const m = /coin (\d+), (heavier|lighter)\.$/.exec(st.reason)!;
              expect(c.some((x) => x.coin === Number(m[1]) - 1 && x.heavy === (m[2] === 'heavier'))).toBe(true);
              expect(Number(m[1]) - 1 === coin && (m[2] === 'heavier') === heavy).toBe(false);
            } else {
              proven++;
              const right = c[0].coin === coin && c[0].heavy === heavy;
              expect(st.kind).toBe(right ? 'won' : 'lost');
              if (st.kind === 'lost') expect(st.reason).toMatch(c[0].coin === coin ? /^Right coin, wrong weight! Coin \d+ was (heavier|lighter)\.$/ : /^Wrong coin! The fake was coin \d+, and it was (heavier|lighter)\.$/);
            }
          }
        if (w === 3) break;
        const moves = rules.legalMoves(s).filter((m) => m.kind === 'weigh');
        if (!moves.length) break;
        s = rules.apply(s, moves[Math.floor(rnd() * moves.length)]);
      }
    }
    expect(unproven).toBeGreaterThan(1000);
    expect(proven).toBeGreaterThanOrEqual(24);
  });

  it('the same coin named heavier and then lighter gets no two lines that take each other back', () => {
    const s = play([weigh([0, 1, 2, 3], [4, 5, 6, 7])]);
    // Coins 9 to 12 are open both ways.
    const [a, b] = [reasonOf(s, 8, true), reasonOf(s, 8, false)];
    expect(a).toBe('A guess is not a proof! Your weighings still fit 8 answers. It could just as well be coin 9, lighter.');
    expect(b).toBe('A guess is not a proof! Your weighings still fit 8 answers. It could just as well be coin 9, heavier.');
    // Coin 1 is proven genuine: named, it is told that the weighings rule it out.
    expect(reasonOf(s, 0, true)).toBe('Your weighings already rule that out! They still fit 8 answers, such as coin 9, heavier.');
  });

  it('the vault always stays consistent: some possibility is always left', () => {
    let s = rules.initialState;
    const rnd = (() => { let x = 7; return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648); })();
    for (let game = 0; game < 200; game++) {
      s = rules.initialState;
      for (let w = 0; w < 3; w++) {
        const moves = rules.legalMoves(s).filter((m) => m.kind === 'weigh');
        s = rules.apply(s, moves[Math.floor(rnd() * moves.length)]);
        expect(candidates(s.know).length).toBeGreaterThan(0);
      }
    }
  });
});
