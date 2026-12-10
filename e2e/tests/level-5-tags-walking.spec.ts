import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { EXPLORERS, MINUTES, NAMES } from '../../levels/05-bridge-and-torch/src/rules';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 5 (Bridge and Torch): the explorers' name tags stay apart while explorers walk, and hold still while nobody
 * moves.
 *
 * Up to the first update, the tags could lie over each other for a frame or two while explorers walked (3 to 10 frames
 * of each win, at every size; up to 21 pixels deep on an iPad). Each tag was measured where its <Html> had put it on the
 * frame before, and the walkers had moved on since, by up to 20 pixels on a slow phone or a large iPad: tags placed
 * clear of each other were drawn on each other. Now they are measured once the frame is drawn, and a tag that slides
 * to a new place goes straight there where the slide would cross another (`slideLabels` in the level's
 * `labelSpread.ts`).
 *
 * Each test plays the level's shortest win through the debug hook at the size it names (on the `iphone-landscape`
 * project only), and reads every frame.
 */

const level = LEVELS.find((l) => l.id === 'bridge-and-torch')!;
const SPOKEN = Object.fromEntries(EXPLORERS.map((e) => [e, `${NAMES[e]}, ${MINUTES[e]} ${MINUTES[e] === 1 ? 'minute' : 'minutes'}`]));

const SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 956, height: 440, name: 'iPhone Pro Max' },
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch' },
  { width: 667, height: 375, name: 'iPhone SE', largest: true },
  { width: 1133, height: 744, name: 'iPad mini', largest: true },
];

async function open(page: Page, size: { width: number; height: number }, largest = false) {
  await page.setViewportSize(size);
  if (largest) await setSystemBodySize(page, SYSTEM_BODY.ax5);
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 4).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  if (largest) await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
  await passRulesCard(page, level.title);
  await expect(page.getByTestId('torch-clock')).toBeVisible();
}

/** Plays a crossing through the debug hook and waits until the game takes taps again. */
async function cross(page: Page, move: unknown) {
  await page.evaluate((m) => window.__riddle!.getState().play(m as never), move);
  await expect.poll(() => page.evaluate(() => window.__riddle!.getState().busy), { timeout: 30_000 }).toBe(false);
}

