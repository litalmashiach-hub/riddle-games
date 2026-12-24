import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A browser that refuses to save a win. Storage here has a size, as a browser's does: a save that grows an entry past it
 * is refused, one that makes an entry smaller is taken. Each test loads the engine afresh, as each start of the game does.
 */
const PROGRESS = 'riddle-games:progress:v1';
const LEVEL = 'riddle-games:level:v1';

class SmallStorage {
  data = new Map<string, string>();
  room = Infinity;
  blocked = false;
  used(without = '') {
    return [...this.data].reduce((n, [k, v]) => (k === without ? n : n + k.length + v.length), 0);
  }
  getItem(k: string) {
    if (this.blocked) throw Object.assign(new Error('Access is denied for this document.'), { name: 'SecurityError' });
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.blocked) throw Object.assign(new Error('Access is denied for this document.'), { name: 'SecurityError' });
    const grows = v.length > (this.data.get(k)?.length ?? -k.length);
    if (grows && this.used(k) + k.length + v.length > this.room) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
    this.data.set(k, v);
  }
  /** Not one more character fits. */
  fill() {
    this.room = this.used();
  }
}

let local: SmallStorage;
const engine = async () => {
  vi.resetModules();
  return { ...(await import('./backup')), ...(await import('./progress')), ...(await import('./levelSave')) };
};
const stored = () => JSON.parse(local.data.get(PROGRESS) ?? '{"stars":{}}').stars;
const MOVES = JSON.stringify({ format: 1, level: 'two', start: 's', moves: [1, 2, 3, 4, 5, 6, 7, 8], undone: [], hints: 0, at: 'a' });

beforeEach(() => {
  local = new SmallStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
});

describe('a win that the browser refuses to save', () => {
  it("is saved in the room that the unfinished level's moves took, and nothing is left to tell", async () => {
    local.data.set(PROGRESS, JSON.stringify({ stars: { one: 2 } }));
    local.data.set(LEVEL, MOVES);
    local.fill();
    const e = await engine();
    const p = e.recordStars(e.loadProgress(), 'two', 3);
    expect(p.stars).toEqual({ one: 2, two: 3 });
    expect(stored(), 'the stars are in the storage, not only on the page').toEqual({ one: 2, two: 3 });
    expect(local.data.get(LEVEL), "the moves of the level just won, which the win clears in any case").toBe('');
    expect(e.progressOnPageOnly()).toBe(false);
  });

  it('leaves the moves alone while there is room', async () => {
    local.data.set(LEVEL, MOVES);
    const e = await engine();
    e.recordStars(e.loadProgress(), 'two', 3);
    expect(stored()).toEqual({ two: 3 });
    expect(local.data.get(LEVEL)).toBe(MOVES);
  });

  it("leaves the moves alone for a guide's note, which is worth less than they are", async () => {
    local.data.set(PROGRESS, JSON.stringify({ stars: { one: 2 } }));
    local.data.set(LEVEL, MOVES);
    local.fill();
    const e = await engine();
    e.markGuideSeen(e.loadProgress(), 'two');
    expect(local.data.get(LEVEL)).toBe(MOVES);
  });

  it('is on the page alone when even that makes too little room, until a later win is saved with it', async () => {
    local.data.set(PROGRESS, JSON.stringify({ stars: { one: 2 } }));
    local.fill();
    const e = await engine();
    expect(e.progressOnPageOnly(), 'nothing was refused yet').toBe(false);
    let p = e.recordStars(e.loadProgress(), 'two', 3);
    expect(e.progressOnPageOnly()).toBe(true);
    expect(stored()).toEqual({ one: 2 });
    local.room = Infinity;
    p = e.recordStars(p, 'three', 1);
    expect(stored()).toEqual({ one: 2, two: 3, three: 1 });
    expect(e.progressOnPageOnly()).toBe(false);
  });

  it('is on the page alone when storage is blocked altogether', async () => {
    local.blocked = true;
    const e = await engine();
    expect(e.recordStars(e.loadProgress(), 'one', 3).stars).toEqual({ one: 3 });
    expect(e.progressOnPageOnly()).toBe(true);
    expect(e.loadProgress().stars).toEqual({ one: 3 });
  });

  it("in the app, the second copy keeps the win: the moves stay for the win itself to clear, and there is nothing to tell", async () => {
    local.data.set(PROGRESS, JSON.stringify({ stars: { one: 2 } }));
    local.data.set(LEVEL, MOVES);
    local.fill();
    const e = await engine();
    const copy = new Map(local.data);
    e.holdBackupUntilRead(local);
    e.setBackup({ set: (k, v) => void copy.set(k, v) });
    await e.reconcileStored({ local, get: async (k) => copy.get(k) ?? null, set: async (k, v) => void copy.set(k, v) });
    e.recordStars(e.loadProgress(), 'two', 3);
    expect(JSON.parse(copy.get(PROGRESS)!).stars).toEqual({ one: 2, two: 3 });
    expect(copy.get(LEVEL)).toBe(MOVES);
    expect(e.progressOnPageOnly()).toBe(false);
    e.setBackup(null);
  });
});

/**
 * The page still holds a refused win when a later save goes in, and the browser's storage process ends before that save
 * reached the disk: the storage goes back to what it was before it, which is older than what the page held.
 */
describe('a save that goes in after a refused win, and is then lost with the storage process', () => {
  const EARLIER = JSON.stringify({ stars: { one: 2 } });
  beforeEach(() => {
    vi.useFakeTimers();
    local.data.set(PROGRESS, EARLIER);
    local.fill();
  });
  afterEach(() => vi.useRealTimers());
  const lose = () => void local.data.set(PROGRESS, EARLIER);

  it('is made again with the refused win, when the later win went in at the first try', async () => {
    const e = await engine();
    let p = e.recordStars(e.loadProgress(), 'two', 3);
    vi.advanceTimersByTime(20_000);
    local.room = Infinity;
    p = e.recordStars(p, 'three', 1);
    lose();
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ one: 2, two: 3, three: 1 });
    p = e.recordStars(p, 'four', 2);
    expect(p.stars, 'the page').toEqual({ one: 2, two: 3, three: 1, four: 2 });
    expect(stored()).toEqual({ one: 2, two: 3, three: 1, four: 2 });
  });

  it("is made again with the refused win, when the later win went in by the second try, in the moves' room", async () => {
    const e = await engine();
    let p = e.recordStars(e.loadProgress(), 'two', 3);
    vi.advanceTimersByTime(20_000);
    local.data.set(LEVEL, MOVES);
    local.fill();
    p = e.recordStars(p, 'three', 1);
    expect(stored(), 'saved in the room that the moves took').toEqual({ one: 2, two: 3, three: 1 });
    lose();
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({ one: 2, two: 3, three: 1 });
    p = e.recordStars(p, 'four', 2);
    expect(p.stars, 'the page').toEqual({ one: 2, two: 3, three: 1, four: 2 });
  });

  it('is made again whole, not as the refused save was, when it followed that within the second', async () => {
    const e = await engine();
    const p = e.recordStars(e.loadProgress(), 'two', 3);
    vi.advanceTimersByTime(300);
    local.room = Infinity;
    e.recordStars(p, 'three', 1);
    lose();
    vi.advanceTimersByTime(3000);
    expect(stored()).toEqual({ one: 2, two: 3, three: 1 });
  });
});
