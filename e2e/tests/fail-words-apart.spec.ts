import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Speech bubbles and comic words keep apart and wholly on the screen through a loss, at iPhone and iPad sizes held
 * sideways. Three places where they didn't (iPad replay and by-eye looks of 7 December, measured again here):
 * - level 5, Restart from the dark: for a drawing or two the explorers' words were still up while the camera glided
 *   home, and met ("My glasses! Oh wait…" on "Is it bedtime?" at 1024 by 768);
 * - level 14, the splash loss: the frog's "Blub!" lay 12 pixels into "SPLOOSH!" at 1024 by 768;
 * - levels 18 and 27: the ducklings' "hee hee!" was drawn wholly off the right edge on both iPads.
 *
 * Each level is opened one move before its loss (a save, as an Undo after the loss leaves it), and the last move is
 * played with Redo. Every drawing from then on is read in the page, until the "Oh no!" card has been up 3 seconds,
 * or 2 seconds after a Restart: every bubble ([data-speech]) and comic word, as drawn, must keep MIN_GAP pixels from
 * every other, and lie wholly on the screen. A bubble is judged once it has popped in: as it pops it swells past its
 * size for a third of a second. Sizes are set in the test, on the `iphone-landscape` project only. Level 5's
 * Restart from the dark is played on a stepped clock (see CASES).
 *
 * Level 14 is also played at the largest text size, where the comic words grow by half and the bubbles twice: there
 * "Blub!" ran into "SPLOOSH!" at every size up to 1024 by 768, as "SPLOOSH!"'s reach was still worked out at the
 * standard size.
 *
 * Level 14 is played with Reduce Motion on as well. There the scene's clock stands still, and the bubbles, which
 * told one frame from the next by that clock, were lifted apart once at most: "*yaaawn*" lay on "Zzz…" at 667 by 375
 * and 852 by 393, at the standard and the largest text size. The two are up for only 1.3 s before the frog slips,
 * and drawn in software a play could pass having drawn them together popped in once or never, so not having looked.
 * So in those cases, from the last move on, the page's clock moves only as the test steps it, 16 ms a step (one frame
 * of a device drawing 60 a second), and every frame is read, however slowly this machine draws it, as the speech
 * bubbles check does (speech-bubbles-larger-text.spec.ts). Those cases pass only once both bubbles have been read
 * popped in, in one and the same drawing, and measured against each other, on at least MIN_TOGETHER frames, with
 * MIN_ROOM_TOGETHER pixels between them on every one.
 *
 * Stepped so, React's work after a render (its effects, where a bubble joins the bubbles that keep apart) always ran
 * before the next frame, and the code before the Reduce Motion fix happened to lift "*yaaawn*" and "Zzz…" apart
 * that once at the standard text size: the test passed on it there. Played in real time it didn't: a frame was drawn
 * before those effects in 7 of 10 plays, the two never moved apart, and lay 23 to 24 pixels into each other at 667 by
 * 375 and 852 by 393. So in those cases React's own scheduling (its setImmediate, the first it looks for) waits one
 * frame of the stepped clock, from the last move on: a frame is drawn between every render and its effects, as on a
 * phone that draws while React is still busy, every time (reactOneFrameLate).
 *
 * Level 5's Restart from the dark is also judged on the words in the dark themselves. They belong to the run in which
 * the torch died, and must be gone in the very drawing in which the Restart is drawn: the first in which the torch
 * clock shows less than its whole time again (wordsAfterRestart). Before the fix of 10 December they were not: the
 * dark was on while `darkIn` held anything (`darkIn !== null`), and an effect cleared it after the Restart's render,
 * so on a phone a drawing came between, with the words still up. The meeting check above passed on that code at every
 * size, and also with the clearing put off by 400 ms: while the dark is on the camera holds, so words left up don't
 * meet. Stepped, an effect always ran before the next frame, so from the Restart on React's scheduling waits one frame
 * of the stepped clock, as in the `together` cases (reactOneFrameLate). Played so, the code before the fix drew the
 * words in 6 drawings with the clock turned back, and with the clearing put off 400 ms in 26, at every size.
 */

const SIZES = [
  { width: 667, height: 375 },
  { width: 852, height: 393 },
  { width: 956, height: 440 },
  { width: 1024, height: 768 },
  { width: 1366, height: 1024 },
];
/** Bubbles keep 6 pixels (Bubble.tsx); read from the drawn boxes, 1 pixel is enough to say they don't touch. */
const MIN_GAP = 1;
/**
 * The least room between the `together` bubbles, measured against each other, in pixels: the game keeps 6, less what
 * rounding and the pop-in's last frames take (5.2 px read at the least). 1 pixel let through the code before the
 * Reduce Motion fix at 852 by 393 at the largest text size, where, stepped before React waited a frame, it kept
 * "*yaaawn*" and "Zzz…" only 1.9 pixels apart.
 */