/** In the page: where every tag is drawn now (its pill, not its touch area), with the tags that are hidden left out. */
const READ_TAGS = (spoken: Record<string, string>) => {
  (window as any).__tags = () => {
    const out: { who: string; l: number; t: number; r: number; b: number }[] = [];
    for (const [who, n] of Object.entries(spoken)) {
      const pill = document.querySelector<HTMLElement>(`button[aria-label="${n}"] > div`);
      if (!pill || pill.closest('[data-off]')) continue;
      const r = pill.getBoundingClientRect();
      if (r.width > 1) out.push({ who, l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    return out;
  };
};

for (const size of SIZES)
  test(`level 5: name tags never touch while explorers walk at ${size.width} by ${size.height} (${size.name}${size.largest ? ', largest text' : ''})`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await open(page, size, size.largest);
    await page.evaluate(READ_TAGS, SPOKEN);
    // Every frame: the closest two tags, and every frame in which two of them touch.
    await page.evaluate(() => {
      const w = window as any;
      const rec = { frames: 0, busyFrames: 0, closest: Infinity, touching: [] as string[] };
      w.__walk = rec;
      const frame = () => {
        const busy = !!window.__riddle!.getState().busy;
        const tags = w.__tags();
        rec.frames++;
        if (busy) rec.busyFrames++;
        for (const [i, a] of tags.entries())
          for (const c of tags.slice(i + 1)) {
            const gap = Math.max(Math.max(a.l, c.l) - Math.min(a.r, c.r), Math.max(a.t, c.t) - Math.min(a.b, c.b));
            rec.closest = Math.min(rec.closest, gap);
            if (gap < 1 && rec.touching.length < 20) rec.touching.push(`${a.who}'s and ${c.who}'s tags ${gap < 0 ? `overlap by ${(-gap).toFixed(1)} px` : 'touch'}${busy ? ' while walking' : ''}`);
          }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    for (const move of level.moves) {
      await cross(page, move);
      // The walkers step off and their tags settle.
      await page.waitForTimeout(1200);
    }
    expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('won');
    const rec = await page.evaluate(() => (window as any).__walk);
    console.log(`level 5 at ${size.width} by ${size.height}${size.largest ? ', largest text' : ''}: ${rec.frames} frames read, ${rec.busyFrames} while walking, closest tags ${rec.closest.toFixed(1)} px apart`);
    // Every crossing was seen, frame by frame (a software-drawn iPad Pro draws about 30 frames of walking in a win).
    expect(rec.busyFrames, 'frames read while explorers walked').toBeGreaterThan(20);
    expect(rec.touching).toEqual([]);
  });

/** How long the tags are watched while nobody moves. */
const STILL_MS = 10_000;
/**
 * Before the watch, the camera's fly-in, or the walkers' step off the bridge, and the tags' slide to their places
 * end: the tags count as settled once none has moved for this long and this many frames on end. The game takes taps
 * again before the walkers are off the bridge, and their step off lasts a set time, not a set number of frames: drawn
 * in software at 1376 by 1032 with the largest text on a loaded machine (2 to 3 frames a second), the last tag came to
 * rest 2.6 s after that, so a fixed 2.5 s wait sometimes watched the end of the step off.
 */
const SETTLE_MS = 1500;
const SETTLE_FRAMES = 6;
/** The longest wait for the tags to settle. Tags that never settle are not waited out: the watch then finds them moving. */
const SETTLE_MAX_MS = 20_000;
const STILL_SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch', largest: true },
];
for (const size of STILL_SIZES)
  test(`level 5: name tags hold still while nobody moves at ${size.width} by ${size.height} (${size.name}${size.largest ? ', largest text' : ''})`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await open(page, size, size.largest);
    await page.evaluate(READ_TAGS, SPOKEN);
    const still = async (where: string) => {
      const settle = await page.evaluate(
        async ([quietMs, quietFrames, maxMs]) => {
          const w = window as any;
          const key = () => w.__tags().map((t: any) => `${t.who}:${t.l.toFixed(1)},${t.t.toFixed(1)}`).join(';');
          const start = performance.now();
          let last = key();
          let quietSince = start;
          let quiet = 0;
          return new Promise<{ settled: boolean; ms: number }>((done) => {
            const frame = () => {
              const now = performance.now();
              const tags = key();
              if (tags !== last) {
                last = tags;
                quietSince = now;
                quiet = 0;
              } else quiet++;
              if (quiet >= quietFrames && now - quietSince >= quietMs) done({ settled: true, ms: Math.round(now - start) });
              else if (now - start >= maxMs) done({ settled: false, ms: Math.round(now - start) });
              else requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
          });
        },
        [SETTLE_MS, SETTLE_FRAMES, SETTLE_MAX_MS] as const,
      );
      console.log(`level 5 at ${size.width} by ${size.height}${size.largest ? ', largest text' : ''}, ${where}: tags ${settle.settled ? 'settled' : 'still moving'} after ${settle.ms} ms`);
      const moves = await page.evaluate(async (ms) => {
        const w = window as any;
        const key = () => w.__tags().map((t: any) => `${t.who}:${t.l.toFixed(1)},${t.t.toFixed(1)}`).join(';');
        let last = key();
        let moved = 0;
        let frames = 0;
        const end = performance.now() + ms;
        await new Promise<void>((done) => {
          const frame = () => {
            const now = key();
            if (now !== last) moved++;
            last = now;
            frames++;
            if (performance.now() < end) requestAnimationFrame(frame);
            else done();
          };
          requestAnimationFrame(frame);
        });
        return { moved, frames, tags: w.__tags().length };
      }, STILL_MS);
      expect(moves.tags, `${where}: tags shown`).toBe(4);
      expect(moves.frames, `${where}: frames read`).toBeGreaterThan(5);
      expect(moves.moved, `${where}: tag moves in ${STILL_MS / 1000} s with nobody moving`).toBe(0);
    };
    await still('at the start');
    for (const move of level.moves.slice(0, 4)) await cross(page, move);
    await still('after the fourth crossing');
  });
