import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { isDone, makeRules, type Move, type State } from '../../levels/16-firefly-jars/src/rules';
import { START as START_16, PATIENCE as PATIENCE_16 } from '../../levels/16-firefly-jars/src/rules';
import { START as START_25, PATIENCE as PATIENCE_25 } from '../../levels/25-firefly-rainbow/src/rules';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, playMove, test, waitForSession } from './fixtures';

/**
 * The firefly jars' cheer, "Full jar of hearts!", that pops up over a jar the moment it is filled with one kind (levels
 * 16 and 25, which share the scene): whole on the screen and clear of the shell's bars and buttons, over every jar, at
 * the standard text size and at the largest.
 *
 * Grown with the player's text size (docs/larger-text.md), the cheer over level 25's right-hand jars ran past the right
 * edge of a small iPhone held sideways (667 by 375) and lay over the top bar's HD, sound and rules buttons, for the
 * second and a half it shows. The scene words check (scene-words-larger-text.spec.ts) reads the scene at set times
 * after a move, and never met it.
 *
 * So, as the speech bubbles check does (speech-bubbles-larger-text.spec.ts), from the move that fills the jar on, the
 * page's clock moves only as the test steps it, 16 ms a step, one frame of a device drawing 60 a second, and a
 * recorder in the page reads the cheer on every one of those frames, however slowly this machine draws them. Frames of
 * its pop-in (POP_MS) are not read: it grows from nothing there. From then on, on no frame may it:
 *
 * - lie under the shell's bars and buttons (the top bar's panels and buttons, the undo column, Hint);
 * - run off the screen, or into its safe area.
 *
 * For each jar, the shortest way from the level's start whose last move fills that jar (and neither wins nor loses
 * the level, when the cheer is not shown) is found from the level's own rules, played through the debug hook, the
 * last move frame by frame; then the level starts again for the next jar. A jar whose cheer is never read is a fault.
 *
 * Run on each iPhone project at its own size, with its safe area, and on `iphone-landscape` once more at an iPad's
 * smallest size held sideways (1024 by 768).
 */

/** The safe area that each screen gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  852: { left: 59, right: 59, bottom: 21 },
  956: { left: 62, right: 62, bottom: 21 },
  1024: { left: 0, right: 0, bottom: 0 },
};

const IPAD = { width: 1024, height: 768 };

/** The pill's pop-in, in ms of the page's clock (Overlay.tsx: `ff-pop .35s`). Its frames are not read. */
const POP_MS = 350;

/** One frame of a device that draws 60 a second, in ms. */
const FRAME_MS = 16;

/** The most the test steps the clock after the filling move, in ms: the flight (1 s) and the cheer (1.4 s). */
const MOST_MS = 6000;

/** The cheer's words (Scene.tsx, JarDonePop). */
const CHEER = /^Full jar of \w+s!$/;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** One cheer as the recorder saw it, from the moment it was put in the page until it went. */
interface Seen {
  text: string;
  at: number;
  /** Frames read after its pop-in. */
  frames: number;
  lastBox: Box | null;
  /** On those frames: what of the shell's bars and buttons it lay under, and how often; how often it ran off the screen or into its safe area. */
  under: Record<string, number>;
  offScreen: number;
  inSafeArea: number;
}

declare global {
  interface Window {
    __cheers?: Seen[];
    /** How many cheers the page holds on the last frame read. */
    __cheersNow?: number;
  }
}

const SIZES = [
  { name: 'standard', body: SYSTEM_BODY.standard, growth: 1 },
  { name: 'largest', body: SYSTEM_BODY.ax5, growth: 2 },
] as const;

const CASES = [
  { number: 16, start: START_16, patience: PATIENCE_16 },
  { number: 25, start: START_25, patience: PATIENCE_25 },
];

/** For each jar, the shortest moves from the start whose last fills that jar, with the level still playing after it. */
function fillEachJar(start: State['jars'], patience: number): Move[][] {
  const rules = makeRules(start, patience);
  return start.map((_, jar) => {
    const seen = new Set<string>();
    let row: { s: State; moves: Move[] }[] = [{ s: rules.initialState, moves: [] }];
    while (row.length) {
      const next: typeof row = [];
      for (const { s, moves } of row) {
        for (const m of rules.legalMoves(s)) {
          const n = rules.apply(s, m);
          const key = n.jars.map((j) => j.join(',')).join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          if (rules.status(n).kind !== 'playing') continue;
          if (m.to === jar && isDone(n.jars[jar]) && !isDone(s.jars[jar])) return [...moves, m];
          next.push({ s: n, moves: [...moves, m] });
        }
      }
      row = next;
    }
    throw new Error(`no way found to fill jar ${jar + 1}`);
  });
}

