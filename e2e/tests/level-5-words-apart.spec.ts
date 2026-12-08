import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { EXPLORERS, MINUTES, NAMES, type Explorer, type Move } from '../../levels/05-bridge-and-torch/src/rules';
import { levelRules, lossPath } from '../loss-paths';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 5 (Bridge and Torch): no words lie on other words, at iPad and iPhone sizes held sideways.
 *
 * When the torch dies every explorer says something in a bubble over their eyes. Each bubble used to sit at a
 * fixed height over its explorer, and where explorers stood close the bubbles lay over each other: in the iPad app,
 * on the iPad mini and the iPad Pro 13-inch, the walker's "Pfft… uh-oh!" lay on Grandpa Mo's "Is it bedtime?" mid-bridge, and in
 * Chromium at an iPad mini's size two pairs met on the banks. The bubbles now step aside for each other, and keep off
 * the torch clock and the bars. The name tags of explorers who stand side by side (Bram's and Grandpa Mo's at the
 * start) were 3 pixels apart, which read as one touching pair on an iPad; they now keep 6.
 *
 * At each size (set in the test, on the `iphone-landscape` project only) the level is opened, the name tags are
 * read at the start, halfway (mid-bridge too) and at the win, and five losses are played, the speech looked at every
 * 100 ms while the dark lasts, each bubble once it has popped in. Bubbles must keep 4 pixels from each other and stay clear of the clock and the bars'
 * panels and buttons, top and bottom (not the loss card's own), wholly on the screen; tags must keep 4 pixels from each other where they rest (two
 * looks alike in a row: after a move a tag slides to its place); the clock's title and its
 * minutes must not meet. Gaps are read from the drawn boxes, so a pixel of rounding is allowed for against the 6.
 */

const level = LEVELS.find((l) => l.id === 'bridge-and-torch')!;
const SIZES = [
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch' },
  { width: 1180, height: 820, name: 'iPad Air' },
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 956, height: 440, name: 'iPhone Pro Max' },
];
const W = (...walkers: Explorer[]): Move => ({ walkers });
/**
 * Losses that put bubbles on each other before: on the banks, mid-bridge beside a slow walker, and the torch dying early.
 * The level's shortest loss is played first, besides these (at 667 by 375 it once pushed a bubble under Undo).
 */
const LOSSES: Move[][] = [
  [W('pip', 'mo'), W('pip'), W('pip', 'bram'), W('pip'), W('pip', 'juno')],
  [W('pip', 'juno'), W('juno'), W('juno', 'bram'), W('pip'), W('pip', 'mo')],
  [W('pip', 'juno'), W('pip'), W('pip', 'mo'), W('pip'), W('pip', 'bram')],
  [W('bram', 'mo'), W('bram'), W('pip', 'mo')],
];
const spoken = EXPLORERS.map((e) => `${NAMES[e]}, ${MINUTES[e]} ${MINUTES[e] === 1 ? 'minute' : 'minutes'}`);
const MIN_GAP = 4;

/**
 * Every pair of words on the screen that lie too close, by name. Tags are given apart, with a key of where they all
 * are: a tag slides to its place after a move, and is judged only where it rests.
 */
