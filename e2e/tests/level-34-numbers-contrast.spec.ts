import type { Page } from '@playwright/test';
import { burrowPos } from '../../levels/34-bunny-hop/src/layout';
import { decodePng } from '../contrast';
import { LEVELS } from '../levels';
import { closeHint, expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 34 (Bunny Hop): every burrow's number reads at 4.5 to 1 or more against what is drawn right behind it,
 * at every moment a player looks at it, in colour and in grey (iOS's Colour Filters, greyscale). On the light
 * grass the old soft disc read at under 3 to 1 at times (the readable numbers check of 4 December: 2.86 to 1),
 * so every number now stands on a solid disc, and the three that Hint names get a band of Hint's gold round theirs
 * (PlaceLabels `solid`).
 *
 * Measured the way the readable numbers check of 4 December measured it, from pictures of the real canvas: each
 * number's words (their middle colour) against the brightest tenth of the disc round them, so a ring or a glow
 * showing through a disc near the words counts against it (the gold band lies outside the disc). The words'
 * pixels are found as e2e/contrast.ts finds the page's own: two pictures without moving, one as it is and one with
 * each number's words painted the opposite way; those that change most lie fully inside the words. The disc is
 * found from where the label's card falls on the page. In grey, each pixel is first greyed as CSS grayscale(1) does.
 *
 * Moments: the start; Hint taken (its rings, and the three named numbers banded in gold); a bunny picked after
 * the hint's words are closed (its green ring and the soft landing rings, Hint's marks still on the board until
 * the move); and the same three again halfway through, with bunnies gone to bed.
 */

const BAR = 4.5;
const level = LEVELS.find((l) => l.number === 34)!;
const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

/** Watches the canvas's renderer for the scene it draws, and waits for a frame. */
async function watchScene(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__numbersWatched) return;
    gl.__numbersWatched = true;
    const render = gl.render;
    w.__numbersScenes = new Set();
    w.__numbersFrames = 0;
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__numbersScenes.add(scene);
      w.__numbersFrames++;
      return render.call(this, scene, camera);
    };
  });
  await page.waitForFunction(() => (window as any).__numbersScenes.size > 0, null, { timeout: 20_000 });
}

/** Waits until the canvas has drawn two more frames. */
async function drawn(page: Page) {
  const from = await page.evaluate(() => (window as any).__numbersFrames as number);
  await page.waitForFunction((n) => (window as any).__numbersFrames >= n + 2, from, { timeout: 10_000 });
}

/**
 * Repaints every number's picture: 'as-is' puts the game's own back; 'opposite' paints the words the other way
 * (pale to black, dark to white). Returns each label's text, look and the four corners of its card on the page.
 * Runs in the page.
 */
