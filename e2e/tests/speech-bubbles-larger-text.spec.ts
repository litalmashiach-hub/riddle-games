import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, test, waitForSession } from './fixtures';

/**
 * Larger Text for the speech bubbles (the shared `Bubble` of packages/props): their words grow with the player's text
 * size as the shell's reading words do (docs/larger-text.md, "Words over the scene"), and a grown bubble stays clear
 * of the shell's bars and buttons. Level 12's "Perfect balance!" over the scales once reached up under the top bar on
 * an iPad at 1024 by 768.
 *
 * A bubble shows only for a moment after a move (level 12's weighing result about 1.4 s, level 1's "GRRR!" 0.8 s). A
 * look taken at a set time after the move seldom meets one, and never at both sizes: the scene words check
 * (scene-words-larger-text.spec.ts) passed with the bubble's words stuck at the standard size. Drawn in software, as
 * here, a large screen gets few frames: on an iPad's 1366 by 1024 one every 0.4 s or so, and a bubble could come and
 * go, still waiting to pop in, between two of them.
 *
 * So from the move on, the page's clock moves only as the test steps it, 16 ms a step: each step is one frame of a
 * device drawing 60 a second, the game's own timers and animations keep their timing against it, and a recorder in
 * the page reads every bubble on every one of those frames, however slowly this machine draws them. The bubble pops in
 * from nothing (POP_MS); from then on, each frame counts:
 *
 * - its words' size, as laid out and drawn once popped in (the font size, times any scaling from what holds it);
 * - its box as drawn on that frame, and what of the shell's bars and buttons it lies under (the top bar's panels and
 *   buttons, the undo column, Hint, the first-play guide's words and its Skip button), or whether it runs off the
 *   screen.
 *
 * The browser's own fades of the shell (the guide steps aside at the first move, motion's fades, CSS animations such as
 * the bubble's pop-in) run on its animation clock, in real time, which the test's clock does not move. So from the
 * move on, the recorder holds each of them and moves it on by the page's clock on every frame (fadesOnPageClock): a
 * fade that lasts 8 s lasts 8 s of the page's clock, as on a device, and a guide that lingers over a bubble is read
 * there. Before the move the test waits for the browser's clock to reach the page's (timelineCaughtUp).
 *
 * Each case is played twice from a fresh start, at the standard text size and at the largest, with the same move, and
 * every bubble that shows at both sizes is compared:
 *
 * - At the largest its words are drawn at least 1.9 times their standard size (a reading size, under 24 px, grows
 *   twice; the bar of the scene words check).
 * - At the largest, on no frame does it lie under the shell's bars and buttons or run off the screen.
 * - The case's own bubble is read at both sizes on frames after its pop-in. A bubble never read is a fault, not a pass.
 * - For level 1 (`clearAtStandard`), at the standard size too, on no frame does a bubble lie under the bars or run off
 *   the screen: its bubbles keep clear at every size (`clearOfBars="always"`).
 *
 * The cases: level 12's first weighing (its bubble steps clear of the bars, `clearOfBars`) and level 1's losing first
 * crossing, the wolf's "GRRR!" (a bubble that stays where its speaker is, with the sheep's "!" beside it). Run on each
 * iPhone project at its own size, and on `iphone-landscape` once more at two iPad sizes held sideways (1024 by 768,
 * 1366 by 1024), one test each.
 */

/** The safe area that each screen gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  852: { left: 59, right: 59, bottom: 21 },
  956: { left: 62, right: 62, bottom: 21 },
  1024: { left: 0, right: 0, bottom: 0 },
  1366: { left: 0, right: 0, bottom: 20 },
};

const IPADS = [
  { width: 1024, height: 768 },
  { width: 1366, height: 1024 },
];

/** A reading size grows twice at the largest; a little less is allowed for rounding, as in the scene words check. */
const GROWN = 1.9;

/** The bubble's pop-in, in ms of the page's clock (Bubble.tsx: `riddle-pop .35s`). Its frames are not read. */
const POP_MS = 350;

/** One frame of a device that draws 60 a second, in ms. */
const FRAME_MS = 16;

