import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackup } from './backup';
import { loadProgress, markGuideSeen, recordStars, resetSavedProgress } from './progress';

/**
 * The website. WebKit writes a save to the disk half a second after the page made it; when its storage process ends
 * before that, the stored progress goes back to what it was before the save. The page looks a second after each save
 * and again a second later; if it slept meanwhile, when it wakes and again a second later.
 */
const KEY = 'riddle-games:progress:v1';
const EARLIER = '{"stars":{"a":3},"guidesSeen":["a"]}';
let data: Map<string, string>;
let writes: number;
const stored = () => JSON.parse(data.get(KEY)!) as unknown;
/** The storage process ends before the last saves reached the disk. */
const goBackTo = (text: string) => void data.set(KEY, text);
/** The page slept from right after its save: the look, due after a second, comes only when it wakes, `ms` late. */
const wakeAfter = (ms: number) => {
  vi.setSystemTime(Date.now() + ms);
  vi.advanceTimersByTime(1000);
};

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
    expect(stored()).toEqual({ stars: {}, resets: 1 });
    recordStars(p, 'b', 2);
    expect(stored()).toEqual({ stars: { b: 2 }, resets: 1 });
  });

  it('a win made straight onto a Reset progress', () => {
    recordStars(resetSavedProgress(), 'b', 2);
    goBackTo('{"stars":{},"resets":1}');
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: { b: 2 }, resets: 1 });
  });

  it('a win, when the page slept from then on, as when the player left Safari at once', () => {
    for (const ms of [5000, 60_000, 86_400_000]) {
      data.set(KEY, EARLIER);
      const p = recordStars(loadProgress(), 'b', 2);
      goBackTo(EARLIER);
      wakeAfter(ms);
      expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
      recordStars(p, 'c', 1);
      expect(stored()).toEqual({ stars: { a: 3, b: 2, c: 1 }, guidesSeen: ['a'] });
      vi.advanceTimersByTime(5000);
    }
  });
});

describe('a page that has just woken', () => {
  // Seen in WebKit: the overdue look came before the page had heard that the storage process ended.
  // However short the sleep was: a player who only glances away is back before the first look is even due, or just after.
  it.each([0, 100, 900, 1100, 60_000])('looks again a second later, since it can still read its own save at first (%i ms late)', (ms) => {
    const p = recordStars(loadProgress(), 'b', 2);
    wakeAfter(ms);
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
    goBackTo(EARLIER);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
    recordStars(p, 'c', 1);
    expect(stored()).toEqual({ stars: { a: 3, b: 2, c: 1 }, guidesSeen: ['a'] });
  });

  it('also when it falls asleep once more before that second look', () => {
    recordStars(loadProgress(), 'b', 2);
    wakeAfter(500);
    wakeAfter(60_000);
    goBackTo(EARLIER);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
  });

  it('and looks twice after saving again too', () => {
    recordStars(loadProgress(), 'b', 2);
    goBackTo(EARLIER);
    vi.advanceTimersByTime(1000);
    wakeAfter(500);
    goBackTo(EARLIER);
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['a'] });
  });

  it.each([0, 900, 60_000])('and then no more, when the save is there (%i ms late)', (ms) => {
    recordStars(loadProgress(), 'b', 2);
    wakeAfter(ms);
    vi.advanceTimersByTime(60_000);
    expect(writes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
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

  // While this page slept, the player erased the stars in another tab and got there again: the same stars and guides.
  it('a Reset progress and the same progress made again, while the page slept', () => {
    recordStars(loadProgress(), 'b', 2);
    recordStars(markGuideSeen(resetSavedProgress(), 'a'), 'a', 3);
    wakeAfter(60_000);
    expect(stored()).toEqual({ stars: { a: 3 }, guidesSeen: ['a'], resets: 1 });
  });

  it('the same once more, when the progress had been reset before', () => {
    const p = markGuideSeen(resetSavedProgress(), 'a');
    vi.advanceTimersByTime(5000);
    recordStars(p, 'b', 2);
    markGuideSeen(resetSavedProgress(), 'a');
    wakeAfter(60_000);
    expect(stored()).toEqual({ stars: {}, guidesSeen: ['a'], resets: 2 });
  });

  it('a win, while the page slept', () => {
    recordStars(loadProgress(), 'b', 2);
    goBackTo(EARLIER);
    recordStars(loadProgress(), 'c', 1);
    wakeAfter(60_000);
    expect(stored()).toEqual({ stars: { a: 3, c: 1 }, guidesSeen: ['a'] });
  });

  // The look is due a second after the save, and counts as late from two seconds after it.
  it('a lost Reset progress is made again by a look up to two seconds after it, not by a later one', () => {
    for (const [late, after] of [
      [900, { stars: {}, resets: 1 }],
      [1100, JSON.parse(EARLIER)],
    ] as const) {
      data.set(KEY, EARLIER);
      resetSavedProgress();
      goBackTo(EARLIER);
      wakeAfter(late);
      expect(stored(), `${late} ms late`).toEqual(after);
      vi.advanceTimersByTime(5000);
      expect(stored(), `${late} ms late, and then`).toEqual(after);
    }
  });

  // A level solved again there with no more stars than before stores nothing, so the page can't know of it.
  it('stars that came back after a Reset progress, when the page slept: they are not erased unasked', () => {
    resetSavedProgress();
    goBackTo(EARLIER);
    wakeAfter(60_000);
    expect(data.get(KEY)).toBe(EARLIER);
  });
});

describe('the look leaves alone what needs none', () => {
  it('a save that is still there is not made again, and is looked at twice', () => {
    recordStars(loadProgress(), 'b', 2);
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
    expect(writes).toBe(1);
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
