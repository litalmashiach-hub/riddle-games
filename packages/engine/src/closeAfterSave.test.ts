import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HELD_CLEARED,
  SETTINGS_HELD_MARK,
  STORED_KEYS,
  endHoldWithoutCopy,
  holdBackupUntilRead,
  isHeldFromCopy,
  mergeProgressText,
  newerProgressText,
  newerStoredText,
  onStoredRestored,
  reconcileStored,
  setBackup,
  writeStored,
} from './backup';
import { keepLevelSaved, readLevelSave } from './levelSave';
import { createSession } from './session';
import type { RiddleLevel, RiddleRules } from './types';

/**
 * The app ended right after a save (docs/ios-app.md "Keeping progress safe"), as the launch version fixed it (#311)
 * and the first update keeps it:
 * - a win's stars are kept at the winning move itself, not only when the "Solved!" card comes up after the level's
 *   end scene (keepLevelSaved's onWon);
 * - at the next start, web storage that came back one save behind the app's copy loses nothing the copy holds
 *   (reconcileStored, newerProgressText, newerStoredText): the stars merged, the settings and the level from the
 *   copy;
 * - unless web storage holds a save made while the copy was unread (the first update's hold, LEVEL_HELD_MARK): the
 *   copy can't have it, so web storage wins for it, also across a quit.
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
  return { data, get: async (k: string) => (data.has(k) ? data.get(k)! : null), set: async (k: string, v: string) => void data.set(k, v) };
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
  vi.useRealTimers();
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

/** A counter to three, in steps of one: three moves win, best 3. */
const rules: RiddleRules<number, number> = {
  initialState: 0,
  legalMoves: (s: number) => (s < 3 ? [1] : []),
  apply: (s: number, m: number) => s + m,
  status: (s: number) => (s >= 3 ? { kind: 'won' } : { kind: 'playing' }),
  key: (s: number) => String(s),
} as unknown as RiddleRules<number, number>;
const level = { id: 'count', number: 1, title: 'Count', bestMoves: 3, moveDurationMs: 10, rules } as unknown as RiddleLevel<number, number>;

