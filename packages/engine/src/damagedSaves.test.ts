import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Saved data that is damaged: cut short, not JSON, JSON of the wrong shape, or out of range. The game must still open,
 * and keep every part that can still be read. Each test loads the engine afresh, as each start of the game does.
 */

const PROGRESS = 'riddle-games:progress:v1';
const LEVEL = 'riddle-games:level:v1';
let store: Map<string, string>;

const engine = async () => {
  vi.resetModules();
  return { ...(await import('./progress')), ...(await import('./levelSave')) };
};

/** What the map and the About screen work out from the stars: they must be numbers, and must not throw. */
const shown = (p: { stars: Record<string, number> }) => ({
  total: Object.values(p.stars).reduce((a, b) => a + b, 0),
  solved: Object.values(p.stars).filter((n) => n > 0).length,
  first: p.stars['wolf-two-sheep'] ?? 0,
});

beforeEach(() => {
  store = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

describe('damaged stars entry', () => {
  it('stars that are null, a list or text count as none, and the guides seen beside them are kept', async () => {
    for (const stars of ['null', '[3,2]', '"abc"', '7']) {
      store.set(PROGRESS, `{"stars":${stars},"guidesSeen":["wolf-two-sheep"]}`);
      const e = await engine();
      const p = e.loadProgress();
      expect(p.stars, stars).toEqual({});
      expect(() => shown(p), stars).not.toThrow();
      expect(e.hasSeenGuide(p, 'wolf-two-sheep'), stars).toBe(true);
      expect(e.recordStars(p, 'wolf-two-sheep', 2).stars, stars).toEqual({ 'wolf-two-sheep': 2 });
    }
  });

  it('one level with a damaged count loses that level alone', async () => {
    store.set(PROGRESS, JSON.stringify({ stars: { 'wolf-two-sheep': null, 'wolf-goat-cabbage': 2, 'two-jugs': {}, 'tower-of-hanoi': -1 } }));
    const p = (await engine()).loadProgress();
    expect(p.stars).toEqual({ 'wolf-goat-cabbage': 2 });
    expect(shown(p)).toEqual({ total: 2, solved: 1, first: 0 });
  });

  it('a count saved as text is read as its number, so the star total stays a number', async () => {
    store.set(PROGRESS, JSON.stringify({ stars: { 'wolf-two-sheep': '3', 'wolf-goat-cabbage': 2 } }));
    const p = (await engine()).loadProgress();
    expect(shown(p)).toEqual({ total: 5, solved: 2, first: 3 });
  });

  it('a count above 3 counts as 3, and a part star as the whole stars below it', async () => {
    store.set(PROGRESS, JSON.stringify({ stars: { 'wolf-two-sheep': 99, 'wolf-goat-cabbage': 2.5, 'two-jugs': 0.5 } }));
    const p = (await engine()).loadProgress();
    expect(p.stars).toEqual({ 'wolf-two-sheep': 3, 'wolf-goat-cabbage': 2 });
  });

  it('an entry that is JSON but no object starts the stars fresh, and the game opens', async () => {
    for (const raw of ['null', '[1,2]', '42', '"hi"', 'true']) {
      store.set(PROGRESS, raw);
      const p = (await engine()).loadProgress();
      expect(p, raw).toEqual({ stars: {} });
    }
  });

  it('an entry cut short or not JSON starts the stars fresh, as before, and is kept until the next save', async () => {
    const good = JSON.stringify({ stars: { 'wolf-two-sheep': 3 } });
    for (const raw of [good.slice(0, 20), 'garbage%%']) {
      store.set(PROGRESS, raw);
      const p = (await engine()).loadProgress();
      expect(p, raw).toEqual({ stars: {} });
      expect(store.get(PROGRESS), raw).toBe(raw);
    }
  });

  it('a whole, well-formed entry reads back exactly as before', async () => {
    const p = { stars: { 'wolf-two-sheep': 3, 'wolf-goat-cabbage': 1 }, guidesSeen: ['wolf-two-sheep'], firstWin: '2026-12-01', ratingAsked: { day: '2026-12-10', solved: 5 } };
    store.set(PROGRESS, JSON.stringify(p));
    expect((await engine()).loadProgress()).toEqual(p);
  });
});

describe('one entry damaged, the others whole', () => {
  it('a damaged unfinished level is dropped alone: the stars stay', async () => {
    store.set(PROGRESS, JSON.stringify({ stars: { 'wolf-two-sheep': 3 } }));
    for (const raw of ['{"format":1,"level":"wolf-two', 'null', '{"format":1,"level":7,"moves":{}}']) {
      store.set(LEVEL, raw);
      const e = await engine();
      expect(e.savedLevelId(), raw).toBeNull();
      expect(e.loadProgress().stars, raw).toEqual({ 'wolf-two-sheep': 3 });
    }
  });
});
