import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, seedProgress, test } from './fixtures';

/**
 * The map's header on a low, narrow page: a small phone held upright in a browser (the first iPhone SE's page is 320 by
 * 449), and a small iPhone with Display Zoom held sideways in the app with the largest text (568 by 320). The star count
 * and the About button lay over the game's name there. Now they go to a row below it when the name has no room beside
 * them, and grown words get smaller first (`SidewaysMap` in apps/web/src/screens/LevelMap.tsx).
 *
 * Run on the website and in the app, since the two show another name (this file's name ends as the specs that
 * playwright.config.ts runs in the app do). The test sets the page's size, so one project of each is enough. The star
 * count is the widest there is, with every level solved.
 */
test.skip(() => !['iphone-landscape', 'app-iphone-landscape'].includes(test.info().project.name), 'the page sizes are set by the test');

const EVERY_STAR = Object.fromEntries(LEVELS.map((l) => [l.id, 3]));
const MOST = LEVELS.length * 3;

async function openMap(page: Page, size: { width: number; height: number }, body: number) {
  await page.setViewportSize(size);
  await setSystemBodySize(page, body);
  await seedProgress(page, EVERY_STAR);
  await page.goto('?debug&quality=low');
  await expect(page.getByRole('button', { name: 'About and settings' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', body > SYSTEM_BODY.standard ? '2' : '1');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Where the header's parts are: the name's own letters, not the box around them. */
const headerParts = (page: Page) =>
  page.evaluate(() => {
    const letters = document.createRange();
    letters.selectNodeContents(document.querySelector('header h1')!);
    const box = (e: Element | Range) => {
      const { left, right, top, bottom } = e.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    return {
      'the name': box(letters),
      'the star count': box(document.querySelector('header [role="img"]')!),
      'the About button': box(document.querySelector('header [aria-label="About and settings"]')!),
      'the Sound button': box(document.querySelector('header [aria-label="Sound"]')!),
      'the first card': box(document.querySelector('[data-map-card]')!),
    };
  });

const PAGES = [
  { width: 320, height: 400 },
  { width: 320, height: 449 },
  { width: 320, height: 500 },
  { width: 375, height: 449 },
  { width: 440, height: 449 },
  // Just under and over the width from which the website's name has room beside the rest.
  { width: 466, height: 480 },
  { width: 470, height: 480 },
  { width: 568, height: 320 },
];

for (const size of PAGES)
  for (const text of [{ name: 'standard text', body: SYSTEM_BODY.standard }, { name: 'the largest text', body: SYSTEM_BODY.ax5 }])
    test(`${size.width} by ${size.height}, ${text.name}: nothing lies over the game's name, the star count or a button`, async ({ page }) => {
      await openMap(page, size, text.body);
      const parts = Object.entries(await headerParts(page));
      for (const [i, [name, a]] of parts.entries()) {
        if (name !== 'the first card') {
          expect(a.left, `${name} starts on the page`).toBeGreaterThanOrEqual(0);
          expect(a.right, `${name} ends on the page`).toBeLessThanOrEqual(size.width);
          expect(a.top, `${name} is below the page's top`).toBeGreaterThanOrEqual(0);
        }
        // The cards swipe sideways under the header, so only their height counts: the whole header is above them.
        for (const [other, b] of parts.slice(i + 1)) {
          const across = other === 'the first card' ? Infinity : Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          expect(Math.min(across, down), `${name} and ${other} overlap`).toBeLessThanOrEqual(0);
        }
      }

      // Read out as before, in the same order.
      await expect(page.locator('header')).toMatchAriaSnapshot(`
        - heading [level=1]
        - img "${MOST} of ${MOST} stars"
        - button "About and settings"
        - button "Sound"
      `);

      // Each button takes a touch 21.5 points from its middle on every side: 44 points, less a hair.
      for (const name of ['About and settings', 'Sound'])
        expect(
          await page.getByRole('button', { name, exact: true }).evaluate((button) => {
            const r = button.getBoundingClientRect();
            const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            return [[-21.5, 0], [21.5, 0], [0, -21.5], [0, 21.5]].filter(([x, y]) => !button.contains(document.elementFromPoint(at.x + x, at.y + y)));
          }),
          `sides where "${name}" misses a touch`,
        ).toEqual([]);
      await page.getByRole('button', { name: 'About and settings' }).tap();
      await expect(page.getByTestId('about-page')).toBeVisible();
    });

for (const size of [{ width: 568, height: 320 }, { width: 667, height: 375 }, { width: 852, height: 393 }])
  test(`${size.width} by ${size.height}, a phone held sideways: the header stays one row, with the name in its full size`, async ({ page }) => {
    await openMap(page, size, SYSTEM_BODY.standard);
    const parts = await headerParts(page);
    expect(parts['the star count'].top, 'the star count is beside the name').toBeLessThan(parts['the name'].bottom);
    expect(await page.locator('header h1').evaluate((e) => getComputedStyle(e).fontSize)).toBe('32px');
    await expect(page.getByText(`${LEVELS.length} legendary puzzles`)).toBeVisible();
  });
