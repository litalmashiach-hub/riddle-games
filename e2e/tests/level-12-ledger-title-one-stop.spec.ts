import type { CDPSession, Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, test } from './fixtures';

/**
 * Level 12's ledger title, "Weighing ledger", is one VoiceOver stop. Since its long word was put in a span of its own
 * (`<span>Weighing </span>ledger`, so that a phone held sideways at the largest text shows "Ledger" alone), Apple's
 * accessibility audit (Xcode's, iPhone and iPad simulators, standard text) heard it in two stops: "WEIGHING", then
 * "LEDGER". The title is now written whole in each of its two forms, and only the one shown is read out.
 *
 * Looked up in Chromium's accessibility tree, as level-5-screen-reader.spec.ts does: the names and roles WebKit hands
 * on. A picture or a button is one stop, whatever it holds; every other text node is a stop of its own.
 */

/**
 * The text pieces VoiceOver stops on inside one element, in reading order: no piece inside a picture or a button.
 * The element is found by its DOM node, so that the empty ledger rows' "Weighing 1" (or, as JSX once wrote it,
 * "Weighing" then "1") is not counted with the title.
 */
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
    expect(start, 'the title in the accessibility tree').toBeTruthy();
    walk(start);
    return out;
  } finally {
    await element.evaluate((el) => el.removeAttribute('data-stops-probe'));
  }
}

async function open(page: Page, size: 'standard' | 'largest') {
  const level = LEVELS.find((l) => l.number === 12)!;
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

const said = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

async function checkTitle(page: Page, cdp: CDPSession, shown: 'weighing ledger' | 'ledger') {
  const ledger = page.locator('.tc-ledger').filter({ visible: true });
  await expect(ledger).toHaveCount(1);
  const title = ledger.locator('> div').first();
  // A sighted player sees the title as before: in capitals, whole, or "Ledger" alone on a phone held sideways at the
  // largest text.
  expect(said(await title.innerText())).toBe(shown);
  await expect(title).toHaveCSS('text-transform', 'uppercase');
  // VoiceOver stops on it once, and hears the words shown.
  const pieces = await stopsIn(cdp, title);
  expect(pieces.map(said), 'the title\'s stops').toEqual([shown]);
}

for (const size of ['standard', 'largest'] as const) {
  // On a phone held sideways (both iPhone projects are under 500 points tall), the largest text shows "Ledger" alone.
  const onPhone = size === 'largest' ? 'ledger' : 'weighing ledger';
  test(`level 12: the ledger title is one stop, "${onPhone}" (${size} text)`, async ({ page }) => {
    const cdp = await open(page, size);
    await checkTitle(page, cdp, onPhone);
  });

  test(`level 12: the ledger title is one stop on an iPad held sideways, "weighing ledger" (${size} text)`, async ({ page }, info) => {
    test.skip(info.project.name !== 'iphone-landscape', 'one window size is enough: the iPad case runs in one project');
    await page.setViewportSize({ width: 1024, height: 768 });
    const cdp = await open(page, size);
    await checkTitle(page, cdp, 'weighing ledger');
  });
}
