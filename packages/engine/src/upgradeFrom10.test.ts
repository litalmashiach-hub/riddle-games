import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../../../apps/web/src/levels';
import { holdBackupUntilRead, reconcileStored, setBackup } from './backup';
import { LEVEL_SAVE_KEY, readLevelSave, resumeLevel, writeLevelSave } from './levelSave';
import { loadProgress, recordStars } from './progress';

/**
 * An update installed over the launch version (1.0, 27fabe0) keeps the web view's storage and the app's own copy as
 * 1.0 left them. Whatever 1.0 saved must load the same in this version: an unfinished level's moves (every level),
 * the stars, the guides seen, the app's rating days, and every setting. The saves in upgradeFrom10.saves.json were
 * written by 1.0's own code (upgradeFrom10.make.test.ts, run on that version), so a change here to a level's rules,
 * a save's format or a stored key that 1.0's saves no longer survive fails this test.
 */
const SAVES = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'upgradeFrom10.saves.json'), 'utf8')) as {
  progress: string;
  settings: string;
  levels: Record<string, { save: string; moves: number; undone: number; hints: number }[]>;
};
const PROGRESS_KEY = 'riddle-games:progress:v1';
const SETTINGS_KEY = 'riddle-games:settings:v1';

/** A stand-in for the page's localStorage (vitest runs in node, which has none). */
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
}
let local: MemoryStorage;
beforeEach(() => {
  local = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = local;
  setBackup(null);
});
afterEach(() => {
  setBackup(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

// A level's code comes when it is asked for (apps/web/src/levels.ts): all of it is asked for here, before the tests are listed.
const BUILT = await Promise.all(LEVELS.filter((l) => l.level).map((l) => l.level!.load()));

describe('saves of the launch version (1.0)', () => {
  it('cover every level', () => {
    expect(BUILT).toHaveLength(35);
    for (const level of BUILT) expect(SAVES.levels[level.id]?.length ?? 0, level.id).toBeGreaterThan(0);
  });

  it.each(BUILT.map((l) => [l.number, l.id, l] as const))('level %i (%s): every unfinished run comes back exactly', (_n, id, level) => {
    for (const s of SAVES.levels[id]) {
      local.setItem(LEVEL_SAVE_KEY, s.save);
      const run = resumeLevel(level);
      expect(run, s.save).not.toBeNull();
      expect({ moves: run!.moves.length, undone: run!.future.length, hints: run!.hintsUsed }, s.save).toEqual({ moves: s.moves, undone: s.undone, hints: s.hints });
      // Played on, it is saved in the same form, which 1.0 reads too.
      writeLevelSave(level, run!);
      expect(JSON.parse(local.getItem(LEVEL_SAVE_KEY)!)).toEqual(JSON.parse(s.save));
    }
  });

  it('stars, guides seen and the rating days load as 1.0 saved them, and a new win keeps them', () => {
    local.setItem(PROGRESS_KEY, SAVES.progress);
    const p = loadProgress();
    expect(p).toEqual(JSON.parse(SAVES.progress));
    recordStars(p, 'two-jugs', 2);
    expect(JSON.parse(local.getItem(PROGRESS_KEY)!)).toEqual({ ...JSON.parse(SAVES.progress), stars: { ...JSON.parse(SAVES.progress).stars, 'two-jugs': 2 } });
  });

  it('every setting loads as 1.0 saved it', async () => {
    local.setItem(SETTINGS_KEY, SAVES.settings);
    const g = globalThis as { window?: unknown };
    g.window = { location: { search: '' }, innerWidth: 1000, innerHeight: 1000 };
    try {
      const { useSettings, reloadSettings } = await import('../../fx/src/settings');
      reloadSettings();
      const { quality, sound, music } = useSettings.getState();
      expect({ quality, sound, music }).toEqual(JSON.parse(SAVES.settings));
    } finally {
      delete g.window;
    }
  });

  describe("the app's first start after the update", () => {
    const level = BUILT.find((l) => l.id === 'tower-of-hanoi')!;
    const levelSave = SAVES.levels['tower-of-hanoi'][0];
    const entries = (): Record<string, string> => ({ [PROGRESS_KEY]: SAVES.progress, [SETTINGS_KEY]: SAVES.settings, [LEVEL_SAVE_KEY]: levelSave.save });

    async function start(web: Record<string, string>, copy: Map<string, string>) {
      for (const [k, v] of Object.entries(web)) local.setItem(k, v);
      holdBackupUntilRead(local);
      await reconcileStored({ local, get: async (k) => copy.get(k) ?? null, set: async (k, v) => void copy.set(k, v) });
    }
    function expectAllKept(copy: Map<string, string>) {
      for (const [k, v] of Object.entries(entries())) {
        expect(JSON.parse(local.getItem(k)!), `web storage ${k}`).toEqual(JSON.parse(v));
        expect(JSON.parse(copy.get(k)!), `app's copy ${k}`).toEqual(JSON.parse(v));
      }
      expect(loadProgress()).toEqual(JSON.parse(SAVES.progress));
      expect(readLevelSave()).not.toBeNull();
      const run = resumeLevel(level);
      expect({ moves: run?.moves.length, undone: run?.future.length, hints: run?.hintsUsed }).toEqual({ moves: levelSave.moves, undone: levelSave.undone, hints: levelSave.hints });
    }

    it('keeps everything when both stores hold what 1.0 saved', async () => {
      const copy = new Map(Object.entries(entries()));
      await start(entries(), copy);
      expectAllKept(copy);
    });

    it('puts everything back from the copy when iOS cleared the web view’s storage', async () => {
      const copy = new Map(Object.entries(entries()));
      await start({}, copy);
      expectAllKept(copy);
    });

    it('fills the copy when it lacks what the web view holds', async () => {
      const copy = new Map<string, string>();
      await start(entries(), copy);
      expectAllKept(copy);
    });
  });

  it('the website keeps them all too (no copy there)', () => {
    for (const [k, v] of [[PROGRESS_KEY, SAVES.progress], [SETTINGS_KEY, SAVES.settings], [LEVEL_SAVE_KEY, SAVES.levels['two-jugs'][0].save]]) local.setItem(k, v);
    expect(loadProgress()).toEqual(JSON.parse(SAVES.progress));
    expect(resumeLevel(BUILT.find((l) => l.id === 'two-jugs')!)?.moves.length).toBe(SAVES.levels['two-jugs'][0].moves);
  });
});
