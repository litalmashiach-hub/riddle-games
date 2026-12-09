import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectCounter, mapButton, passRulesCard, playMove, PROGRESS_KEY, SETTINGS_KEY, test, waitForSession } from './fixtures';

/**
 * The app's second copy of the stars and settings (docs/ios-app.md, "Keeping progress safe"), in the app build
 * with a stand-in for the native side of Capacitor's bridge that plays the Preferences plugin. The stand-in keeps
 * what the page stores in it in sessionStorage, which a reload keeps and the test's wipe of localStorage doesn't
 * touch, as UserDefaults outlives the web view's storage on iOS. What iOS itself does is shown only on a simulator.
 */

const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

async function openAppBuild(page: Page) {
  await page.route('**/app-build/**', (route) => {
    const rel = normalize(decodeURIComponent(new URL(route.request().url()).pathname.replace(/^.*\/app-build\//, '')) || 'index.html');
    const file = join(APP_BUILD, rel);
    if (!file.startsWith(APP_BUILD + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not in the app build' });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
  await page.addInitScript(() => {
    const PREFIX = 'stand-in-userdefaults:';
    const calls: { plugin: string; method: string; key?: string }[] = [];
    Object.assign(window, {
      __native: calls,
      webkit: { messageHandlers: { bridge: { postMessage() {} } } },
      Capacitor: {
        PluginHeaders: [
          { name: 'Haptics', methods: [{ name: 'impact', rtype: 'promise' }] },
          { name: 'Preferences', methods: ['get', 'set', 'remove', 'keys', 'clear'].map((name) => ({ name, rtype: 'promise' })) },
        ],
        nativePromise: (plugin: string, method: string, options: { key?: string; value?: string }) => {
          calls.push({ plugin, method, key: options?.key });
          if (plugin !== 'Preferences') return Promise.resolve();
          if (method === 'get') {
            // How the read answers, set by a test: 'never', or after so many milliseconds; at once by default.
            const read = sessionStorage.getItem('stand-in-read');
            const answer = () => ({ value: sessionStorage.getItem(PREFIX + options.key) });
            if (read === 'never') return new Promise(() => {});
            if (read) return new Promise((resolve) => setTimeout(() => resolve(answer()), Number(read)));
            return Promise.resolve(answer());
          }
          if (method === 'set') sessionStorage.setItem(PREFIX + options.key!, options.value!);
          return Promise.resolve();
        },
      },
    });
  });
}

const copy = (page: Page) =>
  page.evaluate(([p, s]) => ({ progress: sessionStorage.getItem('stand-in-userdefaults:' + p), settings: sessionStorage.getItem('stand-in-userdefaults:' + s) }), [PROGRESS_KEY, SETTINGS_KEY]);
const local = (page: Page) => page.evaluate(([p, s]) => ({ progress: localStorage.getItem(p), settings: localStorage.getItem(s) }), [PROGRESS_KEY, SETTINGS_KEY]);
/** What iOS may do when the device is low on space: the web view's storage is gone, the app's own store stays. */
const wipeWebStorage = (page: Page) => page.evaluate(() => localStorage.clear());

test('the app build: stars and settings come back after the web storage is wiped, and a reset clears both copies', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one, two] = LEVELS;
  const total = LEVELS.length * 3;
  await openAppBuild(page);

  // A player with two levels won, from before the copy existed.
  await page.goto('app-build/index.html');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [PROGRESS_KEY, JSON.stringify({ stars: { [one.id]: 3, [two.id]: 2 } })] as const);
  await page.reload();
  await expect(page.getByText(`5 / ${total}`)).toBeVisible();
  // The start copies it into the app's own store, and the sound switch writes both copies.
  await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
  await expect(page.getByRole('button', { name: 'Sound', pressed: false })).toBeVisible();
  await expect.poll(() => copy(page)).toEqual(await local(page));
  expect(JSON.parse((await copy(page)).settings!).sound).toBe(false);

  // The web storage is wiped. The next start puts everything back before the map is drawn.
  await wipeWebStorage(page);
  expect(await local(page)).toEqual({ progress: null, settings: null });
  await page.reload();
  await expect(page.getByText(`5 / ${total}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sound', pressed: false })).toBeVisible();
  expect(JSON.parse((await local(page)).progress!).stars).toEqual({ [one.id]: 3, [two.id]: 2 });
  expect(JSON.parse((await local(page)).settings!).sound).toBe(false);

  // Reset progress clears the stars in both copies; the settings stay in both.
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await page.getByRole('button', { name: 'Reset progress' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase stars' }).tap();
  await expect(page.getByTestId('progress-line')).toHaveText('Progress reset. Every star is gone.');
  // The reset is counted beside the stars, so that the start can tell it from an older copy of them.
  await expect.poll(async () => JSON.parse((await copy(page)).progress!)).toEqual({ stars: {}, resets: 1 });
  expect(JSON.parse((await local(page)).progress!)).toEqual({ stars: {}, resets: 1 });

  // Wiped again: the stars stay gone, and the sound choice comes back.
  await wipeWebStorage(page);
  await page.goto('app-build/index.html');
  await expect(page.getByText(`0 / ${total}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sound', pressed: false })).toBeVisible();
  const prefCalls = await page.evaluate(() => (window as any).__native.filter((c: { plugin: string }) => c.plugin === 'Preferences').map((c: { method: string }) => c.method));
  // This start only read the copy back: every entry was missing (stars, settings and an unfinished level's moves),
  // and nothing else is ever asked of the store.
  expect(prefCalls, 'the start asks the copy for the three entries').toEqual(['get', 'get', 'get']);
});

test('the app build: an unfinished level comes back from the app\'s copy, when the app opens with no address', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one] = LEVELS;
  const LEVEL_KEY = 'riddle-games:level:v1';
  // Two moves of level 1 on the website build (same address, so the same storage), to have a real save.
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  for (const [i, move] of one.moves.slice(0, 2).entries()) await playMove(page, move, i + 1);
  const saved = await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY);
  expect(saved).toContain(one.id);

  // The worst case: iOS ended the app, and its web storage is gone too. Only the app's own copy holds the save.
  await page.evaluate(([k, v]) => {
    localStorage.clear();
    sessionStorage.setItem('stand-in-userdefaults:' + k, v);
  }, [LEVEL_KEY, saved!] as const);
  await page.goto('about:blank');
  await openAppBuild(page);
  await page.goto('app-build/index.html');
  await expect(page).toHaveURL(new RegExp(`#/level/${one.id}$`));
  await passRulesCard(page, one.title);
  await expectCounter(page, 2, one.moves.length);
  expect(await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY)).toBe(saved);
});

test('the website asks no native store and keeps its storage as before', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('heading', { name: 'Riddle Games' })).toBeVisible();
  expect(await page.evaluate(() => 'Capacitor' in window)).toBe(false);
  await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual([SETTINGS_KEY]);
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual([]);
});

