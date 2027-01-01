import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, mapButton, passRulesCard, playMove, PROGRESS_KEY, seedProgress, test, waitForSession } from './fixtures';

/**
 * A device whose storage is full: every save the game writes fails, as WebKit throws QuotaExceededError from
 * localStorage.setItem and Capacitor's Preferences rejects. Losing the save is acceptable then; the game must play
 * on: no page error, every card shows, every tap is taken, and a reload or a close right after a win opens the game.
 */

/** Makes localStorage.setItem throw, for the game's own writes: all of them, or all after its first `allow`. */
async function failLocalStorage(page: Page, allow = 0) {
  await page.addInitScript((allowed: number) => {
    const real = Storage.prototype.setItem;
    // Counted for the tab, across reloads: a disk that has filled stays full.
    const count = (add = 0) => {
      const n = Number(sessionStorage.getItem('test:writes') ?? 0) + add;
      real.call(sessionStorage, 'test:writes', String(n));
      return n;
    };
    const failed = (add = 0) => {
      const n = Number(sessionStorage.getItem('test:failed') ?? 0) + add;
      real.call(sessionStorage, 'test:failed', String(n));
      return n;
    };
    Object.assign(window, { __failedWrites: () => failed() });
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      // Only localStorage, and only once the page has parsed: a test's own seeds run while it parses, the game after.
      if (this !== window.localStorage || document.readyState === 'loading') return real.call(this, k, v);
      if (count(1) > allowed) {
        failed(1);
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      return real.call(this, k, v);
    };
  }, allow);
}
const failedWrites = (page: Page) => page.evaluate(() => (window as unknown as { __failedWrites(): number }).__failedWrites());

const total = LEVELS.length * 3;
const [one, two, three] = LEVELS;
/** Level 1's first move that loses: a sheep rowed across leaves the wolf with the other. */
const LOSING = { passenger: 'sheepA' };

async function winLevel(page: Page, level: (typeof LEVELS)[number]) {
  for (const [i, move] of level.moves.entries()) await playMove(page, move, i + 1);
  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  return card;
}

for (const allow of [0, 2, 6]) {
  const how = allow === 0 ? 'every save write failing' : `save writes failing after the first ${allow}`;
  test(`with ${how}: settings, wins, a loss, replays, leaving, reloads and a close after a win all play on`, async ({ page }) => {
    await seedProgress(page, { [one.id]: 3 });
    await failLocalStorage(page, allow);
    await page.goto('?debug&quality=low');
    await expect(page.getByText(`3 / ${total}`)).toBeVisible();

    // Settings: the switches turn, though nothing is kept.
    await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
    await page.getByRole('button', { name: 'Sound', pressed: false }).tap();
    await page.getByRole('button', { name: 'About and settings' }).tap();
    const music = page.getByRole('switch', { name: 'Music' });
    await expect(music).toHaveAttribute('aria-checked', 'true');
    await music.tap();
    await expect(music).toHaveAttribute('aria-checked', 'false');
    await music.tap();
    await expect(music).toHaveAttribute('aria-checked', 'true');
    const hd = page.getByRole('switch', { name: 'HD graphics' });
    const hdWas = await hd.getAttribute('aria-checked');
    await hd.tap();
    await expect(hd).not.toHaveAttribute('aria-checked', hdWas!);
    await hd.tap();
    await expect(hd).toHaveAttribute('aria-checked', hdWas!);
    await page.getByRole('button', { name: 'Levels, back to the map' }).tap();

    // A win from the map, its card, and on to the next level by the card's button.
    await mapButton(page, two.number, two.title).tap();
    await waitForSession(page, two.id);
    await passRulesCard(page, two.title);
    let card = await winLevel(page, two);
    await expect(card.getByLabel('3 of 3 stars')).toBeVisible();
    await card.getByRole('button', { name: 'Next level' }).tap();
    await waitForSession(page, three.id);
    await passRulesCard(page, three.title);
    // Leaving mid-level, after two moves.
    for (const [i, move] of three.moves.slice(0, 2).entries()) await playMove(page, move, i + 1);
    await page.getByRole('button', { name: 'Back to levels' }).tap();
    // The map counts the win of this visit, held on the page.
    await expect(page.getByText(`6 / ${total}`)).toBeVisible();

    // A loss, its card, Restart, then a win and Play again.
    await mapButton(page, one.number, one.title).tap();
    await waitForSession(page, one.id);
    await passRulesCard(page, one.title);
    await playMove(page, LOSING, 1);
    const lost = page.getByRole('dialog', { name: 'Oh no!' });
    await expect(lost).toBeVisible({ timeout: 30_000 });
    await lost.getByRole('button', { name: 'Restart' }).tap();
    await expect(lost).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(0);
    card = await winLevel(page, one);
    await card.getByRole('button', { name: 'Play again' }).tap();
    await expect(card).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(0);

    // Two moves, then a reload: the game opens and plays.
    for (const [i, move] of one.moves.slice(0, 2).entries()) await playMove(page, move, i + 1);
    await page.reload();
    await waitForSession(page, one.id);
    await passRulesCard(page, one.title);
    const at = await page.evaluate(() => window.__riddle!.getState().moves.length);
    for (const [i, move] of one.moves.slice(at).entries()) await playMove(page, move, at + i + 1);
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });

    // A close right after the winning move, before its card: the next start opens and plays.
    await page.goto(`?debug&quality=low#/level/${two.id}`);
    await waitForSession(page, two.id);
    await passRulesCard(page, two.title);
    for (const [i, move] of two.moves.slice(0, -1).entries()) await playMove(page, move, i + 1);
    await page.evaluate((m) => window.__riddle!.getState().play(m), two.moves[two.moves.length - 1]);
    await page.reload();
    await waitForSession(page, two.id);
    await passRulesCard(page, two.title);
    await winLevel(page, two);

    // Reset progress, with its write failing too.
    await page.goto('?quality=low#/about');
    await page.getByRole('button', { name: 'Reset progress' }).tap();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Erase stars' }).tap();
    await expect(page.getByTestId('progress-line')).toHaveText('Progress reset. Every star is gone.');

    expect(await failedWrites(page), 'writes were made, and failed').toBeGreaterThan(0);
  });
}

