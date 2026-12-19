import type { CDPSession, Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, test } from './fixtures';

/**
 * Level 12's weighing ledger shows every word whole on an iPhone held upright at the largest text size. Grown, the
 * ledger sits in the left column (GROWN_CSS in levels/12-twelve-coins/src/Scene.tsx), 30 % of the screen wide: about
 * 105 points at 390 by 844. The words at twice their size did not fit there, and the column cut them at its right
 * edge: "WEIGHI…" over "LEDGER", "Weighi…" over "1", "2", "3", and after a weighing the right pan's coins out of
 * sight. Where the column is that narrow, the ledger now takes the short title ("Ledger") and puts the two pans one
 * above the other, with its words and coins as large as the column allows.
 *
 * The column scrolls up and down (overflow-y), so the browser lets it scroll sideways too, and textFaults() in
 * ../textFit.ts counts nothing cut sideways there. Here every line of the ledger's text, as the browser laid it out,
 * must lie inside the column's shown width, and nothing in the column may reach past it.
 *
 * The website build, which follows the text size only with `?debug` (textSize.ts). The iPhone app is held sideways,
 * where the column is wider and nothing was cut; its sizes there, and the standard text upright, must stay as they were.
 */

const level = LEVELS.find((l) => l.number === 12)!;
const UPRIGHT = [
  { width: 390, height: 844, name: 'iPhone held upright' },
  { width: 375, height: 667, name: 'small iPhone held upright' },
];

