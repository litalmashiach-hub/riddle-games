import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The comic words of a loss can be read: in levels 16 and 25 "BZZZT!" (the fireflies' squabble) and "We quit!", and in
 * level 6 "WHOA!", over an explorer whom a guardian sends flying.
 *
 * The loss's zoom carries these words up to the top bar. On a phone held sideways "BZZZT!" lay up to 43% under the move
 * counter (667 by 375), on every frame, and "We quit!" 8% under the HD switch; "WHOA!" went off the top of the screen.
 * The words now step the least it takes (ComicWord's `clearOfBar`, Bubble's `clearOfBars`).
 *
 * Each level is opened one move before its loss, and the last move is played. From then on the page's clock moves only
 * as the test steps it, FRAME_MS a step, so a word is read as often however slowly this machine draws. A word is judged
 * once it has popped in: it must lie whole on the screen and clear of the top bar's panels and buttons. "WHOA!" is asked
 * only to stay on the screen: it flies past the bar in under a second, and the bubbles' keeping apart can lift it over
 * the guardians' shout, up under the counter, on the way.
 *
 * Sizes are set in the test, on the `iphone-landscape` project only.
 */

interface Screen {
  width: number;
  height: number;
  side: number;
  bottom: number;
}
const SMALL: Screen = { width: 667, height: 375, side: 0, bottom: 0 };
const PHONE: Screen = { width: 852, height: 393, side: 59, bottom: 21 };
const IPAD: Screen = { width: 1024, height: 768, side: 0, bottom: 0 };

const FRAME_MS = 33;
/** The least number of drawings a word is read on: the shortest, "We quit!", is up for 0.7 s, its pop-in included. */
const MIN_READ = 8;

const CASES: { number: number; words: string[]; offTheBar: boolean; screens: Screen[] }[] = [
  { number: 16, words: ['BZZZT!', 'We quit!'], offTheBar: true, screens: [SMALL, PHONE, IPAD] },
  { number: 25, words: ['BZZZT!', 'We quit!'], offTheBar: true, screens: [SMALL, PHONE] },
  { number: 6, words: ['WHOA!'], offTheBar: false, screens: [SMALL, PHONE, IPAD] },
];
const LOOKS = [
  { name: 'the standard text size', body: SYSTEM_BODY.standard, reduce: false },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5, reduce: false },
  { name: 'the standard text size with Reduce Motion', body: SYSTEM_BODY.standard, reduce: true },
];

/** Which of `words` are up and popped in now, and what is wrong with where they are drawn. */
function look(page: Page, words: string[], offTheBar: boolean) {
  return page.evaluate(
    ([words, offTheBar]) => {
      const read: string[] = [];
      const faults: { what: string; at: string }[] = [];
      const bar = offTheBar ? [...document.querySelectorAll<HTMLElement>('[data-top-bar] [data-hud-panel], [data-top-bar] button, [data-top-bar] [role="switch"]')] : [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-speech], div[style*="text-stroke"]')) {
        const word = el.textContent!.trim();
        const r = el.getBoundingClientRect();
        if (!words.includes(word) || r.width < 1 || getComputedStyle(el).visibility === 'hidden') continue;
        // The pop-in (riddle-pop, riddle-comic) starts from nothing. A comic word's wobble never ends, and is read.
        if (el.getAnimations().some((a) => a.playState === 'running' && /pop|comic/.test((a as CSSAnimation).animationName))) continue;
        read.push(word);
        const at = `at (${Math.round(r.left)}, ${Math.round(r.top)}) to (${Math.round(r.right)}, ${Math.round(r.bottom)})`;
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) faults.push({ what: `"${word}" leaves the screen`, at });
        for (const e of bar) {
          const b = e.getBoundingClientRect();
          if (b.width < 4 || b.height < 4 || getComputedStyle(e).visibility === 'hidden') continue;
          if (Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1) {
            faults.push({ what: `"${word}" meets "${(e.getAttribute('aria-label') || e.textContent || '').trim()}"`, at });
          }
        }
      }
      return { read, faults };
    },
    [words, offTheBar] as const,
  );
}

for (const c of CASES) {
  const level = LEVELS.find((l) => l.number === c.number)!;
  for (const screen of c.screens) {
    for (const text of LOOKS) {
      test(`level ${c.number}: ${c.words.map((w) => `"${w}"`).join(' and ')} in the loss can be read at ${screen.width} by ${screen.height}, at ${text.name}`, async ({ page }) => {
        test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
        await page.setViewportSize({ width: screen.width, height: screen.height });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: screen.side, right: screen.side, bottom: screen.bottom } });
        await page.clock.install();
        if (text.reduce) await page.emulateMedia({ reducedMotion: 'reduce' });
        await setSystemBodySize(page, text.body);

        const rules = await levelRules(level.dir);
        const path = lossPath(rules) as unknown[];
        const before = path.slice(0, -1);
        const at = before.reduce((s, m) => rules.apply(s, m as never), rules.initialState);
        await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
        if (before.length) {
          const save = { format: 1, level: level.id, start: rules.key(rules.initialState), moves: before, undone: [], hints: 0, at: rules.key(at) };
          await page.addInitScript((v) => localStorage.setItem('riddle-games:level:v1', v), JSON.stringify(save));
        }
        await page.goto(`?debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        await passRulesCard(page, level.title);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, before.length);
        await page.waitForTimeout(1200);
        // From here the page's clock moves only as the test steps it. (A little ahead: a busy page's clock moves on
        // while the pause is asked for.)
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 3000);

        await page.evaluate((m) => window.__riddle!.getState().play(m as never), path.at(-1));
        const reads = new Map<string, number>();
        const faults = new Map<string, string>();
        for (let ms = 0; ms < 12_000; ms += FRAME_MS) {
          await page.clock.fastForward(FRAME_MS);
          // React's renders between the drawings run on the real clock.
          await page.waitForTimeout(5);
          const seen = await look(page, c.words, c.offTheBar);
          for (const w of new Set(seen.read)) reads.set(w, (reads.get(w) ?? 0) + 1);
          // One line for each fault, as it was first seen.
          for (const f of seen.faults) if (!faults.has(f.what)) faults.set(f.what, `${f.what}, ${f.at}, ${ms} ms after the move`);
          // Every word has been up and gone.
          if (!seen.read.length && c.words.every((w) => reads.has(w))) break;
        }
        test.info().annotations.push({ type: 'read', description: [...reads].map(([w, n]) => `"${w}" on ${n} drawings`).join(', ') });
        for (const w of c.words) expect(reads.get(w) ?? 0, `drawings on which "${w}" was read`).toBeGreaterThanOrEqual(MIN_READ);
        expect([...faults.values()]).toEqual([]);
      });
    }
  }
}