function repaint(mode: 'as-is' | 'opposite') {
  const w = window as any;
  const { camera } = w.__camera;
  camera.updateMatrixWorld();
  const canvas = document.querySelector('canvas')!.getBoundingClientRect();
  const scenes = [...w.__numbersScenes] as any[];
  const count = (sc: any) => {
    let n = 0;
    sc.traverse(() => n++);
    return n;
  };
  const scene = scenes.reduce((a, b) => (count(b) > count(a) ? b : a));
  scene.updateMatrixWorld();
  const V = camera.position.constructor;
  const saved: WeakMap<HTMLCanvasElement, ImageData> = (w.__numbersSaved ??= new WeakMap());
  const out: { text: string; look: string; corners: number[][] }[] = [];
  scene.traverse((o: any) => {
    if (!o.isMesh || o.name !== 'place-label' || !o.visible) return;
    const texture = o.material.map;
    const pic = texture.image as HTMLCanvasElement;
    const g = pic.getContext('2d')!;
    if (!saved.has(pic)) saved.set(pic, g.getImageData(0, 0, pic.width, pic.height));
    const own = saved.get(pic)!;
    const img = new ImageData(new Uint8ClampedArray(own.data), own.width, own.height);
    if (mode !== 'as-is') {
      const d = img.data;
      const W = img.width;
      const mid = W / 2;
      // The disc's own colour, above the words; the words' colour, the pixel farthest from it inside the disc.
      const at = (x: number, y: number) => (y * W + x) * 4;
      const disc = [...d.slice(at(mid, Math.round(W * 0.2)), at(mid, Math.round(W * 0.2)) + 4)];
      let ink = disc;
      let far = 0;
      for (let y = 0; y < W; y++)
        for (let x = 0; x < W; x++) {
          if (Math.hypot(x + 0.5 - mid, y + 0.5 - mid) > W * 0.44) continue;
          const i = at(x, y);
          const dist = Math.abs(d[i] - disc[0]) + Math.abs(d[i + 1] - disc[1]) + Math.abs(d[i + 2] - disc[2]);
          if (dist > far) {
            far = dist;
            ink = [...d.slice(i, i + 4)];
          }
        }
      const pale = ink[0] + ink[1] + ink[2] > disc[0] + disc[1] + disc[2];
      const to = pale ? [0, 0, 0] : [255, 255, 255];
      // Each pixel's share of words (0 to 1) along the line from the disc's colour to the words'.
      const span = Math.max(1, Math.abs(ink[0] - disc[0]) + Math.abs(ink[1] - disc[1]) + Math.abs(ink[2] - disc[2]));
      for (let y = 0; y < W; y++)
        for (let x = 0; x < W; x++) {
          if (Math.hypot(x + 0.5 - mid, y + 0.5 - mid) > W * 0.44) continue;
          const i = at(x, y);
          const t = Math.min(1, (Math.abs(d[i] - disc[0]) + Math.abs(d[i + 1] - disc[1]) + Math.abs(d[i + 2] - disc[2])) / span);
          if (t <= 0) continue;
          for (let c = 0; c < 3; c++) d[i + c] = Math.round(disc[c] * (1 - t) + to[c] * t);
          d[i + 3] = Math.round(disc[3] * (1 - t) + 255 * t);
        }
    }
    g.putImageData(img, 0, 0);
    texture.needsUpdate = true;
    const corners = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ].map(([x, y]) => {
      const v = new V(x, y, 0).applyMatrix4(o.matrixWorld).project(camera);
      return [canvas.left + ((v.x + 1) / 2) * canvas.width, canvas.top + ((1 - v.y) / 2) * canvas.height];
    });
    out.push({ text: o.userData.text, look: o.userData.look ?? (o.userData.strong ? 'solid' : 'soft'), corners });
  });
  return out;
}

const LINEAR = Float64Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
/** WCAG luminance of a pixel; in grey, first the pixel as CSS's grayscale(1) draws it. */
function lum(d: Uint8Array, i: number, grey: boolean) {
  if (!grey) return 0.2126 * LINEAR[d[i]] + 0.7152 * LINEAR[d[i + 1]] + 0.0722 * LINEAR[d[i + 2]];
  return LINEAR[Math.min(255, Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]))];
}

interface Reading {
  text: string;
  look: string;
  pixels: number;
  /** The words against the disc round them, in colour and in grey. */
  colour: number;
  grey: number;
}

