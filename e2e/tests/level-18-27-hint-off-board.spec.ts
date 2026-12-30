import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * In levels 18 and 27 the hint's words keep off the pond's logs and its row and column numbers, the ones they don't
 * name too (docs/larger-text.md, "Hint, off the pond (levels 18 and 27)").
 *
 * The pond fills the middle of the screen down to its bottom edge, where the toast sits. At the largest text size on
 * a small iPhone it lay over a third of the board, the logs and the column numbers 4 to 6 (level 18) or 1 to 3
 * (level 27) among it. The scene now gives a `HintSpare` over each of the pond's cells and its labels say `spare`
 * (PlaceLabels), so the toast takes a place clear of them where there is one (apps/web/src/hintPlace.ts,
 * `seatSpare`): beside the pond.
 *
 * This plays each level along the win that Hint leads to, taking Hint before each move, at the standard text size and
 * the largest, and checks each time, once the toast has come to rest:
 *
 * - it covers no log and no raft: read from the scene as drawn, each drawn mesh of each piece (the wood, Dottie on
 *   the raft, the frog, snail, mushrooms and flowers that ride the logs), corner to corner, named or not;
 * - it covers no row or column number: each label's whole card, named or not;
 * - it covers no button, of the scene or of the play screen's bars, and stays whole on the screen, under the top bar
 *   and inside the safe area;
 * - its words are no smaller than the standard size, and its ✕ still closes it with a tap.
 *
 * What is read here is the scene and the page as drawn: the file runs as it is against the game before the fix, and
 * fails there. Every cover along the way is gathered, so one run names them all, with a picture of the first under
 * `test-results/level-18-27-hint-off-board/<project>/`.
 *
 * Runs on the three iPhone projects (667 by 375, 852 by 393, 956 by 440), each with its safe area, and on the
 * `iphone-landscape` project once more at four iPad sizes held sideways (1024 by 768, 1133 by 744, 1366 by 1024 and
 * 1376 by 1032, the last two with their home bar), set in the test.
 */

/** The safe area that each screen gives the page held sideways (Dynamic Island on the left), in points. */
const SAFE: Record<number, { left: number; right: number; bottom: number }> = {
  667: { left: 0, right: 0, bottom: 0 },
  852: { left: 59, right: 59, bottom: 21 },
  956: { left: 62, right: 62, bottom: 21 },
  1024: { left: 0, right: 0, bottom: 0 },
  1133: { left: 0, right: 0, bottom: 0 },
  1366: { left: 0, right: 0, bottom: 20 },
  1376: { left: 0, right: 0, bottom: 20 },
};

/** The iPads, held sideways: played on the `iphone-landscape` project only, at sizes set here. */
const IPADS = [
  { width: 1024, height: 768 },
  { width: 1133, height: 744 },
  { width: 1366, height: 1024 },
  { width: 1376, height: 1032 },
];

/** The standard size of the hint's words on a phone held sideways, in CSS pixels; on an iPad, the larger one. */
const STANDARD_PX = 16;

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
    if (gl.__piecesWatched) return;
    gl.__piecesWatched = true;
    const render = gl.render;
    w.__piecesScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__piecesScenes.add(scene);
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__piecesScenes.size > 0, null, { timeout: 20_000 });
}

interface Look {
  text: string;
  toast: { left: number; top: number; right: number; bottom: number };
  px: number;
  rest: boolean;
  /** The pieces and numbers it covers, each as a line of words. */
  covers: string[];
  /** The buttons it covers, and where it leaves the screen, the safe area or runs under the top bar. */
  faults: string[];
  /** How many pieces (logs and the raft) were looked at. */
  pieces: number;
  /** How many row and column numbers were looked at. */
  numbers: number;
  /** The middle of its ✕. */
  close: { x: number; y: number } | null;
}

