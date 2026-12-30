import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 12's fake coin giggles in the loss ("Hehe! It could just as well be me, lighter!"), in a red speech bubble
 * over the showcase. The "Oh no!" card then comes up over the middle of the screen, where the loss's zoom has put
 * the showcase. The bubble must never lie under the card: while the card is up it is shown whole, on the screen and
 * clear of the card, or hidden. At iPhone sizes held sideways, at the standard and the largest text size, with and
 * without Reduce Motion.
 *
 * Before this test the bubble stayed where it was: on an iPhone held sideways at the standard text size it lay wholly
 * under the card, and at the largest its two ends stuck out at the card's sides, "Hehe! I" and "ter!" (852 by 393 and
 * 667 by 375, seen in the pictures of the "CUCKOO!" check, level-12-cuckoo-whole.spec.ts).
 *
 * As in that check, the level is opened one move before its loss, the wrong naming is played with Redo, and from then
 * on the page's clock moves only as the test steps it, FRAME_MS a step, and every frame is read. A frame is judged
 * once the bubble has popped in (as it pops it swells past its size). At the standard text size the card leaves room
 * over it, so there the bubble must be seen with the card up (SHOWN_WITH_CARD); at the largest, the card leaves no
 * room round it for a bubble 655 pixels across, and it steps away. A picture of each loss is kept under
 * `test-results/giggle/`.
 */

const SIZES = [
  { width: 667, height: 375 },
  { width: 852, height: 393 },
  { width: 956, height: 440 },
];

const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];

/** How the fake coin's giggle starts (rules.ts `fakeLine`). */
const GIGGLE = 'Hehe!';
/** One frame of a device that draws 60 a second, in ms. */
const FRAME_MS = 16;
/** How long the test steps the clock after the wrong naming: the coin giggles at 1.1 s, the card comes after the level's end delay, and some. */
const MOST_MS = 6500;
/** Frames on which the bubble must be read: before the card, and with it up. */
const MIN_BEFORE = 20;
const MIN_WITH_CARD = 30;
/** Where the card leaves the bubble room, so that it must be seen with the card up, not only kept off it. */
const SHOWN_WITH_CARD = (text: string) => text === 'standard';
/** Frames the bubble may be hidden as the card comes, from its arrival on the page to the scene's next drawing (it is drawn on demand). */
const MOST_HIDDEN = 3;
/** Room the bubble keeps from the card, read from the drawn boxes: 1 pixel is enough to say they don't touch. */
const MIN_GAP = 1;

interface Read {
  /** Frames read before the card with the bubble shown, and hidden. */
  before: number;
  hiddenBefore: number;
  /** Frames read with the card up, with the bubble shown, and hidden. */
  withCard: number;
  hiddenWithCard: number;
  faults: string[];
  /** The least room between the bubble and the card, in pixels (less than 0: into it). */
  fromCard: number;
}

