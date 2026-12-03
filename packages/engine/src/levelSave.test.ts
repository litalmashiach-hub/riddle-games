import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../../../apps/web/src/levels';
import { setBackup } from './backup';
import {
  LEVEL_SAVE_KEY,
  clearLevelSave,
  keepLevelSaved,
  readLevelSave,
  resumeFrom,
  resumeLevel,
  savedLevelId,
  writeLevelSave,
} from './levelSave';
import { createSession } from './session';
import { solve } from './solver';
import type { RiddleLevel, RiddleRules } from './types';

/** A stand-in for the page's localStorage (vitest runs in node, which has none). */
class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

// A tiny riddle: reach 5 by adding 1 or 2, never landing on 3. Moves are objects, to check that a replay plays the
// rules' own move objects.
type Move = { add: number };
const rules: RiddleRules<number, Move> = {
  initialState: 0,
  legalMoves: (s) => [1, 2].filter((d) => s + d <= 5).map((add) => ({ add })),
  apply: (s, m) => s + m.add,
  status: (s) => (s === 3 ? { kind: 'lost', reason: 'Landed on 3' } : s === 5 ? { kind: 'won' } : { kind: 'playing' }),
  key: (s) => String(s),
  describeMove: (m) => `Add ${m.add}`,
};
const level = { id: 'add-up', rules, moveDurationMs: 10, bestMoves: 3 } as unknown as RiddleLevel<number, Move>;
const other = { ...level, id: 'other' } as RiddleLevel<number, Move>;

let local: MemoryStorage;
const stored = () => local.getItem(LEVEL_SAVE_KEY);

beforeEach(() => {
  local = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  setBackup(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

/** Plays a move and lets its animation time pass. */
function play(s: ReturnType<typeof createSession<number, Move>>, add: number) {
  s.getState().play({ add });
  vi.advanceTimersByTime(1000);
}

describe('saving a level left unfinished', () => {
  it('saves after every move, and brings back the same moves, state, redo list and hints', () => {
    const s = createSession(level);
    const stop = keepLevelSaved(s);
    play(s, 1);
    expect(readLevelSave()).toMatchObject({ level: 'add-up', moves: [{ add: 1 }], undone: [], hints: 0, at: '1' });
    play(s, 1);
    s.getState().askHint();
    s.getState().undo();
    stop();
    expect(readLevelSave()).toMatchObject({ moves: [{ add: 1 }], undone: [{ add: 1 }], hints: 1, at: '1' });

    const back = createSession(level, resumeLevel(level));
    const st = back.getState();
    expect(st.history).toEqual([0, 1]);
    expect(st.moves).toEqual([{ add: 1 }]);
    expect(st.future).toEqual([{ state: 2, move: { add: 1 } }]);
    expect(st.hintsUsed).toBe(1);
    expect(st.status.kind).toBe('playing');
    expect(st.busy).toBe(false);
    // The redo list works on the run brought back.
    st.redo();
    expect(back.getState().history).toEqual([0, 1, 2]);
  });

  it('the moves brought back are the rules’ own move objects', () => {
    writeLevelSave(level, { history: [0, 2], moves: [{ add: 2 }], future: [], hintsUsed: 0 });
    const run = resumeLevel(level)!;
    expect(rules.legalMoves(0)).toContainEqual(run.moves[0]);
    expect(run.history).toEqual([0, 2]);
  });

  it('clears the save on a restart', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 2);
    expect(savedLevelId()).toBe('add-up');
    s.getState().restart();
    expect(stored()).toBe('');
    expect(resumeLevel(level)).toBeNull();
  });

  it('clears the save on a win, and on a loss; an undo of the loss saves again', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    play(s, 2);
    play(s, 1);
    expect(s.getState().status.kind).toBe('lost');
    expect(stored()).toBe('');
    s.getState().undo();
    expect(readLevelSave()).toMatchObject({ moves: [{ add: 2 }], undone: [{ add: 1 }] });
    play(s, 2);
    play(s, 1);
    expect(s.getState().status.kind).toBe('won');
    expect(stored()).toBe('');
  });

  it('a timer that fires after the level was left writes nothing', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    s.getState().play({ add: 2 });
    clearLevelSave(); // the shell clears the save when the player leaves
    vi.advanceTimersByTime(1000); // the move's animation ends: `busy` changes, nothing else
    expect(stored()).toBe('');
  });

  it('a fresh level with no moves and no hints leaves no entry at all', () => {
    const s = createSession(level);
    keepLevelSaved(s);
    s.getState().restart();
    expect(stored()).toBeNull();
  });

  it('a save of another level is not brought back here, and is left for its own level', () => {
    writeLevelSave(level, { history: [0, 1], moves: [{ add: 1 }], future: [], hintsUsed: 0 });
    expect(resumeLevel(other)).toBeNull();
    expect(savedLevelId()).toBe('add-up');
    expect(resumeLevel(level)?.history).toEqual([0, 1]);
  });

  it('with the app’s copy set, every save and clear reaches it too', () => {
    const copy = new Map<string, string>();
    setBackup({ set: (k, v) => void copy.set(k, v) });
    writeLevelSave(level, { history: [0, 1], moves: [{ add: 1 }], future: [], hintsUsed: 0 });
    expect(copy.get(LEVEL_SAVE_KEY)).toBe(stored());
    clearLevelSave();
    expect(copy.get(LEVEL_SAVE_KEY)).toBe('');
  });
});