// The app build, with a stand-in for the native side of Capacitor's bridge that plays the Preferences plugin
// (as e2e/tests/progress-backup.spec.ts), whose writes fail.

const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

/** `set`: how the copy's writes fail. `get`: whether its reads fail too. */
async function openAppBuild(page: Page, failure: { set: 'reject' | 'throw' | 'ok'; get: 'reject' | 'ok' }) {
  await page.route('**/app-build/**', (route) => {
    const rel = normalize(decodeURIComponent(new URL(route.request().url()).pathname.replace(/^.*\/app-build\//, '')) || 'index.html');
    const file = join(APP_BUILD, rel);
    if (!file.startsWith(APP_BUILD + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not in the app build' });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
  await page.addInitScript((f) => {
    const PREFIX = 'stand-in-userdefaults:';
    // Kept for the tab, across reloads, beside the stand-in's own store.
    const calls: { method: string; key?: string; failed: boolean }[] = JSON.parse(sessionStorage.getItem('test:native') ?? '[]');
    const push = calls.push.bind(calls);
    calls.push = (...c) => {
      const n = push(...c);
      sessionStorage.setItem('test:native', JSON.stringify(calls));
      return n;
    };
    Object.assign(window, {
      __native: calls,
      webkit: { messageHandlers: { bridge: { postMessage() {} } } },
      Capacitor: {
        PluginHeaders: [
          { name: 'Haptics', methods: [{ name: 'impact', rtype: 'promise' }] },
          { name: 'Preferences', methods: ['get', 'set', 'remove', 'keys', 'clear'].map((name) => ({ name, rtype: 'promise' })) },
        ],
        nativePromise: (plugin: string, method: string, options: { key?: string; value?: string }) => {
          if (plugin !== 'Preferences') return Promise.resolve();
          if (method === 'get') {
            calls.push({ method, key: options.key, failed: f.get === 'reject' });
            if (f.get === 'reject') return Promise.reject(new Error('The disk is full.'));
            return Promise.resolve({ value: sessionStorage.getItem(PREFIX + options.key) });
          }
          if (method === 'set') {
            calls.push({ method, key: options.key, failed: f.set !== 'ok' });
            if (f.set === 'throw') throw new Error('The disk is full.');
            if (f.set === 'reject') return Promise.reject(new Error('The disk is full.'));
            sessionStorage.setItem(PREFIX + options.key!, options.value!);
          }
          return Promise.resolve();
        },
      },
    });
  }, failure);
}
const nativeCalls = (page: Page) => page.evaluate(() => (window as unknown as { __native: { method: string; failed: boolean }[] }).__native);

// The app build has no debug hook: level 1 is played there with its moves list, the buttons VoiceOver presses.
const PLAN = ['Take the wolf across', 'Cross back alone', 'Take a sheep across', 'Bring the wolf back', 'Take a sheep across', 'Cross back alone', 'Take the wolf across'];
const movesList = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const counter = (page: Page, n: number) => page.getByRole('img', { name: new RegExp(`^${n} crossings?, best 7$`) });
async function crossings(page: Page): Promise<number> {
  const name = await page.getByRole('img', { name: /^\d+ crossings?, best 7$/ }).getAttribute('aria-label');
  return Number(name!.split(' ')[0]);
}
/** Plays level 1's winning crossings from `from` up to, not including, `to`. */
async function cross(page: Page, from: number, to: number) {
  for (let i = from; i < to; i++) {
    const button = movesList(page).getByRole('button', { name: PLAN[i], exact: true });
    await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
    await button.focus();
    await button.press('Enter');
    await expect(counter(page, i + 1)).toHaveCount(1);
  }
}
async function openLevelOne(page: Page) {
  await page.goto(`app-build/index.html?quality=low#/level/${one.id}`);
  await passRulesCard(page, one.title);
}

const APP_CASES = [
  { name: "the app's copy rejecting every write", set: 'reject', get: 'ok', local: true },
  { name: "the app's copy throwing on every write", set: 'throw', get: 'ok', local: true },
  { name: "the app's copy failing reads and writes, and every localStorage write failing", set: 'reject', get: 'reject', local: false },
  { name: "the app's copy rejecting writes, and every localStorage write failing", set: 'reject', get: 'ok', local: false },
] as const;

for (const c of APP_CASES) {
  test(`the app build, with ${c.name}: the start draws, a win shows its card, settings turn, a reload and a close after a win play on`, async ({ page }) => {
    test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
    await openAppBuild(page, { set: c.set, get: c.get });
    if (!c.local) await failLocalStorage(page);
    // The copy holds level 1 won; the web view's storage holds nothing, as after iOS reclaimed it.
    await page.addInitScript(([key, value]) => {
      if (sessionStorage.getItem('stand-in-userdefaults:' + key) === null) sessionStorage.setItem('stand-in-userdefaults:' + key, value);
    }, [PROGRESS_KEY, JSON.stringify({ stars: { [one.id]: 3 } })] as const);

    await page.goto('app-build/index.html?quality=low');
    // The start draws the map, whatever the copy did.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Sound', pressed: true }).tap();
    await page.getByRole('button', { name: 'Sound', pressed: false }).tap();

    await openLevelOne(page);
    await cross(page, 0, 7);
    const card = page.getByRole('dialog', { name: 'Solved!' });
    await expect(card).toBeVisible({ timeout: 60_000 });
    await card.getByRole('button', { name: 'Play again' }).tap();
    await expect(card).toBeHidden();
    await cross(page, 0, 2);
    await page.reload();
    await passRulesCard(page, one.title);
    const at = await crossings(page);
    await cross(page, at, 6);
    // The winning crossing, and the app closed before its card.
    const last = movesList(page).getByRole('button', { name: PLAN[6], exact: true });
    await expect(last).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
    await last.focus();
    await last.press('Enter');
    await page.reload();
    await expect(page.getByRole('heading', { name: one.title, exact: true }).or(page.getByRole('heading', { level: 1 })).first()).toBeVisible({ timeout: 20_000 });

    const calls = await nativeCalls(page);
    if (c.get === 'reject') {
      // The first update writes an entry's copy only once that copy has been read: with every read failing, the copy
      // is left alone for the run (docs/ios-app.md), and the game plays on from the page.
      expect(calls.some((x) => x.method === 'get' && x.failed), "the copy's reads were made, and failed").toBe(true);
      expect(calls.filter((x) => x.method === 'set'), 'a copy that was never read is never written').toEqual([]);
    } else {
      expect(calls.some((x) => x.method === 'set' && x.failed), "the copy's writes were made, and failed").toBe(true);
    }
  });
}

// The start puts the copy's entries back into localStorage, and the game reads localStorage alone. With localStorage
// full, the copy's stars were neither shown nor kept: the next save wrote the lesser progress over them. Two ways
// there: the web view's storage gone (as iOS may reclaim it), or one save behind the copy after a visit on a full
// device, whose saves only the copy took.
for (const before of [null, JSON.stringify({ stars: {} })]) {
  const how = before === null ? 'gone' : 'behind the copy';
  test(`the app build, with the web view's storage ${how} and full, and the app's copy still writing: the copy's stars are shown and kept`, async ({ page }) => {
    test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
    await openAppBuild(page, { set: 'ok', get: 'ok' });
    if (before !== null) await page.addInitScript(([key, value]) => localStorage.getItem(key) ?? localStorage.setItem(key, value), [PROGRESS_KEY, before] as const);
    await failLocalStorage(page);
    const held = { [two.id]: 3, [three.id]: 2 };
    await page.addInitScript(([key, value]) => {
      if (sessionStorage.getItem('stand-in-userdefaults:' + key) === null) sessionStorage.setItem('stand-in-userdefaults:' + key, value);
    }, [PROGRESS_KEY, JSON.stringify({ stars: held })] as const);

    await page.goto('app-build/index.html?quality=low');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
    const shown = await page.getByRole('img', { name: /of \d+ stars$/ }).first().getAttribute('aria-label');
    // A win of level 1: the save writes the progress the page holds to the copy.
    await openLevelOne(page);
    await cross(page, 0, 7);
    const card = page.getByRole('dialog', { name: 'Solved!' });
    await expect(card).toBeVisible({ timeout: 60_000 });
    // The copy keeps the stars, so the card has nothing to say of saving (stars-not-saved.spec.ts).
    await expect(card.getByText(/can't save/)).toHaveCount(0);
    const copy = await page.evaluate((k) => sessionStorage.getItem('stand-in-userdefaults:' + k), PROGRESS_KEY);
    expect({ shown, copy: JSON.parse(copy!).stars }).toEqual({ shown: `5 of ${total} stars`, copy: { ...held, [one.id]: 3 } });
  });
}
