import type { Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The website's "Turn your phone sideways" tip and the hint, on a phone held upright.
 *
 * The first level of a visit shows the tip for 4.5 seconds under the top bar (or below what a level pins there,
 * rotate-tip-clear.spec.ts). The hint's words come up from above the bottom bar. At the largest text on a small
 * phone both are tall, and a Hint pressed in those seconds drew the hint over the tip's first line (level 12 at
 * 375 by 667: hint 194-298, tip 239-401). A Hint press now ends the tip at once, and the hint shows as it always
 * did (PlayScreen.tsx, showHint). A hint asked before the tip would come (H on a keyboard, with the rules card
 * still up) keeps the tip from coming over it.
 *
 * Every frame, from the tip's coming until it would have gone by itself, the page reads the two boxes as drawn and
 * how visible each is: they must never both show where they meet. The hint must show, at once, and stay.
 * Run in the `iphone-landscape` project only: each test sets its window.
 */

const ROTATE_TIP = 'Turn your phone sideways for a bigger view';
const SIZES = [
  { width: 390, height: 844, name: 'iPhone held upright' },
  { width: 375, height: 667, name: 'iPhone SE held upright' },
];
const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];
const CASES = ['wolf-two-sheep', 'bridge-and-torch', 'twelve-coins'].map((id) => LEVELS.find((l) => l.id === id)!);

/** The Hint button a finger can reach: the shell has two, one for each layout, and shows one. */
const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

async function open(page: Page, level: LevelCase, size: (typeof SIZES)[number], body: number) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await setSystemBodySize(page, body);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
}

/**
 * Starts reading, on every frame, the tip and the hint as drawn: their boxes, and how visible each is (its own
 * opacity times its parents'). A frame where both show (above 5%) and their boxes meet is kept as a fault.
 * `stop()` ends it and gives what was seen.
 */
