import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * In levels 22 and 29 the hint's words keep off the pieces, the ones they don't name too (docs/larger-text.md,
 * "Hint, off a level's pieces").
 *
 * There the pieces fill the middle of the screen down to its bottom edge, where the toast sits: in level 22 it lay
 * over the bottom pancake, in level 29 over the front row of crickets, and at the largest text size on a small
 * iPhone over the whole lower half of the board. Those two levels mark where their pieces stand (`HintSpare`: the
 * stack in level 22, each toadstool in level 29), and the toast now takes a place clear of them where there is one
 * (apps/web/src/hintPlace.ts, `seatSpare`): beside the stack or the board, at the bottom or lifted over the corner
 * controls.
 *
 * This plays both levels along the win that Hint leads to, taking Hint before each move, at the standard text size
 * and the largest, and checks each time, once the toast has come to rest:
 *
 * - it covers no piece: read from the scene as drawn, each pancake's own tap shape in level 22 (the two cylinders a
 *   pancake is picked by) and Chef Pom beside the stack (his body, face and hat; the hint's words lay over his face
 *   once they kept off the stack), and each toadstool's tap shape in level 29 (a cylinder round the toadstool, as
 *   tall as the cricket on it), named or not, bar the one place listed in `NO_ROOM`, where it keeps off his face;
 * - it covers no button, of the scene or of the play screen's bars, and stays whole on the screen, under the top bar
 *   and inside the safe area;
 * - its words are no smaller than the standard size, and its ✕ still closes it with a tap.
 *
 * What is read here is the scene and the page as drawn, not the box the level gives: the file runs as it is against
 * the game before the fix, and fails there. Every cover along the way is gathered, so one run names them all, with a
 * picture of the first under `test-results/hint-off-pieces/<project>/`.
 *
 * Runs on the three iPhone projects (667 by 375, 852 by 393, 956 by 440), each with its safe area, and on the
 * `iphone-landscape` project once more at two iPad sizes held sideways (1024 by 768, and 1366 by 1024 with its home
 * bar), set in the test.
 */

/** The levels whose pieces the hint's words keep off. */
const SPARING: number[] = [22, 29];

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

/**
 * Where no place on the screen clears every piece, at the standard size of words or larger: on a small iPhone at the
 * largest text size, level 22's hint before its second move ("Flip the top 3 pancakes"). Hint's ring round the third
 * pancake reaches past the stack on both sides, up near the top bar; the lane right of the stack under it, over the
 * Hint button, is too short for the words, and left of the stack stands Chef Pom, beside the Undo panel. There the
 * toast covers the least of the pieces (`seatLeast`): the foot of the bottom pancake. It must still keep off Chef
 * Pom's face and hat. Any other hint, here or elsewhere, must cover no piece.
 */
const NO_ROOM: { level: number; width: number; text: string; move: number }[] = [{ level: 22, width: 667, text: 'largest', move: 2 }];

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
  /** The pieces it covers, each as a line of words. */
  covers: string[];
  /** The buttons it covers, and where it leaves the screen, the safe area or runs under the top bar. */
  faults: string[];
  /** How many pieces were looked at. */
  pieces: number;
  /** Whether level 22's Chef Pom was found in the scene. */
  chef: boolean;
  /** Whether it lies over Chef Pom's face or hat. */
  onFace: boolean;
  /** The middle of its ✕. */
  close: { x: number; y: number } | null;
}

/** The toast against the level's pieces as drawn and the page's buttons. Null once the toast is gone. */
async function hintAgainstPieces(page: Page): Promise<Look | null> {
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
    /** A cylinder's box on the page: its rim at its top and at its foot, 24 points each. */
    const cylinder = (o: any): B => {
      const { radiusTop, radiusBottom, height } = o.geometry.parameters;
      const pts: [number, number][] = [];
      for (const [y, r] of [
        [height / 2, radiusTop],
        [-height / 2, radiusBottom],
      ])
        for (let i = 0; i < 24; i++) pts.push(toPage(o, Math.cos((i / 24) * Math.PI * 2) * r, y, Math.sin((i / 24) * Math.PI * 2) * r));
      return { left: Math.min(...pts.map((q) => q[0])), right: Math.max(...pts.map((q) => q[0])), top: Math.min(...pts.map((q) => q[1])), bottom: Math.max(...pts.map((q) => q[1])) };
    };
    const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
    const shown = (o: any) => {
      for (let n = o; n; n = n.parent) if (!n.visible && n !== o) return false;
      return true;
    };
    // The pieces: the level's own tap shapes, the unseen cylinders inside what takes a tap (a Clickable), bar the
    // wider padding a pancake's slice has round it (it has a raycast of its own).
    const tapped = (o: any) => {
      for (let n = o; n; n = n.parent) if (n.__r3f?.handlers?.onPointerUp) return true;
      return false;
    };
    const shapes: any[] = [];
    scene.traverse((o: any) => {
      if (o.isMesh && !o.visible && o.geometry?.type === 'CylinderGeometry' && o.raycast === o.constructor.prototype.raycast && tapped(o) && shown(o)) shapes.push(o);
    });
    // One piece to each group of shapes: a pancake is two (batter and crust), a toadstool one.
    const pieces = new Map<any, B>();
    for (const o of shapes) {
      const b = cylinder(o);
      const was = pieces.get(o.parent);
      pieces.set(o.parent, was ? { left: Math.min(was.left, b.left), top: Math.min(was.top, b.top), right: Math.max(was.right, b.right), bottom: Math.max(was.bottom, b.bottom) } : b);
    }
    const covers: string[] = [];
    for (const b of pieces.values()) if (over(toast, b)) covers.push(`a piece at ${where(b)}`);
    // Level 22's Chef Pom beside the stack: his body, face and hat as drawn, found by his hat (a drum 0.26 across at
    // its top, 0.24 at its foot, 0.34 high). His spatula arm, held out over the gap to the stack, is left out.
    // His face and hat alone, too: what stands at his mouth's height (0.6 up his body) and above.
    let chef = null as B | null;
    let face = null as B | null;
    scene.traverse((o: any) => {
      const g = o.geometry?.parameters;
      if (!chef && o.isMesh && o.geometry.type === 'CylinderGeometry' && g.radiusTop === 0.26 && g.radiusBottom === 0.24 && g.height === 0.34 && shown(o)) {
        const body = o.parent;
        const pts: [number, number][] = [];
        const high: [number, number][] = [];
        body.traverse((m: any) => {
          if (!m.isMesh) return;
          for (let n = m.parent; n && n !== body; n = n.parent) if (n.children.some((c: any) => c.geometry?.type === 'CapsuleGeometry')) return;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          const { min, max } = m.geometry.boundingBox;
          const corners: [number, number][] = [];
          for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(toPage(m, x, y, z));
          pts.push(...corners);
          if (m.position.y >= 0.55) high.push(...corners);
        });
        const boxOf = (q: [number, number][]): B => ({ left: Math.min(...q.map((p) => p[0])), right: Math.max(...q.map((p) => p[0])), top: Math.min(...q.map((p) => p[1])), bottom: Math.max(...q.map((p) => p[1])) });
        chef = boxOf(pts);
        face = boxOf(high);
      }
    });
    if (chef && over(toast, chef)) covers.push(`Chef Pom at ${where(chef)}`);
    const onFace = !!face && over(toast, face);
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
      pieces: pieces.size,
      chef: !!chef,
      onFace,
      close: x ? { x: x.left + x.width / 2, y: x.top + x.height / 2 } : null,
    };
  }, safeOf(page));
}