/** The most the test steps the clock after the move, in ms, waiting for the case's bubble to show and go. */
const MOST_MS = 10_000;

interface Case {
  name: string;
  levelNumber: number;
  /** The move that brings the bubble up, from the level's start. */
  move: (levelMoves: unknown[]) => unknown;
  /** The case's own bubble's words. */
  text: RegExp;
  /** Its bubbles stay clear of the bars at the standard size too, not only grown. */
  clearAtStandard?: boolean;
}

const CASES: Case[] = [
  {
    // The vault answers the first weighing with the result that keeps the player guessing longest: the same at both sizes.
    name: "level 12's weighing result",
    levelNumber: 12,
    move: (moves) => moves[0],
    text: /^(Perfect balance!|Left side is heavier!|Right side is heavier!)$/,
  },
  {
    // The farmer takes a sheep across first: the wolf is left with the other sheep, and growls.
    name: "level 1's wolf, on a loss",
    levelNumber: 1,
    move: () => ({ passenger: 'sheepA' }),
    text: /^GRRR!$/,
    // At the top of the wolf's leap, "GRRR!" touched the move counter at the standard size too, on 3 of its 28 frames
    // at 667 by 375.
    clearAtStandard: true,
  },
];

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** One bubble as the recorder saw it, from the moment it was put in the page until it went. */
interface Seen {
  text: string;
  /** When it was put in the page, by the page's clock. */
  at: number;
  /** Frames read after its pop-in. */
  frames: number;
  /** Its words' size on those frames, in CSS pixels: the least and the most. */
  minPx: number;
  maxPx: number;
  /** Its box as drawn on the last of those frames. */
  lastBox: Box | null;
  /** On those frames: what of the shell's bars and buttons it lay under, and how often; and how often it ran off the screen. */
  under: Record<string, number>;
  offScreen: number;
}

declare global {
  interface Window {
    __bubbles?: Seen[];
    /** Set at the move: from then on the recorder moves the browser's own animations by the page's clock. */
    __fadesOnPageClock?: boolean;
    /** The browser's animations already running at the move, and the page's time of the move. */
    __beforeMove?: WeakSet<Animation>;
    __moveAt?: number;
  }
}

/**
 * Puts the recorder in the page, before the game's own scripts. It notes each speech bubble (`[data-speech]`, the
 * shared Bubble's words) as it is put in the page, and on every animation frame reads those whose pop-in is over.
 *
 * The scene places drei's <Html> bubbles, and steps them apart, in react-three-fiber's frame step: an animation frame
 * that asks for the next at its start. The recorder asks for its next frame only after its own has run (a timer
 * after it), so from then on it runs after the scene's on every frame, and reads what that frame shows.
 */
