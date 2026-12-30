import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../../../apps/web/src/levels';
import { LEVEL_SAVE_KEY, keepLevelSaved, readLevelSave, resumeFrom, resumeLevel } from './levelSave';
import { createSession } from './session';
import type { RiddleLevel, RiddleStatus } from './types';

/**
 * A run left unfinished comes back whole after any move a finger can make, not only after the moves the solver
 * makes. The scenes play what was tapped: a pair in the order it was picked, any of the like explorers, any
 * weighing. `legalMoves` lists only some of those, and one that was not listed used to lose the whole run.
 */

type State = any;
type Move = any;

/** All ways to pick one or two of these, a pair in both orders. */
const oneOrTwo = (who: string[]) => [...who.map((a) => [a]), ...who.flatMap((a) => who.filter((b) => b !== a).map((b) => [a, b]))];
const at = (where: Record<string, unknown>, side: unknown, who: string) => who.split(' ').filter((w) => where[w] === side);

/** A firefly may go to any other jar with room that is empty or has its own kind on top (tapJar in level 16's scene). */
const jarMoves = ({ jars }: State): Move[] =>
  jars.flatMap((a: string[], from: number) =>
    jars.flatMap((b: string[], to: number) => (from !== to && a.length > 0 && b.length < 4 && (b.length === 0 || b[b.length - 1] === a[a.length - 1]) ? [{ from, to }] : [])),
  );

/**
 * What the scene can send, for each level whose scene can send more than `legalMoves` lists. Written out from what
 * the scene takes (its Scene.tsx), and not from the rules' own `isLegal`, which is under test here.
 */