describe('a save that can’t be brought back exactly is dropped', () => {
  const good = () => {
    writeLevelSave(level, { history: [0, 1, 2], moves: [{ add: 1 }, { add: 1 }], future: [], hintsUsed: 0 });
    return JSON.parse(stored()!);
  };
  const put = (v: unknown) => local.setItem(LEVEL_SAVE_KEY, typeof v === 'string' ? v : JSON.stringify(v));

  it.each([
    ['text that is not JSON', '{"format":1,"level":"add-up",'],
    ['JSON of the wrong shape', '[1,2,3]'],
    ['null', 'null'],
    ['a missing list of moves', { format: 1, level: 'add-up', start: '0', undone: [], hints: 0, at: '0' }],
    ['a negative hint count', { format: 1, level: 'add-up', start: '0', moves: [{ add: 1 }], undone: [], hints: -1, at: '1' }],
  ])('a corrupt save: %s', (_, v) => {
    put(v);
    expect(readLevelSave()).toBeNull();
    expect(resumeLevel(level)).toBeNull();
  });

  it('a save of an older or newer format', () => {
    put({ ...good(), format: 0 });
    expect(resumeLevel(level)).toBeNull();
    put({ ...good(), format: 2 });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a level whose start changed', () => {
    put({ ...good(), start: '7' });
    expect(resumeLevel(level)).toBeNull();
    expect(stored()).toBe('');
  });

  it('a move the rules no longer offer', () => {
    put({ ...good(), moves: [{ add: 1 }, { add: 9 }], at: '10' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('moves that now lead elsewhere than the state saved (rules changed)', () => {
    put({ ...good(), at: '3' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a save that would open into a lost level', () => {
    put({ ...good(), moves: [{ add: 1 }, { add: 2 }], at: '3' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a save that would open into a won level', () => {
    put({ ...good(), moves: [{ add: 2 }, { add: 2 }, { add: 1 }], at: '5' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a move made after the level was already over', () => {
    put({ ...good(), moves: [{ add: 1 }, { add: 2 }, { add: 1 }], at: '4' });
    expect(resumeLevel(level)).toBeNull();
  });

  it('a redo list that no longer replays drops only the redo list', () => {
    put({ ...good(), undone: [{ add: 9 }] });
    const run = resumeLevel(level)!;
    expect(run.moves).toHaveLength(2);
    expect(run.future).toEqual([]);
  });

  it('a level whose rules throw while replaying', () => {
    const broken = { ...level, rules: { ...rules, apply: () => { throw new Error('boom'); } } } as RiddleLevel<number, Move>;
    expect(resumeFrom(broken, good())).toBeNull();
  });
});

// A level's code comes when it is asked for (apps/web/src/levels.ts): all of it is asked for here, before the tests are listed.
const BUILT = await Promise.all(LEVELS.filter((l) => l.level).map((l) => l.level!.load()));

describe('every level of the game saves and comes back exactly', () => {
  it('has all 35 levels', () => expect(BUILT).toHaveLength(35));

  it.each(BUILT.map((l) => [l.number, l.id, l] as const))('level %i (%s)', (_n, _id, lvl) => {
    const r = lvl.rules as RiddleRules<unknown, unknown>;
    const solution = solve(r)!.moves;
    // Half the way to a win, then one move undone so that the redo list is kept too.
    const made = solution.slice(0, Math.max(1, Math.floor(solution.length / 2)));
    const s = createSession(lvl);
    const stop = keepLevelSaved(s);
    for (const m of made) {
      s.getState().play(m);
      vi.advanceTimersByTime(60_000);
    }
    s.getState().askHint();
    if (made.length > 1) s.getState().undo();
    stop();
    const before = s.getState();
    expect(before.status.kind).toBe('playing');

    // The save passes through text, as on the device.
    const text = local.getItem(LEVEL_SAVE_KEY)!;
    local.setItem(LEVEL_SAVE_KEY, String(text));
    const back = createSession(lvl, resumeLevel(lvl)).getState();
    expect(back.moves.length).toBe(before.moves.length);
    expect(back.history.map((x) => r.key(x))).toEqual(before.history.map((x) => r.key(x)));
    expect(JSON.stringify(back.history[back.history.length - 1])).toBe(JSON.stringify(before.history[before.history.length - 1]));
    expect(back.future.map((f) => r.key(f.state))).toEqual(before.future.map((f) => r.key(f.state)));
    expect(back.hintsUsed).toBe(before.hintsUsed);
    expect(back.status).toEqual(before.status);
    // The run brought back plays on to a win.
    const rest = solve({ ...r, initialState: back.history[back.history.length - 1] })!.moves;
    const again = createSession(lvl, resumeLevel(lvl));
    for (const m of rest) {
      again.getState().play(m);
      vi.advanceTimersByTime(60_000);
    }
    expect(again.getState().status.kind).toBe('won');
  });
});
