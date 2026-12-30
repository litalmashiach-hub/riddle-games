import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, PROGRESS_KEY, test } from './fixtures';

/**
 * The App Store rating request (apps/web/src/rating.ts, docs/ios-app.md "Asking for a rating"): asked over the
 * win card of the fifth riddle solved, on a later day than the first win, in the app build only.
 *
 * The app build runs with a stand-in for the native side of Capacitor's bridge, which says it has the app's own
 * Rating plugin and writes every call down in `window.__native`. The page then takes the path the real app takes
 * up to the bridge. What iOS does with the request (Apple's own card) is shown only on a simulator.
 *
 * Level 1 is won with its moves list, as a VoiceOver player wins it: the app build has no `?debug` hook.
 */

const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
const one = LEVELS[0];
/** Level 1's winning crossings, by the moves list's button names (level-1-screen-reader.spec.ts). */
const WIN = ['Take the wolf across', 'Cross back alone', 'Take a sheep across', 'Bring the wolf back', 'Take a sheep across', 'Cross back alone', 'Take the wolf across'];
/** The rule's wait from the win card to the request (RATING_RULE.afterCardMs), and room for a slow machine. */
const ASK_AFTER_MS = 2000;
const WAIT_PAST_MS = ASK_AFTER_MS + 2500;

type Call = { plugin: string; method: string; at: number };

/** Puts the stand-in bridge into every page of this test, on the website too, where nothing must call it. */
async function standInBridge(page: Page) {
  await page.addInitScript(() => {
    const calls: { plugin: string; method: string; at: number }[] = [];
    // The moment the win card first comes into the page, for the wait from it to the request.
    new MutationObserver((_, watch) => {
      if (!document.querySelector('[role="dialog"][aria-label="Solved!"]')) return;
      (window as any).__cardAt = performance.now();
      watch.disconnect();
      // A player who leaves the card at once, by "All levels", well before the request's moment. Done in the page:
      // the test's own round trips to a page drawn in software can take longer than the moment itself.
      if ((window as any).__leaveCard)
        setTimeout(() => {
          const all = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'All levels') as HTMLElement | undefined;
          (window as any).__leftAt = performance.now();
          all?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
          all?.click();
        }, 300);
    }).observe(document, { childList: true, subtree: true });
    Object.assign(window, {
      __native: calls,
      webkit: { messageHandlers: { bridge: { postMessage() {} } } },
      Capacitor: {
        PluginHeaders: [
          { name: 'Haptics', methods: [{ name: 'impact', rtype: 'promise' }] },
          { name: 'Rating', methods: [{ name: 'requestReview', rtype: 'promise' }] },
        ],
        nativePromise: (plugin: string, method: string) => {
          calls.push({ plugin, method, at: performance.now() });
          return Promise.resolve(plugin === 'Rating' ? { requested: true } : undefined);
        },
      },
    });
  });
}

