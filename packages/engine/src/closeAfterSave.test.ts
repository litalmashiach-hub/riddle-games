import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORED_KEYS, mergeProgressText, newerStoredText, reconcileStored, setBackup } from './backup';
import { keepLevelSaved, readLevelSave } from './levelSave';
import { createSession } from './session';
import type { RiddleLevel, RiddleRules } from './types';

/**
 * The app ended right after a save (launch version, docs/ios-app.md "Keeping progress safe"):
 * - a win's stars are kept at the winning move itself, not only when the "Solved!" card comes up after the level's
 *   end scene (keepLevelSaved's onWon);
 * - at the next start, web storage that came back one save behind the app's copy loses nothing the copy holds
 *   (reconcileStored, mergeProgressText, newerStoredText).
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
  it('returns web storage\'s own text when the copy holds nothing more, so nothing is rewritten', () => {
    const text = '{"stars":{"a":3,"b":2},"guidesSeen":["a"]}';
    expect(mergeProgressText(text, '{"stars":{"a":3}}')).toBe(text);
    expect(mergeProgressText(text, '{"guidesSeen":["a"],"stars":{"b":2,"a":3}}')).toBe(text);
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

describe('the start, after the app was ended right after a save', () => {
  it('web storage one win behind the copy: the merged stars go to both, and are reported', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3,"b":3}}' });
    const back = await reconcileStored({ local, get: prefs.get, set: prefs.set });
    expect(back).toEqual([PROGRESS]);
    expect(JSON.parse(local.getItem(PROGRESS)!).stars).toEqual({ a: 3, b: 3 });
    expect(JSON.parse(prefs.data.get(PROGRESS)!).stars).toEqual({ a: 3, b: 3 });
  });
  it('the copy one win behind web storage: web storage\'s text goes to the copy, as before', async () => {
    local.setItem(PROGRESS, '{"stars":{"a":3,"b":3}}');
    const prefs = preferences({ [PROGRESS]: '{"stars":{"a":3}}' });
    expect(await reconcileStored({ local, get: prefs.get, set: prefs.set })).toEqual([]);
    expect(prefs.data.get(PROGRESS)).toBe('{"stars":{"a":3,"b":3}}');
  });
  it('a level save the copy holds as cleared wins over web storage\'s older moves', async () => {
    local.setItem(LEVEL, '{"format":1,"level":"count","start":"0","moves":[1,1],"undone":[],"hints":0,"at":"2"}');
    const prefs = preferences({ [LEVEL]: '' });
    expect(await reconcileStored({ local, get: prefs.get, set: prefs.set })).toEqual([LEVEL]);
    expect(local.getItem(LEVEL)).toBe('');
  });
  it('a move or a setting web storage lost comes back from the copy (both written in one call; the copy lands at once)', async () => {
    local.setItem(LEVEL, '{"moves":[1]}');
    local.setItem(SETTINGS, '{"sound":false}');
    const prefs = preferences({ [LEVEL]: '{"moves":[1,1]}', [SETTINGS]: '{"sound":true}' });
    expect(await reconcileStored({ local, get: prefs.get, set: prefs.set })).toEqual([SETTINGS, LEVEL]);
    expect(local.getItem(LEVEL)).toBe('{"moves":[1,1]}');
    expect(local.getItem(SETTINGS)).toBe('{"sound":true}');
  });
  it('once the start has drawn without the copy, web storage wins for the settings and the level, bar a cleared save', async () => {
    local.setItem(LEVEL, '{"moves":[1,1]}');
    local.setItem(SETTINGS, '{"sound":true}');
    const prefs = preferences({ [LEVEL]: '{"moves":[1]}', [SETTINGS]: '{"sound":false}' });
    expect(await reconcileStored({ local, get: prefs.get, set: prefs.set, copyMayWin: () => false })).toEqual([]);
    expect(prefs.data.get(LEVEL)).toBe('{"moves":[1,1]}');
    expect(prefs.data.get(SETTINGS)).toBe('{"sound":true}');
    expect(newerStoredText(LEVEL, '{"moves":[1]}', '', false)).toBe('');
    expect(newerStoredText(LEVEL, '', '{"moves":[1]}', false)).toBe('');
    expect(newerStoredText(SETTINGS, '{"a":1}', '{"a":2}', true)).toBe('{"a":2}');
  });
});
