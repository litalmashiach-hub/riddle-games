import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Grown, the hint's words keep off the board as measured: each thing in the scene the player taps, and each of the
 * board's painted numbers and letters, the ones they don't name too (docs/larger-text.md, "Hint, off the board").
 *
 * At the largest text size on an iPhone the toast at the bottom lay over the board's front: the 3 L jug in level 3,
 * the ice hole and the left of the ice in 15 and 24, the front crystals and the column numbers in 17 and 26, the front
 * islets in 20, both blue crickets in 21 and the stumps A1 to C2 in 33. The play screen now hands the toast a box
 * round each thing that takes a tap (react-three-fiber's own list of them) and round each number's card, and it takes
 * a place clear of them where there is one (apps/web/src/hintNamed.ts, `boardBoxes`; hintPlace.ts, `seatSpare`):
 * beside the board, a little smaller, or lifted. Where none clears them all, it takes the one at the bottom that covers least.
 *
 * This plays each of those levels along the win that Hint leads to, taking Hint before each move, at the standard
 * text size and the largest, and checks each time, once the toast has come to rest:
 *
 * - at the largest size on an iPhone, it covers no piece the player taps (each such thing's meshes, its unseen tap shape too,
 *   corner to corner as drawn, read from the scene) and no number's card, named or not; where a level is listed in
 *   `LEAST`, at a screen too small for any place to clear its board, it covers no more than that share of it;
 * - it covers no button, of the scene or of the play screen's bars, and stays whole on the screen, under the top bar
 *   and inside the safe area;
 * - its words are no smaller than the standard size, and its ✕ still closes it with a tap;
 * - on an iPhone, at either size, it covers no part of what a level lists in `KEEP_CLEAR`: things the player doesn't
 *   tap, found in the scene by name (level 33's owls and Nutkin the squirrel).
 *
 * At the standard size the toast is placed as before (the board is asked for only while the words are grown), so
 * only the buttons, the screen and the ✕ are checked there. On an iPad the toast is one or two lines, and a board can
 * fill the screen (level 15's ice): where no place clears it, the toast stays at the bottom over its near rim
 * (hintPlace.ts, `seatLeast`'s `low`), and what it covers is written to the test's annotations, not failed.
 *
 * What is read here is the scene and the page as drawn: the file runs as it is against the game before the fix, and
 * fails there. Every cover along the way is gathered, so one run names them all, with a picture of the first under
 * `test-results/hint-off-board/<project>/`.
 *
 * Runs on the three iPhone projects (667 by 375, 852 by 393, 956 by 440), each with its safe area, and on the
 * `iphone-landscape` project once more at two iPad sizes held sideways (1024 by 768, and 1366 by 1024 with its home
 * bar), set in the test.
 */

/** The levels whose board the toast lay over at the largest text size (newcomer walk, 11 December). */
const BOARD_LEVELS = [3, 15, 17, 20, 21, 24, 26, 33];

/**
 * Where no place clears the whole board, at a screen's width: the most of it the toast may cover, as a share of the
 * board's own boxes. Level 21's long hints on a small iPhone: the patch spans the screen from the corner controls to
 * the Hint button, and its words, at the standard size, still reach the rim of a front toadstool's tap shape.
 */
const LEAST: Record<number, Record<number, number>> = { 21: { 667: 0.05 } };

/** The safe area that each screen gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  852: { left: 59, right: 59, bottom: 21 },
  956: { left: 62, right: 62, bottom: 21 },
  1024: { left: 0, right: 0, bottom: 0 },
  1366: { left: 0, right: 0, bottom: 20 },
};

/** The iPads, held sideways: played on the `iphone-landscape` project only, at sizes set here. */
const IPADS = [
  { width: 1024, height: 768 },
  { width: 1366, height: 1024 },
];

/** The standard size of the hint's words on a phone held sideways, in CSS pixels; on an iPad, the larger one. */
const STANDARD_PX = 16;

/**
 * The levels whose toast keeps off the board at the standard text size too, as at the largest: the pieces the player
 * taps and every number's card. Level 33's toast, at the bottom in the middle, lay over the foot of the front row on
 * an 852-wide iPhone (about 1 % of the board: the stumps of row 1 and the owl seated on D1). The level now says where
 * its stumps are (a `HintSpare` round each, levels/33-watchful-owls/src/layout.ts), and that holds at either size.
 */
const CLEAR_AT_STANDARD = [33];

/**
 * What else in a level's scene the toast keeps off on an iPhone, at either text size: things the player doesn't tap,
 * so that the board as measured above has no place for them, named in the level's scene (an object's `name`). Each
 * shown mesh under such an object counts on its own, corner to corner as drawn, and each object it covers is one line.
 * In level 33 at the largest text size the toast lay over the owls waiting on the branch on every iPhone, and, kept off
 * them and the stumps, lifted at the right above Hint, over most of Nutkin the squirrel on every iPhone; on the largest,
 * for the last move, at the top left, it touched the wings of the one owl left on the branch
 * (levels/33-watchful-owls/src/layout.ts, `NUTKIN`). Every owl counts, waiting, seated or Grandpa Hoot. A name the
 * scene doesn't hold fails the test, so the check can't pass by finding nothing.
 */
const KEEP_CLEAR: Record<number, Record<string, string>> = { 33: { owl: 'an owl', nutkin: 'Nutkin' } };

const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];

const safeOf = (page: Page) => SAFE[page.viewportSize()!.width] ?? SAFE[667];

async function screenSafeArea(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, ...safeOf(page) } });
}

