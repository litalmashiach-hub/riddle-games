import { LEVELS } from '../levels';
import { expect, test, waitForSession } from './fixtures';
import type { Page } from '@playwright/test';

/**
 * Levels 1 to 3 on a phone held sideways: nothing on the play screen lies over anything else, and
 * the rules card's button is in reach without scrolling. Runs at every size of the config, the
 * largest iPhone (956 by 440) among them.
 *
 * Seen in Apple's simulator before the sideways layout: the hint text behind level 1 and 2's Row
 * button, level 3's action buttons over the move counter, level 2's "Let's go!" cut by the bottom edge.
 */

interface Box {
  name: string;
  x: number;
  y: number;
  right: number;
  bottom: number;
  /**
   * The note it belongs to, if any: 'hint' for the hint toast and what lies inside it (its own Close button, put in
   * the toast's padding by design, and each line of its words).
   */
  note?: string;
  /**
   * The note's own box (the hint toast's whole pill). Only it may lie over the note's parts, as it holds them: the
   * parts still keep apart from each other (Close never over the words) and from all else on the screen.
   */
  whole?: boolean;
}

/**
 * Every button on the screen, the move counter, the hint toast and each line of its words, and level 3's jug labels,
 * each with its place.
 * Buttons that belong to a level's own scene (Row across, a jug's menu) are page elements too, so they are in.
 */
async function boxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const seen = (e: Element) => {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      for (let p: Element | null = e; p; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return false;
      }
      return true;
    };
    const out: Box[] = [];
    const toast = document.querySelector('#root [data-testid="hint-toast"]');
    const add = (e: Element, name: string) => {
      if (!seen(e)) return;
      const r = e.getBoundingClientRect();
      const note = e.closest('[data-testid="hint-toast"]') ? 'hint' : undefined;
      out.push({ name, x: r.left, y: r.top, right: r.right, bottom: r.bottom, ...(note ? { note } : {}), ...(e === toast ? { whole: true } : {}) });
    };
    for (const b of document.querySelectorAll('#root button')) add(b, `button "${(b.getAttribute('aria-label') || b.textContent || '').trim()}"`);
    const counter = document.querySelector('#root .tabular-nums')?.parentElement;
    if (counter) add(counter, 'move counter');
    for (const e of document.querySelectorAll('#root div')) {
      // The hint toast itself (its bulb is in a span of its own, hidden from VoiceOver), or a note that starts with the bulb.
      if (e.matches('[data-testid="hint-toast"]') || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.includes('💡'))) add(e, 'hint text');
      // Level 3: what each jug holds, written over it ("0 / 5 L").
      if (/^\d+ \/ \d+ L$/.test(e.textContent!.trim()) && !e.querySelector('div')) add(e, `jug label "${e.textContent!.trim()}"`);
    }
    // The hint's words themselves (the bulb with them), one box per line as drawn: everything in the toast before its
    // Close button. The toast's box holds its Close too, so only these say whether the Close lies over a word.
    if (toast && seen(toast)) {
      const range = document.createRange();
      range.selectNodeContents(toast);
      const close = toast.querySelector('button');
      if (close) range.setEndBefore(close);
      const lines: { x: number; y: number; right: number; bottom: number }[] = [];
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        const line = lines.find((l) => Math.min(l.bottom, r.bottom) - Math.max(l.y, r.top) > Math.min(l.bottom - l.y, r.height) / 2);
        if (line) Object.assign(line, { x: Math.min(line.x, r.left), y: Math.min(line.y, r.top), right: Math.max(line.right, r.right), bottom: Math.max(line.bottom, r.bottom) });
        else lines.push({ x: r.left, y: r.top, right: r.right, bottom: r.bottom });
      }
      lines.forEach((l, i) => out.push({ name: `hint words (line ${i + 1})`, ...l, note: 'hint' }));
    }
    return out;
  });
}

/**
 * What lies over what, or partly off the screen. A note's whole box over one of its own parts (the hint toast over its
 * Close or its words) is not counted; two parts (its Close and a line of its words) are, like anything else.
 */
