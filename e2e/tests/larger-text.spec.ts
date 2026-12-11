import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { lossCases } from '../loss-paths';
import { fontSizeOf, setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { expect, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Larger Text (docs/larger-text.md): in the app, the words follow the iPhone's or iPad's text size setting,
 * up to twice their size, and every screen still shows every word whole, with every button in reach.
 *
 * The setting is played by giving the page's text size probe the size WebKit gives `-apple-system-body` at it
 * (e2e/textFit.ts). The map and the About screen are checked in the app build (`app-*` projects); the cards of
 * the play screen in the website build with `?debug`, the one way to reach a win and a loss by script, where
 * the website follows the setting as the app does.
 */

const appBuild = () => test.info().project.name.startsWith('app-');

/** The first accessibility size, and the largest. */
const GROWN = [
  { name: 'the first accessibility size', body: SYSTEM_BODY.ax1, grow: '1.647' },
  { name: 'the largest size', body: SYSTEM_BODY.ax5, grow: '2' },
];

async function expectFits(page: Page, where: string) {
  // Cards spring in; let them land.
  await page.waitForTimeout(600);
  expect(await textFaults(page), where).toEqual([]);
}

/**
 * The scene buttons (a level's own, laid over its canvas) that the hint toast lies over or touches, with the
 * toast's lift (hintPlace.ts). Read once the toast has sprung in.
 */
async function hintOverSceneButtons(page: Page) {
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  await page.waitForTimeout(800);
  return page.evaluate(() => {
    const toast = document.querySelector('[data-testid="hint-toast"]')!.getBoundingClientRect();
    const scene = document.querySelector('canvas')!.parentElement!.parentElement!;
    const names = [...scene.querySelectorAll('button')].filter((b) => {
      // The hint's own ✕ ("Close") is part of it, not a button it lies over.
      if (b.closest('[data-testid="hint-toast"]')) return false;
      const r = b.getBoundingClientRect();
      if (r.width < 2 || getComputedStyle(b).visibility === 'hidden') return false;
      return Math.min(r.right, toast.right) - Math.max(r.left, toast.left) > 0 && Math.min(r.bottom, toast.bottom) - Math.max(r.top, toast.top) > 0;
    }).map((b) => b.getAttribute('aria-label') ?? b.textContent);
    const lift = Number(document.querySelector('[data-hint-lift]')!.getAttribute('data-hint-lift'));
    return { names, lift, top: toast.top, bottom: toast.bottom };
  });
}

/** An iPad held sideways, as the app allows: the smallest window (1024 by 768) and the 13-inch. */
const IPADS = [
  { width: 1024, height: 768 },
  { width: 1366, height: 1024 },
];

/** The levels that pin a button of their own just above the bottom bar, where the grown hint toast reached it. */
const PINNED = [1, 2, 5, 6, 7, 9, 11];

test.describe('at the standard size', () => {
  test('the app keeps every size as it was', async ({ page }) => {
    test.skip(!appBuild(), 'app build');
    await setSystemBodySize(page, SYSTEM_BODY.standard);
    await page.goto('./#/about');
    await expect(page.locator('html')).toHaveAttribute('data-text-grow', '1');
    expect(await fontSizeOf(page, 'body')).toBe(16);
    // A tab's label: 1rem from 640 points of width, as on every sideways iPhone.
    expect(await fontSizeOf(page, '[role="tab"]')).toBe(16);
  });

  test('the website does not follow the setting at all', async ({ page }) => {
    test.skip(appBuild(), 'website build');
    await setSystemBodySize(page, SYSTEM_BODY.ax5);
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'About and settings' })).toBeVisible();
    await expect(page.locator('[data-text-size-probe]')).toHaveCount(0);
    expect(await page.locator('html').getAttribute('data-text-grow')).toBeNull();
    expect(await fontSizeOf(page, 'body')).toBe(16);
  });

  test('the hint toast keeps its place on an iPad, where it covers no scene button', async ({ page }) => {
    test.skip(appBuild(), 'website build with ?debug');
    test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad size; once is enough');
    for (const size of IPADS) {
      await page.setViewportSize(size);
      const one = LEVELS[0];
      // A fresh page each time: the same address again would only be a jump within the page, with no rules card.
      await page.goto('about:blank');
      await page.goto(`?all&debug&quality=low#/level/${one.id}`);
      await waitForSession(page, one.id);
      await page.getByRole('button', { name: "Let's go!" }).tap();
      await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
      await expect(page.getByRole('button', { name: /^Row across/ })).toBeVisible();
      await page.keyboard.press('h');
      const seen = await hintOverSceneButtons(page);
      expect(seen.names, `scene buttons under the hint at ${size.width} by ${size.height}`).toEqual([]);
      expect(seen.lift, 'not lifted: the standard size is as it was').toBe(0);
    }
  });
});