/** Solves a x = b (8 by 8) by elimination. */
function solve(a: number[][], b: number[]) {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** From a point on the page to the label's card (0 to 1 each way), given where the card's four corners fall. */
function toCard(corners: number[][]) {
  const card = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const a: number[][] = [];
  const b: number[] = [];
  corners.forEach(([x, y], i) => {
    const [u, v] = card[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  });
  const h = solve(a, b);
  return (x: number, y: number) => {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
}

/**
 * Each number's reading at one moment, the readable numbers check's way (4 December): the words' middle colour
 * against the brightest tenth of the disc round them (the darkest tenth, were the words darker than their disc),
 * so a ring or a glow that shows through the disc anywhere near the words counts. The words' pixels are found from two pictures
 * (as they are, and with the words painted the opposite way); the disc from the card's corners on the page.
 */
async function readNumbers(page: Page): Promise<Reading[]> {
  await page.waitForTimeout(700);
  await drawn(page);
  const labels = await page.evaluate(repaint, 'as-is' as const);
  await drawn(page);
  const asIs = decodePng(await page.screenshot());
  await page.evaluate(repaint, 'opposite' as const);
  await drawn(page);
  const opposite = decodePng(await page.screenshot());
  await page.evaluate(repaint, 'as-is' as const);
  await drawn(page);
  const W = asIs.width;
  return labels.map(({ text, look, corners }) => {
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    const [x0, y0, x1, y1] = [Math.max(0, Math.floor(Math.min(...xs))), Math.max(0, Math.floor(Math.min(...ys))), Math.min(W, Math.ceil(Math.max(...xs))), Math.min(asIs.height, Math.ceil(Math.max(...ys)))];
    const card = toCard(corners);
    const px: { i: number; d: number; disc: boolean }[] = [];
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4;
        const [u, v] = card(x + 0.5, y + 0.5);
        // Well inside the disc (painted out to 45 of 96), clear of its rim.
        const disc = Math.hypot(u - 0.5, v - 0.5) <= 0.44;
        px.push({ i, d: Math.abs(lum(asIs.data, i, false) - lum(opposite.data, i, false)), disc });
      }
    const most = Math.max(0, ...px.map((p) => p.d));
    const words = px.filter((p) => p.d >= most * 0.85).map((p) => p.i);
    const ground = px.filter((p) => p.disc && p.d <= most * 0.03).map((p) => p.i);
    const read = (grey: boolean) => {
      if (words.length < 4 || ground.length < 4) return 0;
      const ink = words.map((i) => lum(asIs.data, i, grey)).sort((a, b) => a - b)[Math.floor(words.length / 2)];
      const g = ground.map((i) => lum(asIs.data, i, grey)).sort((a, b) => a - b);
      const median = g[Math.floor(g.length / 2)];
      // The tenth of the disc nearest the words' own lightness.
      const behind = ink > median ? g[Math.floor(g.length * 0.9)] : g[Math.floor(g.length * 0.1)];
      return Math.round(((Math.max(ink, behind) + 0.05) / (Math.min(ink, behind) + 0.05)) * 100) / 100;
    };
    return { text, look, pixels: words.length, colour: read(false), grey: read(true) };
  });
}

/** The burrow's place on the page, for a tap on the bunny in it. */
async function bunnyOnPage(page: Page, burrow: number) {
  const [x, , z] = burrowPos(burrow);
  return page.evaluate(
    ([x, z]) => {
      const { camera } = (window as any).__camera;
      camera.updateMatrixWorld();
      const canvas = document.querySelector('canvas')!.getBoundingClientRect();
      const v = camera.position.clone().set(x, 0.38, z).project(camera);
      return [canvas.left + ((v.x + 1) / 2) * canvas.width, canvas.top + ((1 - v.y) / 2) * canvas.height] as [number, number];
    },
    [x, z] as const,
  );
}

test('every burrow number in level 34 reads at 4.5 to 1 or more, in colour and in grey', async ({ page }) => {
  const size = `${page.viewportSize()!.width}x${page.viewportSize()!.height}`;
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < 34).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForTimeout(1500);
  await watchScene(page);

  const faults: string[] = [];
  const check = async (moment: string, banded?: number) => {
    const readings = await readNumbers(page);
    expect(readings, `${moment} at ${size}: all 15 numbers are on the board`).toHaveLength(15);
    for (const r of readings) {
      if (r.pixels < 4 || r.colour < BAR || r.grey < BAR) faults.push(`${moment} at ${size}: burrow ${r.text} (${r.look} disc) reads ${r.colour} to 1 in colour, ${r.grey} in grey, over ${r.pixels} pixels`);
    }
    const gold = readings.filter((r) => r.look === 'banded').map((r) => r.text);
    if (banded !== undefined && gold.length !== banded) faults.push(`${moment} at ${size}: ${gold.length} numbers banded in gold (${gold.join(', ')}), not ${banded}`);
  };

  const moves = level.moves as { from: number; over: number; to: number }[];
  const half = Math.floor(moves.length / 2);
  for (const [when, upTo] of [
    ['at the start', 0],
    ['halfway', half],
  ] as const) {
    for (let i = 0; i < upTo; i++) await playMove(page, moves[i], i + 1);
    await check(`${when}`, 0);
    await hintButton(page).tap();
    await expect(page.getByTestId('hint-toast')).toBeVisible();
    await check(`${when}, with Hint`, 3);
    await closeHint(page);
    const [x, y] = await bunnyOnPage(page, moves[upTo].from);
    await page.touchscreen.tap(x, y);
    await check(`${when}, a bunny picked`);
  }
  expect(faults).toEqual([]);
});