describe('a win kept at its winning move', () => {
  it('calls onWon at the winning move, with the stars, while the save still holds the moves before it', () => {
    vi.useFakeTimers();
    const session = createSession(level, null);
    const seen: { stars: number; save: number | null; ended: boolean }[] = [];
    const stop = keepLevelSaved(session as never, { onWon: (stars) => seen.push({ stars, save: readLevelSave()?.moves.length ?? null, ended: session.getState().ended }) });
    for (let i = 0; i < 3; i++) {
      session.getState().play(1);
      vi.advanceTimersByTime(20);
    }
    expect(seen).toHaveLength(1);
    expect(seen[0].stars).toBe(3);
    expect(seen[0].save, 'called before the save is cleared').toBe(2);
    expect(seen[0].ended, 'before the card').toBe(false);
    expect(local.getItem(LEVEL), 'then the save is cleared').toBe('');
    stop();
  });

  it('a throwing onWon never stops the save from being cleared', () => {
    vi.useFakeTimers();
    const session = createSession(level, null);
    const stop = keepLevelSaved(session as never, {
      onWon: () => {
        throw new Error('no');
      },
    });
    for (let i = 0; i < 3; i++) {
      session.getState().play(1);
      vi.advanceTimersByTime(20);
    }
    expect(local.getItem(LEVEL)).toBe('');
    stop();
  });

  it('is not called for moves that do not win, nor again when the card comes up', () => {
    vi.useFakeTimers();
    const session = createSession(level, null);
    const onWon = vi.fn();
    const stop = keepLevelSaved(session as never, { onWon });
    session.getState().play(1);
    vi.advanceTimersByTime(20);
    session.getState().play(1);
    vi.advanceTimersByTime(20);
    expect(onWon).not.toHaveBeenCalled();
    session.getState().play(1);
    vi.advanceTimersByTime(2000);
    expect(session.getState().ended).toBe(true);
    expect(onWon).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('the stars entry, when web storage and the copy differ', () => {
  it('keeps the copy\'s newer win when web storage lost it (the close right after a save)', () => {
    const merged = JSON.parse(mergeProgressText('{"stars":{"a":3}}', '{"stars":{"a":3,"b":2}}'));
    expect(merged.stars).toEqual({ a: 3, b: 2 });
  });
  it('each level keeps its best stars from either side', () => {
    const merged = JSON.parse(mergeProgressText('{"stars":{"a":1,"c":3}}', '{"stars":{"a":3,"b":2,"c":1}}'));
    expect(merged.stars).toEqual({ a: 3, b: 2, c: 3 });
  });
  it('the start keeps web storage\'s own text when the copy holds nothing more, so nothing is rewritten', () => {
    const text = '{"stars":{"a":3,"b":2},"guidesSeen":["a"]}';
    expect(newerProgressText(text, '{"stars":{"a":3}}')).toBe(text);
    expect(newerProgressText(text, '{"guidesSeen":["a"],"stars":{"b":2,"a":3}}')).toBe(text);
  });
  it('guides seen in either stay seen; the first win is the earlier, the last rating request the later', () => {
    const merged = JSON.parse(
      mergeProgressText(
        '{"stars":{"a":3},"guidesSeen":["a"],"firstWin":"2026-12-10","ratingAsked":{"day":"2026-12-11","solved":5}}',
        '{"stars":{"a":3},"guidesSeen":["a","b"],"firstWin":"2026-12-09","ratingAsked":{"day":"2026-12-12","solved":6}}',
      ),
    );
    expect(merged.guidesSeen).toEqual(['a', 'b']);
    expect(merged.firstWin).toBe('2026-12-09');
    expect(merged.ratingAsked).toEqual({ day: '2026-12-12', solved: 6 });
  });
  it('a field only the copy holds is kept', () => {
    expect(JSON.parse(mergeProgressText('{"stars":{"a":3}}', '{"stars":{"a":3},"firstWin":"2026-12-09"}')).firstWin).toBe('2026-12-09');
  });
  it('a side that can\'t be read gives way to the other', () => {
    expect(mergeProgressText('{not json', '{"stars":{"a":3}}')).toBe('{"stars":{"a":3}}');
    expect(mergeProgressText('{"stars":{"a":3}}', '{not json')).toBe('{"stars":{"a":3}}');
    expect(mergeProgressText('{"stars":{"a":3}}', '{"stars":{"b":"x","c":null}}')).toBe('{"stars":{"a":3}}');
  });
});

/** Runs a start's read of the copy, with the hold the app puts on first; resolves with the entries it changed. */
async function start(prefs: ReturnType<typeof preferences>): Promise<string[]> {
  const heard: string[] = [];
  const stop = onStoredRestored((k) => heard.push(k));
  holdBackupUntilRead(local);
  await reconcileStored({ local, get: prefs.get, set: prefs.set });
  stop();
  return heard.sort();
}

describe('the start, after the app was ended right after a save', () => {
  it('web storage one win behind the copy: the merged stars go to both, and are reported', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3,"b":3}}' });
    expect(await start(prefs)).toEqual([PROGRESS]);
    expect(JSON.parse(local.getItem(PROGRESS)!).stars).toEqual({ a: 3, b: 3 });
    expect(JSON.parse(prefs.data.get(PROGRESS)!).stars).toEqual({ a: 3, b: 3 });
  });
  it('the copy one win behind web storage: the merged stars go to the copy, and web storage is left as it is', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    expect(await start(prefs)).toEqual([]);
    expect(local.getItem(PROGRESS)).toBe('{"stars":{"a":3,"b":3}}');
    expect(JSON.parse(prefs.data.get(PROGRESS)!).stars).toEqual({ a: 3, b: 3 });
  });
  it('a level save the copy holds as cleared wins over web storage\'s older moves', async () => {
    local.setItem(LEVEL, '{"format":1,"level":"count","start":"0","moves":[1,1],"undone":[],"hints":0,"at":"2"}');
    const prefs = preferences({ [LEVEL]: '' });
    expect(await start(prefs)).toEqual([LEVEL]);
    expect(local.getItem(LEVEL)).toBe('');
  });
  it('a move or a setting web storage lost comes back from the copy (both written in one call; the copy lands at once)', async () => {
    local.setItem(LEVEL, '{"moves":[1]}');
    local.setItem(SETTINGS, '{"sound":false}');
    const prefs = preferences({ [LEVEL]: '{"moves":[1,1]}', [SETTINGS]: '{"sound":true}' });
    expect(await start(prefs)).toEqual([SETTINGS, LEVEL].sort());
    expect(local.getItem(LEVEL)).toBe('{"moves":[1,1]}');
    expect(local.getItem(SETTINGS)).toBe('{"sound":true}');
    expect(prefs.data.get(LEVEL)).toBe('{"moves":[1,1]}');
    expect(prefs.data.get(SETTINGS)).toBe('{"sound":true}');
  });
  it('a setting or a move saved while the copy was unread wins over the copy, without its mark, and goes to it', async () => {
    local.setItem(LEVEL, `{"moves":[1,1],"${SETTINGS_HELD_MARK}":true}`);
    local.setItem(SETTINGS, `{"sound":true,"${SETTINGS_HELD_MARK}":true}`);
    const prefs = preferences({ [LEVEL]: '{"moves":[1]}', [SETTINGS]: '{"sound":false}' });
    expect(await start(prefs)).toEqual([SETTINGS, LEVEL].sort());
    expect(local.getItem(LEVEL)).toBe('{"moves":[1,1]}');
    expect(local.getItem(SETTINGS)).toBe('{"sound":true}');
    expect(prefs.data.get(LEVEL)).toBe('{"moves":[1,1]}');
    expect(prefs.data.get(SETTINGS)).toBe('{"sound":true}');
  });
  it('which settings or level save the start keeps', () => {
    expect(newerStoredText(SETTINGS, '{"a":1}', '{"a":2}')).toBe('{"a":2}');
    expect(newerStoredText(SETTINGS, '{"a":1}', null), 'no copy yet').toBe('{"a":1}');
    expect(newerStoredText(SETTINGS, '{"a":1}', '{oops'), 'a damaged copy').toBe('{"a":1}');
    expect(newerStoredText(SETTINGS, '{oops', '{"a":2}'), 'damaged web storage').toBe('{"a":2}');
    expect(newerStoredText(SETTINGS, `{"a":1,"${SETTINGS_HELD_MARK}":true}`, '{"a":2}'), 'held').toBe('{"a":1}');
    expect(newerStoredText(LEVEL, '{"moves":[1]}', '')).toBe('');
    expect(newerStoredText(LEVEL, '', '{"moves":[1]}')).toBe('{"moves":[1]}');
    expect(newerStoredText(LEVEL, HELD_CLEARED, '{"moves":[1]}'), 'a clear held').toBe('');
    expect(newerStoredText(LEVEL, `{"moves":[1,1],"${SETTINGS_HELD_MARK}":true}`, ''), 'moves held').toBe('{"moves":[1,1]}');
  });
});

