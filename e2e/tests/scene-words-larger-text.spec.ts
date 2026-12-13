import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, playMove, test, waitForSession } from './fixtures';

/**
 * Larger Text for the words a level draws over its 3D scene (docs/larger-text.md, "Words over the scene"): the name
 * tags (level 5's "Pip · 1 min"), the readouts (level 5's torch clock, level 8's flask plaques, level 12's ledger) and
 * the scene's own buttons ("Row across", "Pick 1 or 2 explorers", "Name the fake") grow with the player's text size
 * as the shell's words do, and stay whole, apart and clear of the shell's bars and buttons.
 *
 * Every level is played (a level with no words over its scene passes at once), at the standard text size and at the
 * largest, at its start and after its first two winning moves, and checked as drawn:
 *
 * - Each word over the scene that shows at both sizes is drawn twice as large at the largest (a title size, 24 points
 *   and up, half again as large), as the shell's are. Its size is read as drawn: its font size and any scaling of the
 *   element (level 8's plaques stand in the scene, scaled with it).
 * - At the largest size, no two of them lie over each other, none runs under the shell's bars and buttons (the top bar,
 *   the undo buttons, Hint) or off the screen or into its safe area, and a touch at the middle of each scene button
 *   meets that button.
 *
 * What is read here is the page as drawn: the file runs as it is against the game before the change, and fails there
 * (the words keep their sizes). Every fault along the way is gathered, so one run names them all, with a picture of the
 * first under `test-results/scene-words/<project>/`.
 *
 * Runs on the three iPhone projects (667 by 375, 852 by 393, 956 by 440), each with its safe area, and on the
 * `iphone-landscape` project once more at two iPad sizes held sideways (1024 by 768, 1366 by 1024), set in the test.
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

/** At most this many winning moves are played after the start, each followed by a look. */
const MOVES = 2;

interface Word {
  /** The text (a number alone or within a phrase) and which of its kind it is, so the same word is found at both sizes. */
  key: string;
  text: string;
  /** Its size as drawn, in CSS pixels: the font size times the element's scaling on the screen. */
  px: number;
  box: { left: number; top: number; right: number; bottom: number };
}

interface Look {
  words: Word[];
  faults: string[];
  /** Whether the words had settled when they were read (see SETTLE), and how long that took, in milliseconds. */
  settled: boolean;
  waited: number;
}

/**
 * Words are read only once they have settled: no animation that ends (a speech bubble's pop-in, a fade, a slide) is
 * still running on any of them or on what holds them, and the same words have been found, each drawn at the same size
 * (within `drift` of it, a part in 200, from one frame to the next), for this many frames in a row.
 * Read during its pop-in, level 12's "Perfect balance!" was drawn at 21.9 px from its 20 px (the pop-in overshoots), so
 * the same bubble grown, at 40.9 px, looked grown only 1.87 times (an iPad at 1024 by 768, 1 run in 8). A word under an
 * endless animation (a pulse, a wobble) never settles: it is read as before, at whatever moment it is in, and so is
 * every word if the scene has not settled within `ms`, which is noted on the test.
 */
const SETTLE = { frames: 3, ms: 8000, drift: 0.005 };

async function screenSafeArea(page: Page) {
  const safe = SAFE[page.viewportSize()!.width] ?? SAFE[667];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...safe } });
}

