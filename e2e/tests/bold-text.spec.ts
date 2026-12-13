import type { Page } from '@playwright/test';
import { setBoldText } from '../boldText';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { expect, seedProgress, test } from './fixtures';

/**
 * Bold Text (docs/bold-text.md): in the app, with the iPhone's or iPad's Bold Text on, the game's own fonts step up
 * a weight, as iOS's system font does by itself, and every screen still shows every word whole.
 *
 * The setting is played as the app passes it to the page (e2e/boldText.ts). The map and the About screen are checked
 * in the app build (`app-*` projects); the rules cards in the website build with `?debug`, which reaches every level.
 */

const appBuild = () => test.info().project.name.startsWith('app-');

/** The weight the browser gives the body and the first element of each of Tailwind's weights that the page has. */
function weights(page: Page) {
  return page.evaluate(() => {
    const of = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? Number(getComputedStyle(el).fontWeight) : null;
    };
    return { body: of('body'), medium: of('.font-medium'), semibold: of('.font-semibold'), bold: of('.font-bold') };
  });
}

/** Whether the faces that the About page's heavier words take are loaded (none of its words is bold Nunito, so 800 is not asked for). */
function facesLoaded(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    return ['700 16px Nunito', '700 16px Fredoka'].filter((f) => !document.fonts.check(f));
  });
}

async function expectFits(page: Page, where: string) {
  // Cards spring in; let them land.
  await page.waitForTimeout(600);
  expect(await textFaults(page), where).toEqual([]);
}

test.describe('Bold Text', () => {
  test('off, the words keep their weights', async ({ page }) => {
    test.skip(!appBuild(), 'app build');
    test.skip(process.env.E2E_BOLD_TEXT === '1', 'this run plays Bold Text in every test');
    await page.goto('./#/about');
    await expect(page.getByTestId('about-page')).toBeVisible();
    expect(await page.locator('html').getAttribute('data-bold-text')).toBeNull();
    expect(await weights(page)).toEqual({ body: 400, medium: 500, semibold: 600, bold: 700 });
  });

  test('on, every weight of the words steps up', async ({ page }) => {
    test.skip(!appBuild(), 'app build');
    await setBoldText(page);
    await page.goto('./#/about');
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-bold-text', '');
    // The plain words from Nunito's 500 (the nearest to 400 that the game loads) to 700; Fredoka's heaviest is 700.
    expect(await weights(page)).toEqual({ body: 700, medium: 700, semibold: 700, bold: 800 });
    expect(await facesLoaded(page), 'faces not loaded').toEqual([]);
  });

  test('the website is never marked', async ({ page }) => {
    test.skip(appBuild(), 'website build');
    test.skip(process.env.E2E_BOLD_TEXT === '1', 'this run plays Bold Text in every test');
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'About and settings' })).toBeVisible();
    expect(await page.locator('html').getAttribute('data-bold-text')).toBeNull();
    expect((await weights(page)).body).toBe(400);
  });

  for (const size of [
    { name: 'the standard size', body: SYSTEM_BODY.standard },
    { name: 'the largest size', body: SYSTEM_BODY.ax5 },
  ]) {
    test.describe(`at ${size.name}`, () => {
      test.beforeEach(async ({ page }) => {
        await setSystemBodySize(page, size.body);
        await setBoldText(page);
      });

      test('the map and every About page fit', async ({ page }) => {
        test.skip(!appBuild(), 'app build');
        await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 6).map((l) => [l.id, 3])));
        await page.goto('./');
        await expect(page.getByRole('button', { name: 'About and settings' })).toBeVisible();
        expect((await weights(page)).body).toBe(700);
        await expectFits(page, 'level map, at its start');
        await page.locator('.no-scrollbar').evaluate((row) => row.scrollBy({ left: 1e5 }));
        await expectFits(page, 'level map, at its end');

        await page.getByRole('button', { name: 'About and settings' }).tap();
        await expect(page.getByTestId('about-page')).toBeVisible();
        await expectFits(page, 'About: Settings');
        await page.getByRole('button', { name: 'Reset progress' }).tap();
        await expectFits(page, 'About: the reset question');
        await page.getByRole('button', { name: 'Keep my stars' }).tap();
        for (const tab of ['Privacy', 'Contact', 'Credits']) {
          await page.getByRole('tab', { name: tab }).tap();
          await expectFits(page, `About: ${tab}`);
        }
      });

      test("every level's rules card fits, and Let's go! stays in view", async ({ page }) => {
        test.skip(appBuild(), 'website build with ?debug');
        test.setTimeout(900_000);
        for (const level of LEVELS) {
          // A fresh page each time: the same address again would only be a jump within the page, with no rules card.
          await page.goto('about:blank');
          await page.goto(`?all&debug&quality=low#/level/${level.id}`);
          await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible({ timeout: 60_000 });
          await expect(page.locator('html')).toHaveAttribute('data-bold-text', '');
          await expectFits(page, `rules card of level ${level.number}`);
          await expect(page.getByRole('button', { name: "Let's go!" })).toBeInViewport({ ratio: 1 });
        }
      });
    });
  }
});