async function open(page: Page, size: 'standard' | 'largest') {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Accessibility.enable');
  if (size === 'largest') await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await passRulesCard(page, level.title);
  await expect(page.locator('html')).toHaveAttribute('data-text-grow', size === 'largest' ? '2' : '1');
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  return cdp;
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

/** Every line of the ledger's text that reaches out of the column's shown width, and how far the column overflows. */
function cutWords(page: Page) {
  return page.locator('.tc-ledger').filter({ visible: true }).evaluate((ledger) => {
    const box = ledger.closest('.tc-left') ?? ledger;
    const b = box.getBoundingClientRect();
    const left = b.left + box.clientLeft;
    const right = left + box.clientWidth;
    const cut: string[] = [];
    const walker = document.createTreeWalker(ledger, NodeFilter.SHOW_TEXT);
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

async function expectWhole(page: Page, where: string) {
  const { cut, overflow } = await cutWords(page);
  expect(cut, `${where}: ledger words cut at the column's edge`).toEqual([]);
  expect(overflow, `${where}: the column's content reaches past its width`).toBeLessThanOrEqual(1);
}

/** The text pieces VoiceOver stops on inside one element (as level-12-ledger-title-one-stop.spec.ts reads them). */
async function stopsIn(cdp: CDPSession, element: Locator): Promise<string[]> {
  await element.evaluate((el) => el.setAttribute('data-stops-probe', ''));
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-stops-probe]' });
    const { node } = await cdp.send('DOM.describeNode', { nodeId });
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const byId = new Map((nodes as any[]).map((n) => [n.nodeId, n]));
    const out: string[] = [];
    const walk = (n: any) => {
      const role = String(n.role?.value ?? '');
      if (!n.ignored && role === 'StaticText') {
        const name = String(n.name?.value ?? '').replace(/\s+/g, ' ').trim();
        if (name) out.push(name);
      }
      if (!n.ignored && ['image', 'button'].includes(role)) return;
      for (const id of n.childIds ?? []) if (byId.has(id)) walk(byId.get(id));
    };
    const start = (nodes as any[]).find((n) => n.backendDOMNodeId === node.backendNodeId);
    expect(start, 'the element in the accessibility tree').toBeTruthy();
    walk(start);
    return out;
  } finally {
    await element.evaluate((el) => el.removeAttribute('data-stops-probe'));
  }
}

const said = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** The sizes the ledger is drawn at: its title, an empty row's words, and a coin (once there is one). */
function sizes(page: Page) {
  return page.locator('.tc-ledger').filter({ visible: true }).evaluate((ledger) => {
    const px = (e: Element | null) => (e ? Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10 : null);
    const chip = ledger.querySelector('.tc-chip');
    return {
      title: px(ledger.firstElementChild),
      titleSpacing: ledger.firstElementChild ? getComputedStyle(ledger.firstElementChild).letterSpacing : null,
      row: px(ledger.querySelector('.tc-row')),
      chip: chip ? Math.round(chip.getBoundingClientRect().width) : null,
      rowDisplay: getComputedStyle(ledger.querySelector('.tc-row')!).display,
    };
  });
}

for (const screen of UPRIGHT) {
  test.describe(`${screen.name} (${screen.width} by ${screen.height}), largest text`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } });
    test.beforeEach(() => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    });

    test('level 12: every ledger word shows whole, before and after the weighings, and each still reads in one stop', async ({ page }) => {
      const cdp = await open(page, 'largest');
      const ledger = page.locator('.tc-ledger').filter({ visible: true });
      await expect(ledger).toHaveCount(1);
      // In the left column, as the grown layout has it.
      await expect(page.locator('.tc-left .tc-ledger')).toHaveCount(1);
      await expectWhole(page, 'no weighing yet');

      // The title shows one form, and VoiceOver hears it in one stop; each empty row too.
      const title = ledger.locator('> div').first();
      expect(said(await title.innerText())).toBe('ledger');
      expect((await stopsIn(cdp, title)).map(said), "the title's stops").toEqual(['ledger']);
      for (const [i, row] of (await ledger.locator('.tc-row').all()).entries())
        expect((await stopsIn(cdp, row)).map(said), `empty row ${i + 1}'s stops`).toEqual([`weighing ${i + 1}`]);
      // Grown still: the words are larger than at the standard size.
      const grown = await sizes(page);
      expect(grown.title!, 'the title, larger than at the standard size (11)').toBeGreaterThan(11);
      expect(grown.row!, 'the rows, larger than at the standard size (13)').toBeGreaterThan(13);

      // The most coins a pan can hold: six against six.
      await weigh(page, 'Coins 1 to 6 against 7 to 12', 0);
      await expectWhole(page, 'after six against six');
      expect((await sizes(page)).chip!, 'a coin, larger than at the standard size (20)').toBeGreaterThan(20);

      // Every row filled: the three weighings of level-12-screen-reader.spec.ts, from a fresh start.
      // By the keyboard, as the weighings: the moves list, open while it has the focus, lies over the shell's buttons.
      const restart = page.getByRole('button', { name: 'Restart', exact: true }).filter({ visible: true });
      await restart.focus();
      await restart.press('Enter');
      await expect(ledger.locator('.tc-chip')).toHaveCount(0, { timeout: 30_000 });
      await weigh(page, 'Coins 1 to 4 against 5 to 8', 0);
      await weigh(page, 'Coins 1 to 3 against 9 to 11', 1);
      await weigh(page, 'Coin 9 against 10', 2);
      await expectWhole(page, 'after three weighings');
    });
  });
}

/** What the ledger looked like before, where nothing was cut: the standard text upright, and the app held sideways. */
const KEPT = [
  { width: 390, height: 844, size: 'standard' as const, want: { title: 11, titleSpacing: '1.54px', row: 13, chip: 20, rowDisplay: 'flex' } },
  { width: 852, height: 393, size: 'largest' as const, want: { title: 22, titleSpacing: '3.08px', row: 26, chip: 32, rowDisplay: 'flex' } },
  { width: 667, height: 375, size: 'largest' as const, want: { title: 22, titleSpacing: '3.08px', row: 26, chip: 32, rowDisplay: 'flex' } },
];

for (const k of KEPT) {
  test(`level 12: the ledger keeps its sizes at ${k.width} by ${k.height}, ${k.size} text`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await page.setViewportSize({ width: k.width, height: k.height });
    await open(page, k.size);
    await weigh(page, 'Coins 1 to 4 against 5 to 8', 0);
    expect(await sizes(page)).toEqual(k.want);
    await expectWhole(page, `${k.width} by ${k.height}`);
  });
}