/** The words over the scene as drawn once they have settled (SETTLE), and at a grown size what is wrong with them. */
function look(page: Page, grown: boolean): Promise<Look> {
  return page.evaluate(
    async ({ grown, safe, settle }) => {
      const canvas = document.querySelector('canvas')!;
      // The scene's own layer: the canvas and what drei's <Html> puts beside it, in react-three-fiber's outer box.
      const scene = canvas.parentElement!.parentElement!;
      const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40);
      type B = { left: number; top: number; right: number; bottom: number };
      const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
      const shown = (e: Element) => {
        for (let p: Element | null = e; p; p = p.parentElement) {
          const c = getComputedStyle(p);
          if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return false;
        }
        return true;
      };
      type Found = { key: string; text: string; px: number; box: B; el: Element; node: Text };
      const collect = () => {
        const counts = new Map<string, number>();
        const words: Found[] = [];
        const walker = document.createTreeWalker(scene, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
          const el = n.parentElement!;
          const text = n.textContent!.trim();
          // Words alone: not a style sheet, not a lone emoji or mark (the turning toad's "!", a sleeper's "z").
          if (!text || el.closest('style') || !/\p{L}{2}|\d/u.test(text) || !shown(el)) continue;
          // Painted on a thing in the scene, part of its drawing (level 19's plaque under the picture): it keeps its size.
          if (el.closest('[data-painted]')) continue;
          // Kept for VoiceOver alone, or the refusal notes' spoken copy.
          const sr = el.closest('[aria-live]');
          if (sr && sr.getBoundingClientRect().width <= 1) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
          if (!rects.length) continue;
          const box = { left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)), right: Math.max(...rects.map((r) => r.right)), bottom: Math.max(...rects.map((r) => r.bottom)) };
          // What of it is in view: a column that scrolls (level 12's, grown) shows only part of its words at a time.
          for (let p = el.parentElement; p && p !== scene; p = p.parentElement) {
            const c = getComputedStyle(p);
            if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
            const r = p.getBoundingClientRect();
            box.left = Math.max(box.left, r.left);
            box.right = Math.min(box.right, r.right);
            box.top = Math.max(box.top, r.top);
            box.bottom = Math.min(box.bottom, r.bottom);
          }
          if (box.right - box.left < 1 || box.bottom - box.top < 1) continue;
          const html = el as HTMLElement;
          const scale = html.offsetWidth > 0 ? el.getBoundingClientRect().width / html.offsetWidth : 1;
          // A number alone is matched only with a number alone, and a number within a phrase only with one within a
          // phrase: a ledger chip "2" is not the "2" of a phrase whose number is a text node of its own (as JSX writes
          // `Weighing {n}`; level 12 once did), which stood in its place at the standard size while the ledger had not
          // yet filled in, and made the chip look grown 1.68 times (level 12 on an iPad).
          const kind = /^\d+$/.test(text) && el.textContent!.trim() !== text ? ' (in a phrase)' : '';
          const i = counts.get(text + kind) ?? 0;
          counts.set(text + kind, i + 1);
          words.push({ key: `${text}${kind} #${i + 1}`, text, px: parseFloat(getComputedStyle(el).fontSize) * scale, box, el, node: n });
        }
        return words;
      };
      // Wait, a frame at a time, until the words have settled; they are then read in that same frame, with nothing
      // run in between, so what was found settled is what is measured.
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const start = performance.now();
      let words: Found[] = [];
      let last: { key: string; px: number }[] = [];
      let still = 0;
      let settled = false;
      for (;;) {
        await frame();
        words = collect();
        // What moves each word now: animations on it or on what holds it, those that end and those that never do.
        const ending = new Set<Element>();
        const endless = new Set<Element>();
        for (const a of document.getAnimations()) {
          const target = (a.effect as KeyframeEffect | null)?.target;
          if (!(target instanceof Element) || !scene.contains(target) || !(a.pending || a.playState === 'running')) continue;
          (a.effect!.getComputedTiming().iterations === Infinity ? endless : ending).add(target);
        }
        const moved = (el: Element, by: Set<Element>) => {
          for (let p: Element | null = el; p && p !== scene; p = p.parentElement) if (by.has(p)) return true;
          return false;
        };
        const popping = words.some((w) => moved(w.el, ending));
        // A word under an endless animation counts by its key alone. A word scaled with the scene (level 8's plaques)
        // drifts by a hundredth of a pixel a frame as the scene sways: a change of up to `drift` of its size is no change.
        const sizes = words.map((w) => ({ key: w.key, px: moved(w.el, endless) ? Number.NaN : w.px }));
        const same = sizes.length === last.length && sizes.every((w, i) => w.key === last[i].key && (Number.isNaN(w.px) ? Number.isNaN(last[i].px) : Math.abs(w.px - last[i].px) <= last[i].px * settle.drift));
        still = !popping && same ? still + 1 : 0;
        last = sizes;
        if (still >= settle.frames) {
          settled = true;
          break;
        }
        if (performance.now() - start > settle.ms) break;
      }
      const faults: string[] = [];
      if (grown) {
        const over = (a: B, b: B, gap = 0) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > gap && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > gap;
        // Two words drawn over each other: a good part of a line, as the shell's own check has it (e2e/textFit.ts).
        for (let i = 0; i < words.length; i++) {
          for (let j = i + 1; j < words.length; j++) {
            const [a, b] = [words[i], words[j]];
            const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
            const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
            const line = Math.min(a.box.bottom - a.box.top, b.box.bottom - b.box.top);
            if (w > 2 && h > Math.min(line * 0.35, 6)) faults.push(`"${short(a.text)}" and "${short(b.text)}" lie over each other, ${Math.round(w)} by ${Math.round(h)}`);
          }
        }
        // The shell's bars and buttons, outside the scene's layer and any card: what the words must not run under.
        const hud: { name: string; box: B }[] = [];
        for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
          if (scene.contains(e) || e.closest('[role="dialog"], [data-testid="hint-toast"]')) continue;
          const r = e.getBoundingClientRect();
          if (r.width < 8 || r.height < 8 || !shown(e)) continue;
          hud.push({ name: short(e.getAttribute('aria-label') || e.textContent || e.tagName), box: r });
        }
        const vw = innerWidth;
        const vh = innerHeight;
        for (const w of words) {
          for (const h of hud) if (over(w.box, h.box, 1)) faults.push(`"${short(w.text)}" at ${where(w.box)} runs under ${h.name} at ${where(h.box)}`);
          if (w.box.left < -1 || w.box.top < -1 || w.box.right > vw + 1 || w.box.bottom > vh + 1) faults.push(`"${short(w.text)}" at ${where(w.box)} runs off the screen`);
          else if (w.box.left < safe.left - 1 || w.box.right > vw - safe.right + 1 || w.box.bottom > vh - safe.bottom + 1) faults.push(`"${short(w.text)}" at ${where(w.box)} runs into the safe area`);
        }
        // Each scene button that shows takes a touch at its middle.
        for (const b of scene.querySelectorAll<HTMLElement>('button')) {
          const r = b.getBoundingClientRect();
          if (r.width < 8 || r.height < 8 || !shown(b) || getComputedStyle(b).pointerEvents === 'none') continue;
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (x < 0 || y < 0 || x > vw || y > vh) {
            faults.push(`the button "${short(b.getAttribute('aria-label') || b.textContent || '')}" at ${where(r)} is off the screen`);
            continue;
          }
          const top = document.elementFromPoint(x, y);
          if (!top || !b.contains(top)) faults.push(`a touch at the middle of "${short(b.getAttribute('aria-label') || b.textContent || '')}" meets ${top ? short((top.closest('button') ?? top).getAttribute('aria-label') || top.textContent || top.tagName) : 'nothing'}`);
        }
      }
      return { words: words.map(({ key, text, px, box }) => ({ key, text, px, box })), faults, settled, waited: Math.round(performance.now() - start) };
    },
    { grown, safe: SAFE[page.viewportSize()!.width] ?? SAFE[667], settle: SETTLE },
  );
}

