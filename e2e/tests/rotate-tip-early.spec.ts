import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { ROTATE_TIP } from '../rotateTip';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * "Let's go!" pressed while the camera still flies in. What the turn-your-phone tip would cover is measured once, and
 * must be measured where things come to rest: measured in the flight, level 15's column numbers were still far from
 * the tip, and a moment later they lay under it for its 4.5 seconds (375 by 549, Safari on an iPhone SE).
 * The same after "Try again" on the card of a lost 3D context: the scene is built anew, and its camera flies in again.
 * And when the phone is put away in the flight, the camera lands in one step on the return: measured in that very
 * frame, before the camera had turned to its target, level 22 seemed to have no room for the tip.
 * Drawn in software, the scene is ready only when the flight is over, so the page's clock is slowed here: the flight
 * then takes many frames, as on a phone. Run in the `iphone-landscape` project only: the test sets its window.
 */

/** How many times slower the page's clock runs. */
const SLOW = 8;
/** The whole flight (2.2 s), and a little more, by the page's slowed clock. */
const FLIGHT = SLOW * 3000;

interface Seen {
  /** "Let's go!" was pressed with the camera still high above where it lands. */
  flying: boolean;
  /** Frames that showed the tip. */
  tip: number;
}
const seen = (page: Page) => page.evaluate(() => ({ ...(window as any).__early }) as Seen);

/**
 * Opens the level at 375 by 549, by the slowed clock, and presses "Let's go!" as the scene appears, unless `hold` is
 * set: then not until the page's `__early.hold` is taken back. In the flight the camera comes down from far above:
 * it is higher than `above` then, and lands lower.
 */
async function open(page: Page, id: string, above: number, hold = false) {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  await page.addInitScript(({ tip, slow, above, hold }) => {
    if (sessionStorage.getItem('slow-clock-off')) return;
    const now = performance.now.bind(performance);
    const frame = window.requestAnimationFrame.bind(window);
    const early = { flying: false, tip: 0, hold, away: 0 };
    (window as any).__early = early;
    performance.now = () => now() / slow + early.away;
    window.requestAnimationFrame = (f) => frame((t) => f(t / slow + early.away));
    const look = () => {
      const curtain = document.querySelector('[aria-label="Loading level"]');
      const go = [...document.querySelectorAll('button')].find((b) => b.textContent === "Let's go!");
      if (!early.hold && !early.flying && go && curtain && getComputedStyle(curtain).opacity !== '1') {
        early.flying = (window as any).__camera.camera.position.y > above;
        go.click();
      }
      const pill = [...document.querySelectorAll('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
      let o = pill && getComputedStyle(pill).visibility !== 'hidden' ? 1 : 0;
      for (let e: Element | null = pill ?? null; e && o; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity);
      if (o > 0.05) early.tip++;
      frame(look);
    };
    frame(look);
  }, { tip: ROTATE_TIP, slow: SLOW, above, hold });
  const level = LEVELS.find((l) => l.id === id)!;
  await page.setViewportSize({ width: 375, height: 549 });
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number <= level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${id}`);
  return level;
}
const pressedInFlight = (page: Page) => page.waitForFunction(() => (window as any).__early.flying, undefined, { timeout: 120_000 });

test('the tip is not shown over the board when "Let\'s go!" is pressed during the fly-in (level 15, 375 by 549)', async ({ page }) => {
  const level = await open(page, 'slippery-pond', 10.5);
  const next = LEVELS.find((l) => l.number === level.number + 1)!;
  await pressedInFlight(page);
  await page.waitForTimeout(FLIGHT);
  expect((await seen(page)).tip, 'frames that showed the tip').toBe(0);
  // It is kept for the next level of the visit, which shows it (by the usual clock).
  await page.evaluate(() => sessionStorage.setItem('slow-clock-off', '1'));
  await page.goto(`?debug&quality=low#/level/${next.id}`);
  await page.reload();
  await waitForSession(page, next.id);
  await passRulesCard(page, next.title);
  await expect(page.getByText(ROTATE_TIP), 'the next level shows the tip').toBeVisible({ timeout: 10_000 });
});

test('nor when it is pressed during the fly-in of a scene built anew by "Try again" (level 15, 375 by 549)', async ({ page }) => {
  await open(page, 'slippery-pond', 10.5, true);
  // The first flight ends behind the rules card. Then the 3D context is lost, and doesn't come back.
  await page.waitForFunction(() => (window as any).__camera && !document.querySelector('[aria-label="Loading level"]'), undefined, { timeout: 120_000 });
  await page.waitForTimeout(FLIGHT);
  await page.evaluate(() => (window as any).__stage.gl.getContext().getExtension('WEBGL_lose_context').loseContext());
  const again = page.getByRole('alertdialog', { name: "This level can't be shown" }).getByRole('button', { name: 'Try again' });
  // It comes after 2.5 s, and takes a touch half a second later, by the page's slowed clock.
  await expect(again).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(SLOW * 750);
  await page.evaluate(() => ((window as any).__early.hold = false));
  await again.tap();
  await pressedInFlight(page);
  await page.waitForTimeout(FLIGHT);
  expect((await seen(page)).tip, 'frames that showed the tip').toBe(0);
});

test('a phone put away during the fly-in: the tip is measured once the camera is at rest, and shown (level 22, 375 by 549)', async ({ page }) => {
  await open(page, 'pancake-stack', 7);
  await pressedInFlight(page);
  await page.evaluate(() => ((window as any).__early.away += 5000));
  await expect.poll(async () => (await seen(page)).tip, { message: 'frames that showed the tip' }).toBeGreaterThan(0);
});
