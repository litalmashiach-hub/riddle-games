import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectClean, passRulesCard, playMove, test, waitForSession, type PageFaults } from './fixtures';

/**
 * The 3D context lost while the player is away. The game gives a lost context 2.5 seconds before it shows the
 * "This level can't be shown" card (CONTEXT_LOST_GRACE_MS), and only the time on screen counts toward that wait.
 * An iPhone takes a hidden app's 3D context away and hands it back a moment after the app is shown again. Before,
 * the time away counted too: the card came up while the player was away, and stood there on the return until the
 * context came back.
 *
 * The page is told that it is hidden and shown again, as an iPhone tells the game when it goes to another app and
 * back, and its context is taken and handed back through the browser's own WEBGL_lose_context. The page keeps its
 * own record, on its own clock, of when it was hidden and shown and when a card came, however short, so the test
 * machine's speed has no part in what is measured.
 */

const one = LEVELS[0];
const curtain = (page: Page) => page.getByRole('status', { name: 'Loading level' });
const message = (page: Page) => page.getByRole('alertdialog', { name: "This level can't be shown" });

/** How long the player is away: twice the grace. */
const AWAY_MS = 5000;
/** The game's grace for a lost context, on screen. */
const GRACE_MS = 2500;

/** What the browser and the 3D library log when a context is lost: the fault that the test plants. */
const PLANTED = /WebGL|context|reading 'alpha'|3D scene could not be drawn/i;
function dropPlanted(faults: PageFaults) {
  faults.consoleErrors = faults.consoleErrors.filter((t) => !PLANTED.test(t));
  faults.pageErrors = faults.pageErrors.filter((t) => !PLANTED.test(t));
}

type Record = { hiddenAt: number; shownAt: number; lostAt: number; restoredAt: number | null; cardAt: number[] };

async function setUp(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    const log: Record = (w.__away = { hiddenAt: 0, shownAt: 0, lostAt: 0, restoredAt: null, cardAt: [] });
    w.__hide = () => {
      hidden = true;
      log.hiddenAt = performance.now();
      document.dispatchEvent(new Event('visibilitychange'));
    };
    w.__show = () => {
      hidden = false;
      log.shownAt = performance.now();
      document.dispatchEvent(new Event('visibilitychange'));
    };
    /** Takes the canvas's 3D context away; `backAfter` hands it back that many ms later. */
    w.__lose = (backAfter: number | null) => {
      const canvas = document.querySelector('canvas')!;
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
      const ext = gl.getExtension('WEBGL_lose_context')!;
      w.__ext = ext;
      log.lostAt = performance.now();
      ext.loseContext();
      if (backAfter != null) setTimeout(() => w.__restore(), backAfter);
    };
    w.__restore = () => {
      log.restoredAt = performance.now();
      w.__ext.restoreContext();
    };
    // Every time the card comes, however short its stay.
    let card = false;
    new MutationObserver(() => {
      const now = !!document.getElementById('scene-message-title');
      if (now && !card) log.cardAt.push(performance.now());
      card = now;
    }).observe(document, { childList: true, subtree: true });
  });
}

const record = (page: Page) => page.evaluate(() => (window as any).__away as Record);

async function openLevel(page: Page) {
  await setUp(page);
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  await expect(curtain(page)).toHaveCount(0);
  await playMove(page, one.moves[0], 1);
}

test(`context lost while away ${AWAY_MS / 1000} s and back 600 ms after the return: no card at any moment`, async ({ page, faults }) => {
  await openLevel(page);

  await page.evaluate(() => {
    const w = window as any;
    w.__hide();
    w.__lose(null);
  });
  await page.waitForTimeout(AWAY_MS);
  // Back; the context comes back a moment later, as an iPhone hands it back.
  await page.evaluate(() => {
    const w = window as any;
    w.__show();
    setTimeout(() => w.__restore(), 600);
  });
  await page.waitForTimeout(GRACE_MS + 2000);

  const seen = await record(page);
  expect(seen.shownAt - seen.hiddenAt, 'away for the whole stretch, by the page clock').toBeGreaterThanOrEqual(AWAY_MS - 100);
  expect(seen.restoredAt, 'the context was handed back').not.toBeNull();
  expect(seen.cardAt, 'no card came at any moment, away or back').toEqual([]);
  await expect(message(page)).toHaveCount(0);

  // The level plays on, with its move kept.
  await playMove(page, one.moves[1], 2);
  expect((await record(page)).cardAt, 'no card came later either').toEqual([]);
  dropPlanted(faults);
  expectClean(faults);
});

test('context lost while away and still lost on the return: the card comes after 2.5 s on screen, never while away', async ({ page, faults }) => {
  await openLevel(page);

  await page.evaluate(() => {
    const w = window as any;
    w.__hide();
    w.__lose(null);
  });
  await page.waitForTimeout(AWAY_MS);
  await page.evaluate(() => (window as any).__show());

  await expect(message(page)).toBeVisible();
  const seen = await record(page);
  expect(seen.cardAt.length, 'the card came once').toBe(1);
  const [cardAt] = seen.cardAt;
  expect(cardAt, 'not while away').toBeGreaterThan(seen.shownAt);
  expect(cardAt - seen.shownAt, 'after the whole grace on screen').toBeGreaterThanOrEqual(GRACE_MS - 50);
  expect(cardAt - seen.shownAt, 'and not much later').toBeLessThanOrEqual(GRACE_MS + 1500);

  // Trying again keeps the move, and the level plays on.
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toHaveCount(0);
  await expect(curtain(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length)).toBe(1);
  await playMove(page, one.moves[1], 2);
  dropPlanted(faults);
  expectClean(faults);
});

test('context lost on screen and not back: the card still comes after 2.5 s', async ({ page, faults }) => {
  await openLevel(page);

  await page.evaluate(() => (window as any).__lose(null));
  await expect(message(page)).toBeVisible();
  const seen = await record(page);
  expect(seen.cardAt.length, 'the card came once').toBe(1);
  const [cardAt] = seen.cardAt;
  expect(cardAt - seen.lostAt, 'after the whole grace').toBeGreaterThanOrEqual(GRACE_MS - 50);
  expect(cardAt - seen.lostAt, 'and not much later').toBeLessThanOrEqual(GRACE_MS + 1500);
  dropPlanted(faults);
  expectClean(faults);
});
