import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARK_ID, MERGE_MARK, REPLACE_MARK, SETTLED, STORED_KEYS, endHoldWithoutCopy, holdBackupUntilRead, onStoredRestored, reconcileStored, setBackup } from './backup';
import { loadProgress, markGuideSeen, recordStars, resetSavedProgress, saveProgress } from './progress';

/**
 * Which of the two copies of the progress the app's start keeps, when both are there and differ
 * (docs/ios-app.md, "Keeping progress safe"). The web view's storage can lose its last save and keep older
 * progress, while the app's own copy has the newer one; or the copy can miss a save that the app was ended
 * before it reached. Neither may cost the player a star, and neither may undo a Reset progress.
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
  clear() {
    this.data.clear();
  }
}

function preferences(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const sets: [string, string][] = [];
  return {
    data,
    sets,
    get: async (k: string) => (data.has(k) ? data.get(k)! : null),
    set: async (k: string, v: string) => {
      sets.push([k, v]);
      data.set(k, v);
    },
  };
}

const [PROGRESS] = STORED_KEYS;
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

/** As the app starts (apps/web/src/backup.ts): hold, set the copy, read it back. */
async function startApp(prefs: ReturnType<typeof preferences>) {
  holdBackupUntilRead(local);
  setBackup({ set: (k, v) => void prefs.set(k, v) });
  return reconcileStored({ local, get: prefs.get, set: prefs.set });
}

/** Ends this run of the app as a quit does: the module's run state goes, both stores stay. */
function quit() {
  endHoldWithoutCopy({ getItem: () => null, setItem: () => {} });
  setBackup(null);
}

const stored = (text: string | null | undefined) => (text == null ? null : JSON.parse(text));

describe('the start keeps the newer of the two copies of the progress', () => {
  it('web storage that lost the last win but kept older stars: the copy brings the win back', async () => {
    // The fault this guards: a win saved to both, then the web view's storage rolled back to the save before it.
    local.setItem(PROGRESS, '{"stars":{"a":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3,"b":2}}' });
    const heard: string[] = [];
    const stop = onStoredRestored((k) => heard.push(k));
    await startApp(prefs);
    stop();
    expect(loadProgress()).toEqual({ stars: { a: 3, b: 2 } });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: { a: 3, b: 2 } });
    expect(heard, 'the screen is told, so the star shows').toEqual([PROGRESS]);
  });

  it('each copy holds something the other lacks: nothing of either is lost, and each level keeps its best', async () => {
    local.setItem(PROGRESS, JSON.stringify({ stars: { a: 1, c: 3 }, guidesSeen: ['c'], firstWin: '2027-01-03' }));
    const prefs = preferences({ [PROGRESS]: JSON.stringify({ stars: { a: 3, b: 2 }, guidesSeen: ['a'], firstWin: '2027-01-01', ratingAsked: { day: '2027-01-02', solved: 3 } }) });
    await startApp(prefs);
    const both = { stars: { a: 3, b: 2, c: 3 }, guidesSeen: ['a', 'c'], firstWin: '2027-01-01', ratingAsked: { day: '2027-01-02', solved: 3 } };
    expect(loadProgress()).toEqual(both);
    expect(stored(prefs.data.get(PROGRESS))).toEqual(both);
  });

  it('a win stored at its move reaches both; web storage then rolls back: the next start keeps the win', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    await startApp(prefs);
    const before = local.getItem(PROGRESS)!;
    recordStars(loadProgress(), 'b', 3);
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: { a: 3, b: 3 } });
    quit();
    local.setItem(PROGRESS, before); // the web view kept the save before the win
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 3, b: 3 });
  });

  it('a copy that missed the last win (the app ended before the bridge answered): web storage keeps it, and the copy gets it', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 3, b: 3 });
    expect(stored(prefs.data.get(PROGRESS)).stars).toEqual({ a: 3, b: 3 });
  });

  it('two copies alike, in another key order: nothing is rewritten and the screen is not told', async () => {
    local.setItem(PROGRESS, '{"stars":{"b":2,"a":3},"guidesSeen":["a"]}');
    const prefs = preferences({ [PROGRESS]: '{"guidesSeen":["a"],"stars":{"a":3,"b":2}}' });
    const heard: string[] = [];
    const stop = onStoredRestored((k) => heard.push(k));
    await startApp(prefs);
    stop();
    expect(local.getItem(PROGRESS)).toBe('{"stars":{"b":2,"a":3},"guidesSeen":["a"]}');
    expect(heard).toEqual([]);
  });
});

