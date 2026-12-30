import { solve, type RiddleRules } from '@riddle/engine';
import twelveCoins from '@riddle/level-12-twelve-coins';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 12, The Twelve Coins. Levels open in order, so this is the list a VoiceOver player needs
 * to get past level 12 at all. A player who sees has the ledger and, with "Clues on", a mark on each coin that
 * says what the weighings prove of it; the line said after each weighing carries the last result and those marks,
 * the "Map" list the whole ledger, and each button names the coins on each pan, or the coin named and its weight.
 * These tests hold the words by hand, check in every position that a listener who knows only the rules card
 * rebuilds what each coin may be from the line and foresees what each button can do, and win the level from the
 * words alone, whichever good weighing the listener picks, and whatever the vault answers.
 */

type Know = '?' | 'H' | 'L' | 'G';
type Tilt = 'left' | 'right' | 'even';
type State = { know: Know[]; log: { left: number[]; right: number[]; tilt: Tilt }[]; accused: { coin: number; heavy: boolean } | null };
type Move = { kind: 'weigh'; left: number[]; right: number[] } | { kind: 'accuse'; coin: number; heavy: boolean };

const level = twelveCoins;
const r = level.rules as unknown as RiddleRules<State, Move>;
const labels = (s: State) => moveChoices(r, s).map((c) => c.label);
// The scene's own buttons ("Weigh (3 left)", "Name the fake", "Clear", "Clues on", "Heavier", "Lighter", "Back") and the bottom bar's.
const SCENE_WORDS = /^(Weigh|Name|Clear|Clues|Heavier|Lighter|Back|Undo|Redo|Restart|Hint)\b/;
const COINS = 12;
const WEIGHINGS = 3;

/** Every position the level can reach, and the ends one move past the playing ones. */
function positions() {
  const seen = new Set<string>();
  const playing: State[] = [];
  const ended: State[] = [];
  const todo = [r.initialState];
  while (todo.length) {
    const s = todo.pop()!;
    if (seen.has(r.key(s))) continue;
    seen.add(r.key(s));
    if (r.status(s).kind !== 'playing') ended.push(s);
    else {
      playing.push(s);
      for (const m of r.legalMoves(s)) todo.push(r.apply(s, m));
    }
  }
  return { playing, ended };
}

// ---- A listener: what a player can know from the words and the rules card alone. ----

/** "1 to 4, 7 and 9" → coin indexes 0..11. */
function coinsOf(words: string): number[] {
  const out: number[] = [];
  for (const p of words.replace(/ and /g, ', ').split(', ')) {
    const span = p.match(/^(\d+) to (\d+)$/);
    if (span) for (let n = Number(span[1]); n <= Number(span[2]); n++) out.push(n - 1);
    else if (/^\d+$/.test(p)) out.push(Number(p) - 1);
    else throw new Error(`a listener can't tell which coins "${p}" are, in "${words}"`);
  }
  for (const c of out) expect(c >= 0 && c < COINS, words).toBe(true);
  expect(new Set(out).size, `no coin twice: ${words}`).toBe(out.length);
  return out;
}

/** "Coins 1 to 4 against 5 to 8: the left side is heavier" → the pans and how they fell. */
function weighingOf(words: string): { left: number[]; right: number[]; tilt: Tilt } {
  const m = words.match(/^coins? (.+) against (.+): (perfect balance|the left side is heavier|the right side is heavier)$/i);
  if (!m) throw new Error(`not a weighing: ${words}`);
  const tilt: Tilt = m[3] === 'perfect balance' ? 'even' : m[3].includes('left') ? 'left' : 'right';
  return { left: coinsOf(m[1]), right: coinsOf(m[2]), tilt };
}

const KNOW: Record<string, Know> = {
  'Could be heavier or lighter': '?',
  'Could only be heavier': 'H',
  'Could only be lighter': 'L',
  Genuine: 'G',
};