for (const size of GROWN) {
  test.describe(`at ${size.name}`, () => {
    test.beforeEach(async ({ page }) => setSystemBodySize(page, size.body));

    test('the map and every About page fit', async ({ page }) => {
      test.skip(!appBuild(), 'app build');
      await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 6).map((l) => [l.id, 3])));
      await page.goto('./');
      await expect(page.locator('html')).toHaveAttribute('data-text-grow', size.grow);
      // The words have grown: the body's 16px by the growth.
      expect(await fontSizeOf(page, 'body')).toBeCloseTo(16 * Number(size.grow), 1);
      await expect(page.getByRole('button', { name: 'About and settings' })).toBeVisible();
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

    // The hint toast covers no scene button and stays under the top bar. The levels that pin a button of their own
    // just above the bottom bar ("Row across", "Cross", "Sail across"): the grown toast reached it. On an iPad (set
    // in the test, from one project only) levels 1 and 2, where it was first seen. One level and size per test, so
    // each is one fresh load and keeps well inside the time limit when the test groups run side by side.
    const hintRuns: { level: number; ipad?: { width: number; height: number } }[] = [
      ...PINNED.map((level) => ({ level })),
      ...IPADS.flatMap((ipad) => [1, 2].map((level) => ({ level, ipad }))),
    ];
    for (const { level: number, ipad } of hintRuns) {
      const at = ipad ? `on an iPad at ${ipad.width} by ${ipad.height}` : 'on this iPhone';
      test(`the hint toast covers no scene button in level ${number}, ${at}, and stays under the top bar`, async ({ page }) => {
        test.skip(appBuild(), 'website build with ?debug');
        if (ipad) {
          test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad size; once is enough');
          await page.setViewportSize(ipad);
        }
        const view = page.viewportSize()!;
        const level = LEVELS.find((l) => l.number === number)!;
        await page.goto(`?all&debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        await page.getByRole('button', { name: "Let's go!" }).tap();
        await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
        await page.waitForTimeout(1500);
        await page.keyboard.press('h');
        const where = `level ${level.number} at ${view.width} by ${view.height}`;
        const seen = await hintOverSceneButtons(page);
        expect(seen.names, `scene buttons under the hint, ${where}`).toEqual([]);
        const bar = (await page.getByRole('button', { name: 'Rules' }).boundingBox())!;
        expect(seen.top, `the hint stays under the top bar, ${where}`).toBeGreaterThan(bar.y + bar.height);
        if (level.number <= 2) {
          // "Row across" is still the thing a touch at its middle meets.
          const row = (await page.getByRole('button', { name: /^Row across/ }).boundingBox())!;
          const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? 'not a button', [row.x + row.width / 2, row.y + row.height / 2]);
          expect(top, where).toMatch(/^Row across/);
        }
      });
    }

    // The hint's ✕ grows with the words, inside the toast's right padding. The left padding gives up what the right
    // one gains, so the toast keeps its standard size and place (index.css, `hint-toast-pad`). Level 2, on this
    // iPhone and, from one project only, on the smallest iPad window, where the toast is laid out upright.
    for (const ipad of [undefined, IPADS[0]]) {
      const at = ipad ? `on an iPad at ${ipad.width} by ${ipad.height}` : 'on this iPhone';
      test(`the hint's ✕ grows with the words, ${at}, and the toast keeps its size`, async ({ page }) => {
        test.skip(appBuild(), 'website build with ?debug');
        if (ipad) {
          test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad size; once is enough');
          await page.setViewportSize(ipad);
        }
        const sideways = page.viewportSize()!.height <= 500;
        const level = LEVELS[1];
        await page.goto(`?all&debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        await page.getByRole('button', { name: "Let's go!" }).tap();
        await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
        await expect(page.locator('html')).toHaveAttribute('data-text-grow', size.grow);
        await page.keyboard.press('h');
        const toast = page.getByTestId('hint-toast');
        await expect(toast).toBeVisible();
        await page.waitForTimeout(800);
        const seen = await toast.evaluate((el) => {
          const close = el.querySelector('button[aria-label="Close"]')!;
          const c = close.getBoundingClientRect();
          const t = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          // The words' own boxes, line by line, beside the ✕.
          const range = document.createRange();
          range.selectNodeContents(el);
          range.setEndBefore(close);
          const words = [...range.getClientRects()].filter((r) => r.width > 0 && r.bottom > c.top && r.top < c.bottom);
          return {
            pads: parseFloat(s.paddingLeft) + parseFloat(s.paddingRight),
            glyph: parseFloat(getComputedStyle(close, '::after').fontSize),
            circle: c.width,
            inside: c.left >= t.left && c.right <= t.right && c.top >= t.top && c.bottom <= t.bottom,
            wordsRight: Math.max(-Infinity, ...words.map((r) => r.right)),
            closeLeft: c.left,
          };
        });
        const grow = Number(size.grow);
        // The same padding in all as at the standard size: 2.5rem, or 2rem held sideways.
        expect(seen.pads, 'the toast keeps its standard padding in all').toBeCloseTo(sideways ? 32 : 40, 1);
        // The cross grows at least four fifths as much as the words do, from its standard 9 px.
        expect(seen.glyph, 'the ✕ grows with the words').toBeGreaterThanOrEqual(9 * (1 + 0.8 * (grow - 1)) - 0.1);
        expect(seen.circle, 'its circle grows too').toBeGreaterThan(14);
        expect(seen.inside, 'the ✕ stays inside the toast').toBe(true);
        expect(seen.closeLeft, 'the ✕ stays clear of the words').toBeGreaterThanOrEqual(seen.wordsRight);
        // A real tap on it still closes the hint.
        await toast.getByRole('button', { name: 'Close', exact: true }).tap();
        await expect(toast).toHaveCount(0, { timeout: 10_000 });
      });
    }

    test('the rules, win and loss cards fit, and their buttons stay in view', async ({ page }) => {
      test.skip(appBuild(), 'website build with ?debug');
      // The longest rules (level 7), a level with two columns of words (level 12), and level 13, whose frogs are named
      // by their badges as well as their colours.
      for (const id of ['jealous-couples', 'twelve-coins', 'leapfrog-lagoon']) {
        const level = LEVELS.find((l) => l.dir.endsWith(id))!;
        await page.goto(`?all&debug&quality=low#/level/${level.id}`);
        await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-text-grow', size.grow);
        await expectFits(page, `rules card of level ${level.number}`);
        await expect(page.getByRole('button', { name: "Let's go!" })).toBeInViewport({ ratio: 1 });
      }

      // A loss, on the level with the longest reason.
      const loss = (await lossCases()).find((c) => c.level.dir.endsWith('jealous-couples'))!;
      await page.goto(`?all&debug&quality=low#/level/${loss.level.id}`);
      await waitForSession(page, loss.level.id);
      await page.getByRole('button', { name: "Let's go!" }).tap();
      await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
      await expectFits(page, `play screen of level ${loss.level.number}`);
      for (const [i, move] of loss.path.entries()) await playMove(page, move, i + 1);
      await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible();
      await expectFits(page, 'loss card');
      for (const name of ['Undo', 'Restart']) await expect(page.getByRole('dialog').getByRole('button', { name })).toBeInViewport({ ratio: 1 });

      // A win, with the first-play guide and a hint on the way.
      const one = LEVELS[0];
      // A fresh page each time: the same address again would only be a jump within the page, with no rules card.
      await page.goto('about:blank');
      await page.goto(`?all&debug&quality=low#/level/${one.id}`);
      await waitForSession(page, one.id);
      await page.getByRole('button', { name: "Let's go!" }).tap();
      await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
      await expect(page.getByTestId('first-play-guide-say')).toBeVisible();
      await page.keyboard.press('h');
      await expectFits(page, 'play screen with the guide and a hint');
      for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
      await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible();
      await expectFits(page, 'win card');
      for (const name of ['Next level', 'Play again', 'All levels']) await expect(page.getByRole('dialog').getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    });
  });
}

/**
 * The rules card's how-to box (the right column on a phone held sideways) scrolls when its words don't fit. Its
 * edges then never run through a line of words: at rest it ends between two lines, with a mark for "more" below
 * it, and once scrolled an edge that hides words fades them out (apps/web/src/wholeLines.ts). The card's own
 * words (`card-words`: the left column, with the title and the numbered rules) do the same.
 */
async function howToBox(page: Page, testid = 'rules-how-to') {
  return page.getByTestId(testid).evaluate((box) => {
    const b = box.getBoundingClientRect();
    const lines: { text: string; top: number; bottom: number }[] = [];
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) lines.push({ text: n.textContent.trim().slice(0, 24), top: r.top, bottom: r.bottom });
    }
    const through = (edge: number) => lines.filter((l) => l.top < edge - 1 && l.bottom > edge + 1).map((l) => `"${l.text}…" from ${Math.round(l.top)} to ${Math.round(l.bottom)}, edge at ${Math.round(edge)}`);
    const style = getComputedStyle(box);
    return {
      scrolls: box.scrollHeight - box.clientHeight > 1,
      wholeLines: lines.filter((l) => l.top >= b.top - 1 && l.bottom <= b.bottom + 1).length,
      /** Lines that end below the box: words still to be scrolled to. */
      linesBelow: lines.filter((l) => l.bottom > b.bottom + 1).length,
      cutAtTop: through(b.top),
      cutAtBottom: through(b.bottom),
      fade: style.maskImage !== 'none' ? style.maskImage : style.webkitMaskImage,
      top: b.top,
      bottom: b.bottom,
    };
  });
}