/** Hooks the renderer so the level's own scene (the biggest one drawn) can be read. */
async function watchScene(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__boardWatched) return;
    gl.__boardWatched = true;
    const render = gl.render;
    w.__boardScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__boardScenes.add(scene);
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__boardScenes.size > 0, null, { timeout: 20_000 });
}

interface Look {
  text: string;
  toast: { left: number; top: number; right: number; bottom: number };
  px: number;
  rest: boolean;
  /** The pieces and numbers it covers, each as a line of words. */
  covers: string[];
  /** How much of the board's boxes it covers, as a share of their whole area. */
  share: number;
  /** The buttons it covers, and where it leaves the screen, the safe area or runs under the top bar. */
  faults: string[];
  /** How many things that take a tap were looked at. */
  pieces: number;
  /** How many numbers and letters were looked at. */
  numbers: number;
  /** What else it covers of the things `KEEP_CLEAR` names, each as a line of words. */
  kept: string[];
  /** How many meshes of each thing `KEEP_CLEAR` names were looked at. */
  keptSeen: Record<string, number>;
  /** The middle of its ✕. */
  close: { x: number; y: number } | null;
}

/** The toast against the board's pieces and numbers as drawn and the page's buttons. Null once the toast is gone. */
async function hintAgainstBoard(page: Page, keep: Record<string, string> = {}): Promise<Look | null> {
  return page.evaluate(([safe, keep]) => {
    const w = window as any;
    const pill = document.querySelector('[data-testid="hint-toast"]') as HTMLElement | null;
    if (!pill) return null;
    const holder = pill.parentElement!;
    const p = pill.getBoundingClientRect();
    const toast = { left: p.left, top: p.top, right: p.right, bottom: p.bottom };
    const style = getComputedStyle(holder);
    const rest = Number(style.opacity) > 0.99 && (style.transform === 'none' || style.transform === 'matrix(1, 0, 0, 1, 0, 0)');
    const { camera } = w.__camera;
    camera.updateMatrixWorld();
    const canvas = document.querySelector('canvas')!;
    const cr = canvas.getBoundingClientRect();
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = ([...w.__boardScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
    scene.updateMatrixWorld();
    const V = camera.position.constructor;
    type B = { left: number; top: number; right: number; bottom: number };
    const toPage = (o: any, x: number, y: number, z: number) => {
      const v = new V(x, y, z).applyMatrix4(o.matrixWorld).project(camera);
      return [cr.left + ((v.x + 1) / 2) * cr.width, cr.top + ((1 - v.y) / 2) * cr.height] as [number, number];
    };
    const boxOf = (q: [number, number][]): B => ({ left: Math.min(...q.map((c) => c[0])), right: Math.max(...q.map((c) => c[0])), top: Math.min(...q.map((c) => c[1])), bottom: Math.max(...q.map((c) => c[1])) });
    const area = (a: B, b: B) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
    const shown = (o: any) => {
      for (let n = o; n; n = n.parent) if (!n.visible) return false;
      return true;
    };
    const covers: string[] = [];
    let covered = 0;
    let whole = 0;
    // Each thing that takes a tap or a touch (react-three-fiber keeps its handlers on the object), its parent shown:
    // all its meshes, its unseen tap shape too, corner to corner as drawn. A thing over most of the canvas is the
    // ground under the board, not a piece of it.
    let pieces = 0;
    const view = { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom };
    scene.traverse((g: any) => {
      const h = g.__r3f?.handlers;
      if (!h || !(h.onClick || h.onPointerDown || h.onPointerUp) || (g.parent && !shown(g.parent))) return;
      let q: [number, number][] = [];
      g.traverse((m: any) => {
        if (!m.isMesh || !m.geometry || m.name === 'hint-mark') return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const { min, max } = m.geometry.boundingBox;
        if (min.x > max.x) return;
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) q.push(toPage(m, x, y, z));
      });
      if (!q.length) return;
      const b = boxOf(q);
      const seen = area(b, view);
      if (!seen || seen > 0.6 * cr.width * cr.height) return;
      pieces++;
      whole += seen;
      const c = area(toast, b);
      covered += c;
      if (over(toast, b)) covers.push(`a piece at ${where(b)} (${Math.round(c)} square pixels)`);
    });
    // Each painted number and letter: its label's whole card, corner to corner, as drawn (PlaceLabels names each mesh).
    let numbers = 0;
    scene.traverse((o: any) => {
      if (!o.isMesh || o.name !== 'place-label' || !shown(o)) return;
      numbers++;
      const b = boxOf([toPage(o, -0.5, -0.5, 0), toPage(o, 0.5, -0.5, 0), toPage(o, 0.5, 0.5, 0), toPage(o, -0.5, 0.5, 0)]);
      whole += area(b, view);
      covered += area(toast, b);
      if (over(toast, b)) covers.push(`${o.userData.word ?? 'label'} ${o.userData.text}'s card${o.userData.strong ? ' (named)' : ''} at ${where(b)}`);
    });
    // The things `KEEP_CLEAR` names: each shown mesh under an object of that name, on its own, corner to corner as drawn.
    const kept: string[] = [];
    const keptSeen: Record<string, number> = Object.fromEntries(Object.keys(keep).map((k) => [k, 0]));
    scene.traverse((g: any) => {
      if (!(g.name in keep) || !shown(g)) return;
      const hit: B[] = [];
      let parts = 0;
      let square = 0;
      g.traverse((m: any) => {
        if (!m.isMesh || !m.geometry || !shown(m)) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const { min, max } = m.geometry.boundingBox;
        if (min.x > max.x) return;
        const q: [number, number][] = [];
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) q.push(toPage(m, x, y, z));
        const b = boxOf(q);
        keptSeen[g.name]++;
        parts++;
        if (!over(toast, b)) return;
        hit.push(b);
        square += area(toast, b);
      });
      if (hit.length) {
        const all = { left: Math.min(...hit.map((b) => b.left)), top: Math.min(...hit.map((b) => b.top)), right: Math.max(...hit.map((b) => b.right)), bottom: Math.max(...hit.map((b) => b.bottom)) };
        kept.push(`part of ${keep[g.name]} at ${where(all)} (${hit.length} of its ${parts} shapes, ${Math.round(square)} square pixels in all)`);
      }
    });
    const faults: string[] = [];
    for (const b of document.querySelectorAll('button')) {
      if (b.closest('[data-testid="hint-toast"]')) continue;
      const r = b.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue;
      let hidden = false;
      for (let e: Element | null = b; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) hidden = true;
      }
      if (!hidden && over(toast, r)) faults.push(`over the button "${b.getAttribute('aria-label') ?? (b.textContent ?? '').trim().slice(0, 24)}" at ${where(r)}`);
    }
    const bar = document.querySelector('button[aria-label="Rules"]')!.getBoundingClientRect();
    if (toast.left < 0 || toast.right > innerWidth || toast.bottom > innerHeight) faults.push('not whole on the screen');
    else if (toast.left < safe.left - 0.5 || toast.right > innerWidth - safe.right + 0.5 || toast.bottom > innerHeight - safe.bottom + 0.5)
      faults.push(`outside the safe area (${safe.left} at the left, ${safe.right} at the right, ${safe.bottom} at the bottom)`);
    if (toast.top < bar.bottom) faults.push(`under the top bar, which ends at ${Math.round(bar.bottom)}`);
    const x = pill.querySelector('button[aria-label="Close"]')?.getBoundingClientRect();
    return {
      text: (pill.textContent ?? '').trim(),
      toast,
      px: parseFloat(getComputedStyle(pill).fontSize),
      rest,
      covers,
      share: whole ? covered / whole : 0,
      faults,
      pieces,
      numbers,
      kept,
      keptSeen,
      close: x ? { x: x.left + x.width / 2, y: x.top + x.height / 2 } : null,
    };
  }, [safeOf(page), keep] as const);
}

