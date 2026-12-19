import type { Page } from '@playwright/test';
import { placeNames } from '../../apps/web/src/placeNames';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * The boards whose words name places by number or letter ("Turn the crystal on row 5, column 3", "Seat an owl on
 * D1", "Leap from burrow 4 over 2 into 1") paint those names on the board (PlaceLabels in @riddle/props), so the
 * words name what the player sees. apps/web/src/placeNames.test.ts holds every level's words to the names it
 * declares; this test opens each such level as a player does, takes a Hint, and checks the board:
 *
 * - it shows each of its labels once, as many as the level declares;
 * - every place the hint names, and every place the moves list's line names now, has its label on the board;
 * - every label stands inside the screen, and under no button, no counter and not under the hint's words;
 * - nothing of Hint's or the scene's own runs through a label: where a ring of Hint's reaches a label on the screen,
 *   the label is drawn after the ring, on its solid disc, and no glow (a mesh whose light is added onto what lies
 *   under it, like the moonbeam) is drawn after a label;
 * - on the moonbeam pond, every label is big enough to read on the screen, the far rows' too;
 * - on the boards whose ringed places stand on solid discs, every place the hint names does too, ringed or not:
 *   the bunnies' hint names the burrow it leaps over, which has no ring, and on the light grass a soft disc there
 *   read at under 3 to 1.
 *
 * It looks at the start of the level and again halfway through it, each time with Hint taken.
 *
 * `?debug` for the session, the camera and the canvas's renderer, whose next drawn scene is read for the labels.
 */

/**
 * Each labelled level, how many labels its board paints, and the smallest a label may be on the screen (its narrower
 * way), in page pixels. `solid`: the board puts what Hint names on solid discs, and this gives the names its hint
 * holds (by default the place names, `placeNames`).
 */
const BOARDS: { number: number; labels: number; minPx?: number; solid?: (hint: string) => string[] }[] = [
  { number: 13, labels: 7, solid: named },
  { number: 15, labels: 14 },
  { number: 16, labels: 6, solid: named },
  // LABEL_MIN_PX in levels/17-moonbeam-mirrors/src/layout.ts, less a pixel for rounding.
  { number: 17, labels: 10, minPx: 21, solid: named },
  { number: 18, labels: 12 },
  { number: 23, labels: 9, solid: named },
  { number: 24, labels: 14 },
  { number: 25, labels: 7, solid: named },
  { number: 26, labels: 10, minPx: 21, solid: named },
  { number: 27, labels: 12 },
  { number: 32, labels: 10, solid: named },
  { number: 33, labels: 10 },
  // "Leap from burrow 4 over 2 into 1": three burrows, though only "burrow" stands before the first.
  { number: 34, labels: 15, solid: (hint) => [...hint.matchAll(/\b(?:burrows?|over|into)\s+(\d+)\b/g)].map((m) => m[1]) },
];

/** The names of the places a hint names, as `placeNames` reads them. */
function named(hint: string) {
  return placeNames(hint).map((p) => p.name);
}

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

interface Seen {
  text: string;
  x: number;
  y: number;
  /** What covers the label's middle, if anything: a button's name, "the hint", "the counter". */
  under: string | null;
  /** How big the label is on the page across its narrower way (a label lying on the ground is seen flattened), in pixels. */
  size: number;
  /** Drawn on its solid disc. */
  strong: boolean;
  renderOrder: number;
  /** Each ring of Hint's whose band reaches the label's disc on the screen, with its render order. */
  rings: number[];
}

interface Board {
  labels: Seen[];
  /** The render order of every glow in the scene that is drawn after a label, with its name or type. */
  glowsAfterLabels: string[];
}

/** The labels in the scene the canvas draws next, each with where its middle falls on the page, and what it lies under. */
async function labelsOnScreen(page: Page): Promise<Board> {
  await page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    if (gl.__placeLabelsWatched) return;
    gl.__placeLabelsWatched = true;
    const render = gl.render;
    // The level's scene, not a post-processing pass's own little scene: the one with the most in it.
    w.__drawnScenes = new Set();
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene) w.__drawnScenes.add(scene);
      return render.call(this, scene, camera);
    };
  });
  // The hint's ring and the scene's own life draw a frame soon.
  await page.waitForFunction(() => (window as any).__drawnScenes.size > 0, null, { timeout: 20_000 });
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const w = window as any;
    const { camera } = w.__camera;
    camera.updateMatrixWorld();
    const canvas = document.querySelector('canvas')!.getBoundingClientRect();
    const covers: { name: string; box: DOMRect }[] = [];
    for (const b of document.querySelectorAll('button, [data-testid="hint-toast"]')) {
      const box = b.getBoundingClientRect();
      const style = getComputedStyle(b);
      if (!box.width || !box.height || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const name = b.getAttribute('data-testid') === 'hint-toast' ? 'the hint' : `the "${b.getAttribute('aria-label') ?? (b as HTMLElement).innerText.trim()}" button`;
      covers.push({ name, box });
    }
    const best = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /(^|\s)best \d+$/i.test(e.textContent ?? ''));
    if (best?.parentElement) covers.push({ name: 'the counter', box: best.parentElement.getBoundingClientRect() });
    const scenes = [...w.__drawnScenes] as any[];
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = scenes.reduce((a, b) => (count(b) > count(a) ? b : a));
    scene.updateMatrixWorld();

    const V = camera.position.constructor;
    /** A point in a mesh's own space, on the page. */
    const toPage = (o: any, x: number, y: number) => {
      const v = new V(x, y, 0).applyMatrix4(o.matrixWorld).project(camera);
      return [canvas.left + ((v.x + 1) / 2) * canvas.width, canvas.top + ((1 - v.y) / 2) * canvas.height] as [number, number];
    };
    const inside = (p: [number, number], poly: [number, number][]) => {
      let yes = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) yes = !yes;
      }
      return yes;
    };

    // Hint's rings, each as its band's outer and inner edge on the page (the dark edges included).
    const rings: { inner: [number, number][]; outer: [number, number][]; renderOrder: number }[] = [];
    // Everything whose light is added onto what lies under it.
    const glows: { name: string; renderOrder: number }[] = [];
    let labelOrder = Infinity;
    scene.traverse((o: any) => {
      if (!o.visible) return;
      if (o.name === 'place-label') labelOrder = Math.min(labelOrder, o.renderOrder);
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      if (mats.some((m: any) => m.visible !== false && m.blending === 2 /* THREE.AdditiveBlending */)) glows.push({ name: o.name || o.type, renderOrder: o.renderOrder });
      if (!o.isMesh || o.name !== 'hint-mark') return;
      const pos = o.geometry.attributes.position;
      let lo = Infinity;
      let hi = 0;
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getY(i));
        lo = Math.min(lo, r);
        hi = Math.max(hi, r);
      }
      // The band as drawn, a ring flat on the ground or a halo upright round a figure, wherever the pulse has it now.
      const around = (r: number) => Array.from({ length: 48 }, (_, i) => toPage(o, Math.cos((i / 48) * Math.PI * 2) * r, Math.sin((i / 48) * Math.PI * 2) * r));
      rings.push({ inner: around(lo), outer: around(hi), renderOrder: o.renderOrder });
    });

    const labels: any[] = [];
    scene.traverse((o: any) => {
      if (!o.isMesh || o.name !== 'place-label' || !o.visible) return;
      const [x, y] = toPage(o, 0, 0);
      const under = covers.find(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)?.name ?? null;
      const [lx, ly] = toPage(o, -0.5, 0);
      const [rx, ry] = toPage(o, 0.5, 0);
      const [tx, ty] = toPage(o, 0, 0.5);
      const [bx, by] = toPage(o, 0, -0.5);
      // Points over the label's disc (its painted disc is 0.47 of the card wide each way from the middle).
      const disc: [number, number][] = [];
      for (let r = 0.1; r <= 0.45; r += 0.07) for (let a = 0; a < 16; a++) disc.push(toPage(o, Math.cos((a / 16) * Math.PI * 2) * r, Math.sin((a / 16) * Math.PI * 2) * r));
      disc.push([x, y]);
      const reaching = rings.filter((ring) => disc.some((p) => inside(p, ring.outer) && !inside(p, ring.inner))).map((ring) => ring.renderOrder);
      labels.push({ text: o.userData.text, x, y, under, size: Math.min(Math.hypot(rx - lx, ry - ly), Math.hypot(tx - bx, ty - by)), strong: !!o.userData.strong, renderOrder: o.renderOrder, rings: reaching });
    });
    return { labels, glowsAfterLabels: glows.filter((g) => g.renderOrder >= labelOrder).map((g) => `${g.name} (render order ${g.renderOrder})`) };
  });
}