describe('Reset progress is never undone by the older copy', () => {
  it('in the app, a reset is counted beside the stars, and the game never sees the count', async () => {
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    local.setItem(PROGRESS, '{"stars":{"a":3}}');
    await startApp(prefs);
    expect(resetSavedProgress()).toEqual({ stars: {} });
    expect(stored(local.getItem(PROGRESS))).toEqual({ stars: {}, resets: 1 });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: {}, resets: 1 });
    expect(loadProgress()).toEqual({ stars: {} });
    // Later saves keep the count.
    recordStars(loadProgress(), 'b', 2);
    expect(stored(local.getItem(PROGRESS))).toEqual({ stars: { b: 2 }, resets: 1 });
    resetSavedProgress();
    expect(stored(local.getItem(PROGRESS))).toEqual({ stars: {}, resets: 2 });
  });

  it('on the website (no copy), a reset saves the empty progress, and counts it too', () => {
    recordStars({ stars: {} }, 'a', 3);
    resetSavedProgress();
    expect(local.getItem(PROGRESS)).toBe('{"stars":{},"resets":1}');
  });

  it('web storage that lost the reset but kept the stars before it: the reset holds', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":2}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{},"resets":1}' });
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: {} });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: {}, resets: 1 });
  });

  it('web storage that lost the reset and the wins after it: the copy, which has both, wins whole', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":2},"guidesSeen":["a"]}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"c":1},"resets":1}' });
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: { c: 1 } });
  });

  it('a copy that missed the reset: the reset holds, and the copy is brought into line', async () => {
    local.setItem(PROGRESS, '{"stars":{"c":1},"resets":2}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3,"b":2},"resets":1}' });
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: { c: 1 } });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: { c: 1 }, resets: 2 });
  });

  it('a copy written by the launch version (no count) and web storage reset since: the reset holds', async () => {
    local.setItem(PROGRESS, '{"stars":{},"resets":1}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: {} });
  });

  it('a reset while the read of the copy hangs, with web storage empty at start, holds against a copy reset more often', async () => {
    // The web storage lost everything; the copy holds stars won after two earlier resets. The read is slow,
    // so the game starts empty, and the player resets anyway, then wins a level.
    const waiting: (() => void)[] = [];
    const data = new Map<string, string>([[PROGRESS, '{"stars":{"a":3,"b":3},"resets":2}']]);
    const get = (k: string) => new Promise<string | null>((resolve) => waiting.push(() => resolve(data.get(k) ?? null)));
    const set = async (k: string, v: string) => void data.set(k, v);
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void set(k, v) });
    const done = reconcileStored({ local, get, set });
    resetSavedProgress();
    recordStars(loadProgress(), 'c', 1);
    waiting.splice(0).forEach((f) => f());
    await done;
    expect(loadProgress()).toEqual({ stars: { c: 1 } });
    const settled = { [SETTLED]: [expect.any(String), expect.any(String)] };
    expect(stored(data.get(PROGRESS))).toEqual({ stars: { c: 1 }, resets: 3, ...settled });
    expect(stored(local.getItem(PROGRESS))).toEqual({ stars: { c: 1 }, resets: 3, ...settled });
  });

  it('a reset while the read never answers in that run holds at the next start too', async () => {
    const data = new Map<string, string>([[PROGRESS, '{"stars":{"a":3},"resets":4}']]);
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void data.set(k, v) });
    void reconcileStored({ local, get: () => new Promise<string | null>(() => {}), set: async (k, v) => void data.set(k, v) });
    resetSavedProgress();
    markGuideSeen(loadProgress(), 'a');
    expect(stored(data.get(PROGRESS)), 'the copy is not written before it is read').toEqual({ stars: { a: 3 }, resets: 4 });
    quit();
    const prefs = preferences(Object.fromEntries(data));
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: {}, guidesSeen: ['a'] });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: {}, guidesSeen: ['a'], resets: 5, [SETTLED]: [expect.any(String), expect.any(String)] });
  });

  it('progress saved while the copy was unread (marked) merges with the copy whatever its count: nothing is lost', async () => {
    // Web storage lost everything; the game started without the copy and the player won a level meanwhile.
    local.setItem(PROGRESS, JSON.stringify({ stars: { c: 2 }, [MERGE_MARK]: true }));
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3},"resets":1}' });
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: { a: 3, c: 2 } });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: { a: 3, c: 2 }, resets: 1 });
  });

  it('a save made from older progress keeps the count stored', () => {
    local.setItem(PROGRESS, '{"stars":{"a":3},"resets":3}');
    saveProgress({ stars: { b: 1 } });
    expect(stored(local.getItem(PROGRESS))).toEqual({ stars: { a: 3, b: 1 }, resets: 3 });
  });
});

