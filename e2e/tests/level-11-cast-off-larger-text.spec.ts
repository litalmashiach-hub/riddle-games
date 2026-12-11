import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { fontSizeOf, setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { expect, passRulesCard, seedProgress, test } from './fixtures';

/**
 * Level 11's Cast off button (levels/11-family-crossing/src/Scene.tsx) follows the player's text size setting
 * (docs/larger-text.md): its words, "Cast off ➜" and the crew under it, "✕ can’t go" included, grow with the words,
 * as level 3's jug buttons do. Grown, it keeps its top edge where it stands at the standard size and grows down into
 * the empty canal, so it never reaches up over the raft and the people aboard. (That the hint's words at the bottom
 * then cover no part of it is checked by larger-text.spec.ts, for every level that pins a button there.) At every size and iPhone held
 * sideways, the smallest (667 by 375) too, the longest crew ("✕ can’t go: Daughter + Daughter") is one line, the
 * button is whole on the screen, its words are whole, and it lies over no other button: not Hint, not the undo
 * buttons, not a name label.
 *
 * The setting is played as larger-text.spec.ts does, in the website build with `?debug` (e2e/textFit.ts).
 */

const l = LEVELS.find((x) => x.number === 11)!;
const appBuild = () => test.info().project.name.startsWith('app-');

const SIZES = [
  { name: 'the standard size', body: SYSTEM_BODY.standard, grow: '1' },
  { name: 'the first accessibility size', body: SYSTEM_BODY.ax1, grow: '1.647' },
  { name: 'the largest size', body: SYSTEM_BODY.ax5, grow: '2' },
];

/** Where the button's top edge stands: the middle the scene pinned it to at the standard size, less half its height then. */
const standardTop = (height: number) => height - 62 - height * 0.13 - (2 * 8 + 2 * 2 + 1.15 * (17 + 12)) / 2;

/** Presses a name label as VoiceOver would: focus on it, then Enter. */
async function board(page: Page, name: string) {
  const b = page.getByRole('button', { name, exact: true });
  await expect(b).toBeVisible();
  await b.focus();
  await b.press('Enter');
}

/** Every other button on the screen that the Cast off button's box lies over. */
function buttonsUnder(page: Page) {
  return page.evaluate(() => {
    const cast = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Cast off'))!;
    const c = cast.getBoundingClientRect();
    return [...document.querySelectorAll('button')]
      .filter((b) => b !== cast)
      .filter((b) => {
        const r = b.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || getComputedStyle(b).visibility === 'hidden') return false;
        return Math.min(r.right, c.right) - Math.max(r.left, c.left) > 0 && Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 0;
      })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent);
  });
}

for (const size of SIZES) {
  test(`level 11: the Cast off words grow at ${size.name}, and the button stays whole, below the raft and clear of every button`, async ({ page }) => {
    test.skip(appBuild(), 'website build with ?debug');
    const view = page.viewportSize()!;
    const where = `at ${size.name}, ${view.width} by ${view.height}`;
    await setSystemBodySize(page, size.body);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < 11).map((x) => [x.id, 3])));
    await page.goto(`?debug&quality=low#/level/${l.id}`);
    await passRulesCard(page, l.title);
    await expect(page.locator('html')).toHaveAttribute('data-text-grow', size.grow);
    const grow = Number(size.grow);

    const castOff = page.getByRole('button', { name: /^Cast off, / });
    const crew = castOff.locator('div');
    await expect(castOff).toHaveAccessibleName('Cast off, tap people to board');
    // The words grow with the setting: 17 and 12 points at the standard size.
    expect(await fontSizeOf(page, 'button[aria-label^="Cast off"]'), `"Cast off" ${where}`).toBeCloseTo(17 * grow, 0);
    expect(await crew.evaluate((d) => parseFloat(getComputedStyle(d).fontSize)), `the crew's words ${where}`).toBeCloseTo(12 * grow, 0);

    // The longest crew: the two daughters, who can't go.
    await board(page, 'First daughter');
    await board(page, 'Second daughter');
    await expect(castOff).toHaveAccessibleName('Cast off, can’t go: First daughter and Second daughter');
    await expect(crew).toHaveText('✕ can’t go: Daughter + Daughter');
    // The labels spread and settle once the riders stand on the raft.
    await page.waitForTimeout(1500);

    const lines = await crew.evaluate((d) => Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).lineHeight)));
    expect(lines, `lines of the crew ${where}`).toBe(1);
    const box = (await castOff.boundingBox())!;
    // Its top edge stays where it stands at the standard size; grown, it grows down, never up over the raft.
    expect(Math.abs(box.y - standardTop(view.height)), `the top edge ${where}, at ${Math.round(box.y)}`).toBeLessThan(1.5);
    // Whole on the screen. Read from its box: moved by a part of a point, the browser's own in-view ratio can come out
    // a hair under 1 (0.9999998) for a button well inside the window.
    expect(box.x, `the left edge ${where}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `the right edge ${where}`).toBeLessThanOrEqual(view.width);
    expect(box.y + box.height, `the bottom edge ${where}`).toBeLessThanOrEqual(view.height);
    expect(await buttonsUnder(page), `buttons under Cast off ${where}`).toEqual([]);
    // A touch at its middle meets it.
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? 'not a button', [box.x + box.width / 2, box.y + box.height / 2]);
    expect(hit, where).toMatch(/^Cast off, /);
    // No words on the screen are cut short, clipped or drawn over each other.
    expect(await textFaults(page), where).toEqual([]);

    // A press still gives the reason, and casts nothing off.
    await castOff.focus();
    await castOff.press('Enter');
    await expect(page.getByText('Only Dad, Mom or the guard can steer.')).toBeVisible();
  });
}
