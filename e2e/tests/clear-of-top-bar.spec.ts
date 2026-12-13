import type { Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * What a level pins under the top bar keeps clear of it at every text size: level 14's "Awake for N more taps" meter,
 * level 5's torch clock and level 12's weighing ledger.
 *
 * Each hung at a fixed height under the bar (the meter no higher than 74 pixels, the clock from 92, the ledger from 84
 * on an iPad). At the largest text size the bar's panels grow lower than that: in the iPad app held sideways, level
 * 14's name panel lay 4 to 7 points over the meter on an iPad mini all through play, and level 5's move counter about
 * 3 points over the clock on the iPad mini and the 13-inch iPad; in Chromium level 12's name panel lay 9 pixels over
 * the ledger on both. Each now keeps below the bar as it is measured (packages/props/src/topBar.ts).
 *
 * At each size (set in the test, on the `iphone-landscape` project only) and each text size, the level is opened and
 * the pinned panel is read at the start, after every move of a win, and through a loss up to its last move: it must
 * keep MIN_GAP pixels below every panel and button of the top bar that it lies under, and stay wholly on the screen.
 */

const SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 956, height: 440, name: 'iPhone Pro Max' },
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch' },
];
const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest without the accessibility sizes', body: SYSTEM_BODY.xxxLarge },
  { name: 'first accessibility size', body: SYSTEM_BODY.ax1 },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];
const PINNED = [
  // The meter has no name of its own: it is the pill around its words.
  { level: LEVELS.find((l) => l.id === 'firefly-lanterns')!, selector: 'span:first-child', words: '^(Awake for|Zzz)', what: 'level 14\'s sleep meter' },
  { level: LEVELS.find((l) => l.id === 'bridge-and-torch')!, selector: '[data-testid="torch-clock"]', words: '', what: 'level 5\'s torch clock' },
  // Once the words grow, the ledger stands in the left column with the scales' line, and the column (which scrolls,
  // and so clips the ledger) is what hangs under the bar: the first of the two found, as it holds the ledger.
  { level: LEVELS.find((l) => l.id === 'twelve-coins')!, selector: '.tc-left, .tc-ledger', words: '', what: 'level 12\'s weighing ledger' },
];
/** Gaps are read from the drawn boxes: 4 pixels, against the 6 the levels keep, allows for rounding. */
const MIN_GAP = 4;

type Pin = (typeof PINNED)[number];

/** The website's "Turn your phone sideways" tip: a HUD panel, but laid over the scene, not part of the top bar. */
const ROTATE_TIP = 'Turn your phone sideways for a bigger view';
/** The bottom bar's buttons, which the pinned panel must never reach down to. */
const BOTTOM_BUTTONS = ['Undo', 'Redo', 'Restart', 'Hint'];

/**
 * What is wrong with the pinned panel's place now, by name, and where its top is. The panel is the element
 * `selector` finds or, with `words`, the parent of the first such element whose words match. Once the level is over
 * it may be gone.
 */
async function look(page: Page, pin: Pin) {
  return page.evaluate(
    ({ selector, words, gap, tip, bottom }) => {
      const found = [...document.querySelectorAll(selector)].find((e) => !words || new RegExp(words).test(e.textContent ?? ''));
      const pinned = words ? found?.parentElement : found;
      if (!pinned) return { faults: window.__riddle!.getState().status.kind === 'playing' ? ['not shown'] : [], top: NaN };
      const m = pinned.getBoundingClientRect();
      const out: string[] = [];
      if (m.left < 0 || m.top < 0 || m.right > innerWidth || m.bottom > innerHeight) out.push('it leaves the screen');
      for (const name of bottom) {
        const b = document.querySelector(`button[aria-label="${name}"]`)?.getBoundingClientRect();
        if (b && b.width >= 4 && Math.min(b.right, m.right) > Math.max(b.left, m.left) && Math.min(b.bottom, m.bottom) > Math.max(b.top, m.top)) out.push(`it lies over ${name}`);
      }
      const bar = [...document.querySelectorAll('[data-hud-panel], button[aria-label="Back to levels"], button[aria-label="Sound"], button[aria-label="Rules"], [role="switch"]')]
        .filter((e) => !e.closest('[role="dialog"]') && !e.textContent?.includes(tip))
        .map((e) => ({ k: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40), b: e.getBoundingClientRect() }))
        .filter((p) => p.b.width >= 4 && p.b.height >= 4);
      for (const p of bar) {
        if (Math.min(p.b.right, m.right) - Math.max(p.b.left, m.left) <= -gap) continue;
        const below = m.top - p.b.bottom;
        if (below < gap) out.push(`its top is ${below.toFixed(1)} px below the lower edge of "${p.k}"`);
      }
      return { faults: out, top: m.top };
    },
    { selector: pin.selector, words: pin.words, gap: MIN_GAP, tip: ROTATE_TIP, bottom: BOTTOM_BUTTONS },
  );
}

