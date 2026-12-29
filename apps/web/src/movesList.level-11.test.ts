import { solve, type RiddleRules } from '@riddle/engine';
import familyCrossing from '@riddle/level-11-family-crossing';
import { describe, expect, it } from 'vitest';
import { moveChoices, spokenState } from './movesList';

/**
 * The moves list on level 11, Family Crossing (see movesList.level-7.test.ts for the jealous couples). Levels open
 * in order, so this is the list a VoiceOver player needs to get past level 11 at all. A sighted player sees who
 * stands on which bank and where the raft is; the line said after each crossing carries both, and each button
 * names who rides and which way. These tests hold the words by hand, check in every position that a listener who
 * knows only the rules card rebuilds the puzzle from the line and foresees each button's outcome from its name, and
 * win the level from the words alone.
 */

type Side = 'L' | 'R';
type Person = 'father' | 'mother' | 'sonA' | 'sonB' | 'daughterA' | 'daughterB' | 'guard' | 'thief';
type State = Record<Person, Side> & { raft: Side };
type Move = { riders: Person[] };

const level = familyCrossing;
const r = level.rules as unknown as RiddleRules<State, Move>;
const labels = (s: State) => moveChoices(r, s).map((c) => c.label);
// The scene's own buttons ("Cast off, …", a name label "Dad", "First son", "Guard") and the bottom bar's.
const SCENE_WORDS = /^(Cast|Dad|Mom|First|Second|Guard|Thief|Undo|Redo|Restart|Hint)\b/;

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

/** Who is on a bank, as the listener counts them: one Dad, one Mom, two sons, two daughters, a guard, a thief. */
type Group = { dad: number; mom: number; son: number; daughter: number; guard: number; thief: number };
const ROLES = ['dad', 'mom', 'son', 'daughter', 'guard', 'thief'] as const;
const EVERYONE: Group = { dad: 1, mom: 1, son: 2, daughter: 2, guard: 1, thief: 1 };
const NONE: Group = { dad: 0, mom: 0, son: 0, daughter: 0, guard: 0, thief: 0 };
/** The rules card's words → a count of who they name. */
const WORDS: Record<string, Partial<Group>> = {
  Dad: { dad: 1 },
  Mom: { mom: 1 },
  'a son': { son: 1 },
  'both sons': { son: 2 },
  'a daughter': { daughter: 1 },
  'both daughters': { daughter: 2 },
  'the guard': { guard: 1 },
  'the thief': { thief: 1 },
};

const add = (a: Group, b: Partial<Group>, sign = 1): Group =>
  Object.fromEntries(ROLES.map((k) => [k, a[k] + sign * (b[k] ?? 0)])) as Group;
const size = (g: Group) => ROLES.reduce((n, k) => n + g[k], 0);

/** "the raft, Dad and both sons" → who is named, and whether the raft is there. */
function heard(words: string): { raft: boolean; who: Group } {
  if (words === 'nobody') return { raft: false, who: NONE };
  let raft = false;
  let who = NONE;
  for (const p of words.replace(/ and /g, ', ').split(', ')) {
    if (p === 'the raft') raft = true;
    else if (WORDS[p]) who = add(who, WORDS[p]);
    else throw new Error(`a listener can't tell what "${p}" is, in "${words}"`);
  }
  return { raft, who };
}

/** The line said after a crossing → where the raft is, and who is on the near bank. */
function banks(line: string): { raftNear: boolean; near: Group } {
  const m = line.match(/^Near bank: (.+)\. Far bank: (.+)\.$/);
  if (!m) throw new Error(`not a state line: ${line}`);
  const near = heard(m[1]);
  const far = heard(m[2]);
  expect(near.raft !== far.raft, `the raft is at one bank: ${line}`).toBe(true);
  expect(add(near.who, far.who), `everyone once: ${line}`).toEqual(EVERYONE);
  return { raftNear: near.raft, near: near.who };
}

/** The rules card, as a listener applies it to a group left together. */
function broken(g: Group): boolean {
  const family = g.dad + g.mom + g.son + g.daughter;
  if (g.thief && !g.guard && family) return true;
  if (g.dad && !g.mom && g.daughter) return true;
  if (g.mom && !g.dad && g.son) return true;
  return false;
}

/** "Send Dad and a son across" → who rides, and which way. */
function ride(label: string): { who: Group; across: boolean } {
  const m = label.match(/^Send (.+) (across|back)$/);
  if (!m) throw new Error(`not a crossing: ${label}`);
  const h = heard(m[1]);
  expect(h.raft).toBe(false);
  return { who: h.who, across: m[2] === 'across' };
}