describe('the first update\'s hold, with the copy winning', () => {
  /** A copy whose reads answer only when `answer()` is called: a start that drew before its read answered. */
  function slowPreferences(initial: Record<string, string>) {
    const prefs = preferences(initial);
    const waiting: (() => void)[] = [];
    return {
      ...prefs,
      get: (k: string) => new Promise<string | null>((r) => waiting.push(() => void prefs.get(k).then(r))),
      answer: () => waiting.splice(0).forEach((go) => go()),
    };
  }

  it('a setting changed and a move made before a late read answered are kept, and reach the copy', async () => {
    local.setItem(SETTINGS, '{"quality":"low","sound":true,"music":true}');
    local.setItem(LEVEL, '{"format":1,"level":"count","start":"0","moves":[1],"undone":[],"hints":0,"at":"1"}');
    const prefs = slowPreferences({ [SETTINGS]: local.getItem(SETTINGS)!, [LEVEL]: local.getItem(LEVEL)! });
    holdBackupUntilRead(local);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    const reading = reconcileStored({ local, get: prefs.get, set: prefs.set });
    // The screen is up before the read answers: the player turns the sound off and plays on.
    writeStored(SETTINGS, '{"quality":"low","sound":false,"music":true}');
    vi.useFakeTimers();
    const session = createSession(level, { history: [0, 1], moves: [1], future: [], hintsUsed: 0 });
    const stop = keepLevelSaved(session as never);
    session.getState().play(1);
    vi.advanceTimersByTime(20);
    stop();
    vi.useRealTimers();
    expect(JSON.parse(local.getItem(SETTINGS)!)[SETTINGS_HELD_MARK], 'marked').toBe(true);
    expect(JSON.parse(prefs.data.get(SETTINGS)!).sound, 'held from the copy').toBe(true);
    expect(readLevelSave()?.moves).toEqual([1, 1]);
    expect(JSON.parse(prefs.data.get(LEVEL)!).moves, 'held from the copy').toEqual([1]);

    prefs.answer();
    await reading;
    expect(JSON.parse(local.getItem(SETTINGS)!)).toEqual({ quality: 'low', sound: false, music: true });
    expect(JSON.parse(prefs.data.get(SETTINGS)!)).toEqual({ quality: 'low', sound: false, music: true });
    expect(JSON.parse(local.getItem(LEVEL)!).moves).toEqual([1, 1]);
    expect(prefs.data.get(LEVEL)).toBe(local.getItem(LEVEL));
    expect(local.getItem(LEVEL)).not.toContain(SETTINGS_HELD_MARK);
  });

  it('the same across a quit: a read that never answered, then the next start\'s', async () => {
    local.setItem(SETTINGS, '{"quality":"low","sound":true,"music":true}');
    const prefs = preferences({ [SETTINGS]: '{"quality":"low","sound":true,"music":true}' });
    holdBackupUntilRead(local);
    writeStored(SETTINGS, '{"quality":"low","sound":true,"music":false}');
    // Quit before the read answered. Next start:
    expect(await start(prefs)).toEqual([SETTINGS]);
    expect(local.getItem(SETTINGS)).toBe('{"quality":"low","sound":true,"music":false}');
    expect(prefs.data.get(SETTINGS)).toBe('{"quality":"low","sound":true,"music":false}');
  });

  it('once read, a setting goes to both stores unmarked, and a later close that web storage missed comes back from the copy', async () => {
    local.setItem(SETTINGS, '{"quality":"low","sound":true,"music":true}');
    const prefs = preferences({ [SETTINGS]: '{"quality":"low","sound":true,"music":true}' });
    await start(prefs);
    setBackup({ set: (k, v) => void prefs.set(k, v) });
    const before = local.getItem(SETTINGS)!;
    writeStored(SETTINGS, '{"quality":"high","sound":true,"music":true}');
    expect(local.getItem(SETTINGS)).toBe('{"quality":"high","sound":true,"music":true}');
    expect(prefs.data.get(SETTINGS)).toBe('{"quality":"high","sound":true,"music":true}');
    setBackup(null);
    // The app is ended before the web view stored it.
    local.setItem(SETTINGS, before);
    expect(await start(prefs)).toEqual([SETTINGS]);
    expect(local.getItem(SETTINGS)).toBe('{"quality":"high","sound":true,"music":true}');
  });

  it('a held save whose write to the copy fails at the read keeps its mark, and stays held, for the next start', async () => {
    local.setItem(SETTINGS, '{"quality":"low","sound":true,"music":true}');
    local.setItem(LEVEL, '');
    const prefs = preferences({ [SETTINGS]: '{"quality":"low","sound":true,"music":true}', [LEVEL]: '{"moves":[1]}' });
    holdBackupUntilRead(local);
    writeStored(SETTINGS, '{"quality":"low","sound":false,"music":true}');
    writeStored(LEVEL, '');
    expect(local.getItem(LEVEL)).toBe(HELD_CLEARED);
    const marked = { settings: local.getItem(SETTINGS), level: local.getItem(LEVEL) };
    // The read answers, but the copy refuses every write.
    await reconcileStored({ local, get: prefs.get, set: async () => Promise.reject(new Error('full')) });
    expect(local.getItem(SETTINGS)).toBe(marked.settings);
    expect(local.getItem(LEVEL)).toBe(marked.level);
    expect(isHeldFromCopy(SETTINGS)).toBe(true);
    expect(isHeldFromCopy(LEVEL)).toBe(true);
    // A setting saved later in this run is held and marked too.
    writeStored(SETTINGS, '{"quality":"high","sound":false,"music":true}');
    expect(JSON.parse(local.getItem(SETTINGS)!)[SETTINGS_HELD_MARK]).toBe(true);
    // The next start, with a copy that takes writes: the held saves win.
    expect(await start(prefs)).toEqual([SETTINGS, LEVEL].sort());
    expect(local.getItem(SETTINGS)).toBe('{"quality":"high","sound":false,"music":true}');
    expect(prefs.data.get(SETTINGS)).toBe('{"quality":"high","sound":false,"music":true}');
    expect(local.getItem(LEVEL)).toBe('');
    expect(prefs.data.get(LEVEL)).toBe('');
  });

  it('the settings\' reader ignores the mark', async () => {
    local.setItem(SETTINGS, `{"quality":"low","sound":false,"music":false,"${SETTINGS_HELD_MARK}":true}`);
    const g = globalThis as { window?: unknown };
    g.window = { location: { search: '' }, innerWidth: 1000, innerHeight: 1000 };
    try {
      const { useSettings, reloadSettings } = await import('../../fx/src/settings');
      reloadSettings();
      const { quality, sound, music } = useSettings.getState();
      expect({ quality, sound, music }).toEqual({ quality: 'low', sound: false, music: false });
    } finally {
      delete g.window;
    }
  });
});
