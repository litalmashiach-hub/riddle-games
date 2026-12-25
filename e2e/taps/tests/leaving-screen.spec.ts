import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { DOUBLE_TAP } from '../../../apps/web/src/cardLeave';
import type { Point } from '../harness';

/**
 * A screen that leaves keeps the place of the button that made it leave, for a double tap's second touch
 * (apps/web/src/App.tsx, useKeptLeavingPress).
 *
 * The map comes in under the play screen at once, as that fades, and the play screen leaving takes no touch. So the
 * second touch of a double tap on the win card's "All levels" landed on the map and opened the level card that lay
 * there: level 35 on a small phone held sideways with every level solved, level 2 on an iPad, level 1 on a phone
 * held upright (QA's look at #373, 19 December 2026). The leaving card's own guard (cardLeave.ts) never saw it: the
 * card leaves with the whole screen.
 *
 * The page's clock runs as it does for a player. The double tap is sent with its touches' own times, as Chromium's
 * input protocol lets a test set them: the second finger comes down well within a double tap's time of the first,
 * however late a slow machine hands it over.
 */

/** Goes on the page before the game: every press and click, what it landed on, and whether it went on into the page. */
const NOTE_TOUCHES = () => {
  const w = window as any;
  w.__seen = [];
  for (const type of ['pointerdown', 'click'])
    window.addEventListener(
      type,
      (e) => {
        const button = (e.target as Element).closest?.('button');
        w.__seen.push({ type, button: button ? button.getAttribute('aria-label') || button.textContent?.trim() || '' : null, made: e.timeStamp, reached: false });
      },
      true,
    );
  // The page's own listeners come after these: a touch the kept place stops never gets here.
  for (const type of ['pointerdown', 'click'])
    document.addEventListener(
      type,
      () => {
        const last = w.__seen[w.__seen.length - 1];
        if (last?.type === type) last.reached = true;
      },
      true,
    );
};
interface Seen {
  type: 'pointerdown' | 'click';
  button: string | null;
  made: number;
  reached: boolean;
}
const seen = (page: Page) => page.evaluate(() => (window as any).__seen as Seen[]);
const forget = (page: Page) => page.evaluate(() => ((window as any).__seen = []));
const written = (ev: Seen[]) => ev.map((e) => `${e.type} on ${e.button === null ? 'no button' : `"${e.button}"`}${e.reached ? '' : ', kept from the page'}`).join(', ');

/** Two real touches, the second made `gap` ms after the first by their own times, and handed over only once that time has passed. */
async function timedTaps(page: Page, first: Point, second: Point, gap: number) {
  const cdp = await page.context().newCDPSession(page);
  const t0 = Date.now() / 1000;
  const send = (type: 'touchStart' | 'touchEnd', at: Point | null, t: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [], timestamp: t });
  await send('touchStart', first, t0);
  await send('touchEnd', null, t0 + 0.05);
  while (Date.now() / 1000 < t0 + gap / 1000 + 0.06) await new Promise((r) => setTimeout(r, 10));
  await send('touchStart', second, t0 + gap / 1000);
  await send('touchEnd', null, t0 + gap / 1000 + 0.05);
  await cdp.detach();
}

/** The middle of a box. */
const mid = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/**
 * Wins level 1 with every level solved, so every card on the map opens a level, and leaves its win card up, settled.
 * Returns the middle of the card's "All levels".
 */
async function wonWithEveryLevelSolved(page: Page, before?: () => Promise<void>): Promise<Point> {
  const level = LEVELS[0];
  await page.addInitScript(NOTE_TOUCHES);
  await seedProgress(page, Object.fromEntries(LEVELS.map((l) => [l.id, 3])));
  await before?.();
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await expect(page.getByTestId('rules-loading')).toBeHidden({ timeout: 180_000 });
  const go = page.getByRole('dialog').getByRole('button', { name: "Let's go!", exact: true });
  await expect(go).toBeVisible();
  await page.waitForTimeout(1000);
  await go.tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const [i, move] of level.moves.entries()) await playMove(page, move, i + 1);
  const all = page.getByRole('dialog', { name: 'Solved!' }).getByRole('button', { name: 'All levels', exact: true });
  await expect(all).toBeVisible({ timeout: 60_000 });
  // The card comes in on a spring.
  await page.waitForTimeout(1500);
  return mid((await all.boundingBox())!);
}

/** The level card that the map shows at `at`, by its name, or null if there is none. */
const mapCardAt = (page: Page, at: Point) =>
  page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-map-card]')?.getAttribute('aria-label') ?? null, at);

