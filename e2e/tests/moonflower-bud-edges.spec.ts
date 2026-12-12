import type { Page } from '@playwright/test';
import { decodePng } from '../contrast';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Levels 17 and 26 (Moonbeam Mirrors, Moonbeam Maze): the player has to find the moon-flowers that are still closed,
 * so every closed bud reads at 3 to 1 or more, at the start, halfway and one move before the win, two ways:
 *
 * - its pale fill against what is drawn right round it. Next to a lit flower the bloom and the beam light up the pad
 *   (the check of 10 December found a bud at 2.66 to 1 against its pad there, mid-game in level 26), so the closed
 *   bud carries a thin dark rim (Pieces.tsx, MoonFlower), and it is the rim that its fill meets;
 * - its pale fill against its own lily pad just outside the flower (rim and leaf collar), the lighter quarter of it,
 *   so a stretch of pad that a lit neighbour brightens counts. At full graphics, the iPad's default, level 26's bud
 *   at column 3, row 2 read 1.7 to 1 there near the end (11 December), with the lit flowers' light reaching two
 *   cells and a lit crystal's glow blooming over it. Now the lit flowers' light keeps to their own pads, a lit
 *   crystal glows less at full graphics, and a moon-flower's pad is a deeper green.
 *
 * Measured from pictures of the real canvas, with Reduce Motion on so that the scene holds still between pictures:
 * one picture as it is, one with the closed buds' petals hidden (the pixels that change are the fill), one with
 * their rims hidden too, and one with the whole flower hidden. The pixels that touch the fill from outside are what
 * it is seen against; the quarter of them nearest the fill's own lightness counts, so a stretch of light pad beside
 * the bud is not outvoted by darker leaves elsewhere round it. The pad is the band 2 to 7 page pixels outside the
 * whole flower, where it lies on the flower's own pad (found from the camera). The rim's own reading against the pad
 * is reported, not held to a bar: the rim is a dark edge to the fill, and the fill is what must stand out.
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
 * Hides (or shows again) parts of every closed moon-flower, found by its petals (the meshes whose material glows the
 * bud's lilac: petals #b8a6ff, inner petals #e9d5ff) and its rim, which is drawn only while the flower is closed.
 * `depth` 1 hides the petals and the flower's heart, and keeps the rim; 2 hides the rim too; 3 the leaf collar as
 * well, so the whole flower is gone; 0 shows it all again. Returns where each closed bud's middle is drawn on the
 * page, and, for each, a test for page points: whether a point is drawn on the flower's own lily pad (the ray from
 * the camera meets the water's height inside the pad's round). Runs in the page.
 */
function hideBuds({ depth, probe }: { depth: number; probe?: { x: number; y: number }[][] }) {
  const w = window as any;
  const scenes = [...w.__budScenes] as any[];
  const count = (sc: any) => {
    let n = 0;
    sc.traverse(() => n++);
    return n;
  };
  const scene = scenes.reduce((a, b) => (count(b) > count(a) ? b : a));
  const flowers: any[] = [];
  scene.traverse((o: any) => {
    const m = o.material;
    if (!o.isMesh || !m || Array.isArray(m) || !m.emissive) return;
    const glow = m.emissive.getHexString();
    if (glow === 'b8a6ff' || glow === 'e9d5ff') {
      // mesh, its two turning groups, the petal ring: the group above holds the whole bloom
      let g = o;
      for (let i = 0; i < 4 && g.parent; i++) g = g.parent;
      // Closed: its rim is drawn (the rim fades out as the flower opens).
      const rim = g.children.find((c: any) => c.isMesh && c.material?.side === 1);
      if (rim && rim.material.opacity > 0.5 && !flowers.includes(g)) flowers.push(g);
    }
  });
  for (const g of flowers) {
    g.traverse((o: any) => {
      if (!o.isMesh) return;
      const rim = o.material?.side === 1; /* BackSide: the rim */
      o.visible = rim ? depth < 2 : depth < 1;
    });
    // The leaf collar: the bloom's siblings under the flower's root.
    for (const sib of g.parent.children)
      if (sib !== g)
        sib.traverse((o: any) => {
          if (o.isMesh) o.visible = depth < 3;
        });
  }
  const { camera } = w.__camera;
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  const canvas = document.querySelector('canvas')!.getBoundingClientRect();
  const toPage = (v: any) => ({ x: canvas.left + ((v.x + 1) / 2) * canvas.width, y: canvas.top + ((1 - v.y) / 2) * canvas.height });
  const middles = flowers.map((g) => toPage(g.localToWorld(camera.position.clone().set(0, 0.2, 0)).project(camera)));
  // Which of the given page points fall on each flower's own pad: the pads lie at the water's height, 0.6 round.
  const onPad = (probe ?? []).map((points, k) => {
    const centre = flowers[k].parent.getWorldPosition(camera.position.clone());
    const eye = camera.getWorldPosition(camera.position.clone());
    return points.map(({ x, y }) => {
      const nx = ((x - canvas.left) / canvas.width) * 2 - 1;
      const ny = 1 - ((y - canvas.top) / canvas.height) * 2;
      const dir = camera.position.clone().set(nx, ny, 0.5).unproject(camera).sub(eye).normalize();
      const t = (0.08 - eye.y) / dir.y;
      const hit = eye.clone().addScaledVector(dir, t);
      return Math.hypot(hit.x - centre.x, hit.z - centre.z) < 0.56;
    });
  });
  return { middles, onPad };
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
  /** The fill's middle lightness against the quarter of what touches it that comes nearest it (now the rim). */
  contrast: number;
  /**
   * The fill's middle lightness against its own lily pad just round the flower: the quarter of the pad's pixels
   * there that comes nearest the fill (the lighter quarter, for a pale bud), so a patch of pad that a lit neighbour
   * brightens counts. 0 where no pad shows round it.
   */
  pad: number;
  /** The rim's middle lightness against the same pad, the quarter of it nearest the rim. */
  rimPad: number;
}

