import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HELD_CLEARED,
  LEVEL_HELD_MARK,
  STORED_KEYS,
  endHoldWithoutCopy,
  holdBackupUntilRead,
  newerLevelSaveText,
  reconcileStored,
  setBackup,
} from './backup';
import { LEVEL_SAVE_KEY, keepLevelSaved, readLevelSave, resumeLevel, savedLevelId } from './levelSave';
import { loadProgress, recordStars } from './progress';
import { createSession } from './session';
import type { RiddleLevel, RiddleRules } from './types';

/**
 * An app ended within a fraction of a second of a level's winning move. The win's clearing write reaches the app's
 * own copy (one bridge message) but not yet the web view's storage, which stores a little later: the next start
 * found the level saved one move short of the win in localStorage, which won, and reopened it. Now the copy wins
 * over localStorage for the level save, its cleared entry over moves as much as later moves over earlier ones, unless
 * localStorage holds a save made while the copy was unread (closeAfterSave.test.ts has the same for the settings).
 */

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

function preferences(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: async (k: string) => (data.has(k) ? data.get(k)! : null),
    set: async (k: string, v: string) => void data.set(k, v),
  };
}

// Reach 5 by adding 1 or 2, never landing on 3 (as in levelSave.test.ts).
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

const [PROGRESS, , LEVEL] = STORED_KEYS;
let local: MemoryStorage;

