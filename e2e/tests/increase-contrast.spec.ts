import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measureContrast, type Reading } from '../contrast';
import { LEVELS } from '../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Increase Contrast (docs/increase-contrast.md). With the iPhone's Increase Contrast on, WebKit asks the page for
 * `prefers-contrast: more`, here emulated by Playwright. Each screen is measured twice, from pictures of the real page
 * (e2e/contrast.ts): at the standard setting, then with the setting on. Then:
 *
 * - No text or icon reads weaker with the setting on.
 * - Every faded text (its colour or a parent see-through), and every text or icon on the frosted glass, reads clearly
 *   stronger: at least STRONGER times its standard contrast, or at least 7 to 1 (WCAG's enhanced bar) if it had less.
 * - Colour only: with the setting on every element keeps its place and size.
 * - With the setting off nothing changes: every element's colours, edges, shadows and opacity at the standard setting
 *   are those of the page with every `prefers-contrast` rule taken out of its style sheets.
 *
 * Screens: the level map of a new player (faded taglines, locked cards, glass buttons), the About screen's Settings
 * and Privacy pages (faded hints, switched-off switches), level 1's rules card and play screen (the glass bar and the
 * readout), level 12, whose ledger's empty rows and "(3 left)" are faded and whose Weigh button starts switched off,
 * and level 8, whose flasks' "/ 8 L", "/ 5 L" and "/ 3 L" are faded by the level's own drawing code on every count.
 * At the iPhone's sideways size, once a build: the website build, and the app build for the About pages.
 */

/** "Clearly stronger": a faded or glass text gains at least a fifth of its contrast, unless it already reads at 7 to 1. */
const STRONGER = 1.2;
const ENHANCED = 7;
/** Anti-aliasing moves a reading by a hair between two sets of pictures: less than this is no change. */
const SAME = 0.97;

test.use({ deviceScaleFactor: 2 });

const project = () => test.info().project.name;
const appBuild = () => project() === 'app-iphone-landscape';
test.beforeEach(() => {
  test.skip(project() !== 'iphone-landscape' && !appBuild(), 'the size is set in this file: one project a build is enough');
});

/** With CONTRAST_OUT set, every pair of readings is also written there. */
const OUT = process.env.CONTRAST_OUT;

/** What a text is at the standard setting, found in the page: faded, or on the frosted glass. */
interface Kind {
  faded: string[];
  glass: string[];
}

/** Texts (cut as e2e/contrast.ts cuts them) drawn faded or over glass, and icons in glass buttons. Runs in the page. */
function kinds(): Kind {
  const cut = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 48);
  const faded = new Set<string>();
  const glass = new Set<string>();
  const alpha = (e: Element) => {
    // rgba(r, g, b, a), or a modern form with "/ a": oklab(l a b / 0.8), which Tailwind's `text-white/80` gives.
    const c = getComputedStyle(e).color;
    const slash = c.match(/\/\s*([\d.]+%?)\s*\)$/);
    const comma = c.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/);
    const value = slash?.[1] ?? comma?.[1];
    let a = value === undefined ? 1 : value.endsWith('%') ? parseFloat(value) / 100 : Number(value);
    for (let up: Element | null = e; up; up = up.parentElement) a *= Number(getComputedStyle(up).opacity);
    return a;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const e = node.parentElement!;
    if (!node.textContent!.trim() || e.closest('[aria-hidden="true"]')) continue;
    // A title filled with a gradient has see-through letters on purpose: its fill is its background, not faded.
    if (alpha(e) < 0.98 && getComputedStyle(e).backgroundClip !== 'text') faded.add(cut(e.textContent!));
    if (e.closest('.glass')) glass.add(cut(e.textContent!));
  }
  for (const svg of document.querySelectorAll('.glass svg[stroke="currentColor"]')) {
    const owner = svg.closest('button,a,[role="img"]');
    glass.add(cut(`icon: ${owner?.getAttribute('aria-label') ?? owner?.textContent ?? ''}`));
  }
  return { faded: [...faded], glass: [...glass] };
}

/** Every element's look: what the contrast rules may change. Runs in the page. */
function looks(): string[] {
  const props = ['color', 'background-color', 'background-image', 'border-top-color', 'border-bottom-color', 'box-shadow', 'opacity', 'filter', 'outline-color', 'text-shadow'];
  return [...document.querySelectorAll('body *')].map((e, i) => {
    const cs = getComputedStyle(e);
    return `${i} ${e.tagName} ${props.map((p) => cs.getPropertyValue(p)).join(' | ')}`;
  });
}

/**
 * Every element's place in its layout and its size: offsets, which neither a scrolled list nor a transform (the map's
 * drifting lights, the loading dots) moves. Runs in the page.
 */
function boxes(): string[] {
  return [...document.querySelectorAll('body *')].map((e, i) =>
    e instanceof HTMLElement ? `${i} ${e.tagName} ${e.offsetLeft},${e.offsetTop} ${e.offsetWidth}x${e.offsetHeight}` : `${i} ${e.tagName}`,
  );
}

