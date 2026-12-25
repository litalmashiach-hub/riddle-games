import type { Page } from '@playwright/test';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, test } from './fixtures';

/**
 * The app in a resized iPad window (iOS 27 SDK). The window's own controls, the dots at its top left, sit over the
 * page, and WebKit leaves them out of the CSS safe-area insets. GameViewController.swift therefore marks <html> with
 * `data-windowed` and says where the controls end (`--window-controls-left`, `--window-controls-top`); the page's
 * `windowed:` styles keep the map title, the home button and the cards clear of them, and the map title clear of the
 * star count with the largest text. See docs/ios-app.md.
 *
 * Here the native side is played by setting the same marks before the page starts, with controls that end 64 points
 * from the left and 44 from the top (about what the dots took in Apple's simulator), at the iPad's smallest window
 * and two the iPad gave in Apple's simulator. The sizes are set by the test, so it runs in one project only.
 */

const CONTROLS = { left: 64, top: 44 };
const WINDOWS = [
  { width: 486, height: 375 },
  { width: 486, height: 457 },
  { width: 589, height: 491 },
];
const TEXT = [
  { name: 'standard text', body: SYSTEM_BODY.standard },
  { name: 'the largest text', body: SYSTEM_BODY.ax5 },
];

test.skip(() => test.info().project.name !== 'iphone-landscape', 'the window sizes are set by the test');

async function asResizedWindow(page: Page, size: { width: number; height: number }, body: number) {
  await page.setViewportSize(size);
  await setSystemBodySize(page, body);
  // As the app does it: on <html>, once the page is there.
  await page.addInitScript((c) => {
    const mark = () => {
      const r = document.documentElement;
      r.setAttribute('data-windowed', '');
      r.style.setProperty('--window-controls-left', `${c.left}px`);
      r.style.setProperty('--window-controls-top', `${c.top}px`);
    };
    if (document.documentElement) mark();
    else document.addEventListener('DOMContentLoaded', mark);
  }, CONTROLS);
}

const box = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  });

/** Where the first-play guide's words and Skip overlap a button, the move counter or the window controls. */
const guideFaults = (page: Page) =>
  page.evaluate((c) => {
    const pill = document.querySelector('[data-testid="first-play-guide-say"]')!.parentElement!.getBoundingClientRect();
    const out: string[] = [];
    if (pill.left < 0 || pill.right > innerWidth || pill.top < c.top) out.push('the guide is under the window controls or off the screen');
    const others: [string, Element][] = [...document.querySelectorAll('#root button')]
      .filter((b) => b.getAttribute('aria-label') !== 'Skip the guide')
      .map((b) => [`button "${(b.getAttribute('aria-label') || b.textContent || '').trim()}"`, b]);
    const counter = document.querySelector('#root .tabular-nums')?.parentElement;
    if (counter) others.push(['move counter', counter]);
    for (const [name, e] of others) {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || e.closest('[aria-hidden="true"]')) continue;
      const w = Math.min(r.right, pill.right) - Math.max(r.left, pill.left);
      const h = Math.min(r.bottom, pill.bottom) - Math.max(r.top, pill.top);
      if (w > 1 && h > 1) out.push(`the guide and ${name} overlap by ${Math.round(w)} by ${Math.round(h)}`);
    }
    return out;
  }, CONTROLS);

for (const size of WINDOWS) {
  for (const text of TEXT) {
    test.describe(`a ${size.width} by ${size.height} window, ${text.name}`, () => {
      test('the map title starts right of the window controls and ends before the star count', async ({ page }) => {
        await asResizedWindow(page, size, text.body);
        await page.goto('?debug&quality=low');
        await expect(page.getByRole('button', { name: 'About and settings' })).toBeVisible();
        if (text.body > SYSTEM_BODY.standard) await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
        const title = await box(page, 'header h1');
        const stars = await box(page, 'header [role="img"]');
        expect(title.left, 'the title is right of the window controls').toBeGreaterThanOrEqual(CONTROLS.left);
        expect(title.right, 'the title ends before the star count').toBeLessThanOrEqual(stars.left);
        // Still a title: no smaller than the body text at the largest size it may shrink from.
        const fontSize = await page.locator('header h1').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
        expect(fontSize).toBeGreaterThanOrEqual(20);
      });

      test('level 1: the rules card stays below the window controls, and the home button right of them', async ({ page }) => {
        await asResizedWindow(page, size, text.body);
        await page.goto('?all&debug&quality=low#/level/wolf-two-sheep');
        const card = page.getByRole('dialog').first();
        await expect(card.getByRole('button', { name: "Let's go!" })).toBeVisible();
        await page.waitForTimeout(800);
        const cardBox = await card.evaluate((e) => e.getBoundingClientRect().top);
        expect(cardBox, 'the rules card is below the window controls').toBeGreaterThanOrEqual(CONTROLS.top);
        await card.getByRole('button', { name: "Let's go!" }).tap();
        const home = page.getByRole('button', { name: 'Back to levels' });
        await expect(home).toBeVisible();
        const homeBox = await home.evaluate((e) => e.getBoundingClientRect().left);
        expect(homeBox, 'the home button is right of the window controls').toBeGreaterThanOrEqual(CONTROLS.left);
        // The first-play guide's words: in a short window they go below the top bar, clear of its buttons and counter.
        await expect(page.getByTestId('first-play-guide-say')).toBeVisible({ timeout: 60_000 });
        await page.waitForTimeout(1200);
        expect(await guideFaults(page)).toEqual([]);
      });
    });
  }
}

test('no marks (iPhone, an iPad with no controls in its corner, the website): the top-left places stay where they were', async ({ page }) => {
  await page.setViewportSize({ width: 486, height: 375 });
  await page.goto('?all&debug&quality=low#/level/wolf-two-sheep');
  await page.getByRole('dialog').first().getByRole('button', { name: "Let's go!" }).tap();
  const home = page.getByRole('button', { name: 'Back to levels' });
  await expect(home).toBeVisible();
  expect(await home.evaluate((e) => e.getBoundingClientRect().left)).toBe(12);
});