/** Starts reading every drawing: the giggle's bubble and the card. */
function startReading(page: Page) {
  return page.evaluate((giggle) => {
    type R = { l: number; t: number; r: number; b: number };
    const w = window as unknown as { __giggle: { bubble: R; hidden: boolean; card: R | null }[]; __reading: boolean };
    w.__giggle = [];
    w.__reading = true;
    const box = (el: Element): R => {
      const r = el.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom };
    };
    const read = () => {
      if (!w.__reading) return;
      const el = [...document.querySelectorAll<HTMLElement>('[data-speech]')].find((e) => e.textContent?.trim().startsWith(giggle));
      const r = el?.getBoundingClientRect();
      // Judged once popped in: as it pops it swells past its size.
      if (el && r && r.width >= 1 && r.height >= 1 && !el.getAnimations().some((a) => a.playState === 'running')) {
        const card = document.querySelector('[role="dialog"][aria-label="Oh no!"]');
        w.__giggle.push({ bubble: box(el), hidden: getComputedStyle(el).visibility === 'hidden', card: card && card.getBoundingClientRect().width > 0 ? box(card) : null });
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, GIGGLE);
}

/** Stops reading and judges every frame read. */
function judge(page: Page): Promise<Read> {
  return page.evaluate((gap) => {
    type R = { l: number; t: number; r: number; b: number };
    const w = window as unknown as { __giggle: { bubble: R; hidden: boolean; card: R | null }[]; __reading: boolean };
    w.__reading = false;
    const apart = (a: R, b: R) => Math.max(Math.max(a.l, b.l) - Math.min(a.r, b.r), Math.max(a.t, b.t) - Math.min(a.b, b.b));
    const at = (a: R) => `(${Math.round(a.l)}, ${Math.round(a.t)}) to (${Math.round(a.r)}, ${Math.round(a.b)})`;
    const out = new Set<string>();
    const read = { before: 0, hiddenBefore: 0, withCard: 0, hiddenWithCard: 0, fromCard: Infinity };
    for (const f of w.__giggle) {
      if (f.hidden) {
        if (f.card) read.hiddenWithCard++;
        else read.hiddenBefore++;
        continue;
      }
      const { bubble } = f;
      if (bubble.l < 0 || bubble.t < 0 || bubble.r > innerWidth || bubble.b > innerHeight) out.add(`leaves the screen: ${at(bubble)}`);
      if (!f.card) {
        read.before++;
        continue;
      }
      read.withCard++;
      const d = apart(bubble, f.card);
      read.fromCard = Math.min(read.fromCard, d);
      if (d < gap) out.add(`meets the card: the bubble at ${at(bubble)}, the card at ${at(f.card)}`);
    }
    return { ...read, faults: [...out] };
  }, MIN_GAP);
}

/** Waits, in real time, until the browser's own animation clock has reached the page's paused clock (see speech-bubbles-larger-text.spec.ts). */
async function timelineCaughtUp(page: Page) {
  for (let waited = 0; ; waited += 250) {
    const behind = await page.evaluate(() => performance.now() - Number(document.timeline.currentTime));
    if (behind <= 0) return;
    if (waited > 120_000) throw new Error(`the browser's animation clock stayed ${Math.round(behind)} ms behind the page's`);
    await page.waitForTimeout(Math.min(250, behind + 20));
  }
}

const level = LEVELS.find((l) => l.id === 'twelve-coins')!;

for (const reduce of [false, true])
  for (const t of TEXT)
    for (const size of SIZES) {
      const how = `at the ${t.name} text size${reduce ? ' with Reduce Motion' : ''}`;
      test(`level 12: the fake coin's giggle in the loss keeps clear of the "Oh no!" card, at ${size.width} by ${size.height}, ${how}`, async ({ page }) => {
        test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
        await page.setViewportSize(size);
        await page.clock.install();
        if (reduce) await page.emulateMedia({ reducedMotion: 'reduce' });
        await setSystemBodySize(page, t.body);
        const rules = await levelRules(level.dir);
        const path = lossPath(rules) as unknown[];
        let state = rules.initialState;
        for (const m of path.slice(0, -1)) state = rules.apply(state, m as never);
        const save = { format: 1, level: level.id, start: rules.key(rules.initialState), moves: path.slice(0, -1), undone: path.slice(-1), hints: 0, at: rules.key(state) };
        await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
        // The level opens one move before its loss, once: a later load of the page keeps what the game saved.
        await page.addInitScript((v) => {
          if (sessionStorage.getItem('giggle-seeded')) return;
          localStorage.setItem('riddle-games:level:v1', v);
          sessionStorage.setItem('giggle-seeded', '1');
        }, JSON.stringify(save));
        await page.goto(`?debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        await passRulesCard(page, level.title);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, path.length - 1);
        await page.waitForTimeout(1500);
        // From here the page's clock moves only as the test steps it.
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2000);
        await timelineCaughtUp(page);
        await startReading(page);
        await page.evaluate(() => window.__riddle!.getState().redo());
        for (let ms = 0; ms < MOST_MS; ms += FRAME_MS) {
          await page.clock.runFor(FRAME_MS);
          // The scene's work between frames (React's renders, its effects) runs on the real clock.
          await page.waitForTimeout(5);
        }
        await page.clock.resume();
        await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
        const read = await judge(page);
        const shots = join(test.info().project.outputDir, 'giggle');
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: join(shots, `${size.width}x${size.height}-${t.name}${reduce ? '-reduce' : ''}.png`) });
        const what = `level 12 at ${size.width} by ${size.height}, ${how}: the giggle`;
        test.info().annotations.push({ type: 'giggle', description: `${read.before} frames read shown before the card (${read.hiddenBefore} hidden), ${read.withCard} shown with the card up (${read.hiddenWithCard} hidden); least room from the card ${read.fromCard.toFixed(1)} px` });
        expect(read.faults, what).toEqual([]);
        expect(read.before, `${what}: frames read with the bubble shown before the card`).toBeGreaterThanOrEqual(MIN_BEFORE);
        expect(read.hiddenBefore, `${what}: frames hidden before the card`).toBe(0);
        expect(read.withCard + read.hiddenWithCard, `${what}: frames read with the card up`).toBeGreaterThanOrEqual(MIN_WITH_CARD);
        if (SHOWN_WITH_CARD(t.name)) {
          expect(read.withCard, `${what}: frames read with the bubble shown and the card up`).toBeGreaterThanOrEqual(MIN_WITH_CARD);
          expect(read.hiddenWithCard, `${what}: frames hidden as the card comes`).toBeLessThanOrEqual(MOST_HIDDEN);
        }
      });
    }
