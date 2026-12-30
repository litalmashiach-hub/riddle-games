import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectClean, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * Leaving the game while a level loads. The game waits 30 seconds for a scene's first drawing before it shows the
 * "This level can't be shown" card (SCENE_WAIT_MS), and only the time on screen counts toward that wait. Before, the
 * time away counted too: a player who left for half a minute while a level loaded saw the card flash for 1 to 4
 * seconds on the return, before the scene drew and the card went by itself.
 *
 * The page is told that it is hidden and shown again, as an iPhone tells the game when it goes to another app and
 * back. The scene is held back on purpose (the shaders say "still compiling" until the test lets go), so that the
 * level is still loading all the while. The game's own wait is untouched: 30 seconds. The page keeps its own record,
 * on its own clock, of when it was hidden and shown and when a card came, however short, so the test machine's
 * speed has no part in what is measured.
 */

const one = LEVELS[0];
const curtain = (page: Page) => page.getByRole('status', { name: 'Loading level' });
const message = (page: Page) => page.getByRole('alertdialog', { name: "This level can't be shown" });

/** How long the player is away: longer than the whole wait. */
const AWAY_MS = 35_000;

async function setUp(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    // The scene stays "compiling" until the test sets `__compiled`.
    const STATUS = 0x91b1; // COMPLETION_STATUS_KHR
    for (const GL of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const getExtension: (this: WebGLRenderingContextBase, name: string) => unknown = GL.prototype.getExtension;
      GL.prototype.getExtension = function (this: any, name: string) {
        const real = getExtension.call(this, name);
        return name === 'KHR_parallel_shader_compile' ? (real ?? { COMPLETION_STATUS_KHR: STATUS }) : real;
      } as any;
      const getProgramParameter = GL.prototype.getProgramParameter;
      GL.prototype.getProgramParameter = function (this: any, program: WebGLProgram, pname: number) {
        if (pname === STATUS) return w.__compiled === true;
        return getProgramParameter.call(this, program, pname);
      };
    }
    // Hidden and shown, as the system tells a page.
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    const log: { curtainAt: number | null; hiddenAt: number | null; shownAt: number | null; cardAt: number[] } = (w.__away = { curtainAt: null, hiddenAt: null, shownAt: null, cardAt: [] });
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
    // Every time the card comes, however short its stay, and when the loading sign first showed.
    let card = false;
    new MutationObserver(() => {
      if (log.curtainAt == null && document.querySelector('[role="status"][aria-label="Loading level"]')) log.curtainAt = performance.now();
      const now = !!document.getElementById('scene-message-title');
      if (now && !card) log.cardAt.push(performance.now());
      card = now;
    }).observe(document, { childList: true, subtree: true });
  });
}

const record = (page: Page) =>
  page.evaluate(() => (window as any).__away as { curtainAt: number; hiddenAt: number; shownAt: number; cardAt: number[] });

test(`away ${AWAY_MS / 1000} s while a level loads: no "can't be shown" card on the return`, async ({ page, faults }) => {
  await setUp(page);
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(curtain(page)).toBeVisible();

  // Away a moment after the level began to load, and back after more than the whole wait.
  await page.waitForTimeout(1000);
  await page.evaluate(() => (window as any).__hide());
  await page.waitForTimeout(AWAY_MS);
  await page.evaluate(() => (window as any).__show());

  // Back: the loading sign, still, and no card. The scene is let go only after a while, longer than the card used to stay.
  await page.waitForTimeout(5000);
  await expect(curtain(page)).toBeVisible();
  await expect(message(page)).toHaveCount(0);
  const seen = await record(page);
  expect(seen.shownAt - seen.hiddenAt, 'away for the whole stretch, by the page clock').toBeGreaterThanOrEqual(AWAY_MS - 100);
  expect(seen.cardAt, 'no card came at any moment, away or back').toEqual([]);

  // The scene draws, and the level plays.
  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(curtain(page)).toHaveCount(0);
  await passRulesCard(page, one.title);
  await playMove(page, one.moves[0], 1);
  expect((await record(page)).cardAt, 'no card came later either').toEqual([]);
  expectClean(faults);
});

test('the card still comes once the scene has had 30 seconds on screen, time away not counted', async ({ page }) => {
  await setUp(page);
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(curtain(page)).toBeVisible();

  // 10 seconds on screen, then away, then back: 20 seconds of the wait are left.
  await page.waitForTimeout(10_000);
  await page.evaluate(() => (window as any).__hide());
  await page.waitForTimeout(AWAY_MS);
  await page.evaluate(() => (window as any).__show());

  await expect(message(page)).toBeVisible({ timeout: 60_000 });
  const seen = await record(page);
  expect(seen.cardAt.length, 'the card came once').toBe(1);
  const [cardAt] = seen.cardAt;
  expect(cardAt, 'not while away').toBeGreaterThan(seen.shownAt);
  // The wait starts as the scene's canvas is made, a moment after the loading sign first shows.
  const onScreen = seen.hiddenAt - seen.curtainAt + (cardAt - seen.shownAt);
  expect(onScreen, 'the card came after 30 seconds on screen, not sooner').toBeGreaterThanOrEqual(29_900);
  expect(onScreen, 'and not much later').toBeLessThanOrEqual(34_000);
  await expect(curtain(page)).toBeVisible();

  // The scene draws after all: the card goes by itself, and the level plays.
  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(message(page)).toHaveCount(0);
  await expect(curtain(page)).toHaveCount(0);
  await passRulesCard(page, one.title);
  await playMove(page, one.moves[0], 1);
});