const MIN_ROOM_TOGETHER = 4;
/** One frame of a device that draws 60 a second, in ms. */
const FRAME_MS = 16;
/** The most the test steps the clock after the last move: the hop (MOVE_MS, about 1.1 s) and the yawn (1.3 s), and some. */
const MOST_MS = 4000;
/**
 * The least number of frames on which `together` must be read, popped in, side by side: the yawn lasts 1.3 s, some 80
 * frames, and the pop-in, run in real time, takes a few of them (79 were read at each iPhone size).
 */
const MIN_TOGETHER = 40;
/**
 * The most the test steps the clock after level 5's last move, waiting for the four words in the dark: the "Oh no!"
 * card, which hides them, comes at the latest the longest crossing (MOVE_MS, about 3.4 s) and 2.8 s after the move.
 */
const MOST_DARK_MS = 8000;

/**
 * Level 5's Restart from the dark is played on the page's clock stepped 16 ms a step from the last move on, as the
 * `together` cases are, and every frame is read. In real time it hung on this machine's drawing speed: the dark (and
 * the four words in it) and the "Oh no!" card, which hides them, come on timers, 2.8 s or more apart, but drawn in
 * software a large screen gets five drawings a second or fewer, each word pops in a drawing after the last, and the
 * first drawing in the dark takes most of a second. At 1366 by 1024 the card was up before one drawing showed all four
 * popped in, so that size was left out; at 1024 by 768 it timed out the same way on a slower or busier machine, 5
 * times of 5. Stepped, the timers wait for the drawings, and both sizes are played. From the Restart on, React waits
 * a frame of the stepped clock (reactOneFrameLate), for the 2 seconds read after it.
 */
const CASES: { id: string; restartAfterMs?: number; largest?: boolean; reduce?: boolean; together?: string[] }[] = [
  { id: 'bridge-and-torch', restartAfterMs: 300 },
  { id: 'firefly-lanterns' },
  { id: 'firefly-lanterns', largest: true },
  { id: 'firefly-lanterns', reduce: true, together: ['*yaaawn*', 'Zzz…'] },
  { id: 'firefly-lanterns', largest: true, reduce: true, together: ['*yaaawn*', 'Zzz…'] },
  { id: 'log-jam' },
  { id: 'timber-tangle' },
];

/**
 * Before the game loads: React's scheduler takes `setImmediate` for its work where there is one. Until
 * `__reactOneFrameLate` is set, it runs at once, by a MessageChannel, as React's scheduler does without it; from then
 * on it waits FRAME_MS on the page's clock, which the test steps, so the next frame is always drawn first.
 */
function reactOneFrameLate(page: Page) {
  return page.addInitScript((frameMs) => {
    const w = window as unknown as { setImmediate: (run: () => void) => void; __reactOneFrameLate?: boolean };
    const waiting: (() => void)[] = [];
    const channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
    w.setImmediate = (run) => {
      if (w.__reactOneFrameLate) setTimeout(run, frameMs);
      else {
        waiting.push(run);
        channel.port2.postMessage(null);
      }
    };
  }, FRAME_MS);
}

/** One drawing, as read: see `startReading`. */
type Drawing = { t: number; items: { k: string; l: number; t: number; r: number; b: number }[]; dark: number; clockBack: boolean | null };

/**
 * Starts reading every drawing: each bubble's and comic word's box, as drawn; and on level 5, how many of the words in
 * the dark are drawn, and whether the torch clock has gone back from its whole time.
 */
function startReading(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __words: Drawing[]; __reading: boolean };
    w.__words = [];
    w.__reading = true;
    const read = () => {
      if (!w.__reading) return;
      const items: (typeof w.__words)[number]['items'] = [];
      const add = (el: Element, popping: boolean) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || popping || getComputedStyle(el).visibility === 'hidden') return;
        items.push({ k: `"${(el.firstChild?.textContent ?? el.textContent ?? '').trim()}"`, l: r.left, t: r.top, r: r.right, b: r.bottom });
      };
      document.querySelectorAll('[data-speech]').forEach((el) => add(el, el.getAnimations().some((a) => a.playState === 'running')));
      document.querySelectorAll('div[style*="text-stroke"]').forEach((el) => add(el, false));
      // Level 5: the explorers' words in the dark drawn, popping in or not, and whether the torch clock shows less
      // than its whole time (it shows all of it from the moment the torch dies until a Restart or an Undo).
      const dark = [...document.querySelectorAll('[data-dark-words]')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 1 && r.height >= 1 && getComputedStyle(el).visibility !== 'hidden';
      }).length;
      const shown = /(\d+) of (\d+)/.exec(document.querySelector('[data-testid="torch-clock"]')?.getAttribute('aria-label') ?? '');
      w.__words.push({ t: performance.now(), items, dark, clockBack: shown ? Number(shown[1]) < Number(shown[2]) : null });
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  });
}