/** What a listener foresees a button does, from the line, the button's name and the rules card alone. */
function foresee(line: string, label: string) {
  const now = banks(line);
  const go = ride(label);
  expect(go.across, `${label}: across from the near bank, back from the far one`).toBe(now.raftNear);
  const from = now.raftNear ? now.near : add(EVERYONE, now.near, -1);
  for (const k of ROLES) expect(go.who[k], `${label}: who rides is where the raft is`).toBeLessThanOrEqual(from[k]);
  // The card: the raft holds two, one of them Dad, Mom or the guard, and the riders themselves keep the rules.
  expect(size(go.who)).toBeGreaterThanOrEqual(1);
  expect(size(go.who)).toBeLessThanOrEqual(2);
  expect(go.who.dad + go.who.mom + go.who.guard, `${label}: someone steers`).toBeGreaterThan(0);
  expect(broken(go.who), `${label}: the raft itself keeps the rules`).toBe(false);
  const near = now.raftNear ? add(now.near, go.who, -1) : add(now.near, go.who);
  const far = add(EVERYONE, near, -1);
  const lost = broken(near) || broken(far);
  return { near, raftNear: !now.raftNear, lost, won: !lost && size(near) === 0 };
}

const nearOf = (s: State): Group => {
  const n = (...ps: Person[]) => ps.filter((p) => s[p] === 'L').length;
  return { dad: n('father'), mom: n('mother'), son: n('sonA', 'sonB'), daughter: n('daughterA', 'daughterB'), guard: n('guard'), thief: n('thief') };
};

const START = 'Near bank: the raft, Dad, Mom, both sons, both daughters, the guard and the thief. Far bank: nobody.';

