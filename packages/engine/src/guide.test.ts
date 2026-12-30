import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guideLearned, hasSeenGuide, loadProgress, markGuideSeen, recordStars, saveProgress, type FirstPlayGuide } from './index';

const KEY = 'riddle-games:progress:v1';

/** A small in-memory localStorage: the tests run in Node, which has none. */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

describe('first-play guide: learned', () => {
  // A guide that teaches "take 'w' first", over a state that is just the number of moves made.
  const guide: FirstPlayGuide<number, string> = {
    stepFor: (state) => (state === 0 ? { at: [0, 0, 0], radius: 1, say: 'Tap the wolf' } : null),
    learned: (move, before) => before === 0 && move === 'w',
  };

  it('is not learned before any move, or after other moves', () => {
    expect(guideLearned(guide, [], [0])).toBe(false);
    expect(guideLearned(guide, ['s'], [0, 1])).toBe(false);
    expect(guideLearned(guide, ['x', 'w'], [0, 1, 2])).toBe(false);
  });

  it('is learned once the move it teaches is among the moves, played from the right position', () => {
    expect(guideLearned(guide, ['w'], [0, 1])).toBe(true);
    expect(guideLearned(guide, ['w', 'x', 'y'], [0, 1, 2, 3])).toBe(true);
  });
});

describe('guide seen, kept with the stars', () => {
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('is not seen on a fresh device', () => {
    expect(hasSeenGuide(loadProgress(), 'wolf-two-sheep')).toBe(false);
  });

  it('is saved in the progress entry, once, and survives a reload', () => {
    const p = markGuideSeen(loadProgress(), 'wolf-two-sheep');
    expect(hasSeenGuide(p, 'wolf-two-sheep')).toBe(true);
    expect(markGuideSeen(p, 'wolf-two-sheep')).toBe(p);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ stars: {}, guidesSeen: ['wolf-two-sheep'] });
    expect(hasSeenGuide(loadProgress(), 'wolf-two-sheep')).toBe(true);
  });

  it('is kept when stars are saved later', () => {
    let p = markGuideSeen(loadProgress(), 'wolf-two-sheep');
    p = recordStars(p, 'wolf-two-sheep', 3);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ stars: { 'wolf-two-sheep': 3 }, guidesSeen: ['wolf-two-sheep'] });
    expect(hasSeenGuide(loadProgress(), 'wolf-two-sheep')).toBe(true);
  });

  it('comes back when progress is reset to no stars', () => {
    markGuideSeen(loadProgress(), 'wolf-two-sheep');
    saveProgress({ stars: {} });
    expect(hasSeenGuide(loadProgress(), 'wolf-two-sheep')).toBe(false);
  });

  it('reads an older entry, with stars only, as not seen', () => {
    localStorage.setItem(KEY, JSON.stringify({ stars: { 'wolf-two-sheep': 2 } }));
    expect(hasSeenGuide(loadProgress(), 'wolf-two-sheep')).toBe(false);
  });
});