test.describe('a double tap on a button that leaves the play screen for the map', () => {
  test('"All levels" on the win card: the map opens, and the level card under the button does not', async ({ page, faults }) => {
    const at = await wonWithEveryLevelSolved(page);
    await forget(page);
    await timedTaps(page, at, at, 150);
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
    const under = await mapCardAt(page, at);
    // Without a level's card under the button, this test would show nothing.
    expect(under, 'a level card that opens a level lies where "All levels" was').toMatch(/^Level \d+: .*stars$/);
    // Long enough for the level to open, had the second touch reached its card.
    await page.waitForTimeout(1500);
    const ev = await seen(page);
    const downs = ev.filter((e) => e.type === 'pointerdown');
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(ev.find((e) => e.type === 'click')?.button, `the first touch pressed "All levels": ${written(ev)}`).toBe('All levels');
    expect(downs[1].made - downs[0].made, 'the second finger came down within a double tap\'s time').toBeLessThan(DOUBLE_TAP);
    expect(downs[1].reached, `the second touch was kept off the map: ${written(ev)}`).toBe(false);
    expect(ev.filter((e) => e.type === 'click' && e.reached).map((e) => e.button), `only "All levels" was pressed: ${written(ev)}`).toEqual(['All levels']);
    await expect(page, `no level opened from "${under}"`).toHaveURL(/#\/$/);
    expectClean(faults);
  });

  test('a tap on the same place once the play screen has gone opens that level at once', async ({ page, faults }) => {
    const at = await wonWithEveryLevelSolved(page);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('button', { name: /^Level 1:/ })).toBeVisible();
    // Past a double tap's time, and the play screen out of the page (it fades for 0.4 s).
    await expect(page.locator('canvas')).toHaveCount(0);
    await page.waitForTimeout(DOUBLE_TAP);
    const under = await mapCardAt(page, at);
    expect(under, 'a level card that opens a level lies where "All levels" was').toMatch(/^Level \d+: .*stars$/);
    await forget(page);
    await page.touchscreen.tap(at.x, at.y);
    const n = Number(under!.match(/^Level (\d+):/)![1]);
    await expect(page, `the tap on "${under}" opened it`).toHaveURL(new RegExp(`#/level/${LEVELS.find((l) => l.number === n)!.id}$`));
    expectClean(faults);
  });

  test('a second touch on the place, made past a double tap\'s time once the map is drawn, opens that level', async ({ page, faults }) => {
    const at = await wonWithEveryLevelSolved(page);
    await forget(page);
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(DOUBLE_TAP + 100);
    // A page that stalled as the screens changed has not yet drawn the map: a touch made in that stall was aimed at
    // "All levels", and is kept (cardLeave.ts). The player's own touch comes once the map is drawn.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.touchscreen.tap(at.x, at.y);
    await expect(page).toHaveURL(/#\/level\//);
    const ev = await seen(page);
    const downs = ev.filter((e) => e.type === 'pointerdown');
    const click = ev.find((e) => e.type === 'click' && e.button === 'All levels');
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(click, `the first touch pressed "All levels": ${written(ev)}`).toBeTruthy();
    expect(downs[1].made - click!.made, 'the second finger came down past a double tap\'s time from the press').toBeGreaterThan(DOUBLE_TAP);
    // What the second finger came down on: the level card that lay where "All levels" was.
    const under = downs[1].button;
    expect(under, `a level card that opens a level lies where "All levels" was: ${written(ev)}`).toMatch(/^Level \d+: .*stars$/);
    const n = Number(under!.match(/^Level (\d+):/)![1]);
    await expect(page, `the touch on "${under}" opened it`).toHaveURL(new RegExp(`#/level/${LEVELS.find((l) => l.number === n)!.id}$`));
    expect(downs[1].reached, `the second touch went on to the map: ${written(ev)}`).toBe(true);
    expectClean(faults);
  });

  test('a touch elsewhere, within a double tap\'s time of "All levels", counts at once', async ({ page, faults }) => {
    // About's button, in the map's header, clear of where "All levels" is: where the map that comes back shows it.
    let aboutAt: Point | null = null;
    const at = await wonWithEveryLevelSolved(page, async () => {
      await page.goto('?quality=low#/');
      aboutAt = mid((await page.getByRole('button', { name: 'About and settings', exact: true }).boundingBox())!);
    });
    await forget(page);
    await timedTaps(page, at, aboutAt!, 150);
    await expect(page, 'the touch on About opened it').toHaveURL(/#\/about$/);
    const ev = await seen(page);
    const downs = ev.filter((e) => e.type === 'pointerdown');
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(ev.filter((e) => e.type === 'click' && e.reached).map((e) => e.button), `"All levels", then About: ${written(ev)}`).toEqual(['All levels', 'About and settings']);
    expect(downs[1].made - downs[0].made, 'the touch on About came within a double tap\'s time of "All levels"').toBeLessThan(DOUBLE_TAP);
    expectClean(faults);
  });

  test('"Back to levels" in the top bar: the second touch is kept off the map', async ({ page, faults }) => {
    const level = LEVELS[0];
    await page.addInitScript(NOTE_TOUCHES);
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await expect(page.getByTestId('rules-loading')).toBeHidden({ timeout: 180_000 });
    const go = page.getByRole('dialog').getByRole('button', { name: "Let's go!", exact: true });
    await expect(go).toBeVisible();
    await page.waitForTimeout(1000);
    await go.tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const back = page.getByRole('button', { name: 'Back to levels', exact: true });
    await page.waitForTimeout(1000);
    const at = mid((await back.boundingBox())!);
    await forget(page);
    await timedTaps(page, at, at, 150);
    await expect(page).toHaveURL(/#\/$/);
    await page.waitForTimeout(1500);
    const ev = await seen(page);
    const downs = ev.filter((e) => e.type === 'pointerdown');
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(ev.find((e) => e.type === 'click')?.button, `the first touch pressed "Back to levels": ${written(ev)}`).toBe('Back to levels');
    expect(downs[1].reached, `the second touch was kept off the map: ${written(ev)}`).toBe(false);
    await expect(page).toHaveURL(/#\/$/);
    expectClean(faults);
  });
});