/** The player's copy in the app's own store, and the web storage wiped: what iOS may leave after a low-space cleanup. */
async function wipedWithCopy(page: Page, copyOf: Record<string, string>, read: 'never' | number) {
  await page.goto('app-build/index.html');
  await page.evaluate(
    ([entries, how]) => {
      localStorage.clear();
      sessionStorage.clear();
      for (const [k, v] of Object.entries(entries)) sessionStorage.setItem('stand-in-userdefaults:' + k, v);
      sessionStorage.setItem('stand-in-read', String(how));
    },
    [copyOf, read] as const,
  );
}

const preferenceSets = (page: Page) =>
  page.evaluate(() => (window as any).__native.filter((c: { plugin: string; method: string }) => c.plugin === 'Preferences' && c.method === 'set').map((c: { key: string }) => c.key));

test('the app build: a read of the copy that never answers holds the start about a second at most, and the copy is never written over', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one, two] = LEVELS;
  const total = LEVELS.length * 3;
  const stars = JSON.stringify({ stars: { [one.id]: 3, [two.id]: 2 } });
  await openAppBuild(page);
  await wipedWithCopy(page, { [PROGRESS_KEY]: stars, [SETTINGS_KEY]: '{"quality":"low","sound":false}' }, 'never');

  const started = Date.now();
  await page.reload();
  // The map, with what the web storage has, once the start has stopped waiting (about a second).
  await expect(page.getByText(`0 / ${total}`), 'the map, after the start stopped waiting').toBeVisible({ timeout: 3000 });
  test.info().annotations.push({ type: 'map after', description: `${Date.now() - started} ms from the reload` });

  // The player opens level 1: its guide is shown, and that is saved with the stars. It must not reach the copy.
  await mapButton(page, one.number, one.title).tap();
  await passRulesCard(page, one.title);
  await expect.poll(async () => JSON.parse((await local(page)).progress ?? '{}').guidesSeen, 'the guide, saved').toEqual([one.id]);
  expect(await preferenceSets(page), 'nothing written to the copy before it was read').toEqual([]);
  expect((await copy(page)).progress, "the copy keeps the player's stars").toBe(stars);

  // The app is ended, and started again; now the copy answers. Nothing is lost: the stars and the guide seen.
  await page.evaluate(() => sessionStorage.removeItem('stand-in-read'));
  await page.goto('about:blank');
  await page.goto('app-build/index.html#/');
  await expect(page.getByText(`5 / ${total}`)).toBeVisible();
  // The mark of the save made before the read is gone; its one-time name is listed as settled in both stores.
  const merged = { stars: { [one.id]: 3, [two.id]: 2 }, guidesSeen: [one.id], settledMarks: [expect.any(String)] };
  expect(JSON.parse((await local(page)).progress!)).toEqual(merged);
  await expect.poll(async () => JSON.parse((await copy(page)).progress!)).toEqual(merged);
});

