import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, mapButton, passRulesCard, test } from './fixtures';

/**
 * A screen the player has left is taken apart a moment later (apps/web/src/freeLeftScreens.ts), so that Safari's
 * Reader check, which keeps every element it measured, keeps that element alone and not its whole screen. Safari
 * on iPhone kept about 3,000 elements of left maps after ten levels before this.
 *
 * Chromium lets go of left screens anyway, so its memory can't show the fault: these tests hold one element of
 * each screen, as Safari's list does, and check that it was taken out of its screen once the screen left. They
 * test where the screens sit in the page too: when the screens were moved into a layer of their own, the
 * cleanup, which then watched only the page's root, quietly stopped.
 */

const [one] = LEVELS;
const mapHeading = (page: Page) => page.getByRole('heading', { name: 'Riddle Games' });

/** Holds one element of the screen it is in, from the page, as Safari's list would. */
async function hold(target: Locator, name: string) {
  await target.evaluate((el, key) => {
    (window as any)[key] = el;
  }, name);
}

/** Whether the held element is still inside its screen: false once the screen was taken apart. */
const stillInScreen = (page: Page, name: string) => page.evaluate((key) => !!(window as any)[key].parentNode, name);
const inPage = (page: Page, name: string) => page.evaluate((key) => (window as any)[key].isConnected as boolean, name);

/** The cleanup waits 2 s after the screen leaves the page; the screen's fade comes before that. */
const FREED_WITHIN = 8_000;

test('the map, a level and About are taken apart once the player has left them', async ({ page }) => {
  await page.goto(`?quality=low#/`);
  const card = mapButton(page, one.number, one.title);
  await expect(card).toBeVisible();
  await hold(card, '__heldMap');

  // Map to level: the map leaves.
  await card.tap();
  await passRulesCard(page, one.title);
  await expect.poll(() => inPage(page, '__heldMap')).toBe(false);
  await expect.poll(() => stillInScreen(page, '__heldMap'), { timeout: FREED_WITHIN, message: 'the map left the page but was kept whole' }).toBe(false);

  // Level to map: the level leaves.
  const back = page.getByRole('button', { name: 'Back to levels' });
  await expect(back).toBeVisible();
  await hold(back, '__heldLevel');
  await back.tap();
  await expect(mapHeading(page)).toBeVisible();
  await expect.poll(() => stillInScreen(page, '__heldLevel'), { timeout: FREED_WITHIN, message: 'the level left the page but was kept whole' }).toBe(false);

  // Map to About and back: About leaves.
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await expect(page.getByRole('heading', { name: 'About & settings' })).toBeVisible();
  const toMap = page.getByRole('button', { name: 'Levels, back to the map' });
  await hold(toMap, '__heldAbout');
  await toMap.tap();
  await expect(mapHeading(page)).toBeVisible();
  await expect.poll(() => stillInScreen(page, '__heldAbout'), { timeout: FREED_WITHIN, message: 'About left the page but was kept whole' }).toBe(false);

  // The screen in use is left whole all the while: the map that came back still plays, well after the wait.
  await page.waitForTimeout(3_000);
  await expect(mapHeading(page)).toBeVisible();
  await mapButton(page, one.number, one.title).tap();
  await passRulesCard(page, one.title);
  await expect(page.getByRole('button', { name: 'Back to levels' })).toBeVisible();
});
