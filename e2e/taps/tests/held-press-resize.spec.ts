import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, waitCameraStill, waitIdle, type Point } from '../harness';

/**
 * A finger held on the board while the window changes size, lifted over a page button, does not press it
 * (apps/web/src/pressOrigin.ts).
 *
 * The window check of the launch version found it on level 20, 8 times of 8: a finger pressed on the board at the
 * iPad Pro 13-inch's full size (1376 by 1032), the window shrank to the largest iPhone's held sideways (956 by 440)
 * while it was held, and the short layout puts its own Hint button in the bottom right corner, under the finger.
 * Chromium sent the tap's click to Hint: a hint was counted, and the win gave 2 stars in place of 3.
 *
 * Here the finger goes down on the scene where the short layout's Hint will be, the window shrinks, and the finger
 * lifts: no hint may be counted. And what must still press Hint does: a tap on it, Enter and Space on it. (A tap
 * just beside a button that the browser moves onto it, as iOS does, is held in apps/web/src/pressOrigin.test.ts:
 * Chromium moves no tap off the scene's canvas, which listens for clicks itself.)
 *
 * One size is enough: the test sets its own window sizes.
 */

const BIG = { width: 1376, height: 1032 };
const SHORT = { width: 956, height: 440 };
const level = LEVELS.find((l) => l.id === 'berry-bridges')!;

test.use({ viewport: BIG });

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
}

const hints = (page: Page) => page.evaluate(() => window.__riddle!.getState().hintsUsed as number);
const twoFrames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
/** What lies on top at a point, by tag and name. */
const onTop = (page: Page, p: Point) =>
  page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? `${el.tagName}${el.getAttribute('aria-label') ? ` [${el.getAttribute('aria-label')}]` : ''}` : 'nothing';
  }, p);

/** The Hint button that is drawn now (the short layout's in its corner, or the bar's), and its middle. */
async function drawnHint(page: Page) {
  const hint = page.getByRole('button', { name: 'Hint', exact: true }).filter({ visible: true });
  await expect(hint).toHaveCount(1);
  const b = (await hint.boundingBox())!;
  return { hint, middle: { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }, box: b };
}

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchEnd', p?: Point) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
}

test('level 20: a finger held on the board while the window shrinks, lifted over Hint, counts no hint', async ({ page }) => {
  await open(page);
  // Where the short layout's Hint will be: found at the short size, then the window is put back.
  await page.setViewportSize(SHORT);
  await twoFrames(page);
  const { middle } = await drawnHint(page);
  await page.setViewportSize(BIG);
  await twoFrames(page);
  await waitCameraStill(page);
  expect(await onTop(page, middle), 'at the full size the finger goes down on the scene').toMatch(/^CANVAS\b/);

  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) {
    await touch(cdp, 'touchStart', middle);
    await page.waitForTimeout(40);
    await page.setViewportSize(SHORT);
    await twoFrames(page);
    expect(await onTop(page, middle), 'the window shrank: Hint lies under the held finger').toBe('BUTTON [Hint]');
    await touch(cdp, 'touchEnd');
    await page.waitForTimeout(300);
    await waitIdle(page);
    expect(await hints(page), `try ${i + 1}: no hint counted`).toBe(0);
    await expect(page.getByTestId('hint-toast')).toHaveCount(0);
    // Back to the full size for the next try.
    await page.setViewportSize(BIG);
    await twoFrames(page);
    await waitCameraStill(page);
  }
  await cdp.detach();
});

test('level 20: a tap on Hint still asks for a hint', async ({ page }) => {
  await open(page);
  await page.setViewportSize(SHORT);
  await twoFrames(page);
  await waitCameraStill(page);
  const { middle } = await drawnHint(page);
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', middle);
  await touch(cdp, 'touchEnd');
  await expect.poll(() => hints(page), 'a tap on Hint asks for a hint').toBe(1);
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  await page.getByTestId('hint-toast').getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(page.getByTestId('hint-toast')).toHaveCount(0);
  await cdp.detach();
});

test('level 20: Enter and Space on Hint still ask for a hint', async ({ page }) => {
  await open(page);
  await page.setViewportSize(SHORT);
  await twoFrames(page);
  const { hint } = await drawnHint(page);
  // A stray touch on the scene first, whose click lands on no button: the keys after it are still the player's.
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', { x: 200, y: 220 });
  await touch(cdp, 'touchEnd');
  await cdp.detach();
  await waitIdle(page);
  await hint.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  await page.getByTestId('hint-toast').getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('hint-toast')).toHaveCount(0);
  await hint.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  expect(await hints(page), 'the hint is counted once, as before').toBe(1);
});