async function watchFrames(page: Page) {
  await page.evaluate((tip) => {
    const seen = { frames: 0, tipFrames: 0, hintFrames: 0, both: 0, faults: [] as string[] };
    const shown = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
      return o;
    };
    let on = true;
    const tick = () => {
      if (!on) return;
      seen.frames++;
      const pill = [...document.querySelectorAll<HTMLElement>('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
      const hint = document.querySelector<HTMLElement>('[data-testid="hint-toast"]');
      const t = pill && shown(pill) > 0.05 ? pill.getBoundingClientRect() : null;
      const h = hint && shown(hint) > 0.05 ? hint.getBoundingClientRect() : null;
      if (t) seen.tipFrames++;
      if (h) seen.hintFrames++;
      if (t && h) {
        seen.both++;
        const across = Math.min(t.right, h.right) - Math.max(t.left, h.left);
        const down = Math.min(t.bottom, h.bottom) - Math.max(t.top, h.top);
        if (across > 0 && down > 0 && seen.faults.length < 5)
          seen.faults.push(`the hint (${Math.round(h.top)}-${Math.round(h.bottom)}, ${shown(hint!).toFixed(2)} shown) and the tip (${Math.round(t.top)}-${Math.round(t.bottom)}, ${shown(pill!).toFixed(2)} shown) overlap by ${Math.round(down)} px`);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as any).__tipHintStop = () => {
      on = false;
      return seen;
    };
  }, ROTATE_TIP);
  return () => page.evaluate(() => (window as any).__tipHintStop() as { frames: number; tipFrames: number; hintFrames: number; both: number; faults: string[] });
}

for (const level of CASES) {
  for (const size of SIZES) {
    for (const text of TEXT) {
      test(`Hint pressed while the turn-your-phone tip shows: they never cover each other (level ${level.number}, ${size.width} by ${size.height}, ${text.name} text)`, async ({ page }) => {
        test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
        await open(page, level, size, text.body);
        await passRulesCard(page, level.title);
        const tip = page.getByText(ROTATE_TIP);
        await expect(tip, 'the website shows the tip on an upright phone').toBeVisible({ timeout: 5000 });
        const stop = await watchFrames(page);
        const shownAt = Date.now();
        // Let it settle where it rests (below a pinned panel that comes a moment later, too), then ask for a hint
        // as a player does, well inside its 4.5 seconds.
        await page.waitForTimeout(700);
        await hintButton(page).tap();
        const toast = page.getByTestId('hint-toast');
        await expect(toast, 'the hint shows at once').toBeVisible({ timeout: 1000 });
        expect(Date.now() - shownAt, 'the hint was asked while the tip showed').toBeLessThan(3500);
        // Watch on until the tip would have gone by itself, and a little after.
        await page.waitForTimeout(Math.max(0, 5000 - (Date.now() - shownAt)));
        const seen = await stop();
        expect(seen.frames, 'frames were read').toBeGreaterThan(30);
        expect(seen.tipFrames, 'the tip was read before Hint').toBeGreaterThan(5);
        expect(seen.hintFrames, 'the hint was read').toBeGreaterThan(5);
        expect(seen.faults, 'the hint and the tip, frame by frame').toEqual([]);
        await expect(toast, 'the hint stays up').toBeVisible();
        await expect(tip, 'the tip has gone').toHaveCount(0);
      });
    }
  }
}

test('a hint asked before the tip would come keeps the tip from coming over it (level 12, 375 by 667, largest text)', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = CASES[2];
  await open(page, level, SIZES[1], SYSTEM_BODY.ax5);
  await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  // H on a keyboard asks for a hint even with the rules card up.
  await page.keyboard.press('h');
  const toast = page.getByTestId('hint-toast');
  await expect(toast).toBeVisible();
  const stop = await watchFrames(page);
  await passRulesCard(page, level.title);
  await page.waitForTimeout(5000);
  const seen = await stop();
  expect(seen.hintFrames, 'the hint was read').toBeGreaterThan(5);
  expect(seen.faults, 'the hint and the tip, frame by frame').toEqual([]);
  await expect(toast, 'the hint stays up').toBeVisible();
});

/**
 * The tip is tried once a level, as its rules card first closes (PlayScreen.tsx, tipTried). With a keyboard, H with
 * the card up kept it away, but the hint closed, then the rules opened and closed again, brought it in the middle of
 * the level. Now it doesn't come back on that level; it comes on the next one, as before.
 */
test('after H with the rules card up, closing the hint and the rules again brings no tip mid-level (level 12, 375 by 667, keyboard)', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = CASES[2];
  await open(page, level, SIZES[1], SYSTEM_BODY.standard);
  await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await page.keyboard.press('h');
  const toast = page.getByTestId('hint-toast');
  await expect(toast).toBeVisible();
  const go = page.getByRole('button', { name: "Let's go!" });
  await go.press('Enter');
  await expect(go).toBeHidden();
  await toast.getByRole('button', { name: 'Close', exact: true }).press('Enter');
  await expect(toast).toHaveCount(0, { timeout: 10_000 });
  const stop = await watchFrames(page);
  await page.getByRole('button', { name: 'Rules', exact: true }).filter({ visible: true }).press('Enter');
  await expect(go).toBeVisible();
  await go.press('Enter');
  await expect(go).toBeHidden();
  await page.waitForTimeout(2000);
  const seen = await stop();
  expect(seen.frames, 'frames were read').toBeGreaterThan(10);
  expect(seen.tipFrames, 'frames that showed the tip').toBe(0);
  await expect(page.getByText(ROTATE_TIP)).toHaveCount(0);
});

test('the tip still goes by itself when the rules are opened and closed while it shows (level 1, 375 by 667)', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = CASES[0];
  await open(page, level, SIZES[1], SYSTEM_BODY.standard);
  await passRulesCard(page, level.title);
  const tip = page.getByText(ROTATE_TIP);
  await expect(tip).toBeVisible({ timeout: 5000 });
  const shownAt = Date.now();
  await page.getByRole('button', { name: 'Rules', exact: true }).filter({ visible: true }).tap();
  await passRulesCard(page, level.title);
  // It came for 4.5 seconds: it is gone soon after, not held up for good by the rules' second closing.
  await expect(tip).toHaveCount(0, { timeout: Math.max(1000, 7000 - (Date.now() - shownAt)) });
});
