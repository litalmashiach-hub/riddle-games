import type { Page } from '@playwright/test';
import { decodePng } from '../contrast';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Levels 17 and 26 (Moonbeam Mirrors, Moonbeam Maze): the player has to find the moon-flowers that are still closed,
 * so every closed bud's pale fill reads at 3 to 1 or more against what is drawn right round it, at the start,
 * halfway and one move before the win. Next to a lit flower the bloom and the beam light up the pad (the check of
 * 10 December found a bud at 2.66 to 1 against its pad there, mid-game in level 26), so the closed bud carries a thin
 * dark rim (Pieces.tsx, MoonFlower), and it is the rim that its fill meets.
 *
 * Measured from pictures of the real canvas, with Reduce Motion on so that the scene holds still between pictures:
 * one picture as it is, one with the closed buds' petals hidden. The pixels that change are the buds' fill. The
 * pixels that touch the fill from outside are what it is seen against; the lighter quarter of them counts, so a
 * stretch of light pad beside the bud is not outvoted by darker leaves elsewhere round it.
 */

const BAR = 3;
const MOMENTS = ['at the start', 'halfway', 'one move before the win'] as const;

test.use({ reducedMotion: 'reduce' });

/** Watches the canvas's renderer for the scene it draws, and counts its frames. */
async function watchScene(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__budsWatched) return;
    gl.__budsWatched = true;
    const render = gl.render;
    w.__budScenes = new Set();
    w.__budFrames = 0;
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__budScenes.add(scene);
      w.__budFrames++;
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__budScenes.size > 0, null, { timeout: 20_000 });
}

/** Waits until the canvas has drawn two more frames. */
async function drawn(page: Page) {
  const from = await page.evaluate(() => (window as any).__budFrames as number);
  await page.waitForFunction((n) => (window as any).__budFrames >= n + 2, from, { timeout: 10_000 });
}

/**
 * Hides (or shows again) the petals of every closed moon-flower: the meshes whose material glows the bud's lilac
 * (petals #b8a6ff, inner petals #e9d5ff) and is not opening (an opening flower's glow climbs to 1.75). Their
 * flower's heart is hidden with them. The rim stays. Returns where each closed bud's middle is drawn on the page.
 * Runs in the page.
 */
function hideBuds(hide: boolean) {
  const w = window as any;
  const scenes = [...w.__budScenes] as any[];
  const count = (sc: any) => {
    let n = 0;
    sc.traverse(() => n++);
    return n;
  };
  const scene = scenes.reduce((a, b) => (count(b) > count(a) ? b : a));
  const flowers = new Set<any>();
  scene.traverse((o: any) => {
    const m = o.material;
    if (!o.isMesh || !m || Array.isArray(m) || !m.emissive) return;
    const glow = m.emissive.getHexString();
    if ((glow === 'b8a6ff' || glow === 'e9d5ff') && m.emissiveIntensity < 1.6) {
      // mesh, its two turning groups, the petal ring: the group above holds the whole bloom
      let g = o;
      for (let i = 0; i < 4 && g.parent; i++) g = g.parent;
      flowers.add(g);
    }
  });
  for (const g of flowers)
    g.traverse((o: any) => {
      if (o.isMesh && o.material?.side !== 1 /* BackSide: the rim */) o.visible = !hide;
    });
  const { camera } = w.__camera;
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  const canvas = document.querySelector('canvas')!.getBoundingClientRect();
  return [...flowers].map((g) => {
    const v = g.localToWorld(camera.position.clone().set(0, 0.2, 0)).project(camera);
    return { x: canvas.left + ((v.x + 1) / 2) * canvas.width, y: canvas.top + ((1 - v.y) / 2) * canvas.height };
  });
}

const LINEAR = Float64Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const lum = (d: Uint8Array, i: number) => 0.2126 * LINEAR[d[i]] + 0.7152 * LINEAR[d[i + 1]] + 0.0722 * LINEAR[d[i + 2]];
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const at = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];

interface Bud {
  /** Where its middle is on the page. */
  x: number;
  y: number;
  pixels: number;
  /** The fill's middle lightness against the lighter quarter of what touches it. */
  contrast: number;
}

/**
 * Each closed bud's reading. A bud is the patch of changed pixels nearest where its middle is drawn (within 12 px);
 * other patches (its faint reflection in the water) are left out. A closed bud with no patch there has none.
 */