describe('the moves list (level 11)', () => {
  it('says who is on each bank and where the raft is', () => {
    expect(r.describeState!(r.initialState)).toBe(START);
  });

  it('names every crossing at the start by who rides, the one who steers first', () => {
    expect(labels(r.initialState)).toEqual([
      'Send Dad across',
      'Send Dad and Mom across',
      'Send Dad and a son across',
      'Send Dad and the guard across',
      'Send Mom across',
      'Send Mom and a daughter across',
      'Send Mom and the guard across',
      'Send the guard and a son across',
      'Send the guard and a daughter across',
      'Send the guard across',
      'Send the guard and the thief across',
    ]);
  });

  it('in every position, a listener rebuilds the puzzle from the words, and foresees what each button does', () => {
    const { playing, ended } = positions();
    expect(playing.length).toBeGreaterThan(20);
    expect(ended.length).toBeGreaterThan(0);
    const lines = new Set<string>();
    for (const s of playing) {
      const line = r.describeState!(s);
      expect(line.length, line).toBeLessThanOrEqual(110);
      expect(line).not.toMatch(/undefined|NaN/);
      lines.add(line);
      const now = banks(line);
      expect(now.raftNear).toBe(s.raft === 'L');
      expect(now.near).toEqual(nearOf(s));
      const l = labels(s);
      expect(l.length).toBeGreaterThan(0);
      expect(new Set(l).size, l.join(' | ')).toBe(l.length);
      for (const c of moveChoices(r, s)) {
        expect(c.label).not.toMatch(SCENE_WORDS);
        const next = r.apply(s, c.move);
        const guess = foresee(line, c.label);
        expect(guess.near, `${line} → ${c.label}`).toEqual(nearOf(next));
        expect(guess.lost, `${line} → ${c.label}: lost?`).toBe(r.status(next).kind === 'lost');
        expect(guess.won, `${line} → ${c.label}: won?`).toBe(r.status(next).kind === 'won');
      }
    }
    // Two different positions never sound the same.
    expect(lines.size).toBe(playing.length);
    for (const s of ended) {
      const st = r.status(s);
      const said = spokenState(r, s, st, 17, level.moveNoun);
      if (st.kind === 'won') expect(said).toBe('Solved in 17 crossings!');
      else expect(said).toMatch(/^Near bank: .+\. Far bank: .+\.$/);
    }
  });

  it("a listener wins it from the words alone: the first line, the buttons' names, and the rules card", () => {
    // A search over what the listener hears, never over the rules' own states.
    type Heard = { line: string; path: string[]; state: State };
    const start: Heard = { line: r.describeState!(r.initialState), path: [], state: r.initialState };
    const seen = new Set([start.line]);
    const todo = [start];
    let won: string[] | null = null;
    while (todo.length && !won) {
      const h = todo.shift()!;
      for (const c of moveChoices(r, h.state)) {
        const guess = foresee(h.line, c.label);
        if (guess.lost) continue;
        if (guess.won) {
          won = [...h.path, c.label];
          break;
        }
        const next = r.apply(h.state, c.move);
        const line = r.describeState!(next);
        if (seen.has(line)) continue;
        seen.add(line);
        todo.push({ line, path: [...h.path, c.label], state: next });
      }
    }
    expect(won).not.toBeNull();
    expect(won!.length).toBe(level.bestMoves);
    let s = r.initialState;
    for (const name of won!) s = r.apply(s, moveChoices(r, s).find((c) => c.label === name)!.move);
    expect(r.status(s).kind).toBe('won');
  });

  it('wins in 17 crossings by the buttons, every line as written out by hand, and a loss says where everyone was left', () => {
    const plan: [string, string][] = [
      ['Send the guard and the thief across', 'Near bank: Dad, Mom, both sons and both daughters. Far bank: the raft, the guard and the thief.'],
      ['Send the guard back', 'Near bank: the raft, Dad, Mom, both sons, both daughters and the guard. Far bank: the thief.'],
      ['Send the guard and a son across', 'Near bank: Dad, Mom, a son and both daughters. Far bank: the raft, a son, the guard and the thief.'],
      ['Send the guard and the thief back', 'Near bank: the raft, Dad, Mom, a son, both daughters, the guard and the thief. Far bank: a son.'],
      ['Send Dad and a son across', 'Near bank: Mom, both daughters, the guard and the thief. Far bank: the raft, Dad and both sons.'],
      ['Send Dad back', 'Near bank: the raft, Dad, Mom, both daughters, the guard and the thief. Far bank: both sons.'],
      ['Send Dad and Mom across', 'Near bank: both daughters, the guard and the thief. Far bank: the raft, Dad, Mom and both sons.'],
      ['Send Mom back', 'Near bank: the raft, Mom, both daughters, the guard and the thief. Far bank: Dad and both sons.'],
      ['Send the guard and the thief across', 'Near bank: Mom and both daughters. Far bank: the raft, Dad, both sons, the guard and the thief.'],
      ['Send Dad back', 'Near bank: the raft, Dad, Mom and both daughters. Far bank: both sons, the guard and the thief.'],
      ['Send Dad and Mom across', 'Near bank: both daughters. Far bank: the raft, Dad, Mom, both sons, the guard and the thief.'],
      ['Send Mom back', 'Near bank: the raft, Mom and both daughters. Far bank: Dad, both sons, the guard and the thief.'],
      ['Send Mom and a daughter across', 'Near bank: a daughter. Far bank: the raft, Dad, Mom, both sons, a daughter, the guard and the thief.'],
      ['Send the guard and the thief back', 'Near bank: the raft, a daughter, the guard and the thief. Far bank: Dad, Mom, both sons and a daughter.'],
      ['Send the guard and a daughter across', 'Near bank: the thief. Far bank: the raft, Dad, Mom, both sons, both daughters and the guard.'],
      ['Send the guard back', 'Near bank: the raft, the guard and the thief. Far bank: Dad, Mom, both sons and both daughters.'],
      ['Send the guard and the thief across', 'Solved in 17 crossings!'],
    ];
    let s = r.initialState;
    for (const [i, [name, after]] of plan.entries()) {
      const pick = moveChoices(r, s).find((c) => c.label === name);
      expect(pick, `a button "${name}" at crossing ${i + 1}; there are: ${labels(s).join(' | ')}`).toBeDefined();
      s = r.apply(s, pick!.move);
      expect(spokenState(r, s, r.status(s), i + 1, level.moveNoun), `after crossing ${i + 1}`).toBe(after);
    }
    expect(r.status(s).kind).toBe('won');

    // Mom takes a daughter first, and leaves Dad with the other one.
    s = r.apply(r.initialState, moveChoices(r, r.initialState).find((c) => c.label === 'Send Mom and a daughter across')!.move);
    expect(r.status(s).kind).toBe('lost');
    expect(spokenState(r, s, r.status(s), 1, level.moveNoun)).toBe('Near bank: Dad, both sons, a daughter, the guard and the thief. Far bank: the raft, Mom and a daughter.');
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

  it("keeps the hint's words as they were", () => {
    expect(r.describeMove({ riders: ['guard', 'thief'] }, r.initialState)).toBe('The guard takes the thief across');
    expect(r.describeMove({ riders: ['father'] }, r.initialState)).toBe('Dad crosses across alone');
  });
});