const SCENE_MOVES: Record<number, (s: State, random: () => number) => Move[]> = {
  6: (s) => oneOrTwo(at(s, s.boat, 'e0 e1 e2 g0 g1 g2')).map((riders) => ({ riders })),
  7: (s) => oneOrTwo(at(s.at, s.balloon, 'g0 g1 g2 l0 l1 l2')).map((riders) => ({ riders })),
  9: (s) => oneOrTwo(at(s.pos, s.lantern, 'zip mira bo elm tuk')).map((walkers) => ({ walkers })),
  // The raft leaves only with someone who can steer, and never with a pair its own rules keep apart.
  11: (s) =>
    oneOrTwo(at(s, s.raft, 'father mother sonA sonB daughterA daughterB guard thief'))
      .filter((r) => r.some((p) => ['father', 'mother', 'guard'].includes(p)))
      .filter((r) => !r.includes('thief') || r.length === 1 || r.includes('guard'))
      .filter((r) => !(r.includes('father') && r.some((p) => p.startsWith('daughter'))) && !(r.includes('mother') && r.some((p) => p.startsWith('son'))))
      .map((riders) => ({ riders })),
  // Two to twelve coins, half on each pan, in the order they were tapped. There are millions: a few drawn at random.
  // And, at any time, any coin named as the fake: a wrong name loses.
  12: (s, random) => [
    ...Array.from({ length: s.log.length >= 3 ? 0 : 40 }, () => {
      const coins = Array.from({ length: 12 }, (_, i) => [random(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
      const n = 1 + Math.floor(random() * 6);
      return { kind: 'weigh', left: coins.slice(0, n), right: coins.slice(n, 2 * n) };
    }),
    ...Array.from({ length: 24 }, (_, i) => ({ kind: 'accuse', coin: i >> 1, heavy: i % 2 === 0 })),
  ],
  16: jarMoves,
  25: jarMoves,
};

/** The levels of those that a pair tapped in the other order, or another of the like explorers, can lose. */
const LOST_BY_SUCH_A_MOVE = [6, 7, 9, 11];

/** The same draws on every run (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BUILT: RiddleLevel[] = await Promise.all(LEVELS.filter((l) => l.level).map((l) => l.level!.load()));

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

/** All that a reopened game must have as it was: every position, every move, what Redo has, and so the count. */
const whole = (s: { history: State[]; moves: Move[]; future: unknown[] }) => ({ history: s.history, moves: s.moves, future: s.future });

/**
 * Plays `runs` runs of up to `steps` moves drawn at random from all the scene can send, and closes and opens the game
 * after each move. Half the draws are from the moves that `legalMoves` doesn't list, where there are any. A move that
 * loses is made too, and the game closed on the loss: it opens as one Undo leaves the loss, with the losing move there
 * to redo, also when `legalMoves` doesn't list it. A run ends where every move would end the level.
 * Returns how many moves were made, how many of them `legalMoves` doesn't list, and how many such moves lost.
 */
function closeAfterEveryMove(level: RiddleLevel, runs: number, steps: number) {
  const { rules } = level;
  let made = 0;
  let unlisted = 0;
  let unlistedLosses = 0;
  for (let run = 0; run < runs; run++) {
    const random = seeded(level.number * 1000 + run);
    let session = createSession(level);
    let stop = keepLevelSaved(session);
    for (let step = 0; step < steps; step++) {
      const { history } = session.getState();
      const now = history[history.length - 1];
      const listed = new Set(rules.legalMoves(now).map((m) => JSON.stringify(m)));
      const all = SCENE_MOVES[level.number]?.(now, random) ?? rules.legalMoves(now);
      const draw = (leadsTo: RiddleStatus['kind']): Move | undefined => {
        const some = all.filter((m) => rules.status(rules.apply(now, m)).kind === leadsTo);
        const rare = some.filter((m) => !listed.has(JSON.stringify(m)));
        const from = rare.length > 0 && random() < 0.5 ? rare : some;
        return from[Math.floor(random() * from.length)];
      };

      const losing = draw('lost');
      if (losing !== undefined) {
        session.getState().play(losing);
        vi.advanceTimersByTime(60_000);
        const lost = session.getState();
        const lossAfter = `level ${level.number}, run ${run}, a loss: ${JSON.stringify(losing)}`;
        expect(lost.status.kind, lossAfter).toBe('lost');
        stop();
        if (!listed.has(JSON.stringify(losing))) unlistedLosses++;

        // Closed on the loss.
        const reopened = createSession(level, resumeLevel(level));
        lost.undo();
        const undone = session.getState();
        expect(undone.future.map((f) => f.move)[0], lossAfter).toEqual(losing);
        expect(whole(reopened.getState()), `${lossAfter}, closed on it`).toEqual(whole(undone));
        // Redo makes the same loss again, and closed once more it is still there to redo.
        stop = keepLevelSaved(reopened);
        reopened.getState().redo();
        vi.advanceTimersByTime(60_000);
        expect(whole(reopened.getState()), `${lossAfter}, redone`).toEqual(whole(lost));
        expect(reopened.getState().status, lossAfter).toEqual(lost.status);
        stop();
        session = createSession(level, resumeLevel(level));
        expect(whole(session.getState()), `${lossAfter}, redone and closed on it`).toEqual(whole(undone));
        stop = keepLevelSaved(session);
      }

      const move = draw('playing');
      if (move === undefined) break;
      session.getState().play(move);
      vi.advanceTimersByTime(60_000);
      made++;
      if (!listed.has(JSON.stringify(move))) unlisted++;
      stop();

      const before = session.getState();
      const after = `level ${level.number}, run ${run}, move ${step + 1}: ${JSON.stringify(move)}`;
      expect(before.moves, after).toHaveLength(step + 1);
      const saved = resumeLevel(level);
      expect(saved, `${after} comes back`).not.toBeNull();
      session = createSession(level, saved);
      expect(whole(session.getState()), after).toEqual(whole(before));
      expect(session.getState().status, after).toEqual(before.status);

      // Undo and Redo work in the reopened game, and the undone move is there again after one more reopening.
      stop = keepLevelSaved(session);
      session.getState().undo();
      const undone = session.getState();
      expect(undone.history, `${after}, undone`).toEqual(before.history.slice(0, -1));
      stop();
      session = createSession(level, resumeLevel(level));
      expect(whole(session.getState()), `${after}, undone and reopened`).toEqual(whole(undone));
      stop = keepLevelSaved(session);
      session.getState().redo();
      vi.advanceTimersByTime(60_000);
      expect(whole(session.getState()), `${after}, redone`).toEqual(whole(before));
    }
    stop();
  }
  return { made, unlisted, unlistedLosses };
}

describe('a game closed after any move a finger can make opens again as it was', () => {
  it('has all 35 levels', () => expect(BUILT).toHaveLength(35));

  it.each(BUILT.map((l) => [l.number, l.id, l] as const))('level %i (%s)', (n, _id, level) => {
    const { made, unlisted, unlistedLosses } = closeAfterEveryMove(level, 12, 25);
    expect(made).toBeGreaterThan(12);
    // The test is of use only if it plays moves of the kind that used to be lost.
    if (SCENE_MOVES[n]) expect(unlisted).toBeGreaterThan(0);
    if (LOST_BY_SUCH_A_MOVE.includes(n)) expect(unlistedLosses).toBeGreaterThan(0);
  });
});

it.each([
  [16, 4],
  [25, 5],
])('level %i: a lone firefly sent to an empty jar as the last move there is patience for is there to redo', (n, empty) => {
  const level = BUILT.find((l) => l.number === n)!;
  const session = createSession(level);
  const stop = keepLevelSaved(session);
  const play = (move: Move) => {
    session.getState().play(move);
    vi.advanceTimersByTime(60_000);
  };
  play({ from: 0, to: empty });
  for (let i = 0; i < 200 && session.getState().status.kind === 'playing'; i++) play(i % 2 === 0 ? { from: empty, to: empty + 1 } : { from: empty + 1, to: empty });
  stop();
  const lost = session.getState();
  expect(lost.status.kind).toBe('lost');
  const reopened = createSession(level, resumeLevel(level));
  lost.undo();
  expect(session.getState().future).toHaveLength(1);
  expect(whole(reopened.getState())).toEqual(whole(session.getState()));
});

describe('a saved move that no finger can make drops the run', () => {
  // Every one is tried as the first move, with the save's end position worked out from it, so that only the move is wrong.
  const crews = (key: string, here: string[]) => [
    { [key]: [] },
    { [key]: [here[0], here[0]] },
    { [key]: here.slice(0, 3) },
    { [key]: [here[0], 'nobody'] },
    { [key]: here[0] },
    { [key]: null },
    { [key]: { 0: here[0], length: 1 } },
    {},
    null,
    7,
  ];
  /** `empty` is the first of the two empty jars. */
  const jars = (empty: number) => [
    { from: 0, to: 0 },
    { from: 0, to: 1 },
    { from: empty, to: empty + 1 },
    { from: 9, to: empty },
    { from: 0, to: 9 },
    { from: '0', to: empty },
    { from: '0', to: 0 },
    { from: 0.5, to: empty },
    { from: 0 },
    null,
  ];
  const IMPOSSIBLE: Record<number, unknown[]> = {
    6: [...crews('riders', ['e0', 'e1', 'g0']), { riders: ['boat'] }, { riders: ['e0', 'boat'] }],
    7: crews('riders', ['g0', 'l0', 'g1']),
    9: crews('walkers', ['zip', 'mira', 'bo']),
    11: [...crews('riders', ['father', 'mother', 'guard']), { riders: ['thief'] }, { riders: ['sonB', 'sonA'] }, { riders: ['thief', 'father'] }, { riders: ['daughterB', 'father'] }, { riders: ['father', 'raft'] }],
    12: [
      { kind: 'weigh', left: [], right: [] },
      { kind: 'weigh', left: [0, 1], right: [2] },
      { kind: 'weigh', left: [0], right: [0] },
      { kind: 'weigh', left: [0, 0], right: [1, 2] },
      { kind: 'weigh', left: [12], right: [0] },
      { kind: 'weigh', left: [-1], right: [0] },
      { kind: 'weigh', left: [0.5], right: [1] },
      { kind: 'weigh', left: ['0'], right: [1] },
      { kind: 'weigh', left: '0', right: '1' },
      { kind: 'weigh', left: [0] },
      { kind: 'shake', left: [3], right: [1] },
      null,
    ],
    16: jars(4),
    25: jars(5),
  };

  it.each(Object.keys(SCENE_MOVES).map(Number))('level %i', (n) => {
    const level = BUILT.find((l) => l.number === n)!;
    const { rules } = level;
    const start = rules.key(rules.initialState);
    const save = (moves: unknown[], undone: unknown[], end: string) => ({ format: 1 as const, level: level.id, start, moves, undone, hints: 1, at: end });
    for (const move of IMPOSSIBLE[n]) {
      let end = start;
      try {
        end = rules.key(rules.apply(rules.initialState, move));
      } catch {
        // Not even the shape of a move.
      }
      expect(resumeFrom(level, save([move], [], end)), JSON.stringify(move)).toBeNull();
      // In the redo list, it drops that list alone: the run is still kept.
      const kept = resumeFrom(level, save([], [move], start));
      expect(kept, `${JSON.stringify(move)} to redo`).not.toBeNull();
      expect(kept!.future).toEqual([]);
    }
  });

  it('level 12: no fourth weighing, and none after a coin is named', () => {
    const level = BUILT.find((l) => l.number === 12)!;
    const weigh = { kind: 'weigh', left: [3], right: [1] };
    const three = [weigh, weigh, weigh];
    const run = (moves: Move[]) => {
      const { rules } = level;
      const now = moves.reduce((s, m) => rules.apply(s, m), rules.initialState);
      return resumeFrom(level, { format: 1, level: level.id, start: rules.key(rules.initialState), moves, undone: [], hints: 0, at: rules.key(now) });
    };
    expect(run(three)?.moves).toEqual(three);
    expect(run([...three, weigh])).toBeNull();
    expect(run([{ kind: 'accuse', coin: 0, heavy: true }, weigh])).toBeNull();
  });

  it('a pair who are not both at the boat', () => {
    // Explorer 2 and guardian 3 crossed: neither can leave the near bank again, nor explorer 1 the far one.
    const level = BUILT.find((l) => l.number === 6)!;
    const { rules } = level;
    const crossed = { riders: ['e1', 'g2'] };
    const there = rules.apply(rules.initialState, crossed);
    const save = (riders: string[]) => ({ format: 1 as const, level: level.id, start: rules.key(rules.initialState), moves: [crossed, { riders }], undone: [], hints: 0, at: rules.key(rules.apply(there, { riders })) });
    expect(resumeFrom(level, save(['e1']))).not.toBeNull();
    expect(resumeFrom(level, save(['e0']))).toBeNull();
    expect(resumeFrom(level, save(['g2', 'e0']))).toBeNull();
  });
});

it('level 12: the coins come back in the order they were put on the pans', () => {
  const level = BUILT.find((l) => l.number === 12)!;
  const move = { kind: 'weigh', left: [3, 2, 1, 0], right: [7, 4, 6, 5] };
  const session = createSession(level);
  const stop = keepLevelSaved(session);
  session.getState().play(move);
  stop();
  expect(readLevelSave()?.moves).toEqual([move]);
  expect(store.get(LEVEL_SAVE_KEY)).toContain('[3,2,1,0]');
  expect(resumeLevel(level)?.moves).toEqual([move]);
});
