import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Levels 17 and 26: the "N turns until moonset" banner keeps off the pond's board, at every text size.
 *
 * Grown with the player's text size (docs/larger-text.md), the banner no longer fits between the top bar's two ends on
 * a small iPhone held sideways (667 by 375), and steps down below the bar. There it lay over the board's whole back
 * row: its crystals and flowers, the sleeping toad and row number 1, and level 17's first hint names "row 1, column 5".
 * The scene-words check (scene-words-larger-text.spec.ts) passed it, as it looks at words against words and the bars,
 * not against the pieces. Now the board sits lower by as much as the banner stepped down (levels/17-moonbeam-mirrors,
 * TurnsBadge), so the banner stands above the back row again, grown.
 *
 * Each level is opened at the standard text size and at the largest, and looked at once the camera has landed, and
 * after the first two moves of its shortest win. Each time:
 *
 * - the banner shows whole on the screen, clear of the shell's bars and buttons, and grown at the largest size (its words twice their
 *   standard size, as the scene-words check wants them);
 * - its box meets no part of the board as drawn: the lily pads and what stands on them (crystals, moon-flowers, rocks,
 *   the toad), read from the scene as the meshes standing on the grid's cells, and the painted disc of every row and
 *   column number;
 * - every row and column number lies whole on the screen, clear of the shell's bars and buttons.
 *
 * What is read is the page and the scene as drawn: the file runs as it is against the game before the fix, and fails
 * there at 667 by 375 at the largest size. Every fault is gathered, so one run names them all, with a picture of the
 * first under `test-results/moonset-banner/<project>/`.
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

const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];

/** The banner's words at the standard size, in CSS pixels (TurnsBadge's grownPx(15)). */
const STANDARD_PX = 15;

/** The grid (levels/17-moonbeam-mirrors/src/layout.ts and rules.ts): pad spacing, and 5 by 5 cells. */
const S = 1.3;
const N = 5;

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
    if (gl.__moonsetWatched) return;
    gl.__moonsetWatched = true;
    const render = gl.render;
    w.__moonsetScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__moonsetScenes.add(scene);
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__moonsetScenes.size > 0, null, { timeout: 20_000 });
}

type B = { left: number; top: number; right: number; bottom: number };

interface Look {
  banner: B | null;
  px: number;
  /** The banner's box against the board, the screen and the shell's bars, each as a line of words. */
  faults: string[];
  /** How many board meshes and number discs were read. */
  pieces: number;
  labels: number;
}

/** The banner against the board as drawn, once its place has held still for a few frames. */
async function bannerAgainstBoard(page: Page): Promise<Look> {
  return page.evaluate(
    async ({ safe, S, N }) => {
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const badge = () => document.querySelector<HTMLElement>('[data-testid="moonset-badge"]');
      // Held still: the same box for four frames in a row (the board's settling and the banner's step down are eased).
      let last = '';
      for (let still = 0, tries = 0; still < 4 && tries < 240; tries++) {
        await frame();
        const r = badge()?.getBoundingClientRect();
        const now = r ? [r.left, r.top, r.width, r.height].map((v) => v.toFixed(1)).join() : '';
        still = now && now === last ? still + 1 : 0;
        last = now;
      }
      const el = badge();
      const w = window as any;
      const { camera } = w.__camera;
      camera.updateMatrixWorld();
      const canvas = document.querySelector('canvas')!;
      const cr = canvas.getBoundingClientRect();
      const count = (sc: any) => {
        let n = 0;
        sc.traverse(() => n++);
        return n;
      };
      const scene = ([...w.__moonsetScenes] as any[]).reduce((a, b) => (count(b) > count(a) ? b : a));
      scene.updateMatrixWorld();
      const V = camera.position.constructor;
      const toPage = (o: any, x: number, y: number, z: number) => {
        const v = new V(x, y, z).applyMatrix4(o.matrixWorld).project(camera);
        return [cr.left + ((v.x + 1) / 2) * cr.width, cr.top + ((1 - v.y) / 2) * cr.height] as [number, number];
      };
      const boxOf = (q: [number, number][]): B => ({ left: Math.min(...q.map((p) => p[0])), right: Math.max(...q.map((p) => p[0])), top: Math.min(...q.map((p) => p[1])), bottom: Math.max(...q.map((p) => p[1])) });
      const shown = (o: any) => {
        for (let n = o; n; n = n.parent) if (!n.visible) return false;
        return true;
      };
      const where = (b: B) => `(${Math.round(b.left)}, ${Math.round(b.top)}) to (${Math.round(b.right)}, ${Math.round(b.bottom)})`;
      const over = (a: B, b: B) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      const cell = (x: number, z: number) => {
        const c = Math.round(x / S + (N - 1) / 2);
        const r = Math.round(z / S + (N - 1) / 2);
        return c >= 0 && c < N && r >= 0 && r < N && Math.hypot(x - (c - (N - 1) / 2) * S, z - (r - (N - 1) / 2) * S) <= S * 0.55 ? { c, r } : null;
      };

      // The board: every seen mesh that stands on one of the grid's cells (a pad, and the crystal, flower, rock or toad
      // on it), no larger than a cell, low over the water. Each drawn as the box of its geometry's corners.
      const pieces: { name: string; box: B }[] = [];
      const labels: { name: string; box: B }[] = [];
      const at = new V();
      scene.traverse((o: any) => {
        if (!o.isMesh || !o.geometry || !shown(o)) return;
        if (o.name === 'place-label') {
          const pts = Array.from({ length: 24 }, (_, i) => toPage(o, Math.cos((i / 24) * Math.PI * 2) * 0.47, Math.sin((i / 24) * Math.PI * 2) * 0.47, 0));
          labels.push({ name: `${o.userData.word ?? 'number'} ${o.userData.text}`, box: boxOf(pts) });
          return;
        }
        if (o.isInstancedMesh || o.material?.visible === false) return;
        at.setFromMatrixPosition(o.matrixWorld);
        const home = cell(at.x, at.z);
        if (!home || at.y < -0.3 || at.y > 2) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const scale = Math.max(...o.matrixWorld.elements.slice(0, 11).map(Math.abs));
        if (o.geometry.boundingSphere.radius * scale > S) return;
        const { min, max } = o.geometry.boundingBox;
        const corners: [number, number][] = [];
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(toPage(o, x, y, z));
        pieces.push({ name: `row ${home.r + 1}, column ${home.c + 1}`, box: boxOf(corners) });
      });

      const faults: string[] = [];
      // The shell's own buttons and panels (not the scene's layer, not a card or the hint's words).
      const layer = canvas.parentElement!.parentElement!;
      const hud: { name: string; box: B }[] = [];
      for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
        if (layer.contains(e) || e.closest('[role="dialog"], [data-testid="hint-toast"]')) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        hud.push({ name: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 24), box: r });
      }
      for (const l of labels) {
        const b = l.box;
        if (b.left < safe.left || b.right > innerWidth - safe.right || b.top < 0 || b.bottom > innerHeight - safe.bottom) faults.push(`${l.name} at ${where(b)} is not whole on the screen`);
        for (const h of hud) if (over(b, h.box)) faults.push(`${l.name} at ${where(b)} lies under ${h.name} at ${where(h.box)}`);
      }
      if (!el) return { banner: null, px: 0, faults: [...faults, 'no banner shows'], pieces: pieces.length, labels: labels.length };
      const r = el.getBoundingClientRect();
      const banner = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      if (banner.left < safe.left || banner.right > innerWidth - safe.right || banner.top < 0 || banner.bottom > innerHeight - safe.bottom) faults.push(`the banner at ${where(banner)} is not whole on the screen`);
      for (const h of hud) if (over(banner, h.box)) faults.push(`the banner at ${where(banner)} lies under ${h.name} at ${where(h.box)}`);
      const hits = new Map<string, B>();
      for (const p of pieces) if (over(banner, p.box) && !hits.has(p.name)) hits.set(p.name, p.box);
      for (const [name, b] of hits) faults.push(`the banner at ${where(banner)} lies over the board at ${name}, drawn at ${where(b)}`);
      for (const l of labels) if (over(banner, l.box)) faults.push(`the banner at ${where(banner)} lies over ${l.name} at ${where(l.box)}`);
      return { banner, px: parseFloat(getComputedStyle(el).fontSize), faults, pieces: pieces.length, labels: labels.length };
    },
    { safe: safeOf(page), S, N },
  );
}

