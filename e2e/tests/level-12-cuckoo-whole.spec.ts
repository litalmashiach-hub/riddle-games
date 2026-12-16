import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 12's "CUCKOO!" in the loss shows whole: on the screen, clear of the top bar (the HD switch, Sound, the
 * counter) and clear of the "Oh no!" card, at both iPhone sizes held sideways and the largest, at the standard and
 * the largest text size, with and without Reduce Motion.
 *
 * Before this test the word was drawn at its point in the scene, by the cuckoo bird, which the loss's camera zoom
 * carries up to the screen's top edge: it popped in cut off at the top, over the HD switch, and the card then sprang
 * in over it (first-time player's walk of the first update, 15 December, at 667 by 375 and 852 by 393 and with Reduce
 * Motion; the same on the launch version).
 *
 * The level is opened one move before its loss (a save, as an Undo after the loss leaves it), and the wrong naming is
 * played with Redo. The word is short-lived to a camera: it pops in for half a second, and a page drawn in software
 * may draw it a few times or never in that time. So from the last move on, the page's clock moves only as the test
 * steps it, FRAME_MS a step, and every frame is read, however slowly this machine draws it (the speech bubbles check,
 * speech-bubbles-larger-text.spec.ts, does the same). Every frame the word shows in, from its first, is judged:
 * popping in too. The test passes only once the word has been read on MIN_FRAMES frames, on MIN_WITH_CARD of them
 * with the card up; but on a small iPhone at the largest text size (HIDES_UNDER_CARD) the card fills the screen and
 * the word steps away while it is up. The top bar counts while it shows: it hides while the card is up. A picture of each loss is kept
 * under `test-results/cuckoo/`.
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

const WORD = 'CUCKOO!';
/** One frame of a device that draws 60 a second, in ms. */
const FRAME_MS = 16;
/** How long the test steps the clock after the wrong naming: the bird springs out at 1.7 s, the card comes after the move and the level's end delay, and some. */
const MOST_MS = 6500;
/** Frames on which the word must be read, in all and with the card up. */
const MIN_FRAMES = 60;
const MIN_WITH_CARD = 30;
/**
 * The most frames the word may be hidden for, outside HIDES_UNDER_CARD: its first, before its size is known, and those
 * from the card's arrival on the page to the scene's next drawing (it is drawn on demand).
 */
const MOST_HIDDEN = 3;
/**
 * Where the card leaves the word no room at half its size, so that it steps away while the card is up: a small iPhone
 * at the largest text size, where the card is 448 by 341 on a screen 667 by 375, and the word 270 across.
 */
const HIDES_UNDER_CARD = (size: { width: number }, text: string) => size.width === 667 && text === 'largest';
/** Room the word keeps from the card and the bar, read from the drawn boxes: 1 pixel is enough to say they don't touch. */
const MIN_GAP = 1;

interface Read {
  /** Frames read with the word shown, and of them with the card up. */
  frames: number;
  withCard: number;
  /** Frames read with the word hidden, with the card up and without. */
  hiddenWithCard: number;
  hiddenAlone: number;
  faults: string[];
  /** The least room between the word and the top bar, and the card, in pixels (less than 0: into it). */
  fromBar: number;
  fromCard: number;
  fromSpeech: number;
}

/** Starts reading every drawing: the word, the card, the top bar's panels and buttons. */
function startReading(page: Page) {
  return page.evaluate((word) => {
    type R = { l: number; t: number; r: number; b: number };
    const w = window as unknown as { __cuckoo: { word: R; hidden: boolean; card: R | null; bar: (R & { k: string })[]; speech: (R & { k: string })[] }[]; __reading: boolean };
    w.__cuckoo = [];
    w.__reading = true;
    const box = (el: Element): R => {
      const r = el.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom };
    };
    const read = () => {
      if (!w.__reading) return;
      const el = [...document.querySelectorAll<HTMLElement>('div[style*="text-stroke"]')].find((e) => e.textContent?.trim() === word);
      const r = el?.getBoundingClientRect();
      if (el && r && r.width >= 1 && r.height >= 1) {
        // The word may be hidden (before its size is known, and under a card that leaves it no room): then it is counted, not judged.
        const hidden = getComputedStyle(el).visibility === 'hidden';
        const card = document.querySelector('[role="dialog"][aria-label="Oh no!"]');
        // The bar hides while a card is up (PlayScreen.tsx): it counts only while it shows.
        const row = document.querySelector('[data-top-bar]');
        const shows = !!row && getComputedStyle(row).visibility !== 'hidden';
        const bar = (shows ? [...document.querySelectorAll<HTMLElement>('[data-top-bar] [data-hud-panel], [data-top-bar] button, [data-top-bar] [role="switch"]')]
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.width >= 4 && b.height >= 4;
          })
          .map((e) => ({ ...box(e), k: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 20) ?? e.tagName })) : []);
        // The speech bubbles shown (the fake coin's giggle), once popped in: as it pops a bubble swells past its size.
        const speech = [...document.querySelectorAll<HTMLElement>('[data-speech]')]
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.width >= 1 && b.height >= 1 && getComputedStyle(e).visibility !== 'hidden' && !e.getAnimations().some((a) => a.playState === 'running');
          })
          .map((e) => ({ ...box(e), k: e.textContent?.trim().slice(0, 24) ?? '' }));
        w.__cuckoo.push({ word: box(el), hidden, card: card && card.getBoundingClientRect().width > 0 ? box(card) : null, bar, speech });
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, WORD);
}