async function recordBubbles(page: Page) {
  await page.addInitScript((popMs) => {
    const seen = new WeakMap<Element, Seen>();
    window.__bubbles = [];
    type B = { left: number; top: number; right: number; bottom: number };
    const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40);
    const shown = (e: Element) => {
      for (let p: Element | null = e; p; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return false;
      }
      return true;
    };
    /** Any scaling the bubble gets from what holds it (none today): its holder's drawn width against its laid-out width. */
    const held = (el: HTMLElement) => {
      const p = el.parentElement;
      const k = p && p.offsetWidth > 0 ? p.getBoundingClientRect().width / p.offsetWidth : 1;
      // offsetWidth is a whole number of pixels: a ratio this close to 1 is no scaling.
      return Math.abs(k - 1) < 0.02 ? 1 : k;
    };
    const note = (el: HTMLElement) => {
      let s = seen.get(el);
      if (!s) {
        s = { text: short(el.textContent ?? ''), at: performance.now(), frames: 0, minPx: Infinity, maxPx: 0, lastBox: null, under: {}, offScreen: 0 };
        seen.set(el, s);
        window.__bubbles!.push(s);
      }
      return s;
    };
    /** The shell's bars and buttons, outside the scene's layer and any card, as the scene words check reads them. */
    const hud = (scene: Element | null) => {
      const out: { name: string; box: B }[] = [];
      for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
        if (scene?.contains(e) || e.closest('[role="dialog"], [data-testid="hint-toast"]')) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || !shown(e)) continue;
        const inBar = !!e.closest('[data-top-bar]');
        out.push({ name: `${inBar ? 'the top bar: ' : ''}${short(e.getAttribute('aria-label') || e.textContent || e.tagName)}`, box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
      }
      // The first-play guide's words (level 1), drawn over the scene's bubbles: their whole pill, not only its Skip button.
      const guide = document.querySelector('[data-testid="first-play-guide-say"]')?.parentElement;
      const g = guide?.getBoundingClientRect();
      if (guide && g && g.width >= 8 && g.height >= 8 && shown(guide)) out.push({ name: "the first-play guide's words", box: { left: g.left, top: g.top, right: g.right, bottom: g.bottom } });
      return out;
    };
    const added = (nodes: NodeList) => {
      for (const n of nodes) {
        if (!(n instanceof HTMLElement)) continue;
        if (n.matches('[data-speech]')) note(n);
        for (const e of n.querySelectorAll<HTMLElement>('[data-speech]')) note(e);
      }
    };
    /**
     * The browser's own animations (motion's fades, such as the first-play guide stepping aside, and CSS animations
     * and transitions), held and moved on by the page's clock: on the frame each is first met it is paused where it
     * is (not before its start: motion may date its start by the page's clock, ahead of the browser's; and, if it
     * started since the move, not further on than the page's time since the last frame), and on every frame after,
     * its time is that plus the page's time since. Past its end it is finished, so its own end runs (motion
     * then commits its last style and AnimatePresence takes the element away), as on a device at that moment.
     */
    const paced = new WeakMap<Animation, { from: number; at: number }>();
    /** Every animation met on a frame since the move, in whatever state, and the page's time of the last such frame. */
    const met = new WeakSet<Animation>();
    let lastFrameAt = -Infinity;
    const fadesOnPageClock = () => {
      const now = performance.now();
      // One not running at the move, nor met on an earlier frame, started since the later of the two.
      const fresh = now - Math.max(window.__moveAt!, lastFrameAt);
      lastFrameAt = now;
      for (const a of document.getAnimations()) {
        const isNew = !met.has(a) && !window.__beforeMove!.has(a);
        met.add(a);
        let h = paced.get(a);
        // One that the page has paused itself, or that is over, stays as it is.
        if (!h && a.playState !== 'running') continue;
        if (a.playState === 'idle' || a.playState === 'finished') continue;
        if (!h) {
          // A new one has run at most the page's time since it could have started: its own time, when first met, can carry
          // the real time that passed before this frame (1.0 to 1.35 s in 7 of 12 plays at phone sizes), and the fade
          // would end early. One that ran before the move keeps its own time.
          let from = Math.max(0, Number(a.currentTime ?? 0));
          if (isNew) from = Math.min(from, fresh);
          h = { from, at: now };
          paced.set(a, h);
        }
        const t = h.from + (now - h.at) * a.playbackRate;
        const end = a.effect?.getComputedTiming().endTime;
        if (typeof end === 'number' && Number.isFinite(end) && t >= end) {
          a.finish();
          continue;
        }
        if (a.playState !== 'paused') a.pause();
        a.currentTime = t;
      }
    };
    const watch = () => new MutationObserver((list) => list.forEach((m) => added(m.addedNodes))).observe(document.documentElement, { childList: true, subtree: true });
    if (document.documentElement) watch();
    else addEventListener('DOMContentLoaded', watch);

    const frame = () => {
      // The next frame, asked for after this one has run: after the scene's own frame step has asked for its.
      setTimeout(() => requestAnimationFrame(frame), 0);
      if (window.__fadesOnPageClock) fadesOnPageClock();
      const bubbles = document.querySelectorAll<HTMLElement>('[data-speech]');
      if (!bubbles.length) return;
      const canvas = document.querySelector('canvas');
      const scene = canvas?.parentElement?.parentElement ?? null;
      let bars: ReturnType<typeof hud> | null = null;
      for (const el of bubbles) {
        if (!el.isConnected || !shown(el)) continue;
        const s = note(el);
        if (performance.now() - s.at < popMs) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        s.frames++;
        const px = parseFloat(getComputedStyle(el).fontSize) * held(el);
        s.minPx = Math.min(s.minPx, px);
        s.maxPx = Math.max(s.maxPx, px);
        const b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        s.lastBox = b;
        bars ??= hud(scene);
        for (const h of bars) if (over(b, h.box)) s.under[h.name] = (s.under[h.name] ?? 0) + 1;
        if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) s.offScreen++;
      }
    };
    requestAnimationFrame(frame);
  }, POP_MS);
}

