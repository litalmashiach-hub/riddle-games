import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { lastResortLossPaths, levelRules, lossPath } from '../loss-paths';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 9 (Bridge of Five): when the lantern goes out mid-bridge, each of the two walkers shouts in a bubble over
 * their head. The bubbles sat at fixed heights by lane, which kept them apart on a phone but not on an iPad: in
 * Chromium at an iPad mini's and an iPad Pro 13-inch's size, "Eek! Lights out!" lay on "Nope! *hides*" for the
 * whole dark. They now step aside for each other on the screen, as the time badges do.
 *
 * At five sizes held sideways (set in the test, on the `iphone-landscape` project only), the level's losses from
 * its own rules (the shortest, and those that come when nothing else is left, each taken back with Undo) are played, and the shouts are looked
 * at every 100 ms while the dark lasts, each once it has popped in: they keep 4 pixels apart (the game keeps 6),
 * wholly on the screen and clear of the top bar's panels and buttons.
 */

const level = LEVELS.find((l) => l.number === 9)!;
const SIZES = [
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch' },
  { width: 1180, height: 820, name: 'iPad Air' },
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 956, height: 440, name: 'iPhone Pro Max' },
];
const MIN_GAP = 4;

async function crowded(page: Page): Promise<{ words: string[]; count: number }> {
  return page.evaluate((gap) => {
    type B = { k: string; l: number; t: number; r: number; b: number };
    const box = (k: string, el: Element): B | null => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 ? { k, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
    };
    const near = (a: B, b: B, g: number) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > -g && Math.min(a.b, b.b) - Math.max(a.t, b.t) > -g;
    const all = [...document.querySelectorAll('[data-speech]')];
    // A bubble is judged once it has popped in: on the way it swells a little past its size, for a third of a second.
    const speech = all.filter((el) => el.getAnimations().length === 0).map((el) => box(`"${el.textContent}"`, el)).filter((b): b is B => !!b);
    const bar = [...document.querySelectorAll('[data-hud-panel], [aria-label="Back to levels"], [aria-label="Sound"], [aria-label="Rules"]')]
      .map((el) => box(el.getAttribute('aria-label') ?? 'the top bar', el))
      .filter((b): b is B => !!b);
    const out: string[] = [];
    for (const [i, a] of speech.entries()) {
      for (const b of speech.slice(i + 1)) if (near(a, b, gap)) out.push(`${a.k} meets ${b.k}`);
      for (const b of bar) if (near(a, b, 0)) out.push(`${a.k} meets ${b.k}`);
      if (a.l < 0 || a.t < 0 || a.r > innerWidth || a.b > innerHeight) out.push(`${a.k} leaves the screen`);
    }
    return { words: out, count: all.length };
  }, MIN_GAP);
}

test.describe('level 9: shouts apart', () => {
  for (const size of SIZES) {
    test(`level 9: the walkers' shouts in the dark keep apart at ${size.width} by ${size.height} (${size.name})`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
      await page.setViewportSize({ width: size.width, height: size.height });
      const rules = await levelRules(level.dir);
      const short = lossPath(rules)!;
      // The losses that come when nothing else is left share one long walk: it is played once, and each losing move
      // is taken back with Undo before the next.
      const last = lastResortLossPaths(rules);
      expect(last.length).toBeGreaterThan(0);
      const walk = last[0].path.slice(0, -1);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < 9).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      const seen = new Set<string>();
      let pairs = 0;
      const lose = async (what: string, move: { walkers: unknown[] }) => {
        await page.evaluate((m) => window.__riddle!.getState().play(m), move);
        await expect(page.locator('[data-speech]')).toHaveCount(move.walkers.length, { timeout: 20_000 });
        if (move.walkers.length === 2) pairs++;
        const end = Date.now() + 2500;
        do {
          for (const c of (await crowded(page)).words) seen.add(`${what}: ${c}`);
          await page.waitForTimeout(100);
        } while (Date.now() < end);
      };
      for (const [i, m] of short.slice(0, -1).entries()) await playMove(page, m, i + 1);
      await lose('the shortest loss', short[short.length - 1] as { walkers: unknown[] });
      await page.evaluate(() => window.__riddle!.getState().restart());
      await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
      for (const [i, m] of walk.entries()) await playMove(page, m, i + 1);
      for (const [n, { path }] of last.entries()) {
        await lose(`last-resort loss ${n + 1}`, path[path.length - 1] as { walkers: unknown[] });
        await page.evaluate(() => window.__riddle!.getState().undo());
        await page.waitForFunction((k) => {
          const st = window.__riddle!.getState();
          return st.moves.length === k && !st.busy;
        }, walk.length);
        await expect(page.locator('[data-speech]')).toHaveCount(0);
      }
      expect(pairs, 'a loss with two walkers on the bridge').toBeGreaterThan(0);
      expect([...seen], `shouts that meet at ${size.width} by ${size.height}`).toEqual([]);
    });
  }
});
