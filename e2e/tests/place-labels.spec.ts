import type { Page } from '@playwright/test';
import { placeNames } from '../../apps/web/src/placeNames';
import { LEVELS } from '../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The boards whose words name places by number or letter ("Turn the crystal on row 5, column 3", "Seat an owl on
 * D1", "Leap from burrow 4 over 2 into 1") paint those names on the board (PlaceLabels in @riddle/props), so the
 * words name what the player sees. apps/web/src/placeNames.test.ts holds every level's words to the names it
 * declares; this test opens each such level as a player does, takes a Hint, and checks the board:
 *
 * - it shows each of its labels once, as many as the level declares;
 * - every place the hint names, and every place the moves list's line names now, has its label on the board;
 * - every label stands inside the screen, and under no button, no counter and not under the hint's words.
 *
 * `?debug` for the session, the camera and the canvas's renderer, whose next drawn scene is read for the labels.
 */

/** Each labelled level, and how many labels its board paints. */
const BOARDS: { number: number; labels: number }[] = [
  { number: 13, labels: 7 },
  { number: 15, labels: 14 },
  { number: 16, labels: 6 },
  { number: 17, labels: 10 },
  { number: 18, labels: 12 },
  { number: 23, labels: 9 },
  { number: 24, labels: 14 },
  { number: 25, labels: 7 },
  { number: 26, labels: 10 },
  { number: 27, labels: 12 },
  { number: 32, labels: 10 },
  { number: 33, labels: 10 },
  { number: 34, labels: 15 },
];

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

interface Seen {
  text: string;
  x: number;
  y: number;
  /** What covers the label's middle, if anything: a button's name, "the hint", "the counter". */
  under: string | null;
}

/** The labels in the scene the canvas draws next, each with where its middle falls on the page. */
async function labelsOnScreen(page: Page): Promise<Seen[]> {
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
    const out: { text: string; x: number; y: number; under: string | null }[] = [];
    const scenes = [...w.__drawnScenes] as any[];
    const count = (sc: any) => {
      let n = 0;
      sc.traverse(() => n++);
      return n;
    };
    const scene = scenes.reduce((a, b) => (count(b) > count(a) ? b : a));
    scene.traverse((o: any) => {
      if (!o.isMesh || o.name !== 'place-label' || !o.visible) return;
      const v = o.getWorldPosition(camera.position.clone()).project(camera);
      const x = canvas.left + ((v.x + 1) / 2) * canvas.width;
      const y = canvas.top + ((1 - v.y) / 2) * canvas.height;
      const under = covers.find(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)?.name ?? null;
      out.push({ text: o.userData.text, x, y, under });
    });
    return out;
  });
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
    const toast = page.getByTestId('hint-toast');
    await expect(toast).toBeVisible();
    const hint = (await toast.innerText()).replace(/^💡\s*/, '').trim();
    const spoken = await page.evaluate(() => {
      const s = (window as any).__riddle.getState();
      return s.level.rules.describeState?.(s.history[s.history.length - 1]) ?? '';
    });

    const seen = await labelsOnScreen(page);
    const view = page.viewportSize()!;
    const size = `${view.width} by ${view.height}`;
    expect(seen.length, `${board.labels} labels on the board at ${size}`).toBe(board.labels);
    for (const l of seen) {
      expect(l.x >= 4 && l.x <= view.width - 4 && l.y >= 4 && l.y <= view.height - 4, `label "${l.text}" is on the screen at ${size} (${l.x.toFixed(0)}, ${l.y.toFixed(0)})`).toBe(true);
      expect(l.under, `label "${l.text}" is under nothing at ${size}`).toBeNull();
    }
    const texts = new Set(seen.map((l) => l.text));
    for (const { word, name } of [...placeNames(hint), ...placeNames(spoken)]) {
      expect(texts.has(name), `"${word} ${name}", named in "${hint}" or "${spoken}", is painted on the board`).toBe(true);
    }
  });
}