async function screenSafeArea(page: Page) {
  const safe = SAFE[page.viewportSize()!.width] ?? SAFE[667];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...safe } });
}

/**
 * Waits, in real time, until the browser's own animation clock has reached the page's paused clock.
 *
 * The shell's fades (motion's, such as the first-play guide stepping aside at the first move) are drawn by the
 * browser on its document timeline, which the test's clock does not move: it runs in real time from the page's
 * opening. Motion starts each such fade at the time the page's clock gives, and the page's clock does not start again
 * at a new page: in the second play, at the largest size, it was some 16 s ahead of the new page's timeline. The
 * guide's fade then waited 16 s of real time to begin, and its "Tap the wolf" stood over the wolf's "GRRR!" on every
 * stepped frame, which no player sees: at real speed the guide is gone about a second after the move, and "GRRR!"
 * shows some three seconds later. Caught up, a fade starts at the move, and from there the recorder moves it on by
 * the page's clock (fadesOnPageClock), so it ends when it would on a device.
 */
async function timelineCaughtUp(page: Page) {
  for (let waited = 0; ; waited += 250) {
    const behind = await page.evaluate(() => performance.now() - Number(document.timeline.currentTime));
    if (behind <= 0) return;
    if (waited > 120_000) throw new Error(`the browser's animation clock stayed ${Math.round(behind)} ms behind the page's`);
    await page.waitForTimeout(Math.min(250, behind + 20));
  }
}