beforeEach(() => {
  local = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  endHoldWithoutCopy(local);
  setBackup(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

function play(s: ReturnType<typeof createSession<number, Move>>, add: number) {
  s.getState().play({ add });
  vi.advanceTimersByTime(1000);
}

/** A level save as the game writes it, of `add-up` after these moves. */
const saveOf = (moves: number[]) =>
  JSON.stringify({ format: 1, level: 'add-up', start: '0', moves: moves.map((add) => ({ add })), undone: [], hints: 0, at: String(moves.reduce((a, b) => a + b, 0)) });

describe('a close right after a winning move', () => {
  it('opens on the map with the stars kept, when the web view had not yet stored the clearing write', async () => {
    const prefs = preferences();
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    const s = createSession(level);
    const stop = keepLevelSaved(s, { onWon: (n) => recordStars(loadProgress(), level.id, n) });
    play(s, 2);
    play(s, 2);
    // One move short of the win: both stores hold it.
    const oneShort = local.getItem(LEVEL_SAVE_KEY)!;
    const progressBefore = local.getItem(PROGRESS);
    expect(prefs.data.get(LEVEL)).toBe(oneShort);
    play(s, 1);
    stop();
    expect(s.getState().status.kind).toBe('won');
    expect(prefs.data.get(LEVEL)).toBe('');
    expect(JSON.parse(prefs.data.get(PROGRESS)!).stars).toEqual({ 'add-up': 3 });

    // The app is ended before the web view stored the winning move's writes: its storage is as it was before.
    local.setItem(LEVEL_SAVE_KEY, oneShort);
    if (progressBefore === null) local.removeItem(PROGRESS);
    else local.setItem(PROGRESS, progressBefore);
    setBackup(null);

    // The next start reads the copy before the first screen.
    holdBackupUntilRead(local);
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(savedLevelId()).toBeNull();
    expect(resumeLevel(level)).toBeNull();
    expect(local.getItem(LEVEL_SAVE_KEY)).toBe('');
    expect(prefs.data.get(LEVEL)).toBe('');
    expect(loadProgress().stars).toEqual({ 'add-up': 3 });
  });

  it('the same when the level was won before (a later win: stars in both stores already)', async () => {
    local.setItem(PROGRESS, '{"stars":{"add-up":2}}');
    local.setItem(LEVEL, saveOf([2, 2]));
    const prefs = preferences({ [PROGRESS]: '{"stars":{"add-up":3}}', [LEVEL]: '' });
    holdBackupUntilRead(local);
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(local.getItem(LEVEL)).toBe('');
    expect(loadProgress().stars).toEqual({ 'add-up': 3 });
  });

  it('a replay after Play again, left unfinished, comes back: both stores hold its save', async () => {
    const prefs = preferences();
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    recordStars(loadProgress(), level.id, 3);
    const s = createSession(level);
    const stop = keepLevelSaved(s);
    play(s, 2);
    play(s, 2);
    stop();
    setBackup(null);
    const saved = local.getItem(LEVEL)!;
    expect(prefs.data.get(LEVEL)).toBe(saved);

    holdBackupUntilRead(local);
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(local.getItem(LEVEL)).toBe(saved);
    expect(resumeLevel(level)?.moves).toEqual([{ add: 2 }, { add: 2 }]);
  });
});

describe('which level save the start keeps', () => {
  it('the copy cleared, localStorage with moves: cleared', () => {
    expect(newerLevelSaveText(saveOf([1]), '')).toBe('');
  });
  it('both the same: unchanged', () => {
    expect(newerLevelSaveText(saveOf([1]), saveOf([1]))).toBe(saveOf([1]));
  });
  it('localStorage cleared, the copy with moves: the copy (localStorage missed a first move\'s write)', () => {
    expect(newerLevelSaveText('', saveOf([1]))).toBe(saveOf([1]));
  });
  it('both with moves, different: the copy, either way (localStorage missed the last move\'s write, or an Undo\'s)', () => {
    expect(newerLevelSaveText(saveOf([1]), saveOf([1, 1]))).toBe(saveOf([1, 1]));
    expect(newerLevelSaveText(saveOf([1, 1]), saveOf([1]))).toBe(saveOf([1]));
  });
  it('no copy of the entry (an install from before the copy): localStorage', () => {
    expect(newerLevelSaveText(saveOf([1]), null)).toBe(saveOf([1]));
  });
  it('a save made while the copy was unread wins over the copy\'s cleared entry, and loses its mark', () => {
    const held = JSON.stringify({ ...JSON.parse(saveOf([1])), [LEVEL_HELD_MARK]: true });
    expect(JSON.parse(newerLevelSaveText(held, ''))).toEqual(JSON.parse(saveOf([1])));
    expect(JSON.parse(newerLevelSaveText(held, null))).toEqual(JSON.parse(saveOf([1])));
  });
  it('a clear made while the copy was unread wins over the copy\'s moves, and is stored as cleared', () => {
    expect(newerLevelSaveText(HELD_CLEARED, saveOf([1]))).toBe('');
    expect(newerLevelSaveText(HELD_CLEARED, null)).toBe('');
  });
  it('a damaged entry in localStorage gives way to the copy\'s cleared one, or its moves', () => {
    expect(newerLevelSaveText('{oops', '')).toBe('');
    expect(newerLevelSaveText('{oops', saveOf([1]))).toBe(saveOf([1]));
  });
  it('a damaged copy gives way to localStorage', () => {
    expect(newerLevelSaveText(saveOf([1]), '{oops')).toBe(saveOf([1]));
    expect(newerLevelSaveText('', '[1]')).toBe('');
  });
});

describe('a level saved while the copy is unread', () => {
  it('carries the mark, keeps it across a quit, and the read that answers keeps those moves', async () => {
    const prefs = preferences({ [LEVEL]: '' });
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    const s = createSession(level);
    const stop = keepLevelSaved(s);
    play(s, 1);
    stop();
    // Held from the copy, and marked; the game reads it as an ordinary save.
    expect(prefs.data.get(LEVEL)).toBe('');
    expect(JSON.parse(local.getItem(LEVEL)!)[LEVEL_HELD_MARK]).toBe(true);
    expect(readLevelSave()?.moves).toEqual([{ add: 1 }]);
    setBackup(null);

    // The app was ended before the read answered. The next start's read keeps the moves, without the mark.
    holdBackupUntilRead(local);
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(JSON.parse(local.getItem(LEVEL)!)).toEqual(JSON.parse(saveOf([1])));
    expect(prefs.data.get(LEVEL)).toBe(local.getItem(LEVEL));
    expect(resumeLevel(level)?.moves).toEqual([{ add: 1 }]);
  });

  it('a clear made while unread carries the mark alone, reads as no save, and the read keeps it cleared over the copy\'s moves', async () => {
    local.setItem(LEVEL, saveOf([1]));
    const prefs = preferences({ [LEVEL]: saveOf([1]) });
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    const s = createSession(level, resumeLevel(level));
    const stop = keepLevelSaved(s);
    s.getState().restart();
    stop();
    expect(local.getItem(LEVEL)).toBe(HELD_CLEARED);
    expect(prefs.data.get(LEVEL), 'held from the copy').toBe(saveOf([1]));
    expect(readLevelSave()).toBeNull();
    expect(savedLevelId()).toBeNull();
    expect(resumeLevel(level)).toBeNull();
    setBackup(null);

    // The app was ended before the read answered. At the next start the copy still holds the moves, but the clear
    // is newer: the level stays cleared in both stores.
    holdBackupUntilRead(local);
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(local.getItem(LEVEL)).toBe('');
    expect(prefs.data.get(LEVEL)).toBe('');
    expect(resumeLevel(level)).toBeNull();
  });

  it('a clear made once the copy has been read is written as before, as the empty entry, to both', async () => {
    local.setItem(LEVEL, saveOf([1]));
    const prefs = preferences({ [LEVEL]: saveOf([1]) });
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    const s = createSession(level, resumeLevel(level));
    const stop = keepLevelSaved(s);
    s.getState().restart();
    stop();
    expect(local.getItem(LEVEL)).toBe('');
    expect(prefs.data.get(LEVEL)).toBe('');
  });

  it('with no copy after all, the mark is taken off', () => {
    holdBackupUntilRead(local);
    const s = createSession(level);
    const stop = keepLevelSaved(s);
    play(s, 1);
    stop();
    expect(JSON.parse(local.getItem(LEVEL)!)[LEVEL_HELD_MARK]).toBe(true);
    endHoldWithoutCopy(local);
    expect(JSON.parse(local.getItem(LEVEL)!)).toEqual(JSON.parse(saveOf([1])));
  });

  it('with no copy after all, a clear held so is stored as the empty entry', () => {
    local.setItem(LEVEL, saveOf([1]));
    holdBackupUntilRead(local);
    const s = createSession(level, resumeLevel(level));
    const stop = keepLevelSaved(s);
    s.getState().restart();
    stop();
    expect(local.getItem(LEVEL)).toBe(HELD_CLEARED);
    endHoldWithoutCopy(local);
    expect(local.getItem(LEVEL)).toBe('');
  });
});