/** The line said after a weighing → the last weighing (if any), what each coin may be, and how many weighings are left. */
function heard(line: string): { last: ReturnType<typeof weighingOf> | null; know: Know[]; left: number } {
  const parts = line.split(/(?<=\.) /);
  const tail = parts.pop()!;
  const lm = tail.match(/^(No|\d) weighings? left\.$/);
  if (!lm) throw new Error(`no weighings left count: ${line}`);
  const left = lm[1] === 'No' ? 0 : Number(lm[1]);
  let last = null;
  if (parts.length && /against/.test(parts[0])) last = weighingOf(parts.shift()!.replace(/\.$/, ''));
  const know: (Know | null)[] = Array(COINS).fill(null);
  for (const p of parts) {
    const m = p.match(/^(.+): coins? (.+)\.$/);
    if (!m || !KNOW[m[1]]) throw new Error(`a listener can't tell what "${p}" says, in "${line}"`);
    for (const c of coinsOf(m[2])) {
      expect(know[c], `coin ${c + 1} said once: ${line}`).toBeNull();
      know[c] = KNOW[m[1]];
    }
  }
  expect(know.every((k) => k !== null), `every coin said: ${line}`).toBe(true);
  return { last, know: know as Know[], left };
}

/** The rules card, as a listener applies it: the fake is on the pan that went down if heavy, on the one that rose if light. */
function learnt(know: Know[], left: number[], right: number[], tilt: Tilt): Know[] {
  return know.map((k, i) => {
    const pan = left.includes(i) ? 'left' : right.includes(i) ? 'right' : null;
    if (tilt === 'even') return pan ? 'G' : k;
    if (!pan) return 'G';
    const down = pan === tilt;
    if (down) return k === '?' || k === 'H' ? 'H' : 'G';
    return k === '?' || k === 'L' ? 'L' : 'G';
  });
}
const possible = (know: Know[]) => know.reduce((n, k) => n + (k === '?' ? 2 : k === 'G' ? 0 : 1), 0);

/** Can the listener still pin the fake down, whatever the vault answers, in this many weighings? Any weighing counts. */
const memo = new Map<string, boolean>();
function canPin(know: Know[], left: number): boolean {
  const n = possible(know);
  if (n <= 1) return true;
  if (left === 0 || n > 3 ** left) return false;
  // Coins told the same of are alike: a weighing is how many of each kind sit on each pan.
  const of = (k: Know) => know.flatMap((x, i) => (x === k ? [i] : []));
  const pool = { '?': of('?'), H: of('H'), L: of('L'), G: of('G') };
  const id = `${pool['?'].length},${pool.H.length},${pool.L.length},${pool.G.length}|${left}`;
  if (memo.has(id)) return memo.get(id)!;
  let ok = false;
  const kinds = ['?', 'H', 'L', 'G'] as const;
  const tryPans = (i: number, a: number[], b: number[]): boolean => {
    if (i === kinds.length) {
      if (!a.length || a.length !== b.length) return false;
      return (['left', 'right', 'even'] as Tilt[]).every((t) => {
        const k = learnt(know, a, b, t);
        return possible(k) === 0 || canPin(k, left - 1);
      });
    }
    const coins = pool[kinds[i]];
    for (let x = 0; x <= coins.length; x++)
      for (let y = 0; x + y <= coins.length; y++)
        if (tryPans(i + 1, [...a, ...coins.slice(0, x)], [...b, ...coins.slice(x, x + y)])) return true;
    return false;
  };
  ok = tryPans(0, [], []);
  memo.set(id, ok);
  return ok;
}

/** A button's name → the pans, or the coin named and its weight. */
function button(label: string): Move {
  const a = label.match(/^Coin (\d+) is the fake, (heavier|lighter)$/);
  if (a) return { kind: 'accuse', coin: Number(a[1]) - 1, heavy: a[2] === 'heavier' };
  const w = label.match(/^Coins? (.+) against (.+)$/);
  if (!w) throw new Error(`not a button a listener understands: ${label}`);
  return { kind: 'weigh', left: coinsOf(w[1]), right: coinsOf(w[2]) };
}

const START = 'Could be heavier or lighter: coins 1 to 12. 3 weighings left.';