/** Pixels that differ between two pictures by more than 60 in their three channels together. */
function changed(a: Uint8Array, b: Uint8Array, n: number) {
  const out = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) out[p] = 1;
  }
  return out;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Each closed bud's reading. A bud is the patch of changed pixels nearest where its middle is drawn (within 12 page
 * px); other patches (its faint reflection in the water) are left out. A closed bud with no patch there has none.
 *
 * Four pictures: as it is; without the closed buds' petals (what changes is the fill); without the rim too (what
 * changes next is the rim); without the leaf collar too (the whole flower). The pad is read in a band 2 to 7 page
 * pixels outside the whole flower, only where that band lies on the flower's own pad.
 */
async function readBuds(page: Page): Promise<{ closed: { x: number; y: number }[]; buds: (Bud | null)[] }> {
  const shot = async (depth: number) => {
    const meta = await page.evaluate(hideBuds, { depth });
    await drawn(page);
    return { meta, picture: decodePng(await page.screenshot()) };
  };
  await drawn(page);
  const asIs = decodePng(await page.screenshot());
  const first = await shot(1);
  const meta = first.meta;
  const noPetals = first.picture;
  const noRim = (await shot(2)).picture;
  const noFlower = (await shot(3)).picture;
  await page.evaluate(hideBuds, { depth: 0 });
  await drawn(page);
  const closed = meta.middles;
  const { width: W, height: H, data } = asIs;
  // Screenshot pixels per page pixel.
  const k = W / page.viewportSize()!.width;
  const fill = changed(data, noPetals.data, W * H);
  const rim = changed(noPetals.data, noRim.data, W * H);
  const rest = changed(noRim.data, noFlower.data, W * H);
  const neighbours = (p: number) => {
    const x = p % W;
    return [p - W, p + W, x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1].filter((q) => q >= 0 && q < W * H);
  };
  const grow = (from: number[], inside: (q: number) => boolean) => {
    const seen = new Set(from);
    const stack = [...from];
    while (stack.length) for (const q of neighbours(stack.pop()!)) if (!seen.has(q) && inside(q)) seen.add(q), stack.push(q);
    return seen;
  };
  // One bud per patch of changed pixels; a patch smaller than 15 pixels a page pixel is a speck (a petal tip), not a bud.
  const seen = new Uint8Array(W * H);
  const patches: (Omit<Bud, 'pad' | 'rimPad'> & { patch: Set<number>; mid: number })[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!fill[start] || seen[start]) continue;
    const patch = grow([start], (q) => !!fill[q]);
    for (const p of patch) seen[p] = 1;
    if (patch.size < 15 * k * k) continue;
    const ring = new Set<number>();
    for (const p of patch) for (const q of neighbours(p)) if (!patch.has(q) && !fill[q]) ring.add(q);
    // The fill's own pixels, clear of its edge.
    const inner = [...patch].filter((p) => neighbours(p).length === 4 && neighbours(p).every((q) => patch.has(q)));
    const fillLum = (inner.length >= 5 ? inner : [...patch]).map((p) => lum(data, p * 4)).sort((a, b) => a - b);
    const ringLum = [...ring].map((p) => lum(data, p * 4)).sort((a, b) => a - b);
    const mid = at(fillLum, 0.5);
    // The quarter of what touches the fill that comes nearest the fill's own lightness.
    const round = mid > at(ringLum, 0.5) ? at(ringLum, 0.75) : at(ringLum, 0.25);
    const xs = [...patch].map((p) => p % W);
    const ys = [...patch].map((p) => Math.floor(p / W));
    patches.push({ x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2 / k), y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2 / k), pixels: patch.size, contrast: round2(ratio(mid, round)), patch, mid });
  }
  const found = closed.map(({ x, y }) => {
    const near = patches.map((b) => ({ b, d: Math.hypot(b.x - x, b.y - y) })).sort((a, b) => a.d - b.d)[0];
    return near && near.d <= 12 ? near.b : null;
  });
  // The whole flower round each bud, and the band of pixels just outside it.
  const bands = found.map((b) => {
    if (!b) return { whole: new Set<number>(), band: [] as number[] };
    const whole = grow([...b.patch], (q) => !!(fill[q] || rim[q] || rest[q]));
    let edge = [...whole];
    const near = new Set(whole);
    const band: number[] = [];
    for (let step = 1; step <= Math.round(7 * k); step++) {
      const next: number[] = [];
      for (const p of edge) for (const q of neighbours(p)) if (!near.has(q)) near.add(q), next.push(q);
      if (step > Math.round(2 * k)) band.push(...next);
      edge = next;
    }
    return { whole, band };
  });
  const { onPad } = await page.evaluate(hideBuds, { depth: 0, probe: bands.map(({ band }) => band.map((p) => ({ x: (p % W) / k, y: Math.floor(p / W) / k }))) });
  const buds = found.map((b, i) => {
    if (!b) return null;
    const pad = bands[i].band.filter((_, j) => onPad[i][j]).map((p) => lum(data, p * 4)).sort((a, c) => a - c);
    const rimLum = [...bands[i].whole].filter((p) => rim[p] && !fill[p]).map((p) => lum(noPetals.data, p * 4)).sort((a, c) => a - c);
    const nearest = (v: number) => (v > at(pad, 0.5) ? at(pad, 0.75) : at(pad, 0.25));
    const { patch: _p, mid, ...rest } = b;
    return {
      ...rest,
      pad: pad.length >= 10 ? round2(ratio(mid, nearest(mid))) : 0,
      rimPad: pad.length >= 10 && rimLum.length ? round2(ratio(at(rimLum, 0.5), nearest(at(rimLum, 0.5)))) : 0,
    };
  });
  return { closed, buds };
}