async function checkBoard(page: Page, board: (typeof BOARDS)[number], when: string) {
  const toast = page.getByTestId('hint-toast');
  await expect(toast).toBeVisible();
  const hint = (await toast.innerText()).replace(/^💡\s*/, '').trim();
  const spoken = await page.evaluate(() => {
    const s = (window as any).__riddle.getState();
    return s.level.rules.describeState?.(s.history[s.history.length - 1]) ?? '';
  });

  const { labels: seen, glowsAfterLabels } = await labelsOnScreen(page);
  const view = page.viewportSize()!;
  const size = `${view.width} by ${view.height}, ${when}`;
  expect(seen.length, `${board.labels} labels on the board at ${size}`).toBe(board.labels);
  for (const l of seen) {
    expect(l.x >= 4 && l.x <= view.width - 4 && l.y >= 4 && l.y <= view.height - 4, `label "${l.text}" is on the screen at ${size} (${l.x.toFixed(0)}, ${l.y.toFixed(0)})`).toBe(true);
    expect(l.under, `label "${l.text}" is under nothing at ${size}`).toBeNull();
    if (l.rings.length) {
      expect(l.strong && l.rings.every((r) => r < l.renderOrder), `Hint's ring reaches label "${l.text}" at ${size}: the label is drawn over it, on its solid disc`).toBe(true);
    }
    if (board.minPx) expect(l.size, `label "${l.text}" is at least ${board.minPx} pixels across its narrower way at ${size}`).toBeGreaterThanOrEqual(board.minPx);
  }
  expect(glowsAfterLabels, `no glow is drawn over the labels at ${size}`).toEqual([]);
  if (board.solid) {
    // A jar's hint names both jars ("Move the blue bubble from jar 1 to empty jar 5"): the one Hint rings and the other.
    for (const name of board.solid(hint)) {
      // A row and a column can share a number ("row 5, column 3" and column 5): one of them stands solid.
      const label = seen.filter((l) => l.text === name);
      expect(label.some((l) => l.strong), `label "${name}", named in "${hint}", stands on its solid disc at ${size}`).toBeTruthy();
    }
  }
  const texts = new Set(seen.map((l) => l.text));
  for (const { word, name } of [...placeNames(hint), ...placeNames(spoken)]) {
    expect(texts.has(name), `"${word} ${name}", named in "${hint}" or "${spoken}", is painted on the board`).toBe(true);
  }
}

for (const board of BOARDS) {
  const level = LEVELS.find((l) => l.number === board.number)!;
  test(`level ${board.number} ${level.title}: the board shows each place its words name`, async ({ page }) => {
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    // The camera lands.
    await page.waitForTimeout(2500);

    await hintButton(page).tap();
    await checkBoard(page, board, 'at the start');

    // Halfway through, by the shortest way, and Hint again.
    const half = Math.floor(level.moves.length / 2);
    for (let i = 0; i < half; i++) await playMove(page, level.moves[i], i + 1);
    await page.waitForTimeout(2000);
    await hintButton(page).tap();
    await checkBoard(page, board, `after ${half} moves`);
  });
}
