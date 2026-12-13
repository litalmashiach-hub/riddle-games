import type { Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The website's "Turn your phone sideways" tip and what a level pins under the top bar, on a phone held upright.
 *
 * The first level of a visit shows the tip for 4.5 seconds under the top bar. Level 5's torch clock and level 12's
 * weighing ledger are pinned there too: at 390 by 844 and 375 by 667 the tip's top lay at 80 pixels, the ledger's
 * from 84 to 202 and the clock's from 92 to 161, and the panel was drawn over the tip's words for those seconds.
 * The tip now steps down below them, and they stay put (apps/web/src/tipPlace.ts).
 *
 * At each size and text size, the level is opened in a fresh visit, so the tip comes as the rules card goes. From
 * then until the tip has gone, the tip and the pinned panel are read every few frames: they must never overlap, the
 * tip must stay whole on the screen and off the bottom buttons, and the panel must not move. At rest the tip keeps
 * below the top bar, which grows with the text size: at the largest, the move counter reached 15 pixels down over
 * the tip's words. Level 1, with nothing pinned there, keeps the tip in its own place at the standard text size.
 * Run in the `iphone-landscape` project only: each test sets its window.
 * The app holds an iPhone sideways and never shows the tip (rotate-tip.spec.ts).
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
const PINNED = [
  { level: LEVELS.find((l) => l.id === 'bridge-and-torch')!, selector: '[data-testid="torch-clock"]', what: 'level 5\'s torch clock' },
  { level: LEVELS.find((l) => l.id === 'twelve-coins')!, selector: '.tc-left, .tc-ledger', what: 'level 12\'s weighing ledger' },
];
const BOTTOM_BUTTONS = ['Undo', 'Redo', 'Restart', 'Hint'];

async function open(page: Page, level: LevelCase, size: (typeof SIZES)[number], body: number) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await setSystemBodySize(page, body);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
}

/** The tip's box as drawn now, the panel's (if `selector` finds one) and what is wrong between them. */
async function look(page: Page, selector: string | null) {
  return page.evaluate(
    ({ selector, tip, bottom }) => {
      const pill = [...document.querySelectorAll<HTMLElement>('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
      if (!pill) return { tip: null, panel: null, barBottom: 0, faults: [] as string[] };
      const r = (b: DOMRect) => ({ left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) });
      const t = pill.getBoundingClientRect();
      const out: string[] = [];
      if (t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight) out.push('the tip leaves the screen');
      for (const name of bottom) {
        const b = document.querySelector(`button[aria-label="${name}"]`)?.getBoundingClientRect();
        if (b && b.width >= 4 && Math.min(b.right, t.right) > Math.max(b.left, t.left) && Math.min(b.bottom, t.bottom) > Math.max(b.top, t.top)) out.push(`the tip lies over ${name}`);
      }
      const el = selector ? document.querySelector(selector) : null;
      const p = el?.getBoundingClientRect();
      if (p && p.width >= 4 && p.height >= 4) {
        const across = Math.min(p.right, t.right) - Math.max(p.left, t.left);
        const down = Math.min(p.bottom, t.bottom) - Math.max(p.top, t.top);
        if (across > 0 && down > 0) out.push(`the tip and the panel overlap by ${Math.round(down)} px (tip ${Math.round(t.top)}-${Math.round(t.bottom)}, panel ${Math.round(p.top)}-${Math.round(p.bottom)})`);
      }
      // The top bar's lowest panel or button.
      const bar = document.querySelector('[data-top-bar]');
      const barBottom = Math.max(0, ...[...(bar?.querySelectorAll('[data-hud-panel], button, [role="switch"]') ?? [])].map((e) => e.getBoundingClientRect()).filter((b) => b.width >= 4 && b.height >= 4).map((b) => b.bottom));
      return { tip: r(t), panel: p && p.width >= 4 ? r(p) : null, barBottom: Math.round(barBottom), faults: out };
    },
    { selector, tip: ROTATE_TIP, bottom: BOTTOM_BUTTONS },
  );
}

/** Reads the tip and the panel until the tip has gone. Gives what was wrong, and the panel's tops while the tip showed. */
async function watchTip(page: Page, selector: string | null) {
  const tip = page.getByText(ROTATE_TIP);
  await expect(tip, 'the website shows the tip on an upright phone').toBeVisible({ timeout: 5000 });
  const seen = new Set<string>();
  const tops: number[] = [];
  let reads = 0;
  // The tip at rest is where it is lowest: it slides down as it comes, and up as it goes.
  let rest = -Infinity;
  let barBottom = 0;
  for (;;) {
    const l = await look(page, selector);
    if (!l.tip) break;
    reads++;
    for (const f of l.faults) seen.add(f);
    if (l.panel) tops.push(l.panel.top);
    rest = Math.max(rest, l.tip.top);
    barBottom = Math.max(barBottom, l.barBottom);
    await page.waitForTimeout(60);
  }
  if (reads && rest < barBottom + 4) seen.add(`at rest the tip's top is ${rest - barBottom} px below the top bar`);
  return { seen: [...seen], tops, reads, rest };
}

for (const pin of PINNED) {
  test.describe(`the turn-your-phone tip and ${pin.what}`, () => {
    for (const size of SIZES) {
      for (const text of TEXT) {
        test(`the tip keeps off ${pin.what} at ${size.width} by ${size.height} (${size.name}), ${text.name} text`, async ({ page }) => {
          test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
          await open(page, pin.level, size, text.body);
          const { seen, tops, reads } = await watchTip(page, pin.selector);
          expect(reads, 'the tip was read while it showed').toBeGreaterThan(10);
          expect(tops.length, `${pin.what} was up while the tip showed`).toBeGreaterThan(5);
          expect(seen, `the tip against ${pin.what}`).toEqual([]);
          // The panel stays where it is once the tip has gone: the tip gives way, not the panel.
          await page.waitForTimeout(500);
          const after = await look(page, null);
          expect(after.tip, 'the tip has gone').toBeNull();
          const now = await page.evaluate((s) => document.querySelector(s)!.getBoundingClientRect().top, pin.selector);
          const moved = Math.max(...tops.map((t) => Math.abs(t - now)));
          expect(moved, `${pin.what} moved while the tip showed`).toBeLessThanOrEqual(1);
        });
      }
    }
  });
}

for (const size of SIZES) {
  for (const text of TEXT) {
    test(`where a level pins nothing under the top bar, the tip keeps below the bar (level 1, ${size.width} by ${size.height}, ${text.name} text)`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
      await open(page, LEVELS[0], size, text.body);
      const { seen, rest } = await watchTip(page, null);
      expect(seen).toEqual([]);
      // At the standard size it keeps its own place, 5rem from the top, as before.
      if (text.name === 'standard') expect(rest).toBe(80);
    });
  }
}