test('the app build: a read of the copy that answers late puts the stars and settings on screen when it comes', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one, two] = LEVELS;
  const total = LEVELS.length * 3;
  await openAppBuild(page);
  await wipedWithCopy(page, { [PROGRESS_KEY]: JSON.stringify({ stars: { [one.id]: 3, [two.id]: 2 } }), [SETTINGS_KEY]: '{"quality":"low","sound":false}' }, 4000);

  await page.reload();
  // The start doesn't wait for the slow read: the map, with what the web storage has.
  await expect(page.getByText(`0 / ${total}`)).toBeVisible({ timeout: 3000 });
  await expect(page.getByRole('button', { name: 'Sound', pressed: true })).toBeVisible();
  // Then the read answers, and the map shows the stars, and the sound choice, as they were.
  await expect(page.getByText(`5 / ${total}`)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Sound', pressed: false })).toBeVisible();
  expect(JSON.parse((await local(page)).progress!).stars).toEqual({ [one.id]: 3, [two.id]: 2 });
  expect(await preferenceSets(page), 'the copy held them already: nothing to write').toEqual([]);
});

/** Both stores hold progress, and they differ: what the web storage and the app's own store hold at start. */
async function bothWith(page: Page, web: string, kept: string, read?: number) {
  await page.goto('app-build/index.html');
  await page.evaluate(
    ([key, w, k, how]) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem(key, w);
      sessionStorage.setItem('stand-in-userdefaults:' + key, k);
      if (how) sessionStorage.setItem('stand-in-read', how);
    },
    [PROGRESS_KEY, web, kept, read ? String(read) : ''] as const,
  );
  await page.goto('about:blank');
}

test('the app build: web storage that lost the last win but kept older stars gets the win back from the copy', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one, two, three] = LEVELS;
  const total = LEVELS.length * 3;
  await openAppBuild(page);
  // The copy has the last win (level 3); the web storage kept only the save before it.
  const newer = { stars: { [one.id]: 3, [two.id]: 2, [three.id]: 3 }, guidesSeen: [one.id] };
  await bothWith(page, JSON.stringify({ stars: { [one.id]: 3, [two.id]: 2 }, guidesSeen: [one.id] }), JSON.stringify(newer));
  await page.goto('app-build/index.html#/');
  await expect(page.getByText(`8 / ${total}`)).toBeVisible();
  expect(JSON.parse((await local(page)).progress!)).toEqual(newer);
  expect(JSON.parse((await copy(page)).progress!)).toEqual(newer);
  // And it stays after another start.
  await page.goto('about:blank');
  await page.goto('app-build/index.html#/');
  await expect(page.getByText(`8 / ${total}`)).toBeVisible();
});

test('the app build: a copy that answers late with the newer stars puts them on the map when it comes', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one, two] = LEVELS;
  const total = LEVELS.length * 3;
  await openAppBuild(page);
  await bothWith(page, JSON.stringify({ stars: { [one.id]: 1 } }), JSON.stringify({ stars: { [one.id]: 3, [two.id]: 2 } }), 2500);
  await page.goto('app-build/index.html#/');
  // Nothing is missing, so the start doesn't wait: the map first shows what the web storage has.
  await expect(page.getByText(`1 / ${total}`)).toBeVisible({ timeout: 2000 });
  await expect(page.getByText(`5 / ${total}`)).toBeVisible({ timeout: 10_000 });
  expect(JSON.parse((await local(page)).progress!).stars).toEqual({ [one.id]: 3, [two.id]: 2 });
});