async function faults(page: Page, pin: Pin) {
  return (await look(page, pin)).faults;
}

/** Looks a few times over `ms`, and gathers what was wrong. */
async function watch(page: Page, pin: Pin, ms: number, when: string, seen: Set<string>) {
  const end = Date.now() + ms;
  do {
    for (const f of await faults(page, pin)) seen.add(`${when}: ${f}`);
    await page.waitForTimeout(150);
  } while (Date.now() < end);
}

async function open(page: Page, level: LevelCase, size: (typeof SIZES)[number], body: number) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await setSystemBodySize(page, body);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
}

for (const pin of PINNED) {
  test.describe(`${pin.what} keeps off the top bar`, () => {
    for (const size of SIZES) {
      for (const text of TEXT) {
        test(`${pin.what} clears the top bar at ${size.width} by ${size.height} (${size.name}), ${text.name} text`, async ({ page }) => {
          test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
          await open(page, pin.level, size, text.body);
          await expect.poll(() => faults(page, pin).then((f) => !f.includes('not shown'))).toBe(true);
          const seen = new Set<string>();

          await watch(page, pin, 1200, 'start', seen);
          for (const [i, move] of pin.level.moves.entries()) {
            await playMove(page, move, i + 1);
            await watch(page, pin, 400, `after move ${i + 1}`, seen);
          }
          expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('won');

          // A loss, up to its last move: the bar is hidden under the loss card after it.
          await page.evaluate(() => window.__riddle!.getState().restart());
          await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
          const path = lossPath(await levelRules(pin.level.dir))!;
          for (const [i, m] of path.slice(0, -1).entries()) {
            await playMove(page, m, i + 1);
            await watch(page, pin, 200, `loss, after move ${i + 1}`, seen);
          }
          expect([...seen], `${pin.what} against the top bar at ${size.name}, ${text.name} text`).toEqual([]);
        });
      }
    }
  });
}

/**
 * The website, a phone held upright: the first level of a visit shows the "Turn your phone sideways" tip for a few
 * seconds, under the top bar. The tip is a HUD panel too, but no part of the bar: while it shows, each pinned panel
 * stays where it is after the tip has gone, clear of the bar, on the screen and off the bottom buttons. (An earlier
 * form of the fix took the tip for part of the bar, and dropped all three panels to the foot of the screen.)
 */
const UPRIGHT = { width: 390, height: 844, name: 'iPhone held upright' };

test.describe('a phone held upright, while the turn-your-phone tip shows', () => {
  for (const pin of PINNED) {
    test(`${pin.what} stays put under the top bar while the tip shows (${UPRIGHT.width} by ${UPRIGHT.height})`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
      // A fresh page is a fresh visit, so the tip shows as the rules card goes.
      await open(page, pin.level, UPRIGHT, SYSTEM_BODY.standard);
      const tip = page.getByText(ROTATE_TIP);
      await expect(tip).toBeVisible({ timeout: 5000 });
      const seen = new Set<string>();
      const during: number[] = [];
      while (await tip.isVisible()) {
        const l = await look(page, pin);
        for (const f of l.faults) seen.add(`while the tip shows: ${f}`);
        if (Number.isFinite(l.top)) during.push(l.top);
        await page.waitForTimeout(150);
      }
      expect(during.length, 'the panel was read while the tip showed').toBeGreaterThan(3);
      await page.waitForTimeout(800);
      const after = await look(page, pin);
      for (const f of after.faults) seen.add(`after the tip: ${f}`);
      expect([...seen], `${pin.what}, upright phone`).toEqual([]);
      const moved = Math.max(...during.map((t) => Math.abs(t - after.top)));
      expect(moved, `${pin.what} moved while the tip showed`).toBeLessThanOrEqual(1);
    });
  }
});