describe('a missing or damaged copy', () => {
  it('damaged web storage and a good copy: the copy is put back', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3,"b":2}}' });
    const heard: string[] = [];
    const stop = onStoredRestored((k) => heard.push(k));
    await startApp(prefs);
    stop();
    expect(loadProgress()).toEqual({ stars: { a: 3, b: 2 } });
    expect(prefs.data.get(PROGRESS)).toBe('{"stars":{"a":3,"b":2}}');
    expect(heard).toEqual([PROGRESS]);
  });

  it('a good web storage and a damaged copy: web storage stays, and mends the copy', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3}}');
    const prefs = preferences({ [PROGRESS]: 'null' });
    await startApp(prefs);
    expect(loadProgress()).toEqual({ stars: { a: 3 } });
    expect(prefs.data.get(PROGRESS)).toBe('{"stars":{"a":3}}');
  });

  it('a count that is damaged counts as none', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3},"resets":"9"}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"b":1},"resets":-2}' });
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 3, b: 1 });
  });

  it('a level whose stars are damaged in one copy keeps them from the other', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":"3","b":2}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 3, b: 2 });
  });
});

/**
 * Every mix of the two copies at start: missing, damaged, written by the launch version (no reset count), and
 * written by this version, with or without a reset since. The rule: a missing or damaged side gives way to the
 * other; a side reset more often wins whole; else each level keeps its best stars from either.
 */
describe('every mix of the two copies', () => {
  const S = {
    missing: null,
    damaged: '{"stars":{"a":3,',
    launch: '{"stars":{"a":3,"b":1},"guidesSeen":["a"]}',
    launchLater: '{"stars":{"a":2,"b":2,"c":1},"guidesSeen":["b"]}',
    reset: '{"stars":{"d":2},"resets":1}',
    resetEmpty: '{"stars":{},"resets":1}',
    resetTwice: '{"stars":{"e":1},"resets":2}',
  } as const;
  type Side = keyof typeof S;
  // [web storage, copy, stars kept]
  const table: [Side, Side, Record<string, number> | null][] = [
    ['missing', 'missing', null],
    ['missing', 'damaged', {}],
    ['missing', 'launch', { a: 3, b: 1 }],
    ['missing', 'reset', { d: 2 }],
    ['damaged', 'missing', {}],
    ['damaged', 'damaged', {}],
    ['damaged', 'launch', { a: 3, b: 1 }],
    ['damaged', 'reset', { d: 2 }],
    ['launch', 'missing', { a: 3, b: 1 }],
    ['launch', 'damaged', { a: 3, b: 1 }],
    ['launch', 'launch', { a: 3, b: 1 }],
    ['launch', 'launchLater', { a: 3, b: 2, c: 1 }],
    ['launchLater', 'launch', { a: 3, b: 2, c: 1 }],
    ['launch', 'reset', { d: 2 }],
    ['launch', 'resetEmpty', {}],
    ['reset', 'missing', { d: 2 }],
    ['reset', 'damaged', { d: 2 }],
    ['reset', 'launch', { d: 2 }],
    ['resetEmpty', 'launch', {}],
    ['reset', 'resetEmpty', { d: 2 }],
    ['resetEmpty', 'reset', { d: 2 }],
    ['reset', 'resetTwice', { e: 1 }],
    ['resetTwice', 'reset', { e: 1 }],
    ['resetTwice', 'launchLater', { e: 1 }],
  ];
  for (const [l, c, kept] of table) {
    it(`web storage ${l}, copy ${c}: ${kept === null ? 'nothing' : JSON.stringify(kept)}`, async () => {
      if (S[l] !== null) local.setItem(PROGRESS, S[l]!);
      const prefs = preferences(S[c] === null ? {} : { [PROGRESS]: S[c]! });
      await expect(startApp(prefs)).resolves.toBeDefined();
      if (kept === null) {
        expect(local.getItem(PROGRESS)).toBeNull();
        expect(prefs.data.has(PROGRESS)).toBe(false);
        return;
      }
      expect(loadProgress().stars).toEqual(kept);
      // Both copies hold the same afterwards, unless neither could be read.
      if (!(l === 'damaged' && c === 'damaged') && !(l === 'missing' && c === 'damaged')) expect(prefs.data.get(PROGRESS)).toBe(local.getItem(PROGRESS));
    });
  }
});