test.describe('the how-to box of the rules card', () => {
  for (const [name, body] of Object.entries(SYSTEM_BODY)) {
    test(`shows only whole lines at the ${name} size, and scrolls cleanly`, async ({ page }) => {
      test.skip(appBuild(), 'website build with ?debug');
      await setSystemBodySize(page, body);
      // The first level, the longest rules (level 7), and the most how-to lines (level 12).
      for (const id of ['wolf-two-sheep', 'jealous-couples', 'twelve-coins']) {
        const level = LEVELS.find((l) => l.dir.endsWith(id))!;
        const where = `level ${level.number}`;
        await page.goto('about:blank');
        await page.goto(`?all&debug&quality=low#/level/${level.id}`);
        await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
        // The card springs in; let it land.
        await page.waitForTimeout(800);
        const go = page.getByRole('button', { name: "Let's go!" });
        const more = page.getByTestId('rules-how-to-more');

        const rest = await howToBox(page);
        expect(rest.cutAtBottom, `${where}: lines cut by the lower edge at rest`).toEqual([]);
        expect(rest.cutAtTop, `${where}: lines cut by the upper edge at rest`).toEqual([]);
        expect(rest.wholeLines, `${where}: whole lines in view`).toBeGreaterThanOrEqual(2);
        expect(rest.fade, `${where}: no fade at rest`).toBe('none');
        await expect(go).toBeInViewport({ ratio: 1 });
        if (!rest.scrolls) {
          // Everything fits: the box is as it was, with no mark.
          await expect(more).toHaveCount(0);
          continue;
        }
        // The mark for "more" sits between the box and the button, over neither.
        await expect(more).toHaveCSS('opacity', '1');
        const mark = (await more.boundingBox())!;
        const button = (await go.boundingBox())!;
        expect(mark.y, `${where}: the mark is below the box`).toBeGreaterThanOrEqual(rest.bottom - 1);
        expect(mark.y + mark.height, `${where}: the mark is above "Let's go!"`).toBeLessThanOrEqual(button.y + 1);

        // Scrolled a little, both edges hide words and fade them out.
        await page.getByTestId('rules-how-to').evaluate((box) => box.scrollBy({ top: 17 }));
        await expect.poll(async () => (await howToBox(page)).fade, `${where}: a fade once scrolled`).toContain('linear-gradient');

        // At its end the last line is whole above the lower edge, the mark has gone, and the button has not moved.
        await page.getByTestId('rules-how-to').evaluate((box) => box.scrollBy({ top: 1e5 }));
        await expect(more).toHaveCSS('opacity', '0');
        const end = await howToBox(page);
        expect(end.cutAtBottom, `${where}: lines cut by the lower edge at the end`).toEqual([]);
        expect(end.fade, `${where}: the upper edge fades at the end`).toContain('linear-gradient');
        expect((await go.boundingBox())!.y, `${where}: "Let's go!" keeps its place`).toBe(button.y);
        await expect(go).toBeInViewport({ ratio: 1 });
      }
    });
  }
});