/** Serves apps/web/dist-app under /app-build/ of the test's own address. */
async function serveAppBuild(page: Page) {
  await page.route('**/app-build/**', (route) => {
    const rel = normalize(decodeURIComponent(new URL(route.request().url()).pathname.replace(/^.*\/app-build\//, '')) || 'index.html');
    const file = join(APP_BUILD, rel);
    if (!file.startsWith(APP_BUILD + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not in the app build' });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
}

const ratingCalls = (page: Page) => page.evaluate(() => ((window as any).__native as Call[]).filter((c) => c.plugin === 'Rating'));
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{"stars":{}}'), PROGRESS_KEY);

/** A device day, YYYY-MM-DD, `back` days before today, on the page's own calendar (as rating.ts counts days). */
const pageDay = (page: Page, back: number) =>
  page.evaluate((b) => {
    const d = new Date();
    d.setDate(d.getDate() - b);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, back);

/**
 * Opens `home` (the app build or the website), puts in place levels 2 to 5 solved and the given marks, and opens
 * level 1 past its rules card.
 */
async function levelOneWithFourSolved(page: Page, home: string, marks: (page: Page) => Promise<Record<string, unknown>>) {
  await page.goto(home);
  const stars = Object.fromEntries(LEVELS.slice(1, 5).map((l) => [l.id, 2]));
  const progress = { stars, ...(await marks(page)) };
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [PROGRESS_KEY, JSON.stringify(progress)] as const);
  await page.goto(`${home}#/level/${one.id}`);
  await page.reload();
  await passRulesCard(page, one.title);
}

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** Plays level 1 to its win with the moves list. Returns the page's clock when the win card came into the page. */
async function winLevelOne(page: Page, duringPlay?: () => Promise<void>) {
  for (const [i, name] of WIN.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    if (i === 3) await duringPlay?.();
  }
  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  return page.evaluate(() => (window as any).__cardAt as number);
}

test.describe('the App Store rating request', () => {
  test.beforeEach(() => {
    test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  });

  test('the app build asks once, over the win card of the fifth riddle solved on a later day, and not during the riddle', async ({ page }) => {
    await standInBridge(page);
    await serveAppBuild(page);
    await levelOneWithFourSolved(page, 'app-build/index.html', async (p) => ({ firstWin: await pageDay(p, 1) }));

    // Mid-riddle: nothing asked.
    const shownAt = await winLevelOne(page, async () => expect(await ratingCalls(page), 'calls during the riddle').toEqual([]));
    // One request, a moment after the card came up (by the page's own clock: the test's look at the page can come
    // later than the moment itself on a loaded machine), with the card still up.
    await expect.poll(() => ratingCalls(page).then((c) => c.length), { timeout: 10_000 }).toBe(1);
    const [call] = await ratingCalls(page);
    expect(call.method).toBe('requestReview');
    expect(call.at - shownAt, 'ms from the card coming up to the request').toBeGreaterThanOrEqual(ASK_AFTER_MS - 50);
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible();
    const today = await pageDay(page, 0);
    expect(await saved(page)).toMatchObject({ firstWin: await pageDay(page, 1), ratingAsked: { day: today, solved: 5 } });

    // The same riddle won again: no second request.
    await page.reload();
    await passRulesCard(page, one.title);
    await winLevelOne(page);
    await page.waitForTimeout(WAIT_PAST_MS);
    expect(await ratingCalls(page), 'calls after a replay').toEqual([]);
  });

  test('the app build never asks on the day of the first win', async ({ page }) => {
    await standInBridge(page);
    await serveAppBuild(page);
    await levelOneWithFourSolved(page, 'app-build/index.html', async (p) => ({ firstWin: await pageDay(p, 0) }));
    await winLevelOne(page);
    await page.waitForTimeout(WAIT_PAST_MS);
    expect(await ratingCalls(page)).toEqual([]);
    expect((await saved(page)).ratingAsked).toBeUndefined();
  });

  test('the app build does not ask once the player has left the win card', async ({ page }) => {
    await standInBridge(page);
    await serveAppBuild(page);
    await levelOneWithFourSolved(page, 'app-build/index.html', async (p) => ({ firstWin: await pageDay(p, 3) }));
    await page.evaluate(() => ((window as any).__leaveCard = true));
    const cardAt = await winLevelOne(page).catch(() => page.evaluate(() => (window as any).__cardAt as number));
    await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
    const leftAt = await page.evaluate(() => (window as any).__leftAt as number);
    expect(leftAt - cardAt, 'ms from the card coming up to "All levels"').toBeLessThan(ASK_AFTER_MS - 500);
    await page.waitForTimeout(WAIT_PAST_MS);
    expect(await ratingCalls(page)).toEqual([]);
    expect((await saved(page)).ratingAsked).toBeUndefined();
  });

  test('the website never asks, notes no request and holds no rating code', async ({ page }) => {
    // The stand-in is in place here too, so that any call the website made would be seen.
    await standInBridge(page);
    await levelOneWithFourSolved(page, '', async (p) => ({ firstWin: await pageDay(p, 3) }));
    await winLevelOne(page);
    await page.waitForTimeout(WAIT_PAST_MS);
    expect(await page.evaluate(() => (window as any).__native), 'calls to the native bridge').toEqual([]);
    const after = await saved(page);
    expect(after.stars[one.id]).toBe(3);
    expect(after.ratingAsked).toBeUndefined();
    // Every script the website fetched, read as text: none holds the request.
    const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\.js(\?|$)/.test(n)));
    expect(scripts.length).toBeGreaterThan(0);
    for (const src of scripts) {
      const text = await (await page.request.get(src)).text();
      expect(text, src).not.toContain('requestReview');
    }
  });
});
