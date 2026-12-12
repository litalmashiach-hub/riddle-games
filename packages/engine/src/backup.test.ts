import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MERGE_MARK,
  SETTLED,
  STORED_KEYS,
  anyStoredMissing,
  endHoldWithoutCopy,
  holdBackupUntilRead,
  isHeldFromCopy,
  mergeProgressText,
  onStoredRestored,
  reconcileStored,
  setBackup,
  storedRestoreCount,
  writeStored,
} from './backup';
import { loadProgress, markGuideSeen, recordStars, resetSavedProgress, saveProgress } from './progress';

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
  clear() {
    this.data.clear();
  }
}

/** A stand-in for Capacitor's Preferences store. */
function preferences(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: async (k: string) => (data.has(k) ? data.get(k)! : null),
    set: async (k: string, v: string) => void data.set(k, v),
  };
}

const [PROGRESS, SETTINGS, LEVEL] = STORED_KEYS;
let local: MemoryStorage;

beforeEach(() => {
  local = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
});
afterEach(() => {
  endHoldWithoutCopy(local);
  setBackup(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('the second copy of progress and settings', () => {
  it('keeps exactly the three entries the game stores', () => {
    expect(STORED_KEYS).toEqual(['riddle-games:progress:v1', 'riddle-games:settings:v1', 'riddle-games:level:v1']);
  });

  it('with no backup set (the website), a save is a plain localStorage write', () => {
    saveProgress({ stars: { a: 2 } });
    expect(local.getItem(PROGRESS)).toBe('{"stars":{"a":2}}');
    expect(loadProgress()).toEqual({ stars: { a: 2 } });
  });

  it('with a backup set, every save writes both copies with the same text', () => {
    const prefs = preferences();
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    let p = recordStars({ stars: {} }, 'a', 3);
    p = recordStars(p, 'b', 1);
    writeStored(SETTINGS, '{"quality":"low","sound":false}');
    expect(prefs.data.get(PROGRESS)).toBe(local.getItem(PROGRESS));
    expect(JSON.parse(prefs.data.get(PROGRESS)!)).toEqual({ stars: { a: 3, b: 1 } });
    expect(prefs.data.get(SETTINGS)).toBe('{"quality":"low","sound":false}');
  });

  it('reset progress clears the stars in both copies', () => {
    const prefs = preferences();
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    recordStars({ stars: {} }, 'a', 3);
    resetSavedProgress();
    // With the count of resets that orders the two copies at start (backupNewer.test.ts); the game never sees it.
    expect(JSON.parse(local.getItem(PROGRESS)!)).toEqual({ stars: {}, resets: 1 });
    expect(JSON.parse(prefs.data.get(PROGRESS)!)).toEqual({ stars: {}, resets: 1 });
    expect(loadProgress()).toEqual({ stars: {} });
  });

  it('a backup that throws never stops the save', () => {
    setBackup({ set: () => { throw new Error('bridge gone'); } });
    expect(() => saveProgress({ stars: { a: 1 } })).not.toThrow();
    expect(local.getItem(PROGRESS)).toBe('{"stars":{"a":1}}');
  });

  it('after the web storage is wiped, the start puts every entry back from the copy', async () => {
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}', [SETTINGS]: '{"quality":"high","sound":false}', [LEVEL]: '' });
    expect(anyStoredMissing(local)).toBe(true);
    const back = await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(back).toEqual([PROGRESS, SETTINGS, LEVEL]);
    expect(loadProgress()).toEqual({ stars: { a: 3 } });
    expect(local.getItem(SETTINGS)).toBe('{"quality":"high","sound":false}');
    expect(anyStoredMissing(local)).toBe(false);
  });

  it('after a reset and a wipe, the stars stay gone', async () => {
    const prefs = preferences({ [PROGRESS]: '{"stars":{}}' });
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(loadProgress()).toEqual({ stars: {} });
  });

  it('localStorage wins where it has the entry, and the copy is brought into line', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":2}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    const back = await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(back).toEqual([]);
    expect(local.getItem(PROGRESS)).toBe('{"stars":{"a":3,"b":2}}');
    expect(prefs.data.get(PROGRESS)).toBe('{"stars":{"a":3,"b":2}}');
    // Nothing in either: nothing is written.
    expect(local.getItem(SETTINGS)).toBeNull();
    expect(prefs.data.has(SETTINGS)).toBe(false);
  });

  it('an install from before the copy fills the copy from localStorage', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":1}}');
    local.setItem(SETTINGS, '{"quality":"low","sound":true}');
    const prefs = preferences();
    await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(Object.fromEntries(prefs.data)).toEqual({ [PROGRESS]: '{"stars":{"a":1}}', [SETTINGS]: '{"quality":"low","sound":true}' });
  });

  it('one entry that fails to read does not stop the other, and nothing rejects', async () => {
    const prefs = preferences({ [SETTINGS]: '{"sound":false}' });
    const get = async (k: string) => {
      if (k === PROGRESS) throw new Error('no');
      return prefs.get(k);
    };
    await expect(reconcileStored({ local, get, set: prefs.set })).resolves.toEqual([SETTINGS]);
    expect(local.getItem(SETTINGS)).toBe('{"sound":false}');
  });
});