/** The toast once it has sprung in and held its place for three looks. Null if it never held still. */
async function hintAtRest(page: Page): Promise<Look | null> {
  let look = await hintAgainstPieces(page);
  let same = 0;
  for (let tries = 0; look && same < 3 && tries < 30; tries++) {
    await page.waitForTimeout(120);
    const next = await hintAgainstPieces(page);
    same = next && next.rest && JSON.stringify(next.toast) === JSON.stringify(look.toast) && next.px === look.px ? same + 1 : 0;
    look = next;
  }
  return look?.rest && same >= 3 ? look : null;
}

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
const sizeOf = (page: Page) => `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
const whereIs = (look: Look) => `toast at (${Math.round(look.toast.left)}, ${Math.round(look.toast.top)}) to (${Math.round(look.toast.right)}, ${Math.round(look.toast.bottom)})`;

type Level = (typeof LEVELS)[number];

/** Plays the level along the win that Hint leads to, Hint before each move, and fails with every cover and fault. */
async function playOffPieces(page: Page, level: Level, body: number, text: string) {
  await setSystemBodySize(page, body);
  await screenSafeArea(page);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  // The camera lands.
  await page.waitForTimeout(2500);
  await watchScene(page);
  const shots = join(test.info().project.outputDir, 'hint-off-pieces', test.info().project.name);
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
    expect(look.pieces, `before move ${step + 1}: the level's pieces were found in the scene`).toBeGreaterThanOrEqual(level.number === 22 ? 6 : 12);
    if (level.number === 22) expect(look.chef, `before move ${step + 1}: Chef Pom was found in the scene`).toBe(true);
    const when = `before move ${step + 1}, "${look.text}", ${whereIs(look)}`;
    const cramped = NO_ROOM.some((n) => n.level === level.number && n.width === page.viewportSize()!.width && n.text === text && n.move === step + 1);
    if (cramped) {
      // No place clears every piece here: it covers the least of them, and never Chef Pom's face.
      if (look.onFace) found.push(`${when}: covers Chef Pom's face, where no place is clear of every piece`);
      if (look.covers.length) test.info().annotations.push({ type: 'no room', description: `${when}: covers ${look.covers.join('; ')}` });
    } else for (const c of look.covers) found.push(`${when}: covers ${c}`);
    for (const f of look.faults) found.push(`${when}: ${f}`);
    if (look.px < STANDARD_PX) found.push(`${when}: words of ${look.px} pixels, under the standard ${STANDARD_PX}`);
    if ((look.covers.length || look.faults.length) && !pictured) {
      pictured = true;
      await page.screenshot({ path: join(shots, `${level.number}-${page.viewportSize()!.width}-${text}-before-move-${String(step + 1).padStart(2, '0')}.png`) });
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
  expect(found, `level ${level.number} at ${sizeOf(page)}, at the ${text} text size`).toEqual([]);
}

for (const t of TEXT) {
  test.describe(`at the ${t.name} text size, the hint keeps off the pieces`, () => {
    for (const level of LEVELS.filter((l) => SPARING.includes(l.number))) {
      test(`level ${level.number} ${level.title}`, async ({ page }) => {
        await playOffPieces(page, level, t.body, t.name);
      });
      for (const ipad of IPADS) {
        test(`level ${level.number} ${level.title} on an iPad, ${ipad.width} by ${ipad.height}`, async ({ page }) => {
          test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set to the iPad here');
          // An iPad's screen is the slowest to draw in software: level 29's sixteen hints at 1366 by 1024 took over
          // seven minutes, near the usual limit, with other tests beside them.
          test.setTimeout(900_000);
          await page.setViewportSize(ipad);
          await playOffPieces(page, level, t.body, t.name);
        });
      }
    }
  });
}
