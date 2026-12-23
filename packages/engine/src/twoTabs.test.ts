import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setBackup } from './backup';
import { hasSeenGuide, loadProgress, markGuideSeen, recordStars, resetSavedProgress } from './progress';

/**
 * The website open in two browser tabs. Both save to the one localStorage, and each holds on its page the progress
 * it read when it opened, or as its own last save left it: an older tab knows nothing of what the other did since.
 * So what a tab holds must never stand for what is stored: not over a newer win, and not over a Reset progress.
 */
const KEY = 'riddle-games:progress:v1';
let data: Map<string, string>;
const stored = () => JSON.parse(data.get(KEY)!) as unknown;

beforeEach(() => {
  data = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
});
afterEach(() => {
  setBackup(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('Reset progress in one tab is final', () => {
  it('a win in a tab opened before it keeps that win alone', () => {
    data.set(KEY, '{"stars":{"a":3,"c":2},"guidesSeen":["a"]}');
    let older = loadProgress();
    resetSavedProgress();
    older = recordStars(older, 'b', 2);
    expect(stored()).toEqual({ stars: { b: 2 } });
    // The older tab shows what is stored from then on, and its next win brings nothing back either.
    expect(older).toEqual({ stars: { b: 2 } });
    recordStars(older, 'd', 1);
    expect(stored()).toEqual({ stars: { b: 2, d: 1 } });
  });

  it('a level solved again after it is kept, also where the older tab still holds as many stars for it', () => {
    data.set(KEY, '{"stars":{"a":3}}');
    const older = loadProgress();
    resetSavedProgress();
    recordStars(older, 'a', 2);
    expect(stored()).toEqual({ stars: { a: 2 } });
  });

  it('a first-play guide shown in the older tab brings no stars back', () => {
    data.set(KEY, '{"stars":{"b":3},"guidesSeen":["b"]}');
    const older = loadProgress();
    resetSavedProgress();
    expect(hasSeenGuide(markGuideSeen(older, 'a'), 'a')).toBe(true);
    expect(stored()).toEqual({ stars: {}, guidesSeen: ['a'] });
  });

  it('wins made after it in both tabs are kept', () => {
    data.set(KEY, '{"stars":{"a":3}}');
    const older = loadProgress();
    const newer = recordStars(resetSavedProgress(), 'b', 3);
    recordStars(older, 'c', 1);
    recordStars(newer, 'd', 2);
    expect(stored()).toEqual({ stars: { b: 3, c: 1, d: 2 } });
  });
});

describe('without a reset, two tabs lose nothing', () => {
  it('a win in either tab keeps the stars and guides of the other, and a lower score never replaces a higher one', () => {
    data.set(KEY, '{"stars":{"a":3}}');
    const older = loadProgress();
    const newer = recordStars(markGuideSeen(loadProgress(), 'b'), 'b', 3);
    expect(recordStars(older, 'b', 2).stars, 'a lesser win: the older tab learns of the better one').toEqual({ a: 3, b: 3 });
    recordStars(older, 'c', 1);
    recordStars(newer, 'c', 2);
    recordStars(older, 'd', 1);
    expect(stored()).toEqual({ stars: { a: 3, b: 3, c: 2, d: 1 }, guidesSeen: ['b'] });
  });
});

describe('storage lost while the game is open is no reset', () => {
  // A reset stores progress with no stars. An entry that is gone, or can't be read, was lost: the page has the rest.
  it.each([
    ['gone', null],
    ['damaged', '{"stars":{"a":3'],
  ])('an entry that is %s: the next win saves all that the page holds, in both copies', (_what, left) => {
    const copy = new Map<string, string>();
    setBackup({ set: (k, v) => void copy.set(k, v) });
    const p = recordStars(recordStars(loadProgress(), 'a', 3), 'b', 2);
    if (left === null) data.delete(KEY);
    else data.set(KEY, left);
    recordStars(p, 'c', 1);
    expect(stored()).toEqual({ stars: { a: 3, b: 2, c: 1 } });
    expect(copy.get(KEY)).toBe(data.get(KEY));
  });
});
