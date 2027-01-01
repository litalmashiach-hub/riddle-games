import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 12's fake coin giggles after a wrong naming ("Hehe! It could be me, heavier!"), in a red speech bubble on one
 * line. Every word of it must be seen before the "Oh no!" card comes: inside the screen, and clear of the screen's
 * borders (its safe area). At the largest text size on the narrowest iPhone screens held sideways, on the folding
 * iPhone's outer screen with 84 points kept free on one side, and at the standard text size on the website held upright.
 *
 * It used to say "Hehe! It could just as well be me, heavier!", 761 points long at the largest text size, and its end
 * was cut off at the right edge of a small iPhone (667 by 375). Held upright at the standard size, its first letter was.
 */
const none = { top: 0, left: 0, right: 0, bottom: 0 };
const SCREENS = [
  { name: 'a small iPhone', width: 667, height: 375, borders: none, text: SYSTEM_BODY.ax5 },
  { name: 'a small iPhone with its display zoomed', width: 568, height: 320, borders: none, text: SYSTEM_BODY.ax5 },
  { name: 'an iPhone mini', width: 812, height: 375, borders: { top: 0, left: 50, right: 50, bottom: 21 }, text: SYSTEM_BODY.ax5 },
  { name: "the folding iPhone's outer screen", width: 678, height: 466, borders: { top: 0, left: 0, right: 84, bottom: 34 }, text: SYSTEM_BODY.ax5 },
  { name: 'the website on an iPhone held upright', width: 375, height: 667, borders: none, text: SYSTEM_BODY.standard },
];
const level = LEVELS.find((l) => l.id === 'twelve-coins')!;

/** What the fake coin says: of itself, where another coin was named, and where it was named itself, with the wrong weight. */
const SAID = [
  { move: { kind: 'accuse', coin: 4, heavy: true }, words: 'Hehe! It could be me, heavier!' },
  { move: { kind: 'accuse', coin: 0, heavy: true }, words: 'Hehe! I could be lighter!' },
];

/** Names the coin, and reads the bubble on every drawing from its popping in until the card comes. */
function readGiggle(page: Page, move: unknown) {
  return page.evaluate(async (m) => {
    window.__riddle!.getState().play(m as never);
    const read = { words: '', frames: 0, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const end = performance.now() + 30_000; performance.now() < end; ) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
      if (document.querySelector('[role="dialog"][aria-label="Oh no!"]')) break;
      const e = [...document.querySelectorAll<HTMLElement>('[data-speech]')].find((b) => b.textContent?.startsWith('Hehe!'));
      // Judged once popped in: as it pops it swells past its size.
      if (!e || getComputedStyle(e).visibility === 'hidden' || e.getAnimations().some((a) => a.playState === 'running')) continue;
      const r = e.getBoundingClientRect();
      read.words = e.textContent!;
      read.frames++;
      read.left = Math.min(read.left, r.left);
      read.right = Math.max(read.right, r.right);
      read.top = Math.min(read.top, r.top);
      read.bottom = Math.max(read.bottom, r.bottom);
    }
    return read;
  }, move);
}

for (const screen of SCREENS)
  test(`level 12: the fake coin's giggle is seen whole on ${screen.name}, ${screen.width} by ${screen.height}`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await page.setViewportSize({ width: screen.width, height: screen.height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: screen.borders });
    await setSystemBodySize(page, screen.text);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    for (const { move, words } of SAID) {
      const read = await readGiggle(page, move);
      expect(read.frames, 'drawings read with the bubble shown').toBeGreaterThan(5);
      expect(read.left, `"${words}" from the screen's left border`).toBeGreaterThanOrEqual(screen.borders.left);
      expect(read.right, `"${words}" to the screen's right border`).toBeLessThanOrEqual(screen.width - screen.borders.right);
      expect(read.top, `"${words}" from the screen's top`).toBeGreaterThanOrEqual(0);
      expect(read.words, 'what the fake coin says').toBe(words);
      await page.evaluate(() => window.__riddle!.getState().undo());
      await page.waitForFunction(() => !window.__riddle!.getState().busy && !document.querySelector('[role="dialog"][aria-label="Oh no!"]'));
      await page.waitForTimeout(500);
    }
  });