/**
 * Puts the recorder in the page, before the game's own scripts: it notes each cheer (the element holding the words
 * CHEER) as it comes, and reads it on every animation frame, after the scene has placed it on that frame.
 */
async function recordCheers(page: Page) {
  await page.addInitScript(
    ({ popMs, cheer }) => {
      const re = new RegExp(cheer);
      const seen = new WeakMap<Element, Seen>();
      window.__cheers = [];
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
      /** The safe area, as the page's env(safe-area-inset-*) gives it. */
      let probe: HTMLElement | null = null;
      const safe = () => {
        if (!probe || !probe.isConnected) {
          probe = document.createElement('div');
          probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
          document.body.append(probe);
        }
        const c = getComputedStyle(probe);
        return { left: parseFloat(c.paddingLeft) || 0, right: parseFloat(c.paddingRight) || 0, bottom: parseFloat(c.paddingBottom) || 0 };
      };
      /** An element's own words, without its children's (the pill's emoji, its style sheet). */
      const words = (el: Element) => [...el.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE).map((c) => c.textContent).join('').trim();
      /** The cheers in the page now: the element that holds each text node of the cheer's words. */
      const cheers = (scene: Element) => {
        const out: HTMLElement[] = [];
        const walker = document.createTreeWalker(scene, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement;
          if (!el || el.closest('style')) continue;
          // The pill holds an emoji's span, then its words: its words alone are read.
          if (re.test(words(el)) && !out.includes(el)) out.push(el);
        }
        return out;
      };
      /** The shell's bars and buttons, outside the scene's layer and any card, as the scene words check reads them. */
      const hud = (scene: Element) => {
        const out: { name: string; box: B }[] = [];
        for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
          if (scene.contains(e) || e.closest('[role="dialog"], [data-testid="hint-toast"]')) continue;
          const r = e.getBoundingClientRect();
          if (r.width < 8 || r.height < 8 || !shown(e)) continue;
          const inBar = !!e.closest('[data-top-bar]');
          out.push({ name: `${inBar ? 'the top bar: ' : ''}${short(e.getAttribute('aria-label') || e.textContent || e.tagName)}`, box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
        }
        return out;
      };
      const frame = () => {
        // The next frame, asked for after this one has run: after the scene's own frame step has asked for its.
        setTimeout(() => requestAnimationFrame(frame), 0);
        const canvas = document.querySelector('canvas');
        const scene = canvas?.parentElement?.parentElement;
        if (!scene) return;
        let bars: ReturnType<typeof hud> | null = null;
        const now = cheers(scene);
        window.__cheersNow = now.length;
        for (const el of now) {
          let s = seen.get(el);
          if (!s) {
            s = { text: words(el), at: performance.now(), frames: 0, lastBox: null, under: {}, offScreen: 0, inSafeArea: 0 };
            seen.set(el, s);
            window.__cheers!.push(s);
          }
          if (!shown(el) || performance.now() - s.at < popMs) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          s.frames++;
          const b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          s.lastBox = b;
          bars ??= hud(scene);
          for (const h of bars) if (over(b, h.box)) s.under[h.name] = (s.under[h.name] ?? 0) + 1;
          const edge = safe();
          if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) s.offScreen++;
          else if (b.left < edge.left - 1 || b.right > innerWidth - edge.right + 1 || b.bottom > innerHeight - edge.bottom + 1) s.inSafeArea++;
        }
      };
      requestAnimationFrame(frame);
    },
    { popMs: POP_MS, cheer: CHEER.source },
  );
}

async function screenSafeArea(page: Page) {
  const safe = SAFE[page.viewportSize()!.width] ?? SAFE[667];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...safe } });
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

const where = (b: Box | null) => (b ? `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})` : 'nowhere');