test('the app build: web storage that lost a reset but kept the stars before it: the reset holds', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one, two] = LEVELS;
  const total = LEVELS.length * 3;
  await openAppBuild(page);
  await bothWith(page, JSON.stringify({ stars: { [one.id]: 3, [two.id]: 2 } }), JSON.stringify({ stars: {}, resets: 1 }));
  await page.goto('app-build/index.html#/');
  await expect.poll(async () => JSON.parse((await local(page)).progress!)).toEqual({ stars: {}, resets: 1 });
  await expect(page.getByText(`0 / ${total}`)).toBeVisible();
});

/**
 * The app ended within a fraction of a second of a winning move: the win's writes reached the app's own copy (one
 * bridge message), but the web view had not yet stored them, so its storage still holds the level one move short of
 * the win. Seen on the iPhone simulator, 11 to 166 ms after the move (9 December). The start must read the copy
 * before it opens a saved level, and its cleared entry wins: the map, with the win's stars.
 */
test('the app build: a close right after a winning move opens on the map, with the stars kept; a replay left unfinished still comes back', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const [one] = LEVELS;
  const total = LEVELS.length * 3;
  const LEVEL_KEY = 'riddle-games:level:v1';
  // Level 1 played on the website build (same address, so the same storage) to one move short of the win, then won.
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  for (const [i, move] of one.moves.slice(0, -1).entries()) await playMove(page, move, i + 1);
  const oneShort = await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY);
  expect(oneShort).toContain(one.id);
  await playMove(page, one.moves[one.moves.length - 1], one.moves.length);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY), 'the win clears the save').toBe('');
  const won = (await local(page)).progress!;
  expect(JSON.parse(won).stars).toEqual({ [one.id]: 3 });
  await openAppBuild(page);

  const startWith = async (web: Record<string, string | null>, kept: Record<string, string>, read = '') => {
    await page.goto('about:blank');
    await page.goto('app-build/index.html#/');
    await page.evaluate(
      ([w, k, how]) => {
        localStorage.clear();
        sessionStorage.clear();
        for (const [key, v] of Object.entries(w)) if (v !== null) localStorage.setItem(key, v);
        for (const [key, v] of Object.entries(k)) sessionStorage.setItem('stand-in-userdefaults:' + key, v);
        if (how) sessionStorage.setItem('stand-in-read', how);
      },
      [web, kept, read] as const,
    );
    await page.goto('about:blank');
    // As iOS opens the app again: no address.
    await page.addInitScript(() => {
      (window as any).__screens = [];
      addEventListener('hashchange', () => (window as any).__screens.push(location.hash));
    });
    await page.goto('app-build/index.html');
  };

  // A first win: the web view kept neither the stars nor the cleared save; the copy has both. The read of the copy
  // takes 300 ms here: the start waits for it, and never shows the level.
  for (const [what, webProgress, read] of [
    ['first win', null, '300'],
    ['later win', won, ''],
  ] as const) {
    await startWith({ [LEVEL_KEY]: oneShort, [PROGRESS_KEY]: webProgress }, { [LEVEL_KEY]: '', [PROGRESS_KEY]: won }, read);
    await expect(page.getByText(`3 / ${total}`), `${what}: the map, with the win's stars`).toBeVisible();
    expect(page.url(), `${what}: no level opened`).not.toContain('#/level/');
    expect(await page.evaluate(() => (window as any).__screens), `${what}: no level shown on the way`).toEqual([]);
    await expect(page.getByRole('button', { name: "Let's go!" })).toHaveCount(0);
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY), `${what}: no level saved`).toBe('');
    await expect.poll(() => page.evaluate((k) => sessionStorage.getItem('stand-in-userdefaults:' + k), LEVEL_KEY)).toBe('');
    expect(JSON.parse((await local(page)).progress!).stars).toEqual({ [one.id]: 3 });
  }

  // A replay after Play again, left one move short and closed later: both stores hold it, and it comes back.
  await startWith({ [LEVEL_KEY]: oneShort, [PROGRESS_KEY]: won }, { [LEVEL_KEY]: oneShort!, [PROGRESS_KEY]: won });
  await expect(page).toHaveURL(new RegExp(`#/level/${one.id}$`));
  await passRulesCard(page, one.title);
  await expectCounter(page, one.moves.length - 1, one.moves.length);
  expect(await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY)).toBe(oneShort);
});