/** Opens the case's level at the text size of `body`, plays its move frame by frame, and gives the bubbles read. */
async function play(page: Page, c: Case, body: number) {
  const level = LEVELS.find((l) => l.number === c.levelNumber)!;
  // A level left part-way is saved, and would open again where it was: start each look from nothing.
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()));
  await setSystemBodySize(page, body);
  await page.goto('about:blank');
  await screenSafeArea(page);
  await page.goto(`?all&debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  // The camera's opening glide.
  await page.waitForTimeout(3000);
  const growth = await page.evaluate(() => Number(document.documentElement.dataset.textGrow ?? 1));

  // From here the page's clock moves only as the test steps it. (A little ahead: by the time the pause is asked for, a
  // busy page's clock has moved on.)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2000);
  await timelineCaughtUp(page);
  const taken = await page.evaluate((m) => {
    window.__bubbles!.length = 0;
    window.__fadesOnPageClock = true;
    window.__beforeMove = new WeakSet(document.getAnimations());
    window.__moveAt = performance.now();
    const session = window.__riddle!;
    const before = session.getState().moves.length;
    session.getState().play(m);
    return session.getState().moves.length === before + 1;
  }, c.move(level.moves));
  expect(taken, `the move ${JSON.stringify(c.move(level.moves))} was taken`).toBe(true);
  let gone = false;
  for (let ms = 0; ms < MOST_MS && !gone; ms += FRAME_MS) {
    await page.clock.runFor(FRAME_MS);
    // The scene's work between frames (React's renders, its effects) runs on the real clock.
    await page.waitForTimeout(5);
    // Until a bubble with the case's words has been read after its pop-in, and has gone again.
    if (ms % (10 * FRAME_MS) === 0) {
      gone = await page.evaluate(
        (src) => {
          const re = new RegExp(src);
          const read = window.__bubbles!.some((b) => re.test(b.text) && b.frames > 0);
          return read && ![...document.querySelectorAll('[data-speech]')].some((e) => re.test(e.textContent?.trim() ?? ''));
        },
        c.text.source,
      );
    }
  }
  const bubbles = await page.evaluate(() => window.__bubbles!);
  await page.clock.resume();
  return { growth, bubbles };
}

const where = (b: Box | null) => (b ? `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})` : 'nowhere');

async function check(page: Page, c: Case, at: string) {
  const standard = await play(page, c, SYSTEM_BODY.standard);
  const largest = await play(page, c, SYSTEM_BODY.ax5);
  const faults: string[] = [];
  const label = `${c.name}, ${at}`;
  // The page must have taken the text size: else both plays are at the standard size, and nothing grows.
  if (standard.growth !== 1) faults.push(`${label}: the words grow ${standard.growth} times at the standard size`);
  if (largest.growth !== 2) faults.push(`${label}: the words grow ${largest.growth} times at the largest size, not 2`);
  const read = (bubbles: Seen[]) => new Map(bubbles.filter((b) => b.frames > 0).map((b) => [b.text, b]));
  const before = read(standard.bubbles);
  const after = read(largest.bubbles);
  for (const [size, seen] of [['standard', before], ['largest', after]] as const) {
    if (![...seen.keys()].some((t) => c.text.test(t))) faults.push(`${label}: at the ${size} size, no bubble saying ${c.text} was read after its pop-in (seen: ${JSON.stringify([...seen.keys()])})`);
  }
  const notes: string[] = [];
  if (c.clearAtStandard) {
    for (const [text, g] of before) {
      for (const [name, n] of Object.entries(g.under)) faults.push(`${label}: at the standard size, "${text}" (last at ${where(g.lastBox)}) lies under ${name} on ${n} of its ${g.frames} frames`);
      if (g.offScreen) faults.push(`${label}: at the standard size, "${text}" (last at ${where(g.lastBox)}) runs off the screen on ${g.offScreen} of its ${g.frames} frames`);
    }
  }
  for (const [text, g] of after) {
    const was = before.get(text);
    if (was) {
      if (g.minPx < was.maxPx * GROWN) faults.push(`${label}: "${text}" is drawn at ${g.minPx.toFixed(1)} px at the largest size, ${(g.minPx / was.maxPx).toFixed(2)} times its ${was.maxPx.toFixed(1)} px at the standard size`);
      notes.push(`"${text}" ${was.maxPx.toFixed(1)} px on ${was.frames} frames → ${g.minPx.toFixed(1)} px on ${g.frames} frames, grown at ${where(g.lastBox)}`);
    }
    for (const [name, n] of Object.entries(g.under)) faults.push(`${label}: grown, "${text}" (last at ${where(g.lastBox)}) lies under ${name} on ${n} of its ${g.frames} frames`);
    if (g.offScreen) faults.push(`${label}: grown, "${text}" (last at ${where(g.lastBox)}) runs off the screen on ${g.offScreen} of its ${g.frames} frames`);
  }
  test.info().annotations.push({ type: 'bubbles', description: `${label}: ${notes.join('; ') || 'none compared'}` });
  if (faults.length) {
    const dir = join('test-results', 'speech-bubbles', test.info().project.name);
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `level-${c.levelNumber}-${page.viewportSize()!.width}.png`) });
  }
  return faults;
}

for (const c of CASES) {
  test(`${c.name}: the speech bubbles' words grow with the text size, and stay clear of the bars`, async ({ page }) => {
    test.skip(test.info().project.name.startsWith('app-'), 'website build with ?debug');
    await page.clock.install();
    await recordBubbles(page);
    const faults = await check(page, c, `at ${page.viewportSize()!.width} by ${page.viewportSize()!.height}`);
    expect(faults).toEqual([]);
  });

  for (const size of IPADS) {
    test(`${c.name}: on an iPad at ${size.width} by ${size.height}, the speech bubbles' words grow with the text size, and stay clear of the bars`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad sizes; once is enough');
      // Drawn in software, an iPad's screen takes 0.25 to 0.45 s a frame: four plays stepped frame by frame take 3 to 5 minutes.
      test.slow();
      await page.setViewportSize(size);
      await page.clock.install();
      await recordBubbles(page);
      const faults = await check(page, c, `on an iPad at ${size.width} by ${size.height}`);
      expect(faults).toEqual([]);
    });
  }
}
