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
/** The app's second copy (backup.ts), which takes every save. Without it, the game is the website. */
function appCopy(): Map<string, string> {
  const copy = new Map<string, string>();
  setBackup({ set: (k, v) => void copy.set(k, v) });
  return copy;
}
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
    expect(stored()).toEqual({ stars: { b: 2 }, resets: 1 });
    // The older tab shows what is stored from then on, and its next win brings nothing back either.
    expect(older).toEqual({ stars: { b: 2 } });
    recordStars(older, 'd', 1);
    expect(stored()).toEqual({ stars: { b: 2, d: 1 }, resets: 1 });
  });

  it('a level solved again after it is kept, also where the older tab still holds as many stars for it', () => {
    data.set(KEY, '{"stars":{"a":3}}');
    const older = loadProgress();
    resetSavedProgress();
    recordStars(older, 'a', 2);
    expect(stored()).toEqual({ stars: { a: 2 }, resets: 1 });
  });

  it('a first-play guide shown in the older tab brings no stars back', () => {
    data.set(KEY, '{"stars":{"b":3},"guidesSeen":["b"]}');
    const older = loadProgress();
    resetSavedProgress();
    expect(hasSeenGuide(markGuideSeen(older, 'a'), 'a')).toBe(true);
    expect(stored()).toEqual({ stars: {}, guidesSeen: ['a'], resets: 1 });
  });

  it('wins made after it in both tabs are kept', () => {
    data.set(KEY, '{"stars":{"a":3}}');
    const older = loadProgress();
    const newer = recordStars(resetSavedProgress(), 'b', 3);
    recordStars(older, 'c', 1);
    recordStars(newer, 'd', 2);
    expect(stored()).toEqual({ stars: { b: 3, c: 1, d: 2 }, resets: 1 });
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
  describe.each([
    ['the website', false],
    ['the app, with its second copy', true],
  ])('%s', (_where, app) => {
    it.each([
      ['gone', null],
      ['damaged', '{"stars":{"a":3'],
    ])('an entry that is %s: the next win saves all that the page holds', (_what, left) => {
      const copy = app ? appCopy() : null;
      const p = recordStars(recordStars(loadProgress(), 'a', 3), 'b', 2);
      if (left === null) data.delete(KEY);
      else data.set(KEY, left);
      recordStars(p, 'c', 1);
      expect(stored()).toEqual({ stars: { a: 3, b: 2, c: 1 } });
      if (copy) expect(copy.get(KEY)).toBe(data.get(KEY));
    });
  });
});

/**
 * The app has one window, so its page is never behind another tab's reset, but its web storage can fall behind the
 * page: when WebKit's storage process ends before the last saves reached the disk (on a full device none does), the
 * entry goes back to an older one that reads well. The page then holds the wins made since, and must save them.
 */
describe('the app: web storage that goes back to an older entry while the game is open', () => {
  it('the next win keeps every star won since, in both copies', () => {
    const copy = appCopy();
    let p = recordStars(loadProgress(), 'a', 3);
    const older = data.get(KEY)!;
    p = recordStars(markGuideSeen(recordStars(p, 'b', 2), 'b'), 'a2', 1);
    data.set(KEY, older);
    recordStars(p, 'c', 1);
    expect(stored()).toEqual({ stars: { a: 3, b: 2, a2: 1, c: 1 }, guidesSeen: ['b'] });
    expect(copy.get(KEY)).toBe(data.get(KEY));
  });

  it('a guide noted then keeps them too', () => {
    const copy = appCopy();
    let p = recordStars(loadProgress(), 'a', 3);
    const older = data.get(KEY)!;
    p = recordStars(p, 'b', 2);
    data.set(KEY, older);
    markGuideSeen(p, 'c');
    expect(stored()).toEqual({ stars: { a: 3, b: 2 }, guidesSeen: ['c'] });
    expect(copy.get(KEY)).toBe(data.get(KEY));
  });

  it('Reset progress still clears both copies, and wins after it bring nothing back', () => {
    const copy = appCopy();
    recordStars(markGuideSeen(recordStars(loadProgress(), 'a', 3), 'a'), 'b', 2);
    let p = resetSavedProgress();
    expect(stored()).toEqual({ stars: {}, resets: 1 });
    expect(copy.get(KEY)).toBe(data.get(KEY));
    p = recordStars(p, 'b', 1);
    recordStars(p, 'c', 3);
    expect(stored()).toEqual({ stars: { b: 1, c: 3 }, resets: 1 });
    expect(copy.get(KEY)).toBe(data.get(KEY));
  });
});