/** Opens the level at the text size, fills each jar in turn, and gives what is wrong with each jar's cheer. */
async function check(page: Page, c: (typeof CASES)[number], size: (typeof SIZES)[number], at: string) {
  const level = LEVELS.find((l) => l.number === c.number)!;
  const ways = fillEachJar(c.start, c.patience);
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()));
  await setSystemBodySize(page, size.body);
  await page.goto('about:blank');
  await screenSafeArea(page);
  await page.goto(`?all&debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  // The camera's opening glide.
  await page.waitForTimeout(3000);
  const growth = await page.evaluate(() => Number(document.documentElement.dataset.textGrow ?? 1));
  const faults: string[] = [];
  const label = `level ${c.number}, ${at}, ${size.name} text`;
  if (growth !== size.growth) faults.push(`${label}: the words grow ${growth} times, not ${size.growth}`);
  const notes: string[] = [];
  let pictured = false;
  for (const [jar, moves] of ways.entries()) {
    const name = `jar ${jar + 1}`;
    for (const [i, m] of moves.slice(0, -1).entries()) await playMove(page, m, i + 1);
    // Let the last flight land, and any cheer it brought go, before the clock stops.
    await page.waitForTimeout(1800);
    // From here the page's clock moves only as the test steps it (a little ahead: a busy page's clock moves on meanwhile).
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2000);
    await timelineCaughtUp(page);
    const taken = await page.evaluate((m) => {
      window.__cheers!.length = 0;
      const session = window.__riddle!;
      const before = session.getState().moves.length;
      session.getState().play(m);
      return session.getState().moves.length === before + 1;
    }, moves[moves.length - 1]);
    expect(taken, `${label}: the move that fills ${name} was taken`).toBe(true);
    let gone = false;
    for (let ms = 0; ms < MOST_MS && !gone; ms += FRAME_MS) {
      await page.clock.runFor(FRAME_MS);
      // The scene's work between frames (React's renders, its effects) runs on the real clock.
      await page.waitForTimeout(5);
      // Until a cheer has been read after its pop-in, and none is left in the page.
      if (ms % (10 * FRAME_MS) === 0) gone = await page.evaluate(() => window.__cheers!.some((s) => s.frames > 0) && window.__cheersNow === 0);
    }
    const cheers = await page.evaluate(() => window.__cheers!);
    await page.clock.resume();
    const read = cheers.filter((s) => s.frames > 0);
    if (!read.length) faults.push(`${label}, ${name}: no cheer was read after its pop-in (seen: ${JSON.stringify(cheers.map((s) => s.text))})`);
    for (const s of read) {
      for (const [bar, n] of Object.entries(s.under)) faults.push(`${label}, ${name}: "${s.text}" (last at ${where(s.lastBox)}) lies under ${bar} on ${n} of its ${s.frames} frames`);
      if (s.offScreen) faults.push(`${label}, ${name}: "${s.text}" (last at ${where(s.lastBox)}) runs off the screen on ${s.offScreen} of its ${s.frames} frames`);
      if (s.inSafeArea) faults.push(`${label}, ${name}: "${s.text}" (last at ${where(s.lastBox)}) runs into the safe area on ${s.inSafeArea} of its ${s.frames} frames`);
      notes.push(`${name}: "${s.text}" on ${s.frames} frames, last at ${where(s.lastBox)}`);
    }
    if (faults.length && !pictured) {
      pictured = true;
      const dir = join('test-results', 'firefly-jar-cheer', test.info().project.name);
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: join(dir, `level-${c.number}-${page.viewportSize()!.width}-${size.name}.png`) });
    }
    // The next jar from the level's start.
    await page.evaluate(() => window.__riddle!.getState().restart());
    await page.waitForTimeout(1500);
  }
  test.info().annotations.push({ type: 'cheers', description: `${label}: ${notes.join('; ')}` });
  return faults;
}

for (const c of CASES) {
  for (const size of SIZES) {
    test(`level ${c.number}, ${size.name} text: every jar's "Full jar" cheer is whole on the screen and clear of the bars`, async ({ page }) => {
      test.skip(test.info().project.name.startsWith('app-'), 'website build with ?debug');
      // A jar or two a minute: each is played from the start, its last move frame by frame.
      test.slow();
      await page.clock.install();
      await recordCheers(page);
      const faults = await check(page, c, size, `at ${page.viewportSize()!.width} by ${page.viewportSize()!.height}`);
      expect(faults).toEqual([]);
    });

    test(`level ${c.number}, ${size.name} text: on an iPad at ${IPAD.width} by ${IPAD.height}, every jar's "Full jar" cheer is whole on the screen and clear of the bars`, async ({ page }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad size; once is enough');
      test.slow();
      await page.setViewportSize(IPAD);
      await page.clock.install();
      await recordCheers(page);
      const faults = await check(page, c, size, `on an iPad at ${IPAD.width} by ${IPAD.height}`);
      expect(faults).toEqual([]);
    });
  }
}
