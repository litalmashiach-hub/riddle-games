import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A full device: localStorage.setItem throws QuotaExceededError, as WebKit does when the disk is full. The game plays
 * on, and reads what it last saved, or what the start put back from the app's copy, for the rest of the visit.
 * Each test loads the engine afresh, as each start of the game does.
 */

class FullStorage {
  data = new Map<string, string>();
  full = true;
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    if (this.full) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
    this.data.set(k, v);
  }
}

let local: FullStorage;
const engine = async () => {
  vi.resetModules();
  return { ...(await import('./backup')), ...(await import('./progress')), ...(await import('./levelSave')) };
};

beforeEach(() => {
  local = new FullStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
});

describe('a full device', () => {
  it('writes never throw, and the game reads back what it saved during the visit', async () => {
    const e = await engine();
    let p = e.loadProgress();
    expect(() => (p = e.recordStars(p, 'one', 3))).not.toThrow();
    expect(e.loadProgress().stars).toEqual({ one: 3 });
    expect(local.data.size, 'nothing reached the full storage').toBe(0);
  });

  it('a level save cleared on a full device reads as cleared, not as the older moves', async () => {
    local.full = false;
    local.setItem('riddle-games:level:v1', JSON.stringify({ format: 1, level: 'one', start: 's', moves: [1], undone: [], hints: 0, at: 'a' }));
    local.full = true;
    const e = await engine();
    expect(e.savedLevelId()).toBe('one');
    e.clearLevelSave();
    expect(e.savedLevelId(), 'the cleared save is the one read').toBeNull();
  });

  it("the copy's entries that a full localStorage can't take back are still what the game reads, and the next save keeps them in the copy", async () => {
    const e = await engine();
    const copy = new Map<string, string>([
      ['riddle-games:progress:v1', JSON.stringify({ stars: { one: 3, two: 3, three: 2 } })],
      ['riddle-games:settings:v1', JSON.stringify({ quality: 'low', sound: false, music: true })],
    ]);
    const back = await e.reconcileStored({ local, get: async (k) => copy.get(k) ?? null, set: async (k, v) => void copy.set(k, v) });
    expect(back).toEqual(['riddle-games:progress:v1', 'riddle-games:settings:v1']);
    expect(e.loadProgress().stars).toEqual({ one: 3, two: 3, three: 2 });
    expect(JSON.parse(e.readStored('riddle-games:settings:v1')!).sound).toBe(false);

    // A win in this visit writes the whole progress to the copy, not a progress without the copy's stars.
    e.setBackup({ set: (k, v) => void copy.set(k, v) });
    e.recordStars(e.loadProgress(), 'four', 1);
    expect(JSON.parse(copy.get('riddle-games:progress:v1')!).stars).toEqual({ one: 3, two: 3, three: 2, four: 1 });
    e.setBackup(null);
  });

  it("a win saved on a full device while a slow read of the copy is still out is merged with the copy's stars, and reaches the copy", async () => {
    local.full = false;
    local.setItem('riddle-games:progress:v1', JSON.stringify({ stars: { one: 1 } }));
    local.full = true;
    const e = await engine();
    const copy = new Map<string, string>([['riddle-games:progress:v1', JSON.stringify({ stars: { one: 3, two: 2 } })]]);
    e.holdBackupUntilRead(local);
    e.setBackup({ set: (k, v) => void copy.set(k, v) });
    let answer!: () => void;
    const slow = new Promise<void>((done) => (answer = done));
    const read = e.reconcileStored({
      local,
      get: async (k) => {
        await slow;
        return copy.get(k) ?? null;
      },
      set: async (k, v) => void copy.set(k, v),
    });
    // The start drew without the copy; the player wins a level, and the full localStorage refuses the save.
    e.recordStars(e.loadProgress(), 'three', 3);
    expect(e.loadProgress().stars).toEqual({ one: 1, three: 3 });
    expect(JSON.parse(copy.get('riddle-games:progress:v1')!).stars, 'the copy is held until it has been read').toEqual({ one: 3, two: 2 });
    answer();
    await read;
    expect(e.loadProgress().stars, "the held win and the copy's stars").toEqual({ one: 3, two: 2, three: 3 });
    expect(JSON.parse(copy.get('riddle-games:progress:v1')!).stars).toEqual({ one: 3, two: 2, three: 3 });
    expect(JSON.parse(e.readStored('riddle-games:progress:v1')!), 'no mark is left on the page').not.toHaveProperty('mergeWithCopy');
    expect(local.data.get('riddle-games:progress:v1'), 'nothing reached the full storage').toBe(JSON.stringify({ stars: { one: 1 } }));
    // The read's write that localStorage refused doesn't keep the entry held from the copy: the next win reaches it.
    expect(e.isHeldFromCopy('riddle-games:progress:v1')).toBe(false);
    e.recordStars(e.loadProgress(), 'four', 1);
    expect(JSON.parse(copy.get('riddle-games:progress:v1')!).stars).toEqual({ one: 3, two: 2, three: 3, four: 1 });
    e.setBackup(null);
  });

  it('a level save made on a full device while the read is out wins over the copy, as a held save does', async () => {
    const older = JSON.stringify({ format: 1, level: 'one', start: 's', moves: [1], undone: [], hints: 0, at: 'a' });
    local.full = false;
    local.setItem('riddle-games:level:v1', older);
    local.full = true;
    const e = await engine();
    const copy = new Map<string, string>([['riddle-games:level:v1', older]]);
    e.holdBackupUntilRead(local);
    let answer!: () => void;
    const slow = new Promise<void>((done) => (answer = done));
    const read = e.reconcileStored({
      local,
      get: async (k) => {
        await slow;
        return copy.get(k) ?? null;
      },
      set: async (k, v) => void copy.set(k, v),
    });
    expect(e.savedLevelId()).toBe('one');
    e.clearLevelSave();
    answer();
    await read;
    expect(e.savedLevelId(), 'the level cleared during the read stays cleared').toBeNull();
    expect(copy.get('riddle-games:level:v1'), 'and the copy is cleared too').toBe('');
  });

  it("the copy's settings win at the read on a full device, and the next change of a setting still reaches the copy", async () => {
    local.full = false;
    local.setItem('riddle-games:settings:v1', JSON.stringify({ quality: 'high', sound: true, music: true }));
    local.full = true;
    const e = await engine();
    const copy = new Map<string, string>([['riddle-games:settings:v1', JSON.stringify({ quality: 'low', sound: false, music: true })]]);
    e.holdBackupUntilRead(local);
    e.setBackup({ set: (k, v) => void copy.set(k, v) });
    await e.reconcileStored({ local, get: async (k) => copy.get(k) ?? null, set: async (k, v) => void copy.set(k, v) });
    expect(JSON.parse(e.readStored('riddle-games:settings:v1')!).sound, "the copy's setting is the one read").toBe(false);
    expect(e.isHeldFromCopy('riddle-games:settings:v1'), 'the refused write keeps nothing held from the copy').toBe(false);
    e.writeStored('riddle-games:settings:v1', JSON.stringify({ quality: 'low', sound: true, music: true }));
    expect(JSON.parse(copy.get('riddle-games:settings:v1')!)).toEqual({ quality: 'low', sound: true, music: true });
    e.setBackup(null);
  });

  it('once localStorage takes writes again, it is read as before', async () => {
    const e = await engine();
    e.saveProgress({ stars: { one: 1 } });
    local.full = false;
    e.saveProgress({ stars: { one: 2 } });
    expect(local.getItem('riddle-games:progress:v1')).toBe(JSON.stringify({ stars: { one: 2 } }));
    local.data.set('riddle-games:progress:v1', JSON.stringify({ stars: { one: 3 } }));
    expect(e.loadProgress().stars, 'no entry is held on the page any more').toEqual({ one: 3 });
  });
});
