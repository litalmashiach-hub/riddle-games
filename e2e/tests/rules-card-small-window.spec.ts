import type { Page } from '@playwright/test';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, test } from './fixtures';

/**
 * The rules card in the smallest resized iPad windows (iOS 27 SDK), at the largest text sizes. There the card's right
 * column was too short for both the how-to box and "Let's go!": the button wrapped to two lines and the box was
 * squeezed to one line of words, or to a sliver with none, its hidden words running under the button. Now the
 * how-to words go below the rules where fewer than two lines of them would fit beside the button
 * (apps/web/src/rulesPlace.ts), and "Let's go!" stands alone in its column.
 *
 * The sizes are windows the iPad snapped to in Apple's iOS 27.2 simulator; the page is marked as the app marks it in a
 * window (ipad-window-controls.spec.ts). The sizes are set by the test, so it runs in one project only. That nothing
 * moves on an iPhone or a full-screen iPad is checked by the other rules-card, layout and Larger Text tests, which run
 * at those sizes unchanged.
 */

const CONTROLS = { left: 66, top: 53 };
const WINDOWS = [
  { width: 486, height: 375 },
  { width: 486, height: 448 },
  { width: 486, height: 457 },
  { width: 585, height: 375 },
  { width: 589, height: 491 },
  { width: 622, height: 458 },
  { width: 701, height: 500 },
];
const TEXT = [
  { name: 'standard text', body: SYSTEM_BODY.standard },
  { name: 'the first accessibility size', body: SYSTEM_BODY.ax1 },
  { name: 'the largest text', body: SYSTEM_BODY.ax5 },
];

test.skip(() => test.info().project.name !== 'iphone-landscape', 'the window sizes are set by the test');

async function openInWindow(page: Page, size: { width: number; height: number }, body: number) {
  await page.setViewportSize(size);
  await setSystemBodySize(page, body);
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
  await page.goto('?all&debug&quality=low#/level/wolf-two-sheep');
  await expect(page.getByRole('dialog').first().getByRole('button', { name: "Let's go!" })).toBeVisible();
  // The card springs in; let it land.
  await page.waitForTimeout(800);
}

/**
 * What crowds "Let's go!" on the screen as drawn: every line of words in the card, cut to the boxes that clip it
 * (a box that scrolls shows only its part), against the button; the button's own middle, which a finger finds; and
 * how many whole lines of the how-to box show where it sits beside the button.
 */
const crowding = (page: Page) =>
  page.evaluate(() => {
    const card = document.querySelector('[role="dialog"]')!;
    const button = [...card.querySelectorAll('button')].find((b) => /Let's go/.test(b.textContent ?? ''))!;
    const bb = button.getBoundingClientRect();
    const faults: string[] = [];
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!t.textContent?.trim() || t.parentElement?.closest('button, [aria-hidden="true"]')) continue;
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) {
        let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        for (let p = t.parentElement; p && p !== document.body; p = p.parentElement) {
          const c = getComputedStyle(p);
          if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
          const pb = p.getBoundingClientRect();
          box = { left: Math.max(box.left, pb.left), top: Math.max(box.top, pb.top), right: Math.min(box.right, pb.right), bottom: Math.min(box.bottom, pb.bottom) };
        }
        const w = Math.min(box.right, bb.right) - Math.max(box.left, bb.left);
        const h = Math.min(box.bottom, bb.bottom) - Math.max(box.top, bb.top);
        if (box.right - box.left > 1 && box.bottom - box.top > 1 && w > 1 && h > 1) faults.push(`"${t.textContent.trim().slice(0, 30)}" under the button by ${Math.round(w)} by ${Math.round(h)}`);
      }
    }
    const atMiddle = document.elementFromPoint((bb.left + bb.right) / 2, (bb.top + bb.bottom) / 2);
    if (!atMiddle || !button.contains(atMiddle)) faults.push('a finger at the button\'s middle finds something else');
    if (bb.top < 0 || bb.bottom > innerHeight || bb.left < 0 || bb.right > innerWidth) faults.push('the button is not whole on the screen');
    const beside = document.querySelector<HTMLElement>('[data-testid="rules-how-to"]');
    let linesBeside: number | null = null;
    if (beside) {
      const box = beside.querySelector('[data-how-to-box]')!;
      const lh = parseFloat(getComputedStyle(box).lineHeight);
      const shown = beside.getBoundingClientRect();
      const first = box.querySelector('p')!.getBoundingClientRect().top;
      linesBeside = Math.floor((shown.bottom - first + 1) / lh);
    }
    return { faults, linesBeside, below: !!document.querySelector('[data-testid="rules-how-to-below"] [data-how-to-box]'), height: bb.height };
  });

for (const size of WINDOWS) {
  for (const text of TEXT) {
    test(`a ${size.width} by ${size.height} window, ${text.name}: "Let's go!" stands clear, and the how-to words can be read`, async ({ page }) => {
      await openInWindow(page, size, text.body);
      const c = await crowding(page);
      expect(c.faults).toEqual([]);
      // Beside the button, the how-to box shows at least two whole lines; else its words are below the rules.
      if (!c.below) expect(c.linesBeside, 'whole lines of the how-to box beside "Let\'s go!"').toBeGreaterThanOrEqual(2);
      else {
        // Scrolled to the end of the card's words, the how-to box and the line on stars are there to read.
        const words = page.getByTestId('card-words');
        await words.evaluate((e) => e.scrollTo({ top: e.scrollHeight }));
        await page.waitForTimeout(300);
        await expect(page.getByTestId('rules-how-to-below').getByText(/three stars/)).toBeInViewport();
        expect((await crowding(page)).faults).toEqual([]);
      }
      // And the button still starts the level.
      await page.getByRole('dialog').first().getByRole('button', { name: "Let's go!" }).tap();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }
}

test('the smallest window at the largest text: the words go below the rules, and come back when the window grows', async ({ page }) => {
  await openInWindow(page, { width: 486, height: 375 }, SYSTEM_BODY.ax5);
  await expect(page.getByTestId('rules-how-to')).toHaveCount(0);
  await expect(page.getByTestId('rules-how-to-below').locator('[data-how-to-box]')).toHaveCount(1);
  await page.setViewportSize({ width: 701, height: 500 });
  await expect(page.getByTestId('rules-how-to')).toHaveCount(1);
  await expect(page.getByTestId('rules-how-to-below').locator('[data-how-to-box]')).toHaveCount(0);
  await page.setViewportSize({ width: 486, height: 375 });
  await expect(page.getByTestId('rules-how-to')).toHaveCount(0);
  // Opened again by the Rules button, the card finds the same place.
  await page.getByRole('dialog').first().getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rules' }).tap();
  await expect(page.getByRole('dialog').first().getByRole('button', { name: "Let's go!" })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByTestId('rules-how-to-below').locator('[data-how-to-box]')).toHaveCount(1);
  expect((await crowding(page)).faults).toEqual([]);
});