/**
 * Where the buds are read: at phone graphics (the iPhone's default) on each iPhone project, and, on the
 * `iphone-landscape` project only, at full graphics (HD, the iPad's default) at the iPad sizes held sideways, set
 * here: iPad mini, the 11-inch iPads, and the 13-inch iPads. Full graphics adds the lit flowers' own light and a
 * stronger bloom, which used to wash a closed bud's pad out to 1.8 to 1 in level 26 (11 December).
 */
const IPADS = [
  { name: 'iPad mini', width: 1133, height: 744 },
  { name: 'iPad 11-inch', width: 1180, height: 820 },
  { name: 'iPad Pro 11-inch', width: 1210, height: 834 },
  { name: 'iPad 13-inch', width: 1366, height: 1024 },
  { name: 'iPad Pro 13-inch', width: 1376, height: 1032 },
];
const RUNS: { quality: 'low' | 'high'; viewport?: { width: number; height: number }; label: string }[] = [
  { quality: 'low', label: 'phone graphics' },
  ...IPADS.map((s) => ({ quality: 'high' as const, viewport: { width: s.width, height: s.height }, label: `full graphics, ${s.name}` })),
];

for (const run of RUNS)
  test.describe(run.label, () => {
    // iPads draw at 2x; the rim is about a page pixel wide, so it is only seen whole at 2x.
    if (run.viewport) test.use({ viewport: run.viewport, deviceScaleFactor: 2 });
    test.beforeEach(() => {
      test.skip(!!run.viewport && test.info().project.name !== 'iphone-landscape', 'the iPad sizes are set in this file: one project is enough');
    });
    for (const number of [17, 26]) budsTest(number, run.quality, run.label);
  });

function budsTest(number: number, quality: 'low' | 'high', label: string) {
  const level = LEVELS.find((l) => l.number === number)!;
  test(`level ${number}: every closed moon-flower bud reads at 3 to 1 or more against what is round it (${label})`, async ({ page }) => {
    const size = `${page.viewportSize()!.width}x${page.viewportSize()!.height}`;
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=${quality}#/level/${level.id}`);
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
      test.info().annotations.push({ type: `${moment} at ${size}`, description: buds.map((b) => (b ? `${b.contrast} to 1 (pad ${b.pad}, rim on pad ${b.rimPad})` : 'not found')).join(', ') });
      for (const [i, b] of buds.entries()) if (!b) faults.push(`${moment} at ${size}: no closed bud is drawn near ${Math.round(closed[i].x)},${Math.round(closed[i].y)} on the page`);
      for (const b of buds) if (b && b.contrast < BAR) faults.push(`${moment} at ${size}: the closed bud at ${b.x},${b.y} on the page reads ${b.contrast} to 1 against what is round it (${b.pixels} pixels)`);
      for (const b of buds) if (b && b.pad && b.pad < BAR) faults.push(`${moment} at ${size}: the closed bud at ${b.x},${b.y} on the page reads ${b.pad} to 1 against its own lily pad`);
    }
    expect(faults).toEqual([]);
  });
}

