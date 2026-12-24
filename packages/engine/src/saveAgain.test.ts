import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackup } from './backup';
import { loadProgress, markGuideSeen, recordStars, resetSavedProgress } from './progress';

/**
 * The website. WebKit writes a save to the disk half a second after the page made it; when its storage process ends
 * before that, the stored progress goes back to what it was before the save. The page looks a second after each save.
 */
const KEY = 'riddle-games:progress:v1';
const EARLIER = '{"stars":{"a":3},"guidesSeen":["a"]}';
let data: Map<string, string>;
let writes: number;
const stored = () => JSON.parse(data.get(KEY)!) as unknown;
/** The storage process ends before the last saves reached the disk. */
const goBackTo = (text: string) => void data.set(KEY, text);

beforeEach(() => {
  vi.useFakeTimers();
  data = new Map([[KEY, EARLIER]]);
  writes = 0;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      writes++;
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
});
afterEach(() => {
  setBackup(null);
  vi.useRealTimers();
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('a save lost with the storage process is made again', () => {
  it('a win, so that the next one is added to it', () => {
    const p = recordStars(loadProgress(), 'b', 2);
    goBackTo(EARLIER);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
    recordStars(p, 'c', 1);
    expect(stored()).toEqual({ stars: { a: 3, b: 2, c: 1 }, guidesSeen: ['a'] });
  });

  it('again, when the second save is lost too', () => {
    recordStars(loadProgress(), 'b', 2);
    for (let i = 0; i < 3; i++) {
      goBackTo(EARLIER);
      vi.advanceTimersByTime(1000);
      expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
    }
  });

  it('two saves lost together', () => {
    recordStars(markGuideSeen(loadProgress(), 'b'), 'b', 2);
    goBackTo(EARLIER);
    vi.advanceTimersByTime(2000);
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a', 'b'] });
  });

  it('the first save of all, when nothing was stored before it', () => {
    data.delete(KEY);
    recordStars(loadProgress(), 'a', 3);
    data.delete(KEY);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: { a: 3 } });
  });

  it('a Reset progress, so that the stars it erased stay erased', () => {
    const p = resetSavedProgress();
    goBackTo(EARLIER);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: {} });
    recordStars(p, 'b', 2);
    expect(stored()).toEqual({ stars: { b: 2 } });
  });
});

describe('what another tab stored since stays', () => {
  it('a Reset progress within that second, also when the win was the first after an earlier reset', () => {
    for (const before of [EARLIER, '{"stars":{}}']) {
      data.set(KEY, before);
      recordStars(loadProgress(), 'b', 2);
      data.set(KEY, '{"stars":{}}');
      vi.advanceTimersByTime(5000);
      expect(stored()).toEqual({ stars: {} });
    }
  });

  it('a win', () => {
    recordStars(loadProgress(), 'b', 2);
    recordStars(loadProgress(), 'c', 1);
    vi.advanceTimersByTime(5000);
    expect(stored()).toEqual({ stars: { a: 3, b: 2, c: 1 }, guidesSeen: ['a'] });
  });

  it('whatever it is, when the page slept through that second', () => {
    recordStars(loadProgress(), 'b', 2);
    goBackTo(EARLIER);
    vi.setSystemTime(Date.now() + 60_000);
    vi.advanceTimersByTime(1000);
    expect(data.get(KEY)).toBe(EARLIER);
  });
});

describe('the look leaves alone what needs none', () => {
  it('a save that is still there is not made again', () => {
    recordStars(loadProgress(), 'b', 2);
    vi.advanceTimersByTime(60_000);
    expect(writes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a browser that takes no save is asked once more, not for ever', () => {
    data.delete(KEY);
    localStorage.setItem = () => void writes++;
    recordStars(loadProgress(), 'b', 2);
    vi.advanceTimersByTime(60_000);
    expect(writes).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the app, which has its second copy, never looks', () => {
    setBackup({ set: () => {} });
    recordStars(markGuideSeen(loadProgress(), 'b'), 'b', 2);
    resetSavedProgress();
    expect(vi.getTimerCount()).toBe(0);
  });
});