/** Takes every `prefers-contrast` rule out of the page's style sheets, inline <style> tags of the levels too. Runs in the page. */
function dropContrastRules() {
  const drop = (list: CSSRuleList) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const rule = list[i];
      if (rule instanceof CSSMediaRule && /prefers-contrast/.test(rule.conditionText)) (rule.parentRule as CSSGroupingRule | null ?? rule.parentStyleSheet!).deleteRule(i);
      else if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) drop((rule as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of document.styleSheets) drop(sheet.cssRules);
}

interface Pair {
  text: string;
  kind: 'text' | 'icon';
  off: number;
  on: number;
  faded: boolean;
  glass: boolean;
  disabled: boolean;
}

/**
 * Measures what `measure` reads at the standard setting and with Increase Contrast, pairs the readings by their
 * words, and holds them to the rules above. Leaves the page at the standard setting with the contrast rules taken out.
 */
async function compare(page: Page, where: string, measure: () => Promise<Reading[]>, atLeast: { pairs: number; stronger: number }) {
  await page.emulateMedia({ contrast: 'no-preference' });
  await page.waitForTimeout(300);
  const kind = await page.evaluate(kinds);
  const boxesOff = await page.evaluate(boxes);
  const off = await measure();
  await page.emulateMedia({ contrast: 'more' });
  await page.waitForTimeout(600);
  // Colour only: every element keeps its place and size.
  const boxesOn = await page.evaluate(boxes);
  expect.soft(boxesOn.filter((b, i) => b !== boxesOff[i]).slice(0, 10), `${where}: elements moved or resized by Increase Contrast`).toEqual([]);
  const on = await measure();

  const key = (r: Reading) => `${r.kind} ${r.text}`;
  const onBy = new Map(on.map((r) => [key(r), r]));
  const pairs: Pair[] = off
    .filter((r) => onBy.has(key(r)))
    .map((r) => ({ text: r.text, kind: r.kind, off: r.p5, on: onBy.get(key(r))!.p5, faded: kind.faded.includes(r.text), glass: kind.glass.includes(r.text), disabled: r.disabled }));
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    const lines = pairs.map((p) => `${where.padEnd(28)} ${p.off.toFixed(2).padStart(5)} -> ${p.on.toFixed(2).padStart(5)} ${(p.faded ? 'faded ' : '') + (p.glass ? 'glass ' : '') + (p.disabled ? 'off ' : '')}`.padEnd(60) + JSON.stringify(p.text));
    const name = `increase-contrast ${appBuild() ? 'app' : 'website'} ${where}`.replace(/[^\w]+/g, '-');
    writeFileSync(join(OUT, `${name}.txt`), lines.join('\n') + '\n');
  }

  expect.soft(pairs.length, `${where}: texts read at both settings`).toBeGreaterThanOrEqual(atLeast.pairs);
  const weaker = pairs.filter((p) => p.on < p.off * SAME);
  expect.soft(weaker.map(line), `${where}: weaker with Increase Contrast`).toEqual([]);
  const lifted = pairs.filter((p) => p.faded || p.glass);
  expect.soft(lifted.length, `${where}: faded or glass texts found`).toBeGreaterThanOrEqual(atLeast.stronger);
  const flat = lifted.filter((p) => p.on < Math.min(p.off * STRONGER, ENHANCED));
  expect.soft(flat.map(line), `${where}: faded or glass texts not clearly stronger with Increase Contrast`).toEqual([]);

  // Off: the look at the standard setting is the look with no contrast rule in the page at all.
  await page.emulateMedia({ contrast: 'no-preference' });
  await page.waitForTimeout(300);
  const standard = await page.evaluate(looks);
  await page.evaluate(dropContrastRules);
  const without = await page.evaluate(looks);
  const changed = standard.filter((s, i) => s !== without[i]).slice(0, 10);
  expect.soft(changed, `${where}: what the contrast rules change at the standard setting`).toEqual([]);
  expect.soft(without.length, `${where}: the same elements`).toBe(standard.length);
  return pairs;
}

const line = (p: Pair) => `${p.off.toFixed(2)} -> ${p.on.toFixed(2)} ${p.kind} ${JSON.stringify(p.text)}`;

const SIZE = { width: 852, height: 393 };

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
}

/** Puts a picture of the 3D scene in its place, so that nothing behind the words moves between pictures. */
async function stillScene(page: Page) {
  const picture = (await page.locator('canvas').first().screenshot()).toString('base64');
  await page.evaluate((url) => {
    const c = document.querySelector('canvas')!;
    const img = new Image();
    img.src = url;
    img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    c.parentElement!.insertBefore(img, c);
    c.style.visibility = 'hidden';
  }, `data:image/png;base64,${picture}`);
  await page.waitForTimeout(200);
}

