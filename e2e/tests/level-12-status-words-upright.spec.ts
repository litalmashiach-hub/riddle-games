import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, test } from './fixtures';

/**
 * Level 12's status panels show every word whole on a small iPhone held upright at the largest text size. Grown, the
 * line on what to do and the key to the clues' marks sit in panels of their own in the left column (GROWN_CSS in
 * levels/12-twelve-coins/src/Scene.tsx), 30 % of the screen wide: about 100 points at 375 by 667. Once the three
 * weighings were spent, "balance" in "The balance is spent. Name the fake!" reached about 4 points past the column's
 * edge, and "only heavier," in the clues' key about 1; the column cut them. Both panels fill in a little after the
 * third weighing's row shows (when the balance has settled), so this test waits for them, and for the column to stop
 * changing, before it reads.
 *
 * The column scrolls up and down (overflow-y), so the browser lets it scroll sideways too, and textFaults() in
 * ../textFit.ts counts nothing cut sideways there. Here every line of text in the column, as the browser laid it out,
 * must lie inside the column's shown width, and nothing in the column may reach past it.
 *
 * The website build, which follows the text size only with `?debug` (textSize.ts). The iPhone app is held sideways,
 * where the column is wider and nothing was cut; the panels' sizes there, on an iPad and at the standard text must stay
 * as they were. At 390 by 844 upright the column is about 105 points wide: nothing was cut there, but "balance" reached
 * into the panel's side space, and it takes the same narrow-column rule (its words a little smaller, about 25 points).
 */

const level = LEVELS.find((l) => l.number === 12)!;
const SPENT = 'The balance is spent. Name the fake!';

async function open(page: Page, size: 'standard' | 'largest') {
  if (size === 'largest') await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await passRulesCard(page, level.title);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', size === 'largest' ? '2' : '1');
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
}

/** Weighs as a VoiceOver player does, with the moves list (as level-12-screen-reader.spec.ts), and waits for the ledger row. */
async function weigh(page: Page, name: string, row: number) {
  const button = page.getByRole('list', { name: 'Moves you can make' }).getByRole('button', { name, exact: true });
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
  await expect(page.locator('.tc-ledger').filter({ visible: true }).locator('.tc-row').nth(row).locator('.tc-chip').first()).toBeVisible({ timeout: 30_000 });
}

/** The three weighings of level-12-screen-reader.spec.ts, then the panels as they settle once the balance is spent. */
async function spendTheBalance(page: Page, grown: boolean) {
  await weigh(page, 'Coins 1 to 4 against 5 to 8', 0);
  await weigh(page, 'Coins 1 to 3 against 9 to 11', 1);
  await weigh(page, 'Coin 9 against 10', 2);
  const words = grown ? page.locator('.tc-left .tc-message') : page.locator('.tc-controls .tc-message');
  await expect(words.filter({ hasText: SPENT })).toBeVisible({ timeout: 30_000 });
  if (grown) await expect(page.locator('.tc-left .tc-status').filter({ hasText: 'only heavier,' })).toBeVisible();
  // The column takes its last width a frame or two later (the corners are measured every 250 ms): read it once two
  // reads half a second apart agree.
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await page.locator(grown ? '.tc-left' : '.tc-controls').evaluate((el) => [el.scrollWidth, el.scrollHeight, el.clientWidth, el.clientHeight]));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [500], timeout: 15_000 })
    .toBe(true);
}

/** Every line of text in the left column that reaches out of its shown width, and how far the column overflows. */
function cutWords(page: Page) {
  return page.locator('.tc-left').evaluate((box) => {
    const b = box.getBoundingClientRect();
    const left = b.left + box.clientLeft;
    const right = left + box.clientWidth;
    const cut: string[] = [];
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent!.replace(/\s+/g, ' ').trim();
      if (!text || !n.parentElement!.getClientRects().length) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects())
        if (r.width > 1 && (r.left < left - 1 || r.right > right + 1)) cut.push(`"${text}" at ${Math.round(r.left)} to ${Math.round(r.right)}, column ${Math.round(left)} to ${Math.round(right)}`);
    }
    return { cut, overflow: box.scrollWidth - box.clientWidth };
  });
}

/** The sizes the status words are drawn at, and the panels' side padding. */
function sizes(page: Page, grown: boolean) {
  return page.evaluate((grown) => {
    const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.getClientRects().length) ?? null;
    const px = (e: Element | null) => (e ? Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10 : null);
    const message = shown(grown ? '.tc-left .tc-message' : '.tc-controls .tc-message');
    const legend = grown ? shown('.tc-left .tc-legend') : null;
    const panel = message?.closest<HTMLElement>(grown ? '.tc-status' : '.tc-controls > div') ?? null;
    return {
      message: px(message),
      legend: px(legend),
      padding: panel ? `${getComputedStyle(panel).paddingLeft} ${getComputedStyle(panel).paddingRight}` : null,
    };
  }, grown);
}

const UPRIGHT = [
  { width: 375, height: 667, name: 'small iPhone held upright' },
  { width: 390, height: 844, name: 'iPhone held upright' },
];

for (const screen of UPRIGHT) {
  test.describe(`${screen.name} (${screen.width} by ${screen.height}), largest text`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } });

    test('level 12: the status words show whole once the balance is spent', async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
      await open(page, 'largest');
      await spendTheBalance(page, true);
      const { cut, overflow } = await cutWords(page);
      expect(cut, "after three weighings: words cut at the left column's edge").toEqual([]);
      expect(overflow, "after three weighings: the left column's content reaches past its width").toBeLessThanOrEqual(1);
      // Grown still: the words are larger than at the standard size (13).
      const s = await sizes(page, true);
      expect(s.message!, 'the line on what to do, larger than at the standard size').toBeGreaterThan(13);
      expect(s.legend!, "the clues' key, larger than at the standard size").toBeGreaterThan(13);
    });
  });
}

/** What the status words looked like before, where nothing was cut: other screens and the standard text. */
const KEPT = [
  { width: 852, height: 393, size: 'largest' as const, grown: true, want: { message: 26, legend: 26, padding: '10px 10px' } },
  { width: 667, height: 375, size: 'largest' as const, grown: true, want: { message: 26, legend: 26, padding: '10px 10px' } },
  { width: 1024, height: 768, size: 'largest' as const, grown: true, want: { message: 26, legend: 26, padding: '10px 10px' } },
  { width: 375, height: 667, size: 'standard' as const, grown: false, want: { message: 13, legend: null, padding: '10px 10px' } },
  { width: 852, height: 393, size: 'standard' as const, grown: false, want: { message: 13, legend: null, padding: '10px 10px' } },
];

for (const k of KEPT) {
  test(`level 12: the status words keep their sizes at ${k.width} by ${k.height}, ${k.size} text`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await page.setViewportSize({ width: k.width, height: k.height });
    await open(page, k.size);
    await spendTheBalance(page, k.grown);
    expect(await sizes(page, k.grown)).toEqual(k.want);
    if (k.grown) {
      const { cut, overflow } = await cutWords(page);
      expect(cut, `${k.width} by ${k.height}: words cut at the left column's edge`).toEqual([]);
      expect(overflow).toBeLessThanOrEqual(1);
    }
  });
}