const sizeOf = (page: Page) => `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;

async function check(first: Page, number: number): Promise<string[]> {
  const level = LEVELS.find((l) => l.number === number)!;
  const faults: string[] = [];
  for (const text of TEXT) {
    // A page of its own for each text size, its text size and stars set before the game starts, and nothing saved
    // from the last look (a level left part-way opens again where it was).
    await first.evaluate(() => (localStorage.clear(), sessionStorage.clear())).catch(() => {});
    const page = await first.context().newPage();
    await page.setViewportSize(first.viewportSize()!);
    await screenSafeArea(page);
    await setSystemBodySize(page, text.body);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
    await expect(page.getByTestId('moonset-badge')).toBeVisible();
    // The camera's fly-in (2.2 seconds) and the board settling under the banner.
    await page.waitForTimeout(2600);
    await watchScene(page);
    for (let m = 0; m <= 2; m++) {
      if (m > 0) {
        await playMove(page, level.moves[m - 1], m);
        await page.waitForTimeout(800);
      }
      const when = `level ${number} at ${sizeOf(page)}, ${text.name} text, ${m === 0 ? 'at the start' : `after move ${m}`}`;
      const look = await bannerAgainstBoard(page);
      expect(look.pieces, `the board's pieces are read, ${when}`).toBeGreaterThan(25);
      expect(look.labels, `the board's numbers are read, ${when}`).toBe(10);
      if (text.name === 'largest' && look.px < STANDARD_PX * 1.9) faults.push(`${when}: the banner's words are ${look.px.toFixed(1)} px, not grown`);
      if (text.name === 'standard' && Math.abs(look.px - STANDARD_PX) > 0.1) faults.push(`${when}: the banner's words are ${look.px.toFixed(1)} px, not ${STANDARD_PX}`);
      for (const f of look.faults) faults.push(`${when}: ${f}`);
      if (process.env.MOONSET_PROBE) console.log(when, JSON.stringify({ banner: look.banner, px: look.px, pieces: look.pieces }));
      if (look.faults.length && faults.length === look.faults.length) {
        const dir = join('test-results', 'moonset-banner', test.info().project.name);
        mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: join(dir, `level-${number}-${page.viewportSize()!.width}-${text.name}.png`) });
      }
    }
    await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()));
    await page.close();
  }
  return faults;
}

for (const number of [17, 26]) {
  test(`level ${number}: the moonset banner keeps off the board, at the standard and the largest text size`, async ({ page }) => {
    test.skip(test.info().project.name.startsWith('app-'), 'website build with ?debug');
    expect(await check(page, number)).toEqual([]);
  });

  test(`level ${number}: on an iPad, the moonset banner keeps off the board, at the standard and the largest text size`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'sets its own iPad sizes; once is enough');
    const faults: string[] = [];
    for (const size of IPADS) {
      await page.setViewportSize(size);
      faults.push(...(await check(page, number)));
    }
    expect(faults).toEqual([]);
  });
}