test('level map: faded taglines, locked cards and the glass buttons get stronger with Increase Contrast, and nothing changes without it', async ({ page }) => {
  test.skip(appBuild(), 'the map is the same in both builds');
  test.setTimeout(900_000);
  await page.setViewportSize(SIZE);
  await page.goto('');
  await settle(page);
  const list = page.locator('.overflow-x-auto');
  const pairs = await compare(page, 'map new', () => measureContrast(page, list), { pairs: LEVELS.length * 2, stronger: LEVELS.length });
  // The glass buttons' icons, over the background's bright corner.
  expect.soft(pairs.filter((p) => p.glass && p.kind === 'icon').map((p) => p.text)).toEqual(expect.arrayContaining(['icon: About and settings', 'icon: Sound']));
});

test('About screen: faded hints and lines, and switched-off switches, get stronger with Increase Contrast, and nothing changes without it', async ({ page }) => {
  test.skip(!appBuild(), 'the app build has every About page');
  test.setTimeout(600_000);
  await page.setViewportSize(SIZE);
  await seedProgress(page, { [LEVELS[0].id]: 3 });
  await page.goto('');
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await settle(page);
  const card = page.getByTestId('about-page');
  await page.getByRole('tab', { name: 'Settings' }).tap();
  // Music off: a switched-off switch on the page.
  const music = page.getByRole('switch', { name: 'Music' });
  if ((await music.getAttribute('aria-checked')) === 'true') await music.tap();
  await expect(music).toHaveAttribute('aria-checked', 'false');
  await settle(page);
  await compare(page, 'about settings', () => measureContrast(page, card), { pairs: 5, stronger: 3 });

  // A fresh page, with its contrast rules back. It may open on the About screen again.
  await page.reload();
  await settle(page);
  if (!(await card.isVisible())) await page.getByRole('button', { name: 'About and settings' }).tap();
  await page.getByRole('tab', { name: 'Privacy' }).tap();
  await settle(page);
  await compare(page, 'about privacy', () => measureContrast(page, card), { pairs: 5, stronger: 3 });
});

test("level 1: the rules card, and the play screen's glass bar and readout, get stronger with Increase Contrast, and nothing changes without it", async ({ page }) => {
  test.skip(appBuild(), 'the play screen is the same in both builds');
  test.setTimeout(900_000);
  const level = LEVELS[0];
  await page.setViewportSize(SIZE);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await expect(page.getByRole('button', { name: "Let's go!" })).toBeVisible();
  await settle(page);
  await stillScene(page);
  await compare(page, 'level 1 rules card', () => measureContrast(page), { pairs: 5, stronger: 2 });

  await page.reload();
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForTimeout(3000);
  await stillScene(page);
  const pairs = await compare(page, 'level 1 play screen', () => measureContrast(page), { pairs: 4, stronger: 3 });
  expect.soft(pairs.filter((p) => p.glass).length, 'icons on the glass bar').toBeGreaterThanOrEqual(3);
});

test("level 12: the ledger's empty rows, the weighings left and the switched-off Weigh button get stronger with Increase Contrast, and nothing changes without it", async ({ page }) => {
  test.skip(appBuild(), 'the play screen is the same in both builds');
  test.setTimeout(900_000);
  const level = LEVELS.find((l) => l.number === 12)!;
  await page.setViewportSize(SIZE);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForTimeout(3000);
  await stillScene(page);
  const pairs = await compare(page, 'level 12 play screen', () => measureContrast(page), { pairs: 6, stronger: 4 });
  const texts = pairs.filter((p) => p.faded).map((p) => p.text);
  expect.soft(texts, "the ledger's empty rows and the weighings left").toEqual(expect.arrayContaining(['Weighing 1', '(3 left)']));
});

test('level 8: the flasks\' "/ 8 L", "/ 5 L" and "/ 3 L", faded by the drawing of each count, get stronger with Increase Contrast, and nothing changes without it', async ({ page }) => {
  test.skip(appBuild(), 'the play screen is the same in both builds');
  test.setTimeout(900_000);
  const level = LEVELS.find((l) => l.number === 8)!;
  await page.setViewportSize(SIZE);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForTimeout(3000);
  // The plaques bob with the scene's clock, and drift a pixel between the pictures that measure them: no more frames
  // are drawn from here on. The page's styles still change with the setting; the plaques' opacity is a CSS value.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await page.waitForTimeout(500);
  await stillScene(page);
  const pairs = await compare(page, 'level 8 play screen', () => measureContrast(page), { pairs: 6, stronger: 3 });
  // Each flask's plaque draws its count, and sets its "/ n L" faded or whole, whenever the count changes: on the
  // first frame too, so this reads what that code sets.
  const caps = pairs.filter((p) => /^\/ \d L$/.test(p.text));
  expect.soft(caps.map((p) => p.text).sort(), 'the three flasks\' capacities').toEqual(['/ 3 L', '/ 5 L', '/ 8 L']);
  expect.soft(caps.filter((p) => !p.faded).map(line), 'capacities faded at the standard setting').toEqual([]);
});