/**
 * A start whose read of the copy answered late leaves saves with a mark in web storage, then the read settles the
 * mark and writes a clean copy to both stores. If web storage later loses that save and the one after it, the old
 * marked save is back. Its mark is listed as settled in the copy, so it is read as a plain save: it may neither
 * undo a later reset nor drop newer stars (the checker's randomized model, two lost saves, seeds 5, 569 and 676).
 */
describe('a marked save that comes back after a read settled it', () => {
  /** A read that answers only when told. */
  function slow(initial: Record<string, string> = {}) {
    const prefs = preferences(initial);
    const waiting: (() => void)[] = [];
    return {
      ...prefs,
      get: (k: string) => new Promise<string | null>((resolve) => waiting.push(() => resolve(prefs.data.get(k) ?? null))),
      answer: () => waiting.splice(0).forEach((f) => f()),
    };
  }
  async function startSlow(prefs: ReturnType<typeof slow>) {
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    return reconcileStored({ local, get: prefs.get, set: prefs.set });
  }

  it('a reset is not undone by a win saved, marked, before it (seed 5)', async () => {
    const prefs = slow();
    const done = startSlow(prefs);
    recordStars(loadProgress(), 'c', 1);
    const winMarked = local.getItem(PROGRESS)!;
    expect(stored(winMarked)[MERGE_MARK]).toBe(true);
    resetSavedProgress();
    prefs.answer();
    await done;
    expect(loadProgress()).toEqual({ stars: {} });
    quit();
    // Web storage loses its last two saves (the read's clean-up and the reset): the marked win is back.
    local.setItem(PROGRESS, winMarked);
    await startApp(preferences(Object.fromEntries(prefs.data)));
    expect(loadProgress()).toEqual({ stars: {} });
  });

  it('a reset mark that came back does not drop a win saved to both after the read (seed 676)', async () => {
    local.setItem(PROGRESS, '{"stars":{"e":2}}');
    const prefs = slow({ [PROGRESS]: '{"stars":{"e":2}}' });
    const done = startSlow(prefs);
    resetSavedProgress();
    const resetMarked = local.getItem(PROGRESS)!;
    expect(stored(resetMarked)[REPLACE_MARK]).toBe(true);
    prefs.answer();
    await done;
    recordStars(loadProgress(), 'b', 1);
    expect(stored(prefs.data.get(PROGRESS)).stars).toEqual({ b: 1 });
    quit();
    local.setItem(PROGRESS, resetMarked);
    const next = preferences(Object.fromEntries(prefs.data));
    await startApp(next);
    expect(loadProgress()).toEqual({ stars: { b: 1 } });
    expect(stored(next.data.get(PROGRESS)).stars).toEqual({ b: 1 });
  });

  it('a newer win in the copy is not dropped by a reset mark that came back (seed 569)', async () => {
    const prefs = slow();
    const done = startSlow(prefs);
    resetSavedProgress();
    recordStars(loadProgress(), 'e', 3);
    prefs.answer();
    await done;
    const afterRead = local.getItem(PROGRESS)!;
    const marked = JSON.stringify({ ...stored(afterRead), [REPLACE_MARK]: true, [MARK_ID]: stored(afterRead)[SETTLED].at(-1) });
    quit();
    // Next run: read at once, then a win saved to both.
    await startApp(preferences(Object.fromEntries(prefs.data)));
    const copy = preferences(Object.fromEntries(prefs.data));
    setBackup({ set: (k, v) => void copy.set(k, v) });
    recordStars(loadProgress(), 'd', 3);
    quit();
    // Web storage falls back to the marked save from before the first read.
    local.setItem(PROGRESS, marked);
    await startApp(copy);
    expect(loadProgress()).toEqual({ stars: { e: 3, d: 3 } });
  });

  it('a mark that no read has settled still counts: the copy lost the read\'s save as well', async () => {
    const prefs = slow({ [PROGRESS]: '{"stars":{"a":3},"resets":1}' });
    const before = Object.fromEntries(prefs.data);
    const done = startSlow(prefs);
    recordStars(loadProgress(), 'c', 2);
    const winMarked = local.getItem(PROGRESS)!;
    prefs.answer();
    await done;
    quit();
    // Both stores lost the read's save: web storage holds the marked win, the copy what it held before.
    local.setItem(PROGRESS, winMarked);
    await startApp(preferences(before));
    expect(loadProgress()).toEqual({ stars: { a: 3, c: 2 } });
  });

  it('the settled names survive a reset and later saves, and the game never sees them', async () => {
    const prefs = slow();
    const done = startSlow(prefs);
    recordStars(loadProgress(), 'c', 1);
    prefs.answer();
    await done;
    const [id] = stored(local.getItem(PROGRESS))[SETTLED];
    expect(id).toEqual(expect.any(String));
    resetSavedProgress();
    recordStars(loadProgress(), 'a', 2);
    expect(stored(local.getItem(PROGRESS))).toEqual({ stars: { a: 2 }, resets: 1, [SETTLED]: [id] });
    expect(stored(prefs.data.get(PROGRESS))).toEqual({ stars: { a: 2 }, resets: 1, [SETTLED]: [id] });
    expect(loadProgress()).toEqual({ stars: { a: 2 } });
  });

  it('a fresh reset while the read is slow counts, even where web storage came back with a settled mark', async () => {
    // Settled once; then web storage falls back to the marked save, the next read is slow, and the player resets.
    const first = slow({ [PROGRESS]: '{"stars":{"a":3}}' });
    const done = startSlow(first);
    recordStars(loadProgress(), 'b', 2);
    const winMarked = local.getItem(PROGRESS)!;
    first.answer();
    await done;
    quit();
    local.setItem(PROGRESS, winMarked);
    const second = slow(Object.fromEntries(first.data));
    const done2 = startSlow(second);
    resetSavedProgress();
    second.answer();
    await done2;
    expect(loadProgress()).toEqual({ stars: {} });
    expect(stored(second.data.get(PROGRESS)).stars).toEqual({});
  });
});