/** The toast once it has sprung in and held its place for three looks. Null if it never held still. */
async function hintAtRest(page: Page, keep: Record<string, string> = {}): Promise<Look | null> {
  let look = await hintAgainstBoard(page, keep);
  let same = 0;
  for (let tries = 0; look && same < 3 && tries < 30; tries++) {
    await page.waitForTimeout(120);
    const next = await hintAgainstBoard(page, keep);
    same = next && next.rest && JSON.stringify(next.toast) === JSON.stringify(look.toast) && next.px === look.px ? same + 1 : 0;
    look = next;
  }
  return look?.rest && same >= 3 ? look : null;
}

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
const sizeOf = (page: Page) => `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
const whereIs = (look: Look) => `toast at (${Math.round(look.toast.left)}, ${Math.round(look.toast.top)}) to (${Math.round(look.toast.right)}, ${Math.round(look.toast.bottom)})`;

/** Plays the level along the win that Hint leads to, Hint before each move, and fails with every cover and fault. */
async function playOffBoard(page: Page, number: number, body: number, text: string) {
  const phone = page.viewportSize()!.width < 1000;
  // The board is checked on the iPhones: on an iPad a board can fill the screen (level 15's ice), and the toast,
  // one or two lines there, stays at the bottom over its near rim. There what it covers is written to the report.
  const grown = body > SYSTEM_BODY.standard && phone;
  const least = LEAST[number]?.[page.viewportSize()!.width] ?? 0;
  // `KEEP_CLEAR` holds on the iPhones (narrower than 1000), at either size; it reads the width itself, not a shared flag.
  const keep = page.viewportSize()!.width < 1000 ? (KEEP_CLEAR[number] ?? {}) : {};
  const seen: string[] = [];
  const level = LEVELS.find((l) => l.number === number)!;
  await setSystemBodySize(page, body);
  await screenSafeArea(page);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  // The camera lands.
  await page.waitForTimeout(2500);
  await watchScene(page);
  const shots = join(test.info().project.outputDir, 'hint-off-board', test.info().project.name);
  mkdirSync(shots, { recursive: true });
  const found: string[] = [];
  let hints = 0;
  let pictured = false;
  for (let step = 0; step < 100; step++) {
    const playing = await page.evaluate(() => window.__riddle!.getState().status.kind === 'playing');
    if (!playing) break;
    await hintButton(page).tap();
    await expect(page.getByTestId('hint-toast')).toBeVisible();
    const look = await hintAtRest(page, keep);
    if (!look) throw new Error(`the hint before move ${step + 1} went away before it came to rest, or never held still`);
    hints++;
    expect(look.pieces, `before move ${step + 1}: the things that take a tap were found in the scene`).toBeGreaterThan(0);
    const when = `before move ${step + 1}, "${look.text}", ${whereIs(look)}`;
    if (grown && look.share > least) for (const c of look.covers) found.push(`${when}: covers ${c}`);
    if (!phone && look.share > 0) seen.push(`${when}: covers ${(look.share * 100).toFixed(1)} % of the board, lifted ${await page.getByTestId('hint-toast').evaluate((p) => p.parentElement!.dataset.hintLift ?? '0')}`);
    if (grown && least && look.share > least) found.push(`${when}: covers ${(look.share * 100).toFixed(1)} % of the board, over the ${least * 100} % allowed here`);
    for (const f of look.faults) found.push(`${when}: ${f}`);
    if (look.px < STANDARD_PX) found.push(`${when}: words of ${look.px} pixels, under the standard ${STANDARD_PX}`);
    if (body === SYSTEM_BODY.standard && CLEAR_AT_STANDARD.includes(number)) for (const c of look.covers) found.push(`${when}: at the standard size, covers ${c}`);
    for (const [name, words] of Object.entries(keep)) expect(look.keptSeen[name], `before move ${step + 1}: ${words} was found in the scene, by the name "${name}"`).toBeGreaterThan(0);
    for (const c of look.kept) found.push(`${when}: covers ${c}`);
    if (((grown && look.share > least && look.covers.length) || look.kept.length || look.faults.length) && !pictured) {
      pictured = true;
      await page.screenshot({ path: join(shots, `${number}-${page.viewportSize()!.width}-${text}-before-move-${String(step + 1).padStart(2, '0')}.png`) });
    }
    // Its ✕ closes it with a tap, wherever it stands.
    expect(look.close, `before move ${step + 1}: the hint has its ✕`).not.toBeNull();
    await page.touchscreen.tap(look.close!.x, look.close!.y);
    await expect(page.getByTestId('hint-toast'), `before move ${step + 1}: a tap on its ✕ closed the hint`).toHaveCount(0, { timeout: 10_000 });
    const move = await page.evaluate(() => window.__riddle!.getState().hint);
    expect(move, `Hint gave a move before move ${step + 1}`).not.toBeNull();
    await playMove(page, move, step + 1);
  }
  if (seen.length) test.info().annotations.push({ type: 'board under the hint (iPad)', description: seen.join('\n') });
  expect(hints, 'hints were taken').toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__riddle!.getState().status.kind), 'the hints led to the win').toBe('won');
  expect(found, `level ${number} at ${sizeOf(page)}, at the ${text} text size`).toEqual([]);
}

for (const number of BOARD_LEVELS) {
  const title = LEVELS.find((l) => l.number === number)!.title;
  for (const t of TEXT) {
    test.describe(`at the ${t.name} text size, the hint keeps off the board`, () => {
      test(`level ${number} ${title}`, async ({ page }) => {
        test.setTimeout(900_000);
        await playOffBoard(page, number, t.body, t.name);
      });
      for (const ipad of IPADS) {
        test(`level ${number} ${title} on an iPad, ${ipad.width} by ${ipad.height}`, async ({ page }) => {
          test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set to the iPad here');
          test.setTimeout(1_200_000);
          await page.setViewportSize(ipad);
          await playOffBoard(page, number, t.body, t.name);
        });
      }
    });
  }
}
