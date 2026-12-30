import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Progress } from '@riddle/engine';

/**
 * The app, as it saves (apps/web/src/backup.ts and rating.ts), when the web view's storage falls back while the game
 * is open: WebKit's storage process ends before the last saves reached the disk, and localStorage then answers with an
 * older entry, or with none. What the player won, and a Reset progress, must hold on the page and in both stores.
 * Each test loads the game afresh, as each start of the app does.
 */
vi.mock('./appShell', () => ({ APP_SHELL: true, hasTestFlag: () => false }));

const KEY = 'riddle-games:progress:v1';
let local: Map<string, string>;
let copy: Map<string, string>;

beforeEach(() => {
  local = new Map();
  copy = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k),
  };
});

/** Opens the app: the copy is read before the first screen, unless `read` says when it answers. */
async function open(read?: Promise<void>) {
  vi.resetModules();
  const engine = await import('@riddle/engine');
  const { keepWin, RATING_ON } = await import('./rating');
  expect(RATING_ON, 'the app build').toBe(true);
  engine.holdBackupUntilRead();
  engine.setBackup({ set: (k, v) => void copy.set(k, v) });
  const reconciled = engine.reconcileStored({
    local: localStorage,
    get: async (k) => {
      await read;
      return copy.get(k) ?? null;
    },
    set: async (k, v) => void copy.set(k, v),
  });
  if (!read) await reconciled;
  let page = engine.loadProgress();
  return {
    reconciled,
    /** The progress on screen. */
    get page() {
      return page;
    },
    win(level: string, stars: number, drawn: Progress = page) {
      keepWin((next) => (page = next(page)), drawn, level, stars);
    },
    guide(level: string) {
      page = engine.markGuideSeen(page, level);
    },
    reset() {
      page = engine.resetSavedProgress();
    },
  };
}
const starsIn = (store: Map<string, string>) => (JSON.parse(store.get(KEY)!) as Progress).stars;

/** Levels a, b and c won, one after another, with the storage as it was after a kept to fall back to. */
async function threeWon() {
  const app = await open();
  app.win('a', 3);
  const older = local.get(KEY)!;
  app.win('b', 2);
  app.win('c', 3);
  return { app, older };
}

describe('the app: storage that falls back, then a level played again with no better result, then a new win', () => {
  it.each([
    ['to an older entry', (older: string) => void local.set(KEY, older)],
    ['to no entry', () => void local.delete(KEY)],
    ['to a damaged entry', (older: string) => void local.set(KEY, older.slice(0, -3))],
  ])('%s: every star stays, on the page, in both stores and at the next start', async (_what, fallBack) => {
    const { app, older } = await threeWon();
    fallBack(older);
    app.win('a', 1);
    expect(app.page.stars, 'on the page after the replay').toEqual({ a: 3, b: 2, c: 3 });
    app.win('d', 2);
    const all = { a: 3, b: 2, c: 3, d: 2 };
    expect(app.page.stars, 'on the page').toEqual(all);
    expect(starsIn(local), 'in web storage').toEqual(all);
    expect(starsIn(copy), "in the app's copy").toEqual(all);
    expect((await open()).page.stars, 'at the next start').toEqual(all);
  });

  it('nothing saved yet in this run: the stars read at the start stay', async () => {
    await threeWon();
    const app = await open();
    local.delete(KEY);
    app.win('a', 1);
    app.win('d', 2);
    expect(starsIn(copy)).toEqual({ a: 3, b: 2, c: 3, d: 2 });
  });

  it('while the copy has not answered yet: the wins of this run stay', async () => {
    await threeWon();
    let answer = () => {};
    const app = await open(new Promise((resolve) => (answer = resolve)));
    const older = local.get(KEY)!;
    app.win('d', 2);
    local.set(KEY, older);
    app.win('a', 1);
    app.win('e', 1);
    answer();
    await app.reconciled;
    expect(starsIn(copy)).toEqual({ a: 3, b: 2, c: 3, d: 2, e: 1 });
  });
});

describe('the app: storage that falls back to before a Reset progress', () => {
  it.each([
    ['a win', (app: Awaited<ReturnType<typeof open>>) => app.win('d', 2), { d: 2 }],
    ['a first-play guide', (app: Awaited<ReturnType<typeof open>>) => app.guide('d'), {}],
  ])('%s after it brings no erased star back, in both stores and at the next start', async (_what, next, left) => {
    const { app } = await threeWon();
    const before = local.get(KEY)!;
    app.reset();
    local.set(KEY, before);
    next(app);
    expect(app.page.stars).toEqual(left);
    expect(starsIn(local)).toEqual(left);
    expect(starsIn(copy)).toEqual(left);
    expect((await open()).page.stars).toEqual(left);
  });
});

describe('an app build with no copy to read (no native shell)', () => {
  it('reads web storage again, as the website does', async () => {
    vi.resetModules();
    const engine = await import('@riddle/engine');
    local.set(KEY, '{"stars":{"a":3}}');
    engine.holdBackupUntilRead();
    engine.recordStars(engine.loadProgress(), 'b', 2);
    engine.endHoldWithoutCopy();
    expect(engine.loadProgress().stars).toEqual({ a: 3, b: 2 });
    local.set(KEY, '{"stars":{}}');
    expect(engine.loadProgress().stars).toEqual({});
  });
});

describe('the app: storage that falls back with an unfinished level saved', () => {
  it('opens the level at its last move, and not at all once it was cleared', async () => {
    await open();
    const engine = await import('@riddle/engine');
    const LEVEL = 'riddle-games:level:v1';
    const save = (moves: number[]) => JSON.stringify({ format: 1, level: 'a', start: 's', moves, undone: [], hints: 0, at: 's' });
    engine.writeStored(LEVEL, save([1]));
    engine.writeStored(LEVEL, save([1, 2]));
    local.set(LEVEL, save([1]));
    expect(engine.readStored(LEVEL)).toBe(save([1, 2]));
    engine.clearLevelSave();
    local.set(LEVEL, save([1, 2]));
    expect(engine.savedLevelId()).toBeNull();
  });
});

describe('the app: stars that come back from the copy after the page was drawn', () => {
  it('a win from the page drawn before them shows them too', async () => {
    copy.set(KEY, '{"stars":{"a":3}}');
    let answer = () => {};
    const app = await open(new Promise((resolve) => (answer = resolve)));
    const drawn = app.page;
    expect(drawn.stars).toEqual({});
    answer();
    await app.reconciled;
    app.win('b', 2, drawn);
    expect(app.page.stars).toEqual({ a: 3, b: 2 });
    expect(starsIn(copy)).toEqual({ a: 3, b: 2 });
  });
});
