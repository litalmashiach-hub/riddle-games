import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Vec3 } from '../taps/harness';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 12's buttons in its right column show their words whole, at every size the column takes.
 *
 * With the words grown (GROWN_CSS in levels/12-twelve-coins/src/Scene.tsx) the buttons stand alone in a right column
 * at most 30 % of the screen's width. On the website on an iPhone held upright that is about 105 pixels at 390 by 844
 * and 100 at 375 by 667, and at the largest text size "Weigh" ran past the column's edge ("Weig…h" under the scrolling
 * column), as did "Heavier" and "Lighter" once a coin was picked. The narrow column now takes a tighter panel and
 * button, and words no wider than the button may hold (NARROW_CONTROLS_CSS).
 *
 * In each of the column's three states (nothing on the pans; a coin on each pan; a coin picked as the fake), every
 * button's words, read line by line as the browser laid them out, must lie inside the button, every button inside the
 * column, and the column must not scroll sideways. Each button keeps a touch area of at least 44 by 44 (its own box, or
 * the unseen pad its ::before draws). Coins are put on the pans and picked by touch-screen taps on the scene.
 *
 * Upright at 390 by 844 and 375 by 667, sideways at 852 by 393 and 667 by 375, and an iPad's smallest window held
 * sideways (1024 by 768), at the standard text size and the largest. The app holds an iPhone sideways; held upright is
 * the website's case. Run in the `iphone-landscape` project only: each test sets its window.
 */

const level = LEVELS.find((l) => l.id === 'twelve-coins')!;
/** Where coin i lies on the table (traySlot in levels/12-twelve-coins/src/Scene.tsx). */
const place = (i: number): Vec3 => [((i % 6) - 2.5) * 0.8, 0.82 + 0.13, 1.5 - 0.35 + Math.floor(i / 6) * 0.72];

const SIZES = [
  { width: 390, height: 844, name: 'iPhone held upright' },
  { width: 375, height: 667, name: 'iPhone SE held upright' },
  { width: 852, height: 393, name: 'iPhone held sideways' },
  { width: 667, height: 375, name: 'iPhone SE held sideways' },
  { width: 1024, height: 768, name: 'iPad held sideways' },
];
const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard, grow: '1' },
  { name: 'largest', body: SYSTEM_BODY.ax5, grow: '2' },
];

/** What is wrong with the right column's buttons as they are drawn now, and the buttons' words. */
function readButtons(page: Page) {
  return page.evaluate(() => {
    const faults: string[] = [];
    const column = document.querySelector('.tc-controls')!;
    const c = column.getBoundingClientRect();
    if (column.scrollWidth > column.clientWidth + 1) faults.push(`the column scrolls sideways: ${column.scrollWidth} wide in ${column.clientWidth}`);
    const buttons = [...column.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > 1);
    const words: string[] = [];
    const tol = 1;
    for (const b of buttons) {
      const name = (b.textContent ?? '').replace(/\s+/g, ' ').trim();
      words.push(name);
      const r = b.getBoundingClientRect();
      if (r.left < c.left - tol || r.right > c.right + tol) faults.push(`"${name}" runs past the column: ${Math.round(r.left)} to ${Math.round(r.right)} in ${Math.round(c.left)} to ${Math.round(c.right)}`);
      if (b.scrollWidth > b.clientWidth + 1) faults.push(`"${name}" overflows its button: ${b.scrollWidth} wide in ${b.clientWidth}`);
      const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement!;
        if (!n.textContent!.trim() || getComputedStyle(el).display === 'none') continue;
        range.selectNodeContents(n);
        for (const l of range.getClientRects()) {
          if (l.width < 1) continue;
          if (l.left < r.left - tol || l.right > r.right + tol) faults.push(`"${n.textContent!.trim()}" of "${name}" is cut at the button's edge: ${Math.round(l.left)} to ${Math.round(l.right)} in ${Math.round(r.left)} to ${Math.round(r.right)}`);
          if (l.left < c.left - tol || l.right > c.right + tol) faults.push(`"${n.textContent!.trim()}" of "${name}" is cut at the column's edge: ${Math.round(l.left)} to ${Math.round(l.right)} in ${Math.round(c.left)} to ${Math.round(c.right)}`);
        }
      }
      // The touch area: the button's own box, or its unseen pad, whichever is larger.
      const pad = getComputedStyle(b, '::before');
      const padH = pad.content !== 'none' && pad.position === 'absolute' ? parseFloat(pad.height) || 0 : 0;
      const h = Math.max(r.height, padH);
      if (h < 44 - 0.5 || r.width < 44 - 0.5) faults.push(`"${name}" touch area ${Math.round(r.width)} by ${Math.round(h)}, under 44 by 44`);
    }
    return { faults, words, width: Math.round(c.width) };
  });
}

for (const size of SIZES) {
  for (const text of TEXT) {
    test(`level 12's right-column buttons show their words whole at ${size.width} by ${size.height} (${size.name}), ${text.name} text`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'each test sets its window');
      await page.setViewportSize({ width: size.width, height: size.height });
      await setSystemBodySize(page, text.body);
      await page.addInitScript(READ_SCENE);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction(() => window.__taps.ready());
      await expect(page.locator('html'), 'the text size in force').toHaveAttribute('data-text-grow', text.grow);
      await waitCameraStill(page);
      await waitIdle(page);
      const taps = new Taps(page, level, size);
      const controls = page.locator('.tc-controls');

      // Nothing on the pans: Weigh (not yet to be pressed) and Name the fake.
      await expect(controls.getByRole('button', { name: /^Weigh/ })).toBeVisible();
      let seen = await readButtons(page);
      expect(seen.faults, `nothing on the pans, column ${seen.width} wide: ${seen.words.join(' | ')}`).toEqual([]);

      // Coin 1 on the left pan, coin 2 on the right: Clear, Weigh and Name the fake.
      await taps.tapWorld(place(0), 'coin 1 on the table');
      await expect(page.locator('.tc-pans')).toContainText('Left: 1');
      await page.waitForTimeout(900);
      await taps.tapWorld(place(1), 'coin 2 on the table');
      await page.waitForTimeout(900);
      await taps.tapWorld(place(1), "coin 2's place");
      await expect(page.locator('.tc-pans')).toContainText('Right: 2');
      await expect(controls.getByRole('button', { name: 'Clear', exact: true })).toBeVisible();
      seen = await readButtons(page);
      expect(seen.faults, `a coin on each pan, column ${seen.width} wide: ${seen.words.join(' | ')}`).toEqual([]);

      // Name the fake, then coin 3 picked: Heavier, Lighter and Back.
      await controls.getByRole('button', { name: 'Name the fake', exact: true }).tap();
      await expect(controls.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
      await page.waitForTimeout(600);
      await taps.tapWorld(place(2), 'coin 3 on the table');
      await expect(controls.getByRole('button', { name: /Heavier/ })).toBeVisible();
      seen = await readButtons(page);
      expect(seen.faults, `a coin picked as the fake, column ${seen.width} wide: ${seen.words.join(' | ')}`).toEqual([]);
    });
  }
}