describe('a star count saved as text', () => {
  // The game writes counts as numbers only (1, 2 or 3). A count saved as text came only from a damaged or hand-made
  // entry; loading reads it as its number (progress.ts). The start's merge dropped it, so with the same text count in
  // both stores the level was written back as unsolved before loading ever read it.
  it('the same text count in both stores: the start keeps the level, as a number', async () => {
    const both = JSON.stringify({ stars: { a: '3', b: 2 } });
    local.setItem(PROGRESS, both);
    const prefs = preferences({ [PROGRESS]: both });
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 3, b: 2 });
    expect(stored(local.getItem(PROGRESS)).stars).toEqual({ a: 3, b: 2 });
    expect(stored(prefs.data.get(PROGRESS)).stars).toEqual({ a: 3, b: 2 });
  });

  it('a text count beside a number in the other store: each level keeps its best', async () => {
    local.setItem(PROGRESS, JSON.stringify({ stars: { a: '3', b: 1 } }));
    const prefs = preferences({ [PROGRESS]: JSON.stringify({ stars: { a: 2, b: ' 2 ' } }) });
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 3, b: 2 });
    expect(stored(prefs.data.get(PROGRESS)).stars).toEqual({ a: 3, b: 2 });
  });

  it('text that is no whole count from 1 to 3 is dropped, and the other store\'s count for the level stands', async () => {
    local.setItem(PROGRESS, JSON.stringify({ stars: { a: 'abc', b: '2.5', c: '7', d: '0', e: '', f: '3' } }));
    const prefs = preferences({ [PROGRESS]: JSON.stringify({ stars: { a: 2, b: 1, c: 3, d: 1, e: 2, f: 'x' } }) });
    await startApp(prefs);
    expect(loadProgress().stars).toEqual({ a: 2, b: 1, c: 3, d: 1, e: 2, f: 3 });
    expect(stored(prefs.data.get(PROGRESS)).stars).toEqual({ a: 2, b: 1, c: 3, d: 1, e: 2, f: 3 });
  });
});