async function crowded(page: Page): Promise<{ words: string[]; tags: string[]; at: string }> {
  return page.evaluate(
    ({ spoken, gap }) => {
      type B = { k: string; l: number; t: number; r: number; b: number };
      const box = (k: string, el: Element): B | null => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 ? { k, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
      };
      const near = (a: B, b: B, g: number) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > -g && Math.min(a.b, b.b) - Math.max(a.t, b.t) > -g;
      const out: string[] = [];
      // A bubble is judged once it has popped in: on the way it swells a little past its size, for a third of a second.
      const speech = [...document.querySelectorAll('[data-speech]')]
        .filter((el) => el.getAnimations().length === 0)
        .map((el) => box(`"${el.textContent}"`, el))
        .filter((b): b is B => !!b);
      const tags = spoken.map((n) => document.querySelector(`button[aria-label="${n}"] > div`)).map((el) => el && box(`tag "${el.textContent}"`, el)).filter((b): b is B => !!b);
      const clock = document.querySelector('[data-testid="torch-clock"]')!;
      const clockBox = box('the torch clock', clock)!;
      const title = box('the clock\'s title', clock.children[0])!;
      const minutes = box('the clock\'s minutes', clock.children[1])!;
      if (near(title, minutes, 0)) out.push(`${title.k} meets ${minutes.k}`);
      // Every panel and button of the bars, top and bottom (Undo, Redo, Restart and Hint with the glass panel they
      // sit on), but not a card's own: the loss card comes up over the dark by design.
      const bar = [...document.querySelectorAll('[data-hud-panel], button')]
        .flatMap((el) => (el.tagName === 'BUTTON' && el.parentElement?.closest('.glass') ? [el, el.parentElement.closest('.glass')!] : [el]))
        .filter((el) => !el.closest('[role="dialog"]'))
        .map((el) => box(el.getAttribute('aria-label') ?? (el.matches('.glass') ? 'the bottom controls\' panel' : el.textContent) ?? 'a bar part', el))
        .filter((b): b is B => !!b && b.r - b.l >= 8 && b.b - b.t >= 8);
      for (const [i, a] of speech.entries()) {
        for (const b of speech.slice(i + 1)) if (near(a, b, gap)) out.push(`${a.k} meets ${b.k}`);
        for (const b of [clockBox, ...bar]) if (near(a, b, 0)) out.push(`${a.k} meets ${b.k}`);
        if (a.l < 0 || a.t < 0 || a.r > innerWidth || a.b > innerHeight) out.push(`${a.k} leaves the screen`);
      }
      const close: string[] = [];
      for (const [i, a] of tags.entries()) for (const b of tags.slice(i + 1)) if (near(a, b, gap)) close.push(`${a.k} meets ${b.k}`);
      return { words: out, tags: close, at: JSON.stringify(tags.map((t) => [t.k, Math.round(t.l), Math.round(t.t)])) };
    },
    { spoken, gap: MIN_GAP },
  );
}

/** Looks at the words a few times over `ms`, and gathers what was crowded. */
async function watch(page: Page, ms: number, what: string, seen: Set<string>) {
  const end = Date.now() + ms;
  let last = '';
  do {
    const look = await crowded(page);
    for (const c of look.words) seen.add(`${what}: ${c}`);
    if (look.at === last) for (const c of look.tags) seen.add(`${what}: ${c}`);
    last = look.at;
    await page.waitForTimeout(100);
  } while (Date.now() < end);
}

test.describe('level 5: words apart', () => {
  for (const size of SIZES) {
    test(`level 5: no words lie on other words at ${size.width} by ${size.height} (${size.name})`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
      await page.setViewportSize({ width: size.width, height: size.height });
      await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 4).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await expect(page.getByTestId('torch-clock')).toBeVisible();
      const seen = new Set<string>();
      let speechSeen = 0;

      await watch(page, 1500, 'start', seen);
      for (const [i, move] of level.moves.entries()) {
        await page.evaluate((m) => window.__riddle!.getState().play(m), move);
        await watch(page, 1200, `crossing ${i + 1}, on the way`, seen);
        await page.waitForFunction(() => !window.__riddle!.getState().busy, null, { timeout: 30_000 });
        await watch(page, 400, `after crossing ${i + 1}`, seen);
      }
      expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('won');

      const losses = [lossPath(await levelRules(level.dir)) as Move[], ...LOSSES];
      for (const [n, path] of losses.entries()) {
        await page.evaluate(() => window.__riddle!.getState().restart());
        await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
        for (const [i, m] of path.slice(0, -1).entries()) await playMove(page, m, i + 1);
        await page.evaluate((m) => window.__riddle!.getState().play(m), path[path.length - 1]);
        await expect(page.locator('[data-speech]')).toHaveCount(4, { timeout: 15_000 });
        speechSeen++;
        await watch(page, 3000, `loss ${n + 1}, in the dark`, seen);
      }
      expect(speechSeen).toBe(losses.length);
      expect([...seen], `words that meet at ${size.width} by ${size.height}`).toEqual([]);
    });
  }
});