/**
 * The same for the card's own words, the left column on a phone held sideways: the level's name and its numbered
 * rules. Grown, they don't fit beside the how-to box and scroll, and the card's lower edge ran through a line
 * of them. Where only the column's empty lower padding is out of view, it is left alone, with no mark.
 */
test.describe('the words of the rules card', () => {
  for (const [name, body] of Object.entries(SYSTEM_BODY)) {
    test(`show only whole lines at the ${name} size, and scroll cleanly`, async ({ page }) => {
      test.skip(appBuild(), 'website build with ?debug');
      await setSystemBodySize(page, body);
      // The first level, the longest rules (level 7) and the most how-to lines (level 12); two whose words the
      // card's edge ran through at the standard size on the small iPhone (levels 13 and 23), and two more where it
      // did at the largest size at both iPhone sizes (levels 24 and 33).
      for (const id of ['wolf-two-sheep', 'jealous-couples', 'twelve-coins', 'leapfrog-lagoon', 'frog-parade', 'frosty-maze', 'watchful-owls']) {
        const level = LEVELS.find((l) => l.dir.endsWith(id))!;
        const where = `level ${level.number}`;
        await page.goto('about:blank');
        await page.goto(`?all&debug&quality=low#/level/${level.id}`);
        await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
        const go = page.getByRole('button', { name: "Let's go!" });
        const card = page.getByRole('dialog');
        const more = page.getByTestId('card-words-more');
        // The card springs in; let it land, however busy the machine is.
        await page.waitForTimeout(800);
        let before = '';
        await expect.poll(async () => {
          const now = JSON.stringify(await card.boundingBox());
          const still = now === before;
          before = now;
          return still;
        }, { message: `${where}: the card comes to rest`, intervals: [150] }).toBe(true);

        const rest = await howToBox(page, 'card-words');
        expect(rest.cutAtBottom, `${where}: lines cut by the lower edge at rest`).toEqual([]);
        expect(rest.cutAtTop, `${where}: lines cut by the upper edge at rest`).toEqual([]);
        expect(rest.fade, `${where}: no fade at rest`).toBe('none');
        // The other column is not disturbed by this one.
        expect((await howToBox(page)).cutAtBottom, `${where}: lines of the how-to box cut at rest`).toEqual([]);
        await expect(go).toBeInViewport({ ratio: 1 });
        if (!rest.linesBelow) {
          // Every word shows: the column is as it was, with no mark.
          await expect(more).toHaveCount(0);
          continue;
        }
        expect(rest.wholeLines, `${where}: whole lines in view`).toBeGreaterThanOrEqual(3);
        // The mark for "more" sits below the words and inside the card.
        await expect(more).toHaveCSS('opacity', '1');
        const mark = (await more.boundingBox())!;
        const frame = (await card.boundingBox())!;
        const button = (await go.boundingBox())!;
        expect(mark.y, `${where}: the mark is below the words`).toBeGreaterThanOrEqual(rest.bottom - 1);
        expect(mark.y + mark.height, `${where}: the mark is inside the card`).toBeLessThanOrEqual(frame.y + frame.height + 1);

        // Scrolled a little, both edges hide words and fade them out.
        await page.getByTestId('card-words').evaluate((box) => box.scrollBy({ top: 17 }));
        await expect.poll(async () => (await howToBox(page, 'card-words')).fade, `${where}: a fade once scrolled`).toContain('linear-gradient');

        // At the end the last line is whole above the lower edge, the mark has gone, and nothing has moved.
        await page.getByTestId('card-words').evaluate((box) => box.scrollBy({ top: 1e5 }));
        await expect(more).toHaveCSS('opacity', '0');
        const end = await howToBox(page, 'card-words');
        expect(end.cutAtBottom, `${where}: lines cut by the lower edge at the end`).toEqual([]);
        expect(end.linesBelow, `${where}: lines still out of view at the end`).toBe(0);
        expect(end.fade, `${where}: the upper edge fades at the end`).toContain('linear-gradient');
        expect(await card.boundingBox(), `${where}: the card keeps its place and size`).toEqual(frame);
        expect((await go.boundingBox())!.y, `${where}: "Let's go!" keeps its place`).toBe(button.y);
        await expect(go).toBeInViewport({ ratio: 1 });
      }
    });
  }
});
