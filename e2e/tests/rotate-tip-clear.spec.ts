import type { Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../levels';
import { ROTATE_TIP, tipGivesWay } from '../rotateTip';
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
 *
 * With the words grown, level 12 stands its ledger in a left column from under the top bar to above the undo buttons
 * (at 390 by 844, largest text, 101 to 762), beside a right column of buttons. The tip may step down no further than to
 * leave its bottom at 60 % of the screen's height, so no step clears the column: stepped as far as it may, it lay over
 * the column's words (tip 345 to 507) and over Name the fake. There it gives way: it never shows on that level, not even
 * for a frame, and the next level of the visit shows it instead. The test checks the column does reach past the tip's
 * reach, so the case is looked at again if the layout changes. It gives way in level 5 too, but at the standard text
 * on a tall phone: right under the torch clock stand the explorers' name tags, and it covered Grandpa Mo's.
 * Run in the `iphone-landscape` project only: each test sets its window.
 * The app holds an iPhone sideways and never shows the tip (rotate-tip.spec.ts).
 */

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
/** The lowest the tip's bottom may go, as a share of the screen's height (apps/web/src/tipPlace.ts, TIP_LOWEST). */
const TIP_LOWEST = 0.6;

async function open(page: Page, level: LevelCase, size: (typeof SIZES)[number], body: number, solvedUpTo = level.number) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await setSystemBodySize(page, body);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < solvedUpTo).map((l) => [l.id, 3])));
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

/**
 * From the page's first moment, counts the frames that show the tip (above 5 % of its opacity, its parents' too): read
 * with `tipFramesShown`.
 */
async function countTipFrames(page: Page) {
  await page.addInitScript((tip) => {
    const seen = { frames: 0, tipFrames: 0 };
    (window as any).__tipFrames = seen;
    const shown = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
      return o;
    };
    const tick = () => {
      seen.frames++;
      const pill = [...document.querySelectorAll<HTMLElement>('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
      if (pill && shown(pill) > 0.05) seen.tipFrames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ROTATE_TIP);
}
const tipFramesShown = (page: Page) => page.evaluate(() => ({ ...(window as any).__tipFrames }) as { frames: number; tipFrames: number });

for (const pin of PINNED) {
  test.describe(`the turn-your-phone tip and ${pin.what}`, () => {
    for (const size of SIZES) {
      for (const text of TEXT) {
        const why = tipGivesWay(pin.level, size, text.name);
        if (why) {
          test(`the tip gives way to ${why === 'tags' ? 'the name tags under ' : ''}${pin.what} at ${size.width} by ${size.height} (${size.name}), ${text.name} text: never shown there, shown on the next level`, async ({ page }) => {
            test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
            await countTipFrames(page);
            // The next level is open too, to be played after this one in the same visit.
            await open(page, pin.level, size, text.body, pin.level.number + 1);
            const top = await page.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().top ?? NaN, pin.selector);
            // Past the 4.5 seconds the tip would have shown for.
            await page.waitForTimeout(5500);
            const seen = await tipFramesShown(page);
            expect(seen.frames, 'frames were read').toBeGreaterThan(30);
            expect(seen.tipFrames, 'frames that showed the tip').toBe(0);
            await expect(page.getByText(ROTATE_TIP), 'the tip is not in the page').toHaveCount(0);
            // The reason it gives way: the panel reaches lower than the tip's bottom may go, so no step leaves the tip below it.
            const panel = await page.evaluate((s) => {
              const b = document.querySelector(s)!.getBoundingClientRect();
              return { left: b.left, top: b.top, bottom: b.bottom, height: innerHeight };
            }, pin.selector);
            if (why === 'panel') {
              expect(panel.left, `${pin.what} stands at the left, under the tip's place`).toBeLessThan(size.width / 2);
              expect(panel.bottom, `${pin.what} reaches past the tip's reach`).toBeGreaterThan(panel.height * TIP_LOWEST);
            } else {
              // Or a name tag stands right under it, within the tip's height: 62 pixels at the standard text, and more by as
              // much as the words are grown.
              const tall = 62 * (await page.evaluate(() => Number(document.documentElement.dataset.textGrow) || 1));
              const tags = await page.locator('button[aria-label*="minute"]').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
              expect(tags.filter((t) => t.right > size.width * 0.2 && t.left < size.width * 0.8 && t.bottom > panel.bottom + 6 && t.top < panel.bottom + 6 + tall).length, `name tags right under ${pin.what}`).toBeGreaterThan(0);
            }
            expect(Math.abs(panel.top - top), `${pin.what} moved`).toBeLessThanOrEqual(1);
            // It is kept for the next level of the visit, which shows it.
            const next = LEVELS.find((l) => l.number === pin.level.number + 1)!;
            await page.goto(`?debug&quality=low#/level/${next.id}`);
            await waitForSession(page, next.id);
            await passRulesCard(page, next.title);
            await expect(page.getByText(ROTATE_TIP), 'the next level shows the tip').toBeVisible({ timeout: 5000 });
          });
          continue;
        }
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

// Safari's page on an iPhone SE held upright: the tip lay over the column numbers along the pond's top edge, drawn in
// the 3D scene, for all its 4.5 seconds.
test('the tip gives way to the board where it would cover it (level 15, 375 by 549): never shown there, shown on the next level', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = LEVELS.find((l) => l.id === 'slippery-pond')!;
  await countTipFrames(page);
  await open(page, level, { width: 375, height: 549, name: 'iPhone SE in Safari' }, SYSTEM_BODY.standard, level.number + 1);
  await page.waitForTimeout(5500);
  const seen = await tipFramesShown(page);
  expect(seen.frames, 'frames were read').toBeGreaterThan(30);
  expect(seen.tipFrames, 'frames that showed the tip').toBe(0);
  const next = LEVELS.find((l) => l.number === level.number + 1)!;
  await page.goto(`?debug&quality=low#/level/${next.id}`);
  await waitForSession(page, next.id);
  await passRulesCard(page, next.title);
  await expect(page.getByText(ROTATE_TIP), 'the next level shows the tip').toBeVisible({ timeout: 5000 });
});