async function readBuds(page: Page): Promise<{ closed: { x: number; y: number }[]; buds: (Bud | null)[] }> {
  await drawn(page);
  const asIs = decodePng(await page.screenshot());
  const closed = await page.evaluate(hideBuds, true);
  await drawn(page);
  const without = decodePng(await page.screenshot());
  await page.evaluate(hideBuds, false);
  await drawn(page);
  const { width: W, height: H, data } = asIs;
  const fill = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    const d = Math.abs(data[i] - without.data[i]) + Math.abs(data[i + 1] - without.data[i + 1]) + Math.abs(data[i + 2] - without.data[i + 2]);
    if (d > 60) fill[p] = 1;
  }
  // One bud per patch of changed pixels; a patch smaller than 15 pixels is a speck (a petal tip), not a bud.
  const seen = new Uint8Array(W * H);
  const patches: Bud[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!fill[start] || seen[start]) continue;
    const patch: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      patch.push(p);
      const x = p % W;
      for (const q of [p - W, p + W, x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1]) {
        if (q >= 0 && q < W * H && fill[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (patch.length < 15) continue;
    const inPatch = new Set(patch);
    const ring = new Set<number>();
    for (const p of patch) {
      const x = p % W;
      for (const q of [p - W, p + W, x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1]) if (q >= 0 && q < W * H && !inPatch.has(q) && !fill[q]) ring.add(q);
    }
    // The fill's own pixels, clear of its edge.
    const inner = patch.filter((p) => {
      const x = p % W;
      return [p - W, p + W, p - 1, p + 1].every((q) => inPatch.has(q) && (q === p - 1 ? x > 0 : q === p + 1 ? x < W - 1 : true));
    });
    const fillLum = (inner.length >= 5 ? inner : patch).map((p) => lum(data, p * 4)).sort((a, b) => a - b);
    const ringLum = [...ring].map((p) => lum(data, p * 4)).sort((a, b) => a - b);
    const mid = at(fillLum, 0.5);
    // The quarter of what touches the fill that comes nearest the fill's own lightness.
    const round = mid > at(ringLum, 0.5) ? at(ringLum, 0.75) : at(ringLum, 0.25);
    const xs = patch.map((p) => p % W);
    const ys = patch.map((p) => Math.floor(p / W));
    patches.push({ x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2), y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2), pixels: patch.length, contrast: Math.round(ratio(mid, round) * 100) / 100 });
  }
  const buds = closed.map(({ x, y }) => {
    const near = patches.map((b) => ({ b, d: Math.hypot(b.x - x, b.y - y) })).sort((a, b) => a.d - b.d)[0];
    return near && near.d <= 12 ? near.b : null;
  });
  return { closed, buds };
}

for (const number of [17, 26]) {
  const level = LEVELS.find((l) => l.number === number)!;
  test(`level ${number}: every closed moon-flower bud reads at 3 to 1 or more against what is round it`, async ({ page }) => {
    const size = `${page.viewportSize()!.width}x${page.viewportSize()!.height}`;
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    // The flowers fly in; then the scene holds still (Reduce Motion).
    await page.waitForTimeout(4000);
    await watchScene(page);

    const faults: string[] = [];
    const stops = [0, Math.floor((level.moves.length - 1) / 2) + 1, level.moves.length - 1];
    let played = 0;
    for (const [k, moment] of MOMENTS.entries()) {
      for (; played < stops[k]; played++) await playMove(page, level.moves[played], played + 1);
      await page.waitForTimeout(2500);
      const { closed, buds } = await readBuds(page);
      expect(closed.length, `${moment} at ${size}: some flower is still closed`).toBeGreaterThan(0);
      test.info().annotations.push({ type: `${moment} at ${size}`, description: buds.map((b) => (b ? `${b.contrast} to 1` : 'not found')).join(', ') });
      for (const [i, b] of buds.entries()) if (!b) faults.push(`${moment} at ${size}: no closed bud is drawn near ${Math.round(closed[i].x)},${Math.round(closed[i].y)} on the page`);
      for (const b of buds) if (b && b.contrast < BAR) faults.push(`${moment} at ${size}: the closed bud at ${b.x},${b.y} on the page reads ${b.contrast} to 1 against what is round it (${b.pixels} pixels)`);
    }
    expect(faults).toEqual([]);
  });
}
