import type { Page } from '@playwright/test';
import { ENDLESS_URL } from '../endlessJugs';
import { LEVELS } from '../levels';
import { SYSTEM_BODY } from '../textFit';
import { expect, expectClean, seedProgress, test } from './fixtures';

/**
 * The top bar on the narrowest phones held upright, 320 points wide (the first iPhone SE). The bar was wider than that in
 * every level, and Rules, its last button, hung off the right edge: 20 to 28 of its 46 points showed at the standard text
 * size, fewer or none with grown words or on a page 500 high or lower, where the counter was one line. See index.css,
 * "The narrowest phones".
 *
 * In every level and in Endless Jugs, at both page heights and three text sizes: each button is whole on the screen, apart
 * from its neighbours, and the topmost thing at its middle and near its corners; the counter's words stay inside its box,
 * also with three digits. Then a touch near the right edge of Rules opens the rules.
 * The test sets its page, so it runs in the `iphone-landscape` project only.
 */
const HEIGHTS = [568, 449];
const TEXT = { standard: SYSTEM_BODY.standard, 'largest without the accessibility sizes': SYSTEM_BODY.xxxLarge, largest: SYSTEM_BODY.ax5 };
/** The least room at the screen's edges and between two things on the bar, in points. */
const EDGE = 8;
const APART = 3;

/** What is wrong with the bar as it is drawn now. An empty list is a pass. */
const barFaults = (page: Page) =>
  page.evaluate(
    ({ edge, apart }) => {
      const out: string[] = [];
      const bar = document.querySelector('[data-top-bar]')!;
      const parts = [...bar.querySelectorAll<HTMLElement>('button, [data-hud-panel]')].filter((e) => e.offsetWidth > 0);
      const boxes = parts.map((e) => ({ e, name: e.getAttribute('aria-label')!, b: e.getBoundingClientRect() }));
      for (const [i, { e, name, b }] of boxes.entries()) {
        if (b.left < edge || b.right > innerWidth - edge || b.top < 0) out.push(`${name} spans ${b.left.toFixed(1)} to ${b.right.toFixed(1)} of ${innerWidth}`);
        const next = boxes[i + 1];
        if (next && next.b.left - b.right < apart) out.push(`${(next.b.left - b.right).toFixed(1)} points between ${name} and ${next.name}`);
        if (e.tagName !== 'BUTTON') continue;
        if (b.width < 44) out.push(`${name} is ${b.width.toFixed(1)} wide`);
        for (const [x, y] of [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]])
          if (!e.contains(document.elementFromPoint(b.left + x * b.width, b.top + y * b.height))) out.push(`${name} is covered at ${x}, ${y}`);
      }
      const words = document.createRange();
      for (const { e, name, b } of boxes)
        for (const part of e.querySelectorAll(':scope > *')) {
          words.selectNodeContents(part);
          const w = part.childNodes.length ? words.getBoundingClientRect() : part.getBoundingClientRect();
          // The letters are lower than the line box of their font: capitals and digits take about 0.7 of the text size.
          const half = Math.min(w.height, parseFloat(getComputedStyle(part).fontSize) * 0.8) / 2;
          const mid = (w.top + w.bottom) / 2;
          if (w.left < b.left + 1 || w.right > b.right - 1 || mid - half < b.top + 1 || mid + half > b.bottom - 1) out.push(`"${part.textContent}" of ${name} leaves its box`);
        }
      return out;
    },
    { edge: EDGE, apart: APART },
  );

const PLACES = [
  ...LEVELS.map((l) => ({ name: `level ${l.number}`, url: `?debug&quality=low#/level/${l.id}` })),
  { name: 'Endless Jugs', url: ENDLESS_URL },
];

for (const { name, url } of PLACES)
  test(`${name} on a phone 320 wide: the whole top bar shows, and a touch near the edge of Rules opens the rules`, async ({ page, faults }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'the test sets its page');
    await page.setViewportSize({ width: 320, height: HEIGHTS[0] });
    await seedProgress(page, Object.fromEntries(LEVELS.map((l) => [l.id, 3])));
    await page.goto(url);
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.tap();
    await expect(go).toBeHidden();
    const rules = page.locator('[data-top-bar] button[aria-label="Rules"]');
    await expect(rules).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    for (const [text, body] of Object.entries(TEXT)) {
      await page.addStyleTag({ content: `[data-text-size-probe]{font-size:${body}px!important}` });
      await expect.poll(() => page.evaluate(() => Number(document.documentElement.dataset.textGrow))).toBeCloseTo(Math.min(2, body / 17), 2);
      for (const height of HEIGHTS) {
        await page.setViewportSize({ width: 320, height });
        for (const moves of ['0', '188']) {
          await page.evaluate((n) => ((document.querySelector('[data-top-bar] > [data-hud-panel]')!.firstElementChild!.firstChild as Text).data = n), moves);
          expect.soft(await barFaults(page), `${height} high, ${text} text, ${moves} moves`).toEqual([]);
        }
      }
    }

    const b = (await rules.boundingBox())!;
    await page.touchscreen.tap(b.x + b.width - 4, b.y + b.height / 2);
    await expect(go).toBeVisible();
    expectClean(faults);
  });

test('from 348 points on, the bar keeps its usual sizes', async ({ page, faults }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'the test sets its page');
  const sizes = () =>
    page.evaluate(() => {
      const bar = document.querySelector('[data-top-bar]')!;
      const count = getComputedStyle(bar.querySelector(':scope > [data-hud-panel]')!);
      return { gap: getComputedStyle(bar).columnGap, count: count.paddingLeft, hd: bar.querySelector<HTMLElement>('[role="switch"]')!.offsetWidth };
    });
  await page.setViewportSize({ width: 347, height: 568 });
  await page.goto(`?debug&quality=low#/level/${LEVELS[0].id}`);
  await expect(page.getByRole('button', { name: "Let's go!" })).toBeVisible();
  expect(await sizes()).toEqual({ gap: '4px', count: '6px', hd: 66 });
  await page.setViewportSize({ width: 348, height: 568 });
  expect(await sizes()).toEqual({ gap: '8px', count: '16px', hd: 78 });
  expectClean(faults);
});