/** Opens the level at the text size of `body`, and looks at its start and after each of its first winning moves. */
async function play(page: Page, level: LevelCase, body: number, grown: boolean) {
  // A level left part-way is saved, and would open again where it was: start each look from nothing.
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()));
  await setSystemBodySize(page, body);
  await page.goto('about:blank');
  await screenSafeArea(page);
  await page.goto(`?all&debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  const looks: Look[] = [];
  const take = async (when: string) => {
    const l = await look(page, grown);
    if (!l.settled) test.info().annotations.push({ type: 'unsettled', description: `level ${level.number} at ${page.viewportSize()!.width} by ${page.viewportSize()!.height}, ${grown ? 'largest' : 'standard'} size, ${when}: read after ${l.waited} ms without settling` });
    looks.push(l);
  };
  // Labels come up a moment after the scene, and spread apart over a few frames.
  await page.waitForTimeout(2500);
  await take('at the start');
  for (const [i, move] of level.moves.slice(0, MOVES).entries()) {
    if (i === level.moves.length - 1) break;
    await playMove(page, move, i + 1);
    await page.waitForTimeout(1500);
    await take(`after move ${i + 1}`);
  }
  return looks;
}

/** The standard size of a word over the scene from which it grows as a title does, by half. */
const TITLE_PX = 24;

async function check(page: Page, level: LevelCase, at: string) {
  const standard = await play(page, level, SYSTEM_BODY.standard, false);
  const largest = await play(page, level, SYSTEM_BODY.ax5, true);
  const faults: string[] = [];
  let compared = 0;
  largest.forEach((grown, i) => {
    const when = i === 0 ? 'at the start' : `after move ${i}`;
    for (const f of grown.faults) faults.push(`level ${level.number}, ${at}, ${when}: ${f}`);
    const before = new Map(standard[i]?.words.map((w) => [w.key, w]) ?? []);
    for (const w of grown.words) {
      const was = before.get(w.key);
      if (!was) continue;
      compared++;
      const want = was.px >= TITLE_PX ? 1.45 : 1.9;
      if (w.px < was.px * want) faults.push(`level ${level.number}, ${at}, ${when}: "${w.text}" is drawn at ${w.px.toFixed(1)} px, ${(w.px / was.px).toFixed(2)} times its ${was.px.toFixed(1)} px at the standard size`);
    }
  });
  // Words were found at the standard size, so some of them must be found again grown: a key that never matches would
  // otherwise let every word pass unmeasured.
  if (compared === 0 && standard.some((l) => l.words.length > 0)) faults.push(`level ${level.number}, ${at}: no word over the scene was found at both sizes to compare`);
  if (faults.length) {
    const dir = join('test-results', 'scene-words', test.info().project.name);
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `level-${level.number}-${page.viewportSize()!.width}.png`) });
  }
  test.info().annotations.push({ type: 'compared', description: `level ${level.number}, ${at}: ${compared} words compared` });
  return faults;
}

for (const level of LEVELS) {
  test(`level ${level.number}: the words over the scene grow with the text size, whole, apart and clear of the bars`, async ({ page }) => {
    test.skip(test.info().project.name.startsWith('app-'), 'website build with ?debug');
    const faults = await check(page, level, `at ${page.viewportSize()!.width} by ${page.viewportSize()!.height}`);
    expect(faults).toEqual([]);
  });
}

for (const level of LEVELS) {
  test(`level ${level.number}: on an iPad, the words over the scene grow with the text size, whole, apart and clear of the bars`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad sizes; once is enough');
    const faults: string[] = [];
    for (const size of IPADS) {
      await page.setViewportSize(size);
      faults.push(...(await check(page, level, `on an iPad at ${size.width} by ${size.height}`)));
    }
    expect(faults).toEqual([]);
  });
}