/** Whether `words` have been read together popped in, and are all gone from the page since. */
function readAndGone(page: Page, words: string[]) {
  return page.evaluate((texts) => {
    const w = window as unknown as { __words: { items: { k: string }[] }[] };
    const keys = texts.map((t) => `"${t}"`);
    const read = w.__words.some((d) => keys.every((k) => d.items.some((i) => i.k === k)));
    return read && ![...document.querySelectorAll('[data-speech]')].some((e) => texts.includes(e.textContent?.trim() ?? ''));
  }, words);
}

/**
 * Of the drawings read from `from` on: how many show the torch clock turned back (the Restart drawn), and how many of
 * those still show any of the explorers' words in the dark, with the first such drawing's number counted from `from`.
 * The words belong to the dark alone, and the dark to the run in which the torch died: they must be gone in the very
 * drawing in which the Restart is drawn. Left up there, the camera's glide home carried them into each other.
 */
function wordsAfterRestart(page: Page, from: number) {
  return page.evaluate((start) => {
    const drawn = (window as unknown as { __words: { dark: number; clockBack: boolean | null }[] }).__words.slice(start);
    const back = drawn.filter((d) => d.clockBack);
    const first = drawn.findIndex((d) => d.clockBack && d.dark > 0);
    return { clockBack: back.length, withWords: back.filter((d) => d.dark > 0).length, first };
  }, from);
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

/**
 * Stops reading, and gives every pair that met and every word that left the screen, with how many drawings were read.
 * `together`: words also measured against each other, in every drawing where all of them were read; `measured` is how
 * many such drawings there were, and `closest` the least room found between two of them, in pixels.
 */
function faultsRead(page: Page, together: string[] = []) {
  return page.evaluate(({ gap, keys }) => {
    const w = window as unknown as { __words: { items: { k: string; l: number; t: number; r: number; b: number }[] }[]; __reading: boolean };
    w.__reading = false;
    const out = new Set<string>();
    let measured = 0;
    let closest = Infinity;
    for (const { items } of w.__words) {
      const both = keys.map((k) => items.find((i) => i.k === k));
      if (keys.length > 1 && both.every(Boolean)) {
        measured++;
        for (const [i, a] of both.entries())
          for (const b of both.slice(i + 1)) closest = Math.min(closest, Math.max(Math.max(a!.l, b!.l) - Math.min(a!.r, b!.r), Math.max(a!.t, b!.t) - Math.min(a!.b, b!.b)));
      }
      for (const [i, a] of items.entries()) {
        for (const b of items.slice(i + 1)) {
          const apart = Math.max(Math.max(a.l, b.l) - Math.min(a.r, b.r), Math.max(a.t, b.t) - Math.min(a.b, b.b));
          if (apart < gap) out.add(`${a.k} meets ${b.k}`);
        }
        if (a.l < 0 || a.t < 0 || a.r > innerWidth || a.b > innerHeight) out.add(`${a.k} leaves the screen`);
      }
    }
    return { faults: [...out], drawings: w.__words.length, words: new Set(w.__words.flatMap((d) => d.items.map((i) => i.k))).size, measured, closest };
  }, { gap: MIN_GAP, keys: together.map((t) => `"${t}"`) });
}

for (const c of CASES) {
  const level = LEVELS.find((l) => l.id === c.id)!;
  for (const size of SIZES) {
    const textSize = `${c.largest ? ' at the largest text size' : ''}${c.reduce ? ' with Reduce Motion' : ''}`;
    test(`level ${level.number}: words in the loss${c.restartAfterMs != null ? ', and Restart from the dark,' : ''} keep apart and on the screen${textSize} at ${size.width} by ${size.height}`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
      await page.setViewportSize(size);
      // The page's clock is stepped from the last move on (see `stepped`).
      const stepped = !!c.together || c.restartAfterMs != null;
      if (stepped) await page.clock.install();
      if (c.together || c.restartAfterMs != null) await reactOneFrameLate(page);
      if (c.reduce) await page.emulateMedia({ reducedMotion: 'reduce' });
      if (c.largest) await setSystemBodySize(page, SYSTEM_BODY.ax5);
      const rules = await levelRules(level.dir);
      const path = lossPath(rules) as unknown[];
      let at = rules.initialState;
      for (const m of path.slice(0, -1)) at = rules.apply(at, m as never);
      const save = { format: 1, level: level.id, start: rules.key(rules.initialState), moves: path.slice(0, -1), undone: path.slice(-1), hints: 0, at: rules.key(at) };
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      // The level opens one move before its loss, once: a later load of the page keeps what the game saved.
      await page.addInitScript((v) => {
        if (sessionStorage.getItem('fail-words-seeded')) return;
        localStorage.setItem('riddle-games:level:v1', v);
        sessionStorage.setItem('fail-words-seeded', '1');
      }, JSON.stringify(save));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, path.length - 1);
      await page.waitForTimeout(1500);
      if (stepped) {
        // From here the page's clock moves only as the test steps it. (A little ahead: by the time the pause is asked
        // for, a busy page's clock has moved on.)
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2000);
        await timelineCaughtUp(page);
        if (c.together) await page.evaluate(() => void ((window as unknown as { __reactOneFrameLate: boolean }).__reactOneFrameLate = true));
      }
      await startReading(page);
      await page.evaluate(() => window.__riddle!.getState().redo());
      if (c.together) {
        let gone = false;
        for (let ms = 0; ms < MOST_MS && !gone; ms += FRAME_MS) {
          await page.clock.runFor(FRAME_MS);
          // The scene's work between frames that is not React's runs on the real clock.
          await page.waitForTimeout(5);
          if (ms % (10 * FRAME_MS) === 0) gone = await readAndGone(page, c.together);
        }
        await page.evaluate(() => void ((window as unknown as { __reactOneFrameLate: boolean }).__reactOneFrameLate = false));
        await page.clock.resume();
      }
      if (c.restartAfterMs != null) {
        // One frame on the stepped clock (FRAME_MS), with the scene's work between frames that runs on the real clock.
        const frame = async () => {
          await page.clock.runFor(FRAME_MS);
          await page.waitForTimeout(5);
        };
        // Once all four words have been drawn popped in, and before the "Oh no!" card, which hides them: a Restart
        // from the dark. Every frame up to then is read.
        let dark: 'all four' | 'card' | undefined;
        for (let ms = 0; ms < MOST_DARK_MS && !dark; ms += FRAME_MS) {
          await frame();
          dark = await page.evaluate(() => {
            const w = window as unknown as { __words: { items: unknown[] }[] };
            if (w.__words.some((d) => d.items.length === 4)) return 'all four';
            return document.querySelector('[role="dialog"][aria-label="Oh no!"]') ? 'card' : undefined;
          });
        }
        expect(dark, `level ${level.number} at ${size.width} by ${size.height}: the four words in the dark drawn popped in, before the "Oh no!" card`).toBe('all four');
        for (let ms = 0; ms < c.restartAfterMs; ms += FRAME_MS) await frame();
        // The drawings read from here on are all drawn after the Restart was asked for.
        const restartFrom = await page.evaluate(() => {
          (window as unknown as { __reactOneFrameLate: boolean }).__reactOneFrameLate = true;
          window.__riddle!.getState().restart();
          return (window as unknown as { __words: unknown[] }).__words.length;
        });
        for (let ms = 0; ms < 2000; ms += FRAME_MS) await frame();
        await page.evaluate(() => void ((window as unknown as { __reactOneFrameLate: boolean }).__reactOneFrameLate = false));
        await page.clock.resume();
        const after = await wordsAfterRestart(page, restartFrom);
        const what = `level ${level.number} at ${size.width} by ${size.height}, after Restart from the dark`;
        expect(after.clockBack, `${what}: drawings with the torch clock turned back`).toBeGreaterThan(0);
        expect(after.withWords, `${what}: drawings with the torch clock turned back and the words in the dark still up (first at frame ${after.first} after Restart)`).toBe(0);
      } else {
        await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
        await page.waitForTimeout(3000);
      }
      const read = await faultsRead(page, c.together);
      expect(read.words, 'the words of the loss were read').toBeGreaterThan(0);
      if (c.together) {
        const what = `${c.together.join(' and ')}${textSize} at ${size.width} by ${size.height}`;
        test.info().annotations.push({ type: 'measured together', description: `${read.measured} drawings, least room ${read.closest} px` });
        expect(read.measured, `${what}: frames drawn popped in, together, and measured against each other`).toBeGreaterThanOrEqual(MIN_TOGETHER);
        expect(read.closest, `${what}: the least room between them`).toBeGreaterThanOrEqual(MIN_ROOM_TOGETHER);
      }
      expect(read.faults, `level ${level.number}${textSize} at ${size.width} by ${size.height}: words that meet or leave the screen`).toEqual([]);
    });
  }
}
