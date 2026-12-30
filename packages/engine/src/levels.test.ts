import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../../apps/web/src/levels';
import { SOLVER_LIMIT, solve } from './solver';
import type { RiddleRules } from './types';

/**
 * The solver gives up after SOLVER_LIMIT positions, and then has no hint, just as when no win is left.
 * The shell tells the player "no way to win from here" in both cases, which is only true while no
 * level can make the solver give up. So every level's positions are counted here, all of them, from
 * the start: a search from any position of a level sees no more than these.
 *
 * The levels are the game's own list (apps/web/src/levels.ts), whichever file holds their rules:
 * a level that the game can show is a level that is counted here.
 */
const PARTS = ['legalMoves', 'apply', 'status', 'key'] as const;

/** How many positions a level has, from its start. Stops counting just past `limit`. Throws if the level has no rules to count. */
function positions(level: object | undefined, limit: number): number {
  const rules = (level as { rules?: Partial<RiddleRules<unknown, unknown>> } | undefined)?.rules;
  if (!rules || !('initialState' in rules) || PARTS.some((part) => typeof rules[part] !== 'function')) {
    throw new Error('the level has no rules that can be counted');
  }
  const { initialState, legalMoves, apply, status, key } = rules as RiddleRules<unknown, unknown>;
  const seen = new Set<string>([key(initialState)]);
  const open: unknown[] = [initialState];
  for (let i = 0; i < open.length && seen.size <= limit; i++) {
    for (const move of legalMoves(open[i])) {
      const next = apply(open[i], move);
      const k = key(next);
      if (seen.has(k)) continue;
      seen.add(k);
      if (status(next).kind === 'playing') open.push(next);
    }
  }
  return seen.size;
}

/** What the guard asks of one level. */
function expectSearchable(level: object | undefined, limit = SOLVER_LIMIT) {
  expect(positions(level, limit)).toBeLessThanOrEqual(limit);
}

const FOLDERS = Object.keys(import.meta.glob('../../../levels/*/package.json'));
const BUILT = LEVELS.filter((entry) => entry.level);
// A level's code comes when it is asked for (apps/web/src/levels.ts): all of it is asked for here, before the tests are listed.
const LOADED = new Map(await Promise.all(BUILT.map(async (entry) => [entry.id, await entry.level!.load()] as const)));

describe('every level', () => {
  it('is found: the game lists as many levels as there are level folders', () => {
    expect(BUILT.length).toBeGreaterThanOrEqual(22);
    expect(BUILT.length).toBe(FOLDERS.length);
    expect(new Set(BUILT.map((entry) => entry.id)).size).toBe(BUILT.length);
  });

  // The map and the music go by the game's list alone, before a level's code is here: the two must agree.
  it.each(BUILT.map((entry) => [entry.number, entry.id, entry] as const))('%i %s: the list says of it what the level says of itself', (_n, _id, entry) => {
    // Not the tagline: only the list's is ever shown.
    const { id, number, title, world } = LOADED.get(entry.id)!;
    expect({ id, number, title, world }).toEqual({ id: entry.id, number: entry.number, title: entry.title, world: entry.world });
  });

  for (const entry of BUILT) {
    it(`${entry.number} ${entry.id}: the solver can search it to the end, so "no hint" means "no win left"`, () => {
      expectSearchable(LOADED.get(entry.id));
    }, 60_000);
  }

  // A loss that one Undo can't save must not lead with Undo: the player takes the gold button, has no win left,
  // and loses again at the next move (seen in level 14 by a first-time player: 8 of 9 lanterns lit, 1 tap left).
  for (const entry of BUILT) {
    it(`${entry.number} ${entry.id}: if a loss can come where no win is left, its loss card may lead with Restart`, () => {
      const level = LOADED.get(entry.id)!;
      const stuck = stuckLoss(level.rules as RiddleRules<unknown, unknown>);
      if (stuck) expect(level.restartWhenStuck, `a loss that one Undo can't save: ${stuck}`).toBe(true);
    }, 60_000);
  }
});

/**
 * A way to a loss from a position with no win left, in words, or null if the level has none. Two searches:
 * every position the level has, by its own key; and, for a level whose key leaves out a count of moves (a level
 * lost by running out of taps or slides), a long walk that never wins and takes a losing move once there is one.
 */
function stuckLoss(rules: RiddleRules<unknown, unknown>): string | null {
  const { initialState, legalMoves, apply, status, key } = rules;
  const index = new Map<string, number>();
  const states: unknown[] = [];
  const next: number[][] = [];
  const add = (s: unknown) => {
    const k = key(s);
    if (!index.has(k)) (index.set(k, states.length), states.push(s), next.push([]));
    return index.get(k)!;
  };
  add(initialState);
  for (let i = 0; i < states.length; i++) {
    if (status(states[i]).kind === 'playing') for (const m of legalMoves(states[i])) next[i].push(add(apply(states[i], m)));
  }
  const kind = states.map((s) => status(s).kind);
  const wins = kind.map((k) => k === 'won');
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < states.length; i++) {
      if (!wins[i] && kind[i] === 'playing' && next[i].some((j) => wins[j])) changed = wins[i] = true;
    }
  }
  for (let i = 0; i < states.length; i++) {
    if (kind[i] === 'playing' && !wins[i] && next[i].some((j) => kind[j] === 'lost')) return `position ${key(states[i])} has no win, and a move from it loses`;
  }
  let state = initialState;
  let seed = 7;
  for (let i = 0; i < 400; i++) {
    const moves = legalMoves(state).map((m) => apply(state, m));
    const losing = moves.find((after) => status(after).kind === 'lost');
    if (losing) return solve(rules, state) ? null : `after ${i} moves of a walk, no win is left, and a move loses`;
    const going = moves.filter((after) => status(after).kind === 'playing');
    if (!going.length) return null;
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    state = going[seed % going.length];
  }
  return null;
}

describe('the guard itself', () => {
  /** A counter from 0 that wins at `goal`: goal + 1 positions. */
  const counter = (goal: number): RiddleRules<number, 1> => ({
    initialState: 0,
    legalMoves: () => [1],
    apply: (n) => n + 1,
    status: (n) => (n === goal ? { kind: 'won' } : { kind: 'playing' }),
    key: String,
    describeMove: () => 'Add 1',
  });

  it('reads the limit that the solver uses', () => {
    // One position under the limit is solved, one over is given up: the limit is the solver's own.
    expect(solve(counter(SOLVER_LIMIT - 1))?.moves).toHaveLength(SOLVER_LIMIT - 1);
    expect(solve(counter(SOLVER_LIMIT + 1))).toBeNull();
  });

  it('passes a level under the limit, and fails it once the limit is lowered', () => {
    expectSearchable({ rules: counter(99) }, 100);
    expect(() => expectSearchable({ rules: counter(99) }, 99)).toThrow(/expected 100 to be less than or equal to 99/);
    // A real level too: level 1 has more than ten positions.
    expect(() => expectSearchable(LOADED.get(BUILT[0].id), 10)).toThrow(/expected 11 to be less than or equal to 10/);
  });

  it('fails a registered level that has no rules it can count', () => {
    const { rules, ...noRules } = LOADED.get(BUILT[0].id)!;
    expect(() => expectSearchable(noRules)).toThrow(/no rules that can be counted/);
    expect(() => expectSearchable({ rules: { ...rules, legalMoves: undefined } })).toThrow(/no rules that can be counted/);
    expect(() => expectSearchable(undefined)).toThrow(/no rules that can be counted/);
  });
});