/** The toast against the pond's pieces and numbers as drawn and the page's buttons. Null once the toast is gone. */
async function hintAgainstBoard(page: Page): Promise<Look | null> {
  return page.evaluate((safe) => {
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
    const scene = ([...w.__piecesScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
    scene.updateMatrixWorld();
    const V = camera.position.constructor;
    type B = { left: number; top: number; right: number; bottom: number };
    const toPage = (o: any, x: number, y: number, z: number) => {
      const v = new V(x, y, z).applyMatrix4(o.matrixWorld).project(camera);
      return [cr.left + ((v.x + 1) / 2) * cr.width, cr.top + ((1 - v.y) / 2) * cr.height] as [number, number];
    };
    const boxOf = (q: [number, number][]): B => ({ left: Math.min(...q.map((c) => c[0])), right: Math.max(...q.map((c) => c[0])), top: Math.min(...q.map((c) => c[1])), bottom: Math.max(...q.map((c) => c[1])) });
    const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
    const shown = (o: any) => {
      for (let n = o; n; n = n.parent) if (!n.visible) return false;
      return true;
    };
    const covers: string[] = [];
    // Each log and the raft: the group the level marks `piece`, every drawn mesh in it (its unseen grab box is not
    // drawn), corner to corner as drawn. Its riders count with it: Dottie on the raft, the frog on its log.
    let pieces = 0;
    scene.traverse((g: any) => {
      if (!g.userData?.piece || !shown(g)) return;
      pieces++;
      let hit: B | null = null;
      let whole: [number, number][] = [];
      g.traverse((m: any) => {
        if (!m.isMesh || !shown(m) || !m.geometry) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const { min, max } = m.geometry.boundingBox;
        const q: [number, number][] = [];
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) q.push(toPage(m, x, y, z));
        whole = whole.concat(q);
        const b = boxOf(q);
        if (!hit && over(toast, b)) hit = b;
      });
      // The scene draws the raft first, then the logs in the jam's order.
      if (hit) covers.push(`${pieces === 1 ? 'the raft' : `log ${pieces - 1}`} at ${where(boxOf(whole))} (its part at ${where(hit)})`);
    });
    // Each row and column number: its label's whole card, corner to corner, as drawn (PlaceLabels names each mesh).
    let numbers = 0;
    scene.traverse((o: any) => {
      if (!o.isMesh || o.name !== 'place-label' || !shown(o)) return;
      numbers++;
      const b = boxOf([toPage(o, -0.5, -0.5, 0), toPage(o, 0.5, -0.5, 0), toPage(o, 0.5, 0.5, 0), toPage(o, -0.5, 0.5, 0)]);
      if (over(toast, b)) covers.push(`${o.userData.word ?? 'label'} ${o.userData.text}'s number${o.userData.strong ? ' (named)' : ''} at ${where(b)}`);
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
      faults,
      pieces,
      numbers,
      close: x ? { x: x.left + x.width / 2, y: x.top + x.height / 2 } : null,
    };
  }, safeOf(page));
}

/** The toast once it has sprung in and held its place for three looks. Null if it never held still. */
async function hintAtRest(page: Page): Promise<Look | null> {
  let look = await hintAgainstBoard(page);
  let same = 0;
  for (let tries = 0; look && same < 3 && tries < 30; tries++) {
    await page.waitForTimeout(120);
    const next = await hintAgainstBoard(page);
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
  const shots = join(test.info().project.outputDir, 'level-18-27-hint-off-board', test.info().project.name);
  mkdirSync(shots, { recursive: true });
  const found: string[] = [];
  let hints = 0;
  let pictured = false;
  for (let step = 0; step < 100; step++) {
    const playing = await page.evaluate(() => window.__riddle!.getState().status.kind === 'playing');
    if (!playing) break;
    await hintButton(page).tap();
    await expect(page.getByTestId('hint-toast')).toBeVisible();
    const look = await hintAtRest(page);
    if (!look) throw new Error(`the hint before move ${step + 1} went away before it came to rest, or never held still`);
    hints++;
    expect(look.pieces, `before move ${step + 1}: the logs and the raft were found in the scene`).toBeGreaterThanOrEqual(8);
    expect(look.numbers, `before move ${step + 1}: the row and column numbers were found in the scene`).toBe(12);
    const when = `before move ${step + 1}, "${look.text}", ${whereIs(look)}`;
    for (const c of look.covers) found.push(`${when}: covers ${c}`);
    for (const f of look.faults) found.push(`${when}: ${f}`);
    if (look.px < STANDARD_PX) found.push(`${when}: words of ${look.px} pixels, under the standard ${STANDARD_PX}`);
    if ((look.covers.length || look.faults.length) && !pictured) {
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
  expect(hints, 'hints were taken').toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__riddle!.getState().status.kind), 'the hints led to the win').toBe('won');
  expect(found, `level ${number} at ${sizeOf(page)}, at the ${text} text size`).toEqual([]);
}

for (const number of [18, 27]) {
  const title = LEVELS.find((l) => l.number === number)!.title;
  for (const t of TEXT) {
    test.describe(`at the ${t.name} text size, the hint keeps off the pond`, () => {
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