function apartFaults(all: Box[], size: { width: number; height: number }): string[] {
  const faults: string[] = [];
  for (const a of all) {
    if (a.x < -0.5 || a.y < -0.5 || a.right > size.width + 0.5 || a.bottom > size.height + 0.5) faults.push(`${a.name} is partly off the screen`);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]];
      if (a.note && a.note === b.note && (a.whole || b.whole)) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      if (w > 1 && h > 1) faults.push(`${a.name} and ${b.name} overlap by ${Math.round(w)} by ${Math.round(h)}`);
    }
  }
  return faults;
}

/** No two of them overlap, and each is wholly on the screen. */
function expectApart(all: Box[], size: { width: number; height: number }, when: string) {
  expect(apartFaults(all, size), when).toEqual([]);
}

/** Opens a level, checks its rules card, taps "Let's go!" and waits for the camera to land. */
async function start(page: Page, id: string, title: string) {
  const size = page.viewportSize()!;
  await page.goto(`?all&debug&quality=low#/level/${id}`);
  await waitForSession(page, id);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 60_000 });
  // The card has settled (it springs in). Its button is whole and on top, with no scrolling.
  const go = page.getByRole('button', { name: "Let's go!" });
  await page.waitForTimeout(800);
  const box = (await go.boundingBox())!;
  expect(box.y, 'the top of "Let\'s go!"').toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, 'the bottom of "Let\'s go!"').toBeLessThanOrEqual(size.height);
  for (const y of [box.y + 2, box.y + box.height - 2]) {
    const top = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.textContent ?? 'not a button', [box.x + box.width / 2, y]);
    expect(top, `what is on top at "Let's go!" (y ${Math.round(y)})`).toBe("Let's go!");
  }
  await go.tap();
  await expect(go).toBeHidden();
  await page.waitForTimeout(3000);
  return size;
}

/** Asks for a hint and checks the screen while its text is up. */
async function hintApart(page: Page, size: { width: number; height: number }, when: string) {
  await page.getByRole('button', { name: 'Hint' }).last().tap();
  await expect(page.getByText(/^💡/)).toBeVisible();
  await page.waitForTimeout(600);
  const all = await boxes(page);
  expect(all.map((b) => b.name), 'the hint text is on the screen').toContain('hint text');
  expect(all.filter((b) => /^hint words/.test(b.name)).length, "the hint's words are measured").toBeGreaterThan(0);
  expectApart(all, size, when);
}

for (const level of LEVELS.slice(0, 2)) {
  test(`level ${level.number}: the hint text, the Row button and the bars keep apart`, async ({ page }) => {
    const size = await start(page, level.id, level.title);
    const row = page.getByRole('button', { name: /Row across/ });
    await expect(row).toBeVisible();
    expectApart(await boxes(page), size, 'at the start');
    await hintApart(page, size, 'with the hint text up');
    await expect(row).toBeVisible();
  });
}

/** Where level 3's jugs stand. From levels/03-two-jugs/src/layout.ts (HOME). */
const JUGS = { small: [4.15, 0.6, 0.7], big: [5.45, 0.6, 0.7] } as const;

for (const jug of ['big', 'small'] as const) {
  test(`level 3: the ${jug} jug's action buttons keep on the screen and clear of the counter, the bars and the hint text`, async ({ page }) => {
    const three = LEVELS[2];
    const size = await start(page, three.id, three.title);
    expectApart(await boxes(page), size, 'at the start');

    const at = await page.evaluate((w) => {
      const { camera } = window.__camera!;
      camera.updateMatrixWorld();
      const v = camera.position.clone().set(w[0], w[1] + 0.3, w[2]).project(camera);
      const r = document.querySelector('canvas')!.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    }, JUGS[jug]);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.getByRole('button', { name: /Fill at pump/ }), `the ${jug} jug's menu`).toBeVisible();
    await page.waitForTimeout(600);
    const all = await boxes(page);
    expect(all.filter((b) => /Fill at pump|Pour into|Empty in river/.test(b.name))).toHaveLength(3);
    // Both jugs' labels are measured too, so the menu may not lie over what a jug holds.
    expect(all.filter((b) => /^jug label/.test(b.name))).toHaveLength(2);
    expectApart(all, size, `with the ${jug} jug's menu open`);
    await hintApart(page, size, `with the ${jug} jug's menu open and the hint text up`);
  });
}