/** A read of the copy that answers only when the test says so, or never. */
function slowPreferences(initial: Record<string, string> = {}) {
  const prefs = preferences(initial);
  const waiting: (() => void)[] = [];
  const sets: [string, string][] = [];
  return {
    ...prefs,
    sets,
    get: (k: string) => new Promise<string | null>((resolve) => waiting.push(() => resolve(prefs.data.has(k) ? prefs.data.get(k)! : null))),
    set: async (k: string, v: string) => {
      sets.push([k, v]);
      prefs.data.set(k, v);
    },
    /** Lets every read asked so far answer. */
    answer: () => waiting.splice(0).forEach((f) => f()),
  };
}

/** Lets pending promise callbacks run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

/** As the app starts (apps/web/src/backup.ts): hold, set the copy, read it back beside the game. */
function startApp(prefs: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<unknown>; data: Map<string, string> }) {
  holdBackupUntilRead(local);
  setBackup({ set: (k, v) => void prefs.set(k, v) });
  return reconcileStored({ local, get: prefs.get, set: prefs.set });
}

describe('a read of the copy that is slow, or never answers', () => {
  const OLD = { [PROGRESS]: '{"stars":{"a":3,"b":2},"guidesSeen":["a"]}', [SETTINGS]: '{"quality":"low","sound":false}' };

  it('until the copy of an entry has been read, a save of it never reaches the copy', async () => {
    // The web storage was wiped; the copy holds the player's stars, and its read hangs.
    const prefs = slowPreferences(OLD);
    void startApp(prefs);
    expect(isHeldFromCopy(PROGRESS)).toBe(true);
    // The game started without them (the start's wait ran out), and the player wins a level.
    recordStars(loadProgress(), 'c', 3);
    writeStored(SETTINGS, '{"quality":"high","sound":true}');
    await settle();
    expect(prefs.sets, 'nothing written to the copy').toEqual([]);
    expect(prefs.data.get(PROGRESS)).toBe(OLD[PROGRESS]);
    expect(prefs.data.get(SETTINGS)).toBe(OLD[SETTINGS]);
    // The game itself has its new star, and never sees the mark.
    expect(loadProgress()).toEqual({ stars: { c: 3 } });
    expect(JSON.parse(local.getItem(PROGRESS)!)[MERGE_MARK]).toBe(true);
  });

  it('a late answer merges the stars: the best of each level, and every guide seen; the copy then gets them too', async () => {
    const prefs = slowPreferences(OLD);
    const done = startApp(prefs);
    const heard: string[] = [];
    const stop = onStoredRestored((k) => heard.push(k));
    const before = storedRestoreCount();
    let p = recordStars(loadProgress(), 'c', 3);
    p = recordStars(p, 'b', 3);
    markGuideSeen(p, 'c');
    prefs.answer();
    await done;
    stop();
    const merged = { stars: { a: 3, b: 3, c: 3 }, guidesSeen: ['a', 'c'] };
    expect(loadProgress()).toEqual(merged);
    // No mark left: its name is listed as settled, in both copies.
    const settledOnce = { ...merged, [SETTLED]: [expect.any(String)] };
    expect(JSON.parse(local.getItem(PROGRESS)!), 'no mark left').toEqual(settledOnce);
    expect(JSON.parse(prefs.data.get(PROGRESS)!)).toEqual(settledOnce);
    // The settings that were missing come back as they were.
    expect(local.getItem(SETTINGS)).toBe(OLD[SETTINGS]);
    expect(heard.sort()).toEqual([PROGRESS, SETTINGS].sort());
    expect(storedRestoreCount()).toBe(before + 2);
    // From now on, saves reach the copy at once.
    expect(isHeldFromCopy(PROGRESS)).toBe(false);
    recordStars(loadProgress(), 'd', 1);
    expect(JSON.parse(prefs.data.get(PROGRESS)!).stars.d).toBe(1);
  });

  it('a late answer with nothing saved meanwhile simply puts everything back', async () => {
    const prefs = slowPreferences(OLD);
    const done = startApp(prefs);
    expect(loadProgress()).toEqual({ stars: {} });
    prefs.answer();
    await expect(done).resolves.toEqual([PROGRESS, SETTINGS]);
    expect(local.getItem(PROGRESS)).toBe(OLD[PROGRESS]);
    expect(prefs.sets).toEqual([]);
  });

  it('a read that never answers in this run: the next start merges what was saved meanwhile, and loses nothing', async () => {
    const first = slowPreferences(OLD);
    void startApp(first);
    recordStars(loadProgress(), 'c', 2);
    await settle();
    expect(first.data.get(PROGRESS)).toBe(OLD[PROGRESS]);
    // The app is ended. At the next start localStorage has progress, so the start doesn't wait; the copy answers.
    endHoldWithoutCopy({ getItem: () => null, setItem: () => {} }); // only clears this module's run state, as a quit does
    setBackup(null);
    expect(anyStoredMissing(local)).toBe(true); // the settings are still missing from the web storage
    const second = preferences(Object.fromEntries(first.data));
    await startApp(second);
    expect(loadProgress()).toEqual({ stars: { a: 3, b: 2, c: 2 }, guidesSeen: ['a'] });
    expect(JSON.parse(second.data.get(PROGRESS)!)).toEqual({ stars: { a: 3, b: 2, c: 2 }, guidesSeen: ['a'], [SETTLED]: [expect.any(String)] });
  });

  it('without the mark, the copy is still never written before it is read, and localStorage then wins as before', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":2}}');
    const prefs = slowPreferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    const done = startApp(prefs);
    recordStars(loadProgress(), 'c', 1);
    expect(JSON.parse(local.getItem(PROGRESS)!)[MERGE_MARK], 'an entry that was there at start is not marked').toBeUndefined();
    await settle();
    expect(prefs.sets).toEqual([]);
    prefs.answer();
    await done;
    expect(JSON.parse(prefs.data.get(PROGRESS)!)).toEqual({ stars: { a: 3, b: 2, c: 1 } });
  });

  it('Reset progress while the read hangs is not undone by a late answer', async () => {
    const prefs = slowPreferences(OLD);
    const done = startApp(prefs);
    recordStars(loadProgress(), 'c', 3);
    resetSavedProgress();
    recordStars(loadProgress(), 'a', 1);
    prefs.answer();
    await done;
    expect(loadProgress().stars).toEqual({ a: 1 });
    // Settled: the merge mark of the first win, and the reset's mark that took its place.
    expect(JSON.parse(prefs.data.get(PROGRESS)!)).toEqual({ stars: { a: 1 }, resets: 1, [SETTLED]: [expect.any(String), expect.any(String)] });
  });

  it('a read that fails keeps that entry away from the copy for the rest of the run', async () => {
    const prefs = preferences(OLD);
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    await reconcileStored({
      local,
      get: async (k) => {
        if (k === PROGRESS) throw new Error('bridge gone');
        return prefs.get(k);
      },
      set: prefs.set,
    });
    recordStars(loadProgress(), 'c', 3);
    expect(prefs.data.get(PROGRESS)).toBe(OLD[PROGRESS]);
    expect(JSON.parse(local.getItem(PROGRESS)!)[MERGE_MARK]).toBe(true);
    // The settings' read answered: they are restored, and copied again from now on.
    writeStored(SETTINGS, '{"quality":"high","sound":true}');
    expect(prefs.data.get(SETTINGS)).toBe('{"quality":"high","sound":true}');
  });

  it('a start with no copy to read (no native shell) ends the hold and takes the mark off', () => {
    holdBackupUntilRead(local);
    recordStars(loadProgress(), 'c', 3);
    expect(JSON.parse(local.getItem(PROGRESS)!)[MERGE_MARK]).toBe(true);
    endHoldWithoutCopy(local);
    expect(local.getItem(PROGRESS)).toBe('{"stars":{"c":3}}');
    expect(isHeldFromCopy(PROGRESS)).toBe(false);
  });

  it('a save made from older progress never lowers the stars stored, nor forgets a guide seen; only a reset does', () => {
    // As a screen drawn before the copy came back, and not yet redrawn, would save.
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":2},"guidesSeen":["a"]}');
    saveProgress({ stars: { b: 1, c: 3 } });
    expect(loadProgress()).toEqual({ stars: { a: 3, b: 2, c: 3 }, guidesSeen: ['a'] });
    resetSavedProgress();
    expect(loadProgress()).toEqual({ stars: {} });
  });

  it('merging keeps the earlier first win and the later rating request', () => {
    const mine = JSON.stringify({ stars: { a: 1, x: 2 }, firstWin: '2027-01-05', ratingAsked: { day: '2027-01-06', solved: 1 }, [MERGE_MARK]: true });
    const kept = JSON.stringify({ stars: { a: 3 }, firstWin: '2026-12-20', ratingAsked: { day: '2026-12-21', solved: 4 } });
    expect(JSON.parse(mergeProgressText(mine, kept))).toEqual({ stars: { a: 3, x: 2 }, firstWin: '2026-12-20', ratingAsked: { day: '2027-01-06', solved: 1 } });
    expect(mergeProgressText(mine, 'not json'), 'a copy that cannot be read loses nothing of ours').toBe(JSON.stringify({ stars: { a: 1, x: 2 }, firstWin: '2027-01-05', ratingAsked: { day: '2027-01-06', solved: 1 } }));
  });
});
