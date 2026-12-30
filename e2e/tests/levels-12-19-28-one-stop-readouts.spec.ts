import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, test } from './fixtures';

/**
 * Apple's accessibility audit (Xcode's, iPhone simulator) found three readouts that VoiceOver reads in two stops:
 * level 12's empty ledger rows ("Weighing", then "1"), and levels 19 and 28's patience meter ("Shelly's patience:",
 * then "60"). The plaque under their picture, a lone word 8 points tall ("Shelly", "Family"), was a stop of its own.
 * Each readout is now one stop with the whole words, as levels 16 and 25's patience meter is ("Firefly patience: 30"),
 * and the plaque is hidden from VoiceOver.
 *
 * Looked up in Chromium's accessibility tree, as level-5-screen-reader.spec.ts does: the names and roles WebKit hands
 * on. A picture (`role="img"`) or a button is one stop, whatever it holds: WebKit gives VoiceOver nothing inside it,
 * so nothing inside one is listed here. Every other text node is a stop of its own.
 */

/** The text pieces VoiceOver stops on, in reading order: no piece inside a picture or a button. */
async function stops(cdp: CDPSession): Promise<string[]> {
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
  walk((nodes as any[]).find((n) => !n.parentId));
  return out;
}

async function open(page: Page, number: number, size: 'standard' | 'largest') {
  const level = LEVELS.find((l) => l.number === number)!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Accessibility.enable');
  // The website build follows the text size only with `?debug` (textSize.ts); the app build always does.
  if (size === 'largest') await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await page.goto(`${size === 'largest' ? '?debug&quality=low' : '?quality=low'}#/level/${level.id}`);
  await passRulesCard(page, level.title);
  if (size === 'largest') await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  return cdp;
}

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });

for (const size of ['standard', 'largest'] as const) {
  test(`level 12: each empty ledger row is one stop, "Weighing 1" (${size} text)`, async ({ page }) => {
    const cdp = await open(page, 12, size);
    const ledger = page.locator('.tc-ledger').filter({ visible: true });
    await expect(ledger).toHaveCount(1);
    // A sighted player still reads the same rows.
    await expect(ledger.locator('.tc-row')).toHaveText(['Weighing 1', 'Weighing 2', 'Weighing 3']);
    const pieces = await stops(cdp);
    for (const row of ['Weighing 1', 'Weighing 2', 'Weighing 3']) expect(pieces, `"${row}" as one stop`).toContain(row);
    for (const piece of ['Weighing', '1', '2', '3']) expect(pieces, `"${piece}" as a stop of its own`).not.toContain(piece);
  });

  for (const [number, slides, plaque] of [
    [19, 60, 'Shelly'],
    [28, 80, 'Family'],
  ] as const) {
    test(`level ${number}: Shelly's patience is one stop with its number, and the plaque's "${plaque}" is not a stop (${size} text)`, async ({ page }) => {
      const cdp = await open(page, number, size);
      const meter = page.getByRole('img', { name: `Shelly's patience: ${slides}`, exact: true });
      await expect(meter).toHaveCount(1, { timeout: 30_000 });
      await expect(meter).toBeVisible();
      // A sighted player still reads the same meter: one line, or "Patience" over the number at the largest sizes.
      await expect(meter).toContainText(size === 'largest' ? 'Patience' : "Shelly's patience:");
      await expect(meter).toContainText(String(slides));
      // Nothing inside the picture has a role or a name of its own.
      expect(await meter.evaluate((el) => el.querySelectorAll('[role], [aria-label], button, a').length)).toBe(0);
      // The plaque is still painted on the frame, and hidden from VoiceOver.
      const painted = page.locator('[data-painted]');
      await expect(painted).toHaveText(plaque, { timeout: 30_000 });
      await expect(painted).toHaveAttribute('aria-hidden', 'true');

      const pieces = await stops(cdp);
      for (const piece of ["Shelly's patience:", 'Patience', String(slides), plaque]) expect(pieces, `"${piece}" as a stop of its own`).not.toContain(piece);
      // The words in the moves list still say it, in the line after each slide.
      expect(pieces.some((p) => p.endsWith(`Shelly's patience: ${slides}.`)), 'the moves list says the patience').toBe(true);

      // The name keeps step with the number shown: one slide from the moves list, one slide less.
      const first = moves(page).getByRole('button').first();
      await first.focus();
      await first.press('Enter');
      const after = page.getByRole('img', { name: `Shelly's patience: ${slides - 1}`, exact: true });
      await expect(after).toHaveCount(1, { timeout: 30_000 });
      await expect(after).toContainText(String(slides - 1));
      await expect(page.getByRole('img', { name: /^Shelly's patience:/ })).toHaveCount(1);
    });
  }
}