/**
 * The test still sees a real overlap with the hint up: an overlap is planted on level 1, and the check must name it.
 * First the whole hint toast is moved over Undo; then, with the toast back, only its Close button is moved over Hint,
 * so the toast's own parts are let off only with the toast, never with the rest of the screen; last, the Close is
 * moved back into the toast but over the start of its words, which must be caught too.
 */
test('level 1: an overlap planted with the hint up is still caught', async ({ page }) => {
  const one = LEVELS[0];
  const size = await start(page, one.id, one.title);
  await hintApart(page, size, 'with the hint text up, before any plant');

  // The toast over Undo, moved by CSS `translate` (its holder's slide is a transform of its own, left alone).
  await page.evaluate(() => {
    const toast = document.querySelector<HTMLElement>('[data-testid="hint-toast"]')!;
    const undo = document.querySelector<HTMLElement>('#root button[aria-label="Undo"]')!.getBoundingClientRect();
    const t = toast.getBoundingClientRect();
    toast.style.translate = `${undo.left - t.left + 4}px ${undo.top - t.top + 4}px`;
  });
  const moved = apartFaults(await boxes(page), size);
  expect(moved.some((f) => /hint text/.test(f) && /button "Undo"/.test(f)), `faults found: ${JSON.stringify(moved)}`).toBe(true);

  // The toast back in its place, and its Close alone over Hint.
  await page.evaluate(() => {
    const toast = document.querySelector<HTMLElement>('[data-testid="hint-toast"]')!;
    toast.style.translate = '';
    const close = toast.querySelector<HTMLElement>('button[aria-label="Close"]')!;
    const hints = [...document.querySelectorAll<HTMLElement>('#root button[aria-label="Hint"]')].filter((b) => b.getBoundingClientRect().width > 2);
    const at = hints[hints.length - 1].getBoundingClientRect();
    Object.assign(close.style, { position: 'fixed', left: `${at.left + 4}px`, top: `${at.top + 4}px`, right: 'auto', translate: 'none' });
  });
  const all = await boxes(page);
  expect(all.find((b) => b.name === 'button "Close"')?.note, "the Close button is known as the hint's own").toBe('hint');
  const closeMoved = apartFaults(all, size);
  expect(closeMoved.some((f) => /button "Close"/.test(f) && /button "Hint"/.test(f)), `faults found: ${JSON.stringify(closeMoved)}`).toBe(true);

  // The Close inside the toast again, but over the start of its words (as if the toast's padding no longer kept it clear).
  await page.evaluate(() => {
    const toast = document.querySelector<HTMLElement>('[data-testid="hint-toast"]')!;
    const close = toast.querySelector<HTMLElement>('button[aria-label="Close"]')!;
    close.style.cssText = '';
    const pad = parseFloat(getComputedStyle(toast).paddingLeft);
    Object.assign(close.style, { left: `${pad + 6}px`, right: 'auto' });
  });
  const overWords = await boxes(page);
  const close = overWords.find((b) => b.name === 'button "Close"')!;
  const pill = overWords.find((b) => b.name === 'hint text')!;
  expect(close.x >= pill.x && close.right <= pill.right && close.y >= pill.y && close.bottom <= pill.bottom, 'the Close is still within the toast').toBe(true);
  const wordFaults = apartFaults(overWords, size);
  expect(wordFaults.some((f) => /button "Close"/.test(f) && /hint words/.test(f)), `faults found: ${JSON.stringify(wordFaults)}`).toBe(true);
  expect(wordFaults.some((f) => /button "Close"/.test(f) && /hint text/.test(f)), 'the toast itself is still not counted against its Close').toBe(false);
});