describe('the moves list (level 12)', () => {
  it('says what each coin may be, and how many weighings are left', () => {
    expect(r.describeState!(r.initialState)).toBe(START);
    expect(r.describeMap!(r.initialState)).toEqual(['No weighings yet. The balance may be used 3 times.']);
  });

  it('names every weighing at the start by the coins on each pan, and every way to name the fake', () => {
    const names = [];
    for (let c = 1; c <= COINS; c++) names.push(`Coin ${c} is the fake, heavier`, `Coin ${c} is the fake, lighter`);
    expect(labels(r.initialState)).toEqual([
      'Coin 1 against 2',
      'Coins 1 and 2 against 3 and 4',
      'Coins 1 to 3 against 4 to 6',
      'Coins 1 to 4 against 5 to 8',
      'Coins 1 to 5 against 6 to 10',
      'Coins 1 to 6 against 7 to 12',
      ...names,
    ]);
  });

  it('in every position, a listener rebuilds every coin from the words, and foresees what each button can do', () => {
    const { playing, ended } = positions();
    expect(playing.length).toBeGreaterThan(50);
    expect(ended.length).toBeGreaterThan(playing.length);
    let most = 0;
    for (const s of playing) {
      const line = r.describeState!(s);
      expect(line.length, line).toBeLessThanOrEqual(220);
      expect(line).not.toMatch(/undefined|NaN/);
      const now = heard(line);
      expect(now.know).toEqual(s.know);
      expect(now.left).toBe(WEIGHINGS - s.log.length);
      const last = s.log[s.log.length - 1];
      if (last) expect(now.last).toEqual({ left: [...last.left].sort((a, b) => a - b), right: [...last.right].sort((a, b) => a - b), tilt: last.tilt });
      else expect(now.last).toBeNull();
      // The map is the ledger.
      const map = r.describeMap!(s);
      if (s.log.length) expect(map.map((row, i) => weighingOf(row.replace(new RegExp(`^Weighing ${i + 1}, `), '').replace(/\.$/, '')))).toEqual(
        s.log.map((w) => ({ left: [...w.left].sort((a, b) => a - b), right: [...w.right].sort((a, b) => a - b), tilt: w.tilt })),
      );

      const l = labels(s);
      most = Math.max(most, l.length);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      // Every way to name the fake, always; a weighing only while the balance has some left.
      expect(l.filter((x) => / is the fake, /.test(x)).length).toBe(2 * COINS);
      expect(l.some((x) => / against /.test(x))).toBe(now.left > 0);
      for (const c of moveChoices(r, s)) {
        expect(c.label).not.toMatch(SCENE_WORDS);
        const m = button(c.label);
        expect(m, `${c.label} is the move it names`).toEqual(c.move.kind === 'weigh' ? { kind: 'weigh', left: [...c.move.left].sort((a, b) => a - b), right: [...c.move.right].sort((a, b) => a - b) } : c.move);
        const next = r.apply(s, c.move);
        const st = r.status(next);
        if (m.kind === 'accuse') {
          // The vault opens only to a proof: one coin and weight left that the results allow, and that one named.
          const only = possible(now.know) === 1 && now.know[m.coin] === (m.heavy ? 'H' : 'L');
          expect(st.kind, `${line} → ${c.label}`).toBe(only ? 'won' : 'lost');
          continue;
        }
        // The rules card: the pans hold the same number of coins. The vault's answer is one that the coins allow.
        expect(m.left.length).toBe(m.right.length);
        const after = heard(r.describeState!(next));
        expect(after.last).toEqual({ left: m.left, right: m.right, tilt: after.last!.tilt });
        expect(possible(learnt(now.know, m.left, m.right, after.last!.tilt)), `${c.label}: a result the coins allow`).toBeGreaterThan(0);
        expect(after.know, `${line} → ${c.label}`).toEqual(learnt(now.know, m.left, m.right, after.last!.tilt));
        expect(after.left).toBe(now.left - 1);
      }
    }
    // At most 26 weighings and the 24 names at once: long to swipe through, but each is a real choice.
    expect(most).toBeLessThanOrEqual(60);
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 4, level.moveNoun);
      if (st.kind === 'won') expect(said).toBe('Solved in 4 moves!');
      else expect(said).toBe(r.describeState!(s));
    }
  });

  it('a listener wins it from the words alone, whichever good weighing they pick and whatever the vault answers', () => {
    // A search over what the listener hears and works out, never over the rules' own states: in each position the
    // listener may press any weighing that, by the rules card, still pins the fake down whatever the vault says.
    let wins = 0;
    const longest = { n: 0 };
    const play = (s: State, path: string[]) => {
      const now = heard(r.describeState!(s));
      if (possible(now.know) === 1) {
        const coin = now.know.findIndex((k) => k === 'H' || k === 'L');
        const name = `Coin ${coin + 1} is the fake, ${now.know[coin] === 'H' ? 'heavier' : 'lighter'}`;
        const pick = moveChoices(r, s).find((c) => c.label === name);
        expect(pick, `${name} after ${path.join(' → ')}`).toBeDefined();
        const end = r.apply(s, pick!.move);
        expect(r.status(end).kind, [...path, name].join(' → ')).toBe('won');
        wins++;
        longest.n = Math.max(longest.n, path.length + 1);
        return;
      }
      const good = moveChoices(r, s).filter((c) => {
        const m = button(c.label);
        if (m.kind !== 'weigh') return false;
        return (['left', 'right', 'even'] as Tilt[]).every((t) => {
          const k = learnt(now.know, m.left, m.right, t);
          return possible(k) === 0 || canPin(k, now.left - 1);
        });
      });
      expect(good.length, `a good weighing after ${path.join(' → ') || 'the start'}`).toBeGreaterThan(0);
      for (const c of good) play(r.apply(s, c.move), [...path, c.label]);
    };
    play(r.initialState, []);
    expect(wins).toBeGreaterThan(1);
    expect(longest.n).toBe(level.bestMoves);
  });

  it('wins in 4 moves by the buttons, every line as written out by hand', () => {
    // The classic plan. The vault picks its answers (the result that keeps the most doubt); the words are by hand.
    const plan: [string, string][] = [
      ['Coins 1 to 4 against 5 to 8', 'Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.'],
      // Three proven genuine coins against three doubtful ones: the doubtful pan rises, so one of 9 to 11 is light.
      ['Coins 1 to 3 against 9 to 11', 'Coins 1 to 3 against 9 to 11: the left side is heavier. Could only be lighter: coins 9 to 11. Genuine: coins 1 to 8 and 12. 1 weighing left.'],
      // Two of the three: the lighter one rises, or both are genuine and 11 is the fake.
      ['Coin 9 against 10', 'Coin 9 against 10: the right side is heavier. Could only be lighter: coin 9. Genuine: coins 1 to 8 and 10 to 12. No weighings left.'],
      ['Coin 9 is the fake, lighter', 'Solved in 4 moves!'],
    ];
    let s = r.initialState;
    for (const [i, [name, after]] of plan.entries()) {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}" at move ${i + 1}; there are: ${labels(s).join(' | ')}`).toBeDefined();
      s = r.apply(s, pick!.move);
      expect(spokenState(r, s, r.status(s), i + 1, level.moveNoun), `after move ${i + 1}`).toBe(after);
      if (i === 1)
        expect(r.describeMap!(s)).toEqual([
          'Weighing 1, coins 1 to 4 against 5 to 8: perfect balance.',
          'Weighing 2, coins 1 to 3 against 9 to 11: the left side is heavier.',
        ]);
    }
    expect(r.status(s).kind).toBe('won');
  });

  it('a guess is said as a loss, and only the right name, once proven, wins', () => {
    const s = r.apply(r.initialState, moveChoices(r, r.initialState).find((c) => c.label === 'Coin 1 is the fake, heavier')!.move);
    const st = r.status(s);
    expect(st.kind).toBe('lost');
    expect(spokenState(r, s, st, 1, level.moveNoun)).toBe(START);
    // At the end of the plan above, of the 24 names only "Coin 9 is the fake, lighter" wins; each is its own button.
    let e = r.initialState;
    for (const n of ['Coins 1 to 4 against 5 to 8', 'Coins 1 to 3 against 9 to 11', 'Coin 9 against 10']) e = r.apply(e, moveChoices(r, e).find((c) => c.label === n)!.move);
    const names = moveChoices(r, e);
    expect(names).toHaveLength(24);
    expect(names.filter((c) => r.status(r.apply(e, c.move)).kind === 'won').map((c) => c.label)).toEqual(['Coin 9 is the fake, lighter']);
  });

  it("the solver's winning moves are all on the list", () => {
    let state = r.initialState;
    for (const m of solve(r)!.moves) {
      const pick = moveChoices(r, state).find((c) => r.key(r.apply(state, c.move)) === r.key(r.apply(state, m)));
      expect(pick).toBeDefined();
      state = r.apply(state, pick!.move);
    }
    expect(r.status(state).kind).toBe('won');
  });

  it("the hint's words say which coins go on which pan", () => {
    expect(r.describeMove({ kind: 'weigh', left: [0, 1, 2, 3], right: [4, 5, 6, 7] }, r.initialState)).toBe('Put coins 1, 2, 3, 4 on the left pan, coins 5, 6, 7, 8 on the right, and Weigh');
    expect(r.describeMove({ kind: 'weigh', left: [8], right: [9] }, r.initialState)).toBe('Put coin 9 on the left pan, coin 10 on the right, and Weigh');
    expect(r.describeMove({ kind: 'accuse', coin: 6, heavy: false }, r.initialState)).toBe('Coin 7 is the fake, and it is lighter');
  });
});