/** Stops reading and judges every frame read. */
function judge(page: Page): Promise<Read> {
  return page.evaluate((gap) => {
    type R = { l: number; t: number; r: number; b: number };
    const w = window as unknown as { __cuckoo: { word: R; hidden: boolean; card: R | null; bar: (R & { k: string })[]; speech: (R & { k: string })[] }[]; __reading: boolean };
    w.__reading = false;
    const apart = (a: R, b: R) => Math.max(Math.max(a.l, b.l) - Math.min(a.r, b.r), Math.max(a.t, b.t) - Math.min(a.b, b.b));
    const at = (a: R) => `(${Math.round(a.l)}, ${Math.round(a.t)}) to (${Math.round(a.r)}, ${Math.round(a.b)})`;
    const out = new Set<string>();
    let withCard = 0;
    let shown = 0;
    let hiddenWithCard = 0;
    let hiddenAlone = 0;
    let fromBar = Infinity;
    let fromCard = Infinity;
    let fromSpeech = Infinity;
    for (const f of w.__cuckoo) {
      const { word } = f;
      if (f.hidden) {
        if (f.card) hiddenWithCard++;
        else hiddenAlone++;
        continue;
      }
      shown++;
      if (word.l < 0 || word.t < 0 || word.r > innerWidth || word.b > innerHeight) out.add(`leaves the screen: ${at(word)}`);
      for (const b of f.bar) {
        const d = apart(word, b);
        fromBar = Math.min(fromBar, d);
        if (d < gap) out.add(`meets the top bar's "${b.k}": the word at ${at(word)}, it at ${at(b)}`);
      }
      for (const b of f.speech) {
        const d = apart(word, b);
        fromSpeech = Math.min(fromSpeech, d);
        if (d < gap) out.add(`meets the bubble "${b.k}": the word at ${at(word)}, it at ${at(b)}`);
      }
      if (f.card) {
        withCard++;
        const d = apart(word, f.card);
        fromCard = Math.min(fromCard, d);
        if (d < gap) out.add(`meets the card: the word at ${at(word)}, the card at ${at(f.card)}`);
      }
    }
    return { frames: shown, withCard, hiddenWithCard, hiddenAlone, faults: [...out], fromBar, fromCard, fromSpeech };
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
      test(`level 12: "${WORD}" in the loss shows whole, clear of the top bar and the card, at ${size.width} by ${size.height}, ${how}`, async ({ page }) => {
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
          if (sessionStorage.getItem('cuckoo-seeded')) return;
          localStorage.setItem('riddle-games:level:v1', v);
          sessionStorage.setItem('cuckoo-seeded', '1');
        }, JSON.stringify(save));
        await page.goto(`?debug&quality=low#/level/${level.id}`);
        await waitForSession(page, level.id);
        await passRulesCard(page, level.title);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, path.length - 1);
        await page.waitForTimeout(1500);
        // From here the page's clock moves only as the test steps it. (A little ahead: by the time the pause is asked
        // for, a busy page's clock has moved on.)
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
        const shots = join(test.info().project.outputDir, 'cuckoo');
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: join(shots, `${size.width}x${size.height}-${t.name}${reduce ? '-reduce' : ''}.png`) });
        const what = `level 12 at ${size.width} by ${size.height}, ${how}: "${WORD}"`;
        test.info().annotations.push({ type: 'cuckoo', description: `${read.frames} frames read shown, ${read.withCard} with the card up; hidden ${read.hiddenAlone} before the card, ${read.hiddenWithCard} with it; least room ${read.fromBar.toFixed(1)} px from the top bar, ${read.fromCard.toFixed(1)} px from the card, ${read.fromSpeech.toFixed(1)} px from a speech bubble` });
        expect(read.frames, `${what}: frames read with the word shown`).toBeGreaterThanOrEqual(MIN_FRAMES);
        expect(read.faults, what).toEqual([]);
        expect(read.hiddenAlone, `${what}: frames hidden before the card (only until its size is known)`).toBeLessThanOrEqual(MOST_HIDDEN);
        if (HIDES_UNDER_CARD(size, t.name)) {
          expect(read.withCard + read.hiddenWithCard, `${what}: frames read with the card up`).toBeGreaterThanOrEqual(MIN_WITH_CARD);
        } else {
          expect(read.withCard, `${what}: frames read with the word shown and the card up`).toBeGreaterThanOrEqual(MIN_WITH_CARD);
          expect(read.hiddenWithCard, `${what}: frames hidden as the card springs in`).toBeLessThanOrEqual(MOST_HIDDEN);
        }
      });
    }
