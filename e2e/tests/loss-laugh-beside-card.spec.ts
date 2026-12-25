import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The ducklings' "hee hee!" in the loss of levels 18 and 27 shows whole beside the "Oh no!" card, at iPhone and iPad
 * sizes held sideways, at the standard and the largest text size.
 *
 * Since the speech bubble fix of 10 December the word is kept whole on the screen, drawn in from the right edge. On
 * a small iPhone (667 by 375) that put its first letters under the card's right edge, about 19 pixels: it read
 * "ee hee!" (first-time player's walk of 10 December). The word now keeps beside the open card, smaller where the
 * card leaves too little room at its side (packages/fx `comicWordBeside`).
 *
 * Each level is opened one move before its loss (a save, as an Undo after the loss leaves it), and the last move is
 * played with Redo. Once the card and the word have sprung in (a second after both show), every drawing for two seconds is read in
 * the page: the word, as drawn with its wobble, must keep 1 pixel from the card, as the card is drawn, and lie whole
 * on the screen; its words must be drawn at no less than half their size. Sizes are set in the test, on the
 * `iphone-landscape` project only. A picture of each loss is kept under `test-results/loss-laugh/`.
 */

const SIZES = [
  { width: 667, height: 375 },
  { width: 852, height: 393 },
  { width: 956, height: 440 },
  { width: 1024, height: 768 },
  { width: 1133, height: 744 },
  { width: 1366, height: 1024 },
  { width: 1376, height: 1032 },
];

const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];

const LAUGH = 'hee hee!';

interface Read {
  /** How many drawings were read with the word in them. */
  drawings: number;
  /** Every way the word met the card or left the screen, once each. */
  faults: string[];
  /** The least the word was drawn at, against its own size. */
  least: number;
  /** How far the word lay from the card at its nearest, in pixels (less than 0: into it). */
  apart: number;
}

/** Reads every drawing for `ms`: the word against the card and the screen. */
function readLaugh(page: Page, ms: number): Promise<Read> {
  return page.evaluate(
    ({ ms, laugh }) =>
      new Promise<Read>((done) => {
        const out = new Set<string>();
        let drawings = 0;
        let least = Infinity;
        let apart = Infinity;
        const end = performance.now() + ms;
        const read = () => {
          const word = [...document.querySelectorAll<HTMLElement>('div[style*="text-stroke"]')].find((el) => el.textContent?.trim() === laugh);
          const card = document.querySelector('[role="dialog"][aria-label="Oh no!"]');
          if (word && card) {
            drawings++;
            const w = word.getBoundingClientRect();
            const c = card.getBoundingClientRect();
            const gap = Math.max(Math.max(w.left, c.left) - Math.min(w.right, c.right), Math.max(w.top, c.top) - Math.min(w.bottom, c.bottom));
            apart = Math.min(apart, gap);
            if (gap < 1) out.add(`meets the card: the word at (${Math.round(w.left)}, ${Math.round(w.top)}) to (${Math.round(w.right)}, ${Math.round(w.bottom)}), the card at (${Math.round(c.left)}, ${Math.round(c.top)}) to (${Math.round(c.right)}, ${Math.round(c.bottom)})`);
            if (w.left < 0 || w.top < 0 || w.right > innerWidth || w.bottom > innerHeight) out.add(`leaves the screen: (${Math.round(w.left)}, ${Math.round(w.top)}) to (${Math.round(w.right)}, ${Math.round(w.bottom)})`);
            // How large it is drawn: its laid-out width against its width as drawn, its turn and wobble left out.
            let scale = 1;
            for (let e: HTMLElement | null = word.parentElement; e; e = e.parentElement) {
              const t = getComputedStyle(e).transform;
              if (t && t !== 'none') {
                const m = new DOMMatrix(t);
                scale *= Math.hypot(m.a, m.b);
              }
              if (e.tagName === 'CANVAS' || e.parentElement?.querySelector(':scope > canvas')) break;
            }
            least = Math.min(least, scale);
          }
          if (performance.now() < end) requestAnimationFrame(read);
          else done({ drawings, faults: [...out], least: drawings ? least : 0, apart: drawings ? apart : 0 });
        };
        requestAnimationFrame(read);
      }),
    { ms, laugh: LAUGH },
  );
}

for (const id of ['log-jam', 'timber-tangle']) {
  const level = LEVELS.find((l) => l.id === id)!;
  for (const t of TEXT)
    for (const size of SIZES) {
      test(`level ${level.number}: "${LAUGH}" in the loss shows whole beside the card at ${size.width} by ${size.height}, at the ${t.name} text size`, async ({ page }) => {
        test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
        await page.setViewportSize(size);
        await setSystemBodySize(page, t.body);
        const rules = await levelRules(level.dir);
        const path = lossPath(rules) as unknown[];
        let at = rules.initialState;
        for (const m of path.slice(0, -1)) at = rules.apply(at, m as never);
        const save = { format: 1, level: level.id, start: rules.key(rules.initialState), moves: path.slice(0, -1), undone: path.slice(-1), hints: 0, at: rules.key(at) };
        await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
        // The level opens one move before its loss, once: a later load of the page keeps what the game saved.
        await page.addInitScript((v) => {
          if (sessionStorage.getItem('loss-laugh-seeded')) return;
          localStorage.setItem('riddle-games:level:v1', v);
          sessionStorage.setItem('loss-laugh-seeded', '1');
        }, JSON.stringify(save));
        await page.goto(`?debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        await passRulesCard(page, level.title);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, path.length - 1);
        await page.waitForTimeout(1500);
        await page.evaluate(() => window.__riddle!.getState().redo());
        await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
        // The ducklings laugh once Dottie has splashed down, which on a large screen drawn in software can come after
        // the card; then the card and the word have sprung in.
        await page.waitForFunction((laugh) => [...document.querySelectorAll('div[style*="text-stroke"]')].some((el) => el.textContent?.trim() === laugh), LAUGH, { timeout: 30_000 });
        await page.waitForTimeout(1000);
        const read = await readLaugh(page, 2000);
        const shots = join(test.info().project.outputDir, 'loss-laugh');
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: join(shots, `${level.number}-${size.width}x${size.height}-${t.name}.png`) });
        test.info().annotations.push({ type: 'laugh', description: `drawn at ${read.least.toFixed(2)} of its size at the least, ${read.apart.toFixed(1)} pixels from the card at the nearest, over ${read.drawings} drawings` });
        expect(read.drawings, `the word "${LAUGH}" was drawn with the card up`).toBeGreaterThan(0);
        expect(read.faults, `level ${level.number} at ${size.width} by ${size.height}, ${t.name} text: "${LAUGH}"`).toEqual([]);
        expect(read.least, `"${LAUGH}" is drawn at half its size or more`).toBeGreaterThanOrEqual(0.5);
      });
    }
}
