import type { Page } from '@playwright/test';
import { lossCases } from '../loss-paths';
import { ENDLESS_URL, firstJugButtonLooks, hintedJugButton, jugButtonLooks, jugButtons, passRiddleCard, winRiddle } from '../endlessJugs';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Reduce Motion (Settings > Accessibility > Motion on an iPhone or iPad; the browser reports it as
 * `prefers-reduced-motion: reduce`). With it on, the game must hold still unless the player moves
 * something: no camera fly-in at the start, no ambient loops (water, bobbing, swaying, twinkling,
 * pulsing hint marks), no camera zoom on a loss. With it off, everything is as before.
 *
 * "Still" is measured on the drawn scene: two pictures of the canvas a second apart, once the scene
 * has settled, and the share of pixels that differ between them. Every level is won by taps with the
 * setting on in the real-tap run's `iphone-landscape-reduce-motion` project (e2e/taps/playwright.config.ts).
 *
 * Endless Jugs is held to the same: riddle 1 of a fixed run and the riddle after "Next riddle" open with no fly-in and
 * hold still, Hint's ring and its gold button over a held jug hold still, and so does the scene behind the win card;
 * at the project's size, and once at an iPad's smallest window (e2e/endlessJugs.ts).
 */

/** Share of the canvas's pixels that may differ between two pictures a second apart, with Reduce Motion on. */
const STILL = 0.002;

const CASES = await lossCases();

/** The share of pixels where a colour channel differs by more than 8 between two pictures of the same size. */
async function diffShare(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(async ([pa, pb]) => {
    const load = async (s: string) => {
      const blob = await (await fetch(`data:image/png;base64,${s}`)).blob();
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      return g.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    const [x, y] = await Promise.all([load(pa), load(pb)]);
    let changed = 0;
    for (let i = 0; i < x.length; i += 4) {
      if (Math.abs(x[i] - y[i]) > 8 || Math.abs(x[i + 1] - y[i + 1]) > 8 || Math.abs(x[i + 2] - y[i + 2]) > 8) changed++;
    }
    return changed / (x.length / 4);
  }, [a.toString('base64'), b.toString('base64')] as const);
}

/** Two pictures of the canvas `gapMs` apart; the share of pixels where a colour channel differs by more than 8. */
async function changedShare(page: Page, gapMs = 1000): Promise<number> {
  const canvas = page.locator('canvas');
  const a = await canvas.screenshot();
  await page.waitForTimeout(gapMs);
  const b = await canvas.screenshot();
  return diffShare(page, a, b);
}

/** At least this many pixels change where the hint mark is drawn: level 2's smallest ring, round the goat, has over a thousand. */
const MARK_PIXELS = 300;
/** Share of the mark's own pixels that may differ between two pictures with Reduce Motion on. */
const STILL_MARK = 0.02;

type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * The pixels where a colour channel differs by more than 8 between two pictures, and the box round them, 12 pixels
 * wider on each side. With `inside`, only the pixels inside that box are looked at.
 */
async function pixelsChanged(page: Page, a: Buffer, b: Buffer, inside?: Box): Promise<{ count: number; box: Box }> {
  return page.evaluate(
    async ([pa, pb, within]) => {
      const load = async (s: string) => {
        const blob = await (await fetch(`data:image/png;base64,${s}`)).blob();
        const bmp = await createImageBitmap(blob);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext('2d')!;
        g.drawImage(bmp, 0, 0);
        return { w: bmp.width, h: bmp.height, d: g.getImageData(0, 0, bmp.width, bmp.height).data };
      };
      const [x, y] = await Promise.all([load(pa), load(pb)]);
      const area = within ?? { x0: 0, y0: 0, x1: x.w - 1, y1: x.h - 1 };
      let count = 0;
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (let py = Math.max(0, area.y0); py <= Math.min(x.h - 1, area.y1); py++) {
        for (let px = Math.max(0, area.x0); px <= Math.min(x.w - 1, area.x1); px++) {
          const i = (py * x.w + px) * 4;
          if (Math.abs(x.d[i] - y.d[i]) > 8 || Math.abs(x.d[i + 1] - y.d[i + 1]) > 8 || Math.abs(x.d[i + 2] - y.d[i + 2]) > 8) {
            count++;
            box.x0 = Math.min(box.x0, px);
            box.y0 = Math.min(box.y0, py);
            box.x1 = Math.max(box.x1, px);
            box.y1 = Math.max(box.y1, py);
          }
        }
      }
      return { count, box: { x0: box.x0 - 12, y0: box.y0 - 12, x1: box.x1 + 12, y1: box.y1 + 12 } };
    },
    [a.toString('base64'), b.toString('base64'), inside ?? null] as const,
  );
}

/**
 * Watches the scene camera frame by frame, from now until `ms` after the first frame at which the camera exists and the
 * level (or riddle) numbered `number` is the one being played, and notes each place it moved to, and when. Runs in the
 * page, from its first moment when given to addInitScript: the fly-in starts as the scene is set up, and on a machine
 * that draws in software the rules card can come after it is over. Read with `cameraMoves`.
 */
function watchCamera({ ms, number }: { ms: number; number: number }) {
  const w = window as any;
  const moves: { t: number; at: number[] }[] = [];
  w.__cameraMoves = null;
  let end = 0;
  let last = '';
  const look = () => {
    const camera = w.__camera?.camera;
    if (camera) {
      if (!end && w.__riddle?.getState().level.number === number) end = performance.now() + ms;
      const p = camera.position;
      const key = [p.x, p.y, p.z].map((n: number) => n.toFixed(3)).join(',');
      if (key !== last) moves.push({ t: performance.now(), at: [p.x, p.y, p.z] });
      last = key;
    }
    if (!end || performance.now() < end) requestAnimationFrame(look);
    else w.__cameraMoves = moves;
  };
  requestAnimationFrame(look);
}

/**
 * How the camera moved as the scene opened. The scene's first frames can be drawn from the level's raw camera; on its
 * own first frame the rig cuts to the view fitted to the screen, and some levels' controls settle that view a frame or
 * two later (levels 8 and 10: about 0.1 s, and a third of a unit). Those are cuts. A fly-in starts far out (seven units
 * or more from the view) and eases in over 2.2 s. Drawn in software here, the first frames can come late, so that
 * little of it is left to see: it is told by either sign, the far start (`farthest`, after the first cut) or the time
 * it takes (`spanMs`, from the first move to the last).
 */
async function cameraMoves(page: Page): Promise<{ frames: number; spanMs: number; farthest: number }> {
  await page.waitForFunction(() => (window as any).__cameraMoves != null, null, { timeout: 60_000 });
  const seen = await page.evaluate(() => (window as any).__cameraMoves as { t: number; at: number[] }[]);
  const rest = seen[seen.length - 1].at;
  const moved = seen.slice(1);
  return {
    frames: moved.length,
    spanMs: moved.length ? Math.round(moved[moved.length - 1].t - moved[0].t) : 0,
    farthest: Math.max(0, ...moved.map(({ at }) => Math.hypot(at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]))),
  };
}

/** The longest time from the camera's first cut to its last, and the farthest it may stand from its view after the first cut, that are still no fly-in. */
const CUTS_WITHIN_MS = 500;
const CUTS_WITHIN = 1;

/**
 * Endless Jugs' scene has no controls that settle its view a frame later, as levels 8 and 10 have: the camera cuts to its
 * view in one move and stands there (measured on 12 Dec 2026: at both sizes, the first frame the rig draws is at the
 * view, to the millimetre). So a riddle may move the camera once at most, and stand no farther than this from its view
 * after its first cut. A slow drift into place drawn in software can show only one or two frames of its 1.6 s, the
 * first frame being late; each frame it shows is a second move.
 */
const ENDLESS_CUTS = { moves: 1, within: 0.05 };

/** No fly-in: the camera cut to its view, and did not travel there. `moves`: the most moves it may make in all. */
function expectNoFlyIn(seen: { frames: number; spanMs: number; farthest: number }, what: string, { moves = Infinity, within = CUTS_WITHIN }: { moves?: number; within?: number } = {}) {
  const how = `${seen.frames} frames moved the camera, over ${seen.spanMs} ms, from at most ${seen.farthest.toFixed(2)} units off its view`;
  expect(seen.farthest, `${what}: how far from its view the camera stood after its first cut (${how})`).toBeLessThanOrEqual(within);
  expect(seen.spanMs, `${what}: time from the camera's first move to its last (${how})`).toBeLessThanOrEqual(CUTS_WITHIN_MS);
  expect(seen.frames, `${what}: how many times the camera moved (${how})`).toBeLessThanOrEqual(moves);
}

const cameraAt = (page: Page) =>
  page.evaluate(() => {
    const p = window.__camera!.camera.position;
    return [p.x, p.y, p.z].map((n: number) => Math.round(n * 1000) / 1000);
  });

/** Opens a level past its rules card and waits until the loading curtain has gone. */
async function openLevel(page: Page, level: (typeof LEVELS)[number]) {
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 60_000 });
}

const IPAD = { width: 1024, height: 768 };

/** Opens Endless Jugs at riddle 1 of a fixed run (e2e/endlessJugs.ts), past its rules card. Returns how the camera moved as it opened. */
async function openEndless(page: Page) {
  await page.addInitScript(watchCamera, { ms: 4000, number: 1 });
  await page.goto(ENDLESS_URL);
  const seen = await cameraMoves(page);
  await passRiddleCard(page, 1);
  return seen;
}

/** A picture of the whole page: the scene and everything drawn over it (the jugs' buttons and labels are HTML). */
const pagePicture = (page: Page) => page.screenshot();

/** The pixels of a part of the page, from a picture of the whole page. */
async function boxOf(locator: import('@playwright/test').Locator): Promise<Box> {
  const b = (await locator.boundingBox())!;
  return { x0: Math.floor(b.x) - 6, y0: Math.floor(b.y) - 6, x1: Math.ceil(b.x + b.width) + 6, y1: Math.ceil(b.y + b.height) + 6 };
}

/** The share of a box's pixels that differ between two pictures of the page. */
async function shareIn(page: Page, a: Buffer, b: Buffer, box: Box): Promise<number> {
  const { count } = await pixelsChanged(page, a, b, box);
  return count / ((box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1));
}

test.describe('with Reduce Motion on', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const level of LEVELS) {
    const nn = String(level.number).padStart(2, '0');
    test(`level ${nn} ${level.id}: no fly-in, and the scene holds still`, async ({ page }) => {
      await page.addInitScript(watchCamera, { ms: 4000, number: level.number });
      await openLevel(page, level);
      expectNoFlyIn(await cameraMoves(page), 'while the level opens');
      const first = await cameraAt(page);
      // Whatever eases into place at the start has done so; after that nothing moves.
      await page.waitForTimeout(1500);
      const share = await changedShare(page);
      expect(share, `share of the scene that changed in a second (at most ${STILL})`).toBeLessThanOrEqual(STILL);
      expect(await cameraAt(page), 'the camera stays where it started').toEqual(first);
    });
  }

  test('level 02 wolf-goat-cabbage: the hint mark is shown and holds still', async ({ page }) => {
    const level = LEVELS.find((l) => l.id === 'wolf-goat-cabbage')!;
    await openLevel(page, level);
    await page.waitForTimeout(1500);
    // Pictures of the scene alone. A picture of the canvas also takes in the HTML drawn over it: the hint's
    // caption, which goes 5 s after the tap by design (on a slow machine, between two pictures), and the buttons.
    const canvas = page.locator('canvas');
    const scene = () => canvas.screenshot({ style: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    const before = await scene();
    await page.getByRole('button', { name: 'Hint' }).first().tap();
    await expect(page.getByTestId('hint-spoken')).not.toBeEmpty();
    // The mark is drawn: where the scene changed from before the hint.
    await expect.poll(async () => (await pixelsChanged(page, before, await scene())).count, { message: 'the hint mark is drawn', timeout: 30_000 }).toBeGreaterThan(MARK_PIXELS);
    await page.waitForTimeout(600);
    // ... and it does not pulse. Four pictures at uneven gaps, so that no pulse can match one gap by its own beat.
    const shots = [await scene()];
    for (const gap of [300, 450, 700]) {
      await page.waitForTimeout(gap);
      shots.push(await scene());
    }
    const mark = await pixelsChanged(page, before, shots[0]);
    expect(mark.count, 'pixels of the hint mark').toBeGreaterThan(MARK_PIXELS);
    for (let i = 1; i < shots.length; i++) {
      const inMark = await pixelsChanged(page, shots[i - 1], shots[i], mark.box);
      expect(inMark.count / mark.count, `share of the mark's ${mark.count} pixels that changed, pictures ${i} and ${i + 1}`).toBeLessThanOrEqual(STILL_MARK);
      expect(await diffShare(page, shots[i - 1], shots[i]), `share of the scene that changed, pictures ${i} and ${i + 1}`).toBeLessThanOrEqual(STILL);
    }
  });

  for (const { level, path, kind } of CASES) {
    const nn = String(level.number).padStart(2, '0');
    test(`level ${nn} ${level.id}${kind ? ` (${kind})` : ''}: a loss does not zoom or shake the camera`, async ({ page }) => {
      await openLevel(page, level);
      const before = path.slice(0, -1);
      // Set the position just before the loss at once, as an undo would show it.
      await page.evaluate((moves) => {
        const store = window.__riddle as any;
        const s = store.getState();
        const rules = s.level.rules;
        const history = [rules.initialState];
        for (const m of moves) history.push(rules.apply(history[history.length - 1], m));
        store.setState({ history, moves, future: [], status: rules.status(history[history.length - 1]), hint: null });
      }, before);
      await page.waitForTimeout(800);
      const rest = await cameraAt(page);
      await playMove(page, path[path.length - 1], before.length + 1);
      // Through the loss scene to its card, the camera stays put.
      const seen: number[][] = [];
      for (let i = 0; i < 8; i++) {
        seen.push(await cameraAt(page));
        await page.waitForTimeout(250);
      }
      for (const at of seen) expect(at, 'the camera during the loss scene').toEqual(rest);
      await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
    });
  }

  // Endless Jugs, at the project's iPhone size, and once more at an iPad's smallest window held sideways (in the
  // `iphone-landscape` project alone, so it runs once).
  for (const ipad of [false, true]) {
    test.describe(`Endless Jugs${ipad ? ', on an iPad' : ''}`, () => {
      if (ipad) test.use({ viewport: IPAD });
      test.beforeEach(() => {
        test.skip(ipad && test.info().project.name !== 'iphone-landscape', 'the iPad size is set here: one project is enough');
      });

      test('riddle 1: no fly-in, and the scene holds still', async ({ page }) => {
        expectNoFlyIn(await openEndless(page), 'while riddle 1 opens', ENDLESS_CUTS);
        const first = await cameraAt(page);
        await page.waitForTimeout(1500);
        const share = await changedShare(page);
        expect(share, `share of the scene that changed in a second (at most ${STILL})`).toBeLessThanOrEqual(STILL);
        expect(await cameraAt(page), 'the camera stays where it started').toEqual(first);
      });

      test('the hint ring, and the hinted move\'s gold button over the jug, hold still', async ({ page }) => {
        await openEndless(page);
        const { button: gold } = await hintedJugButton(page);
        // Held still is not faded: the hinted button is drawn gold, and no other is, at once and again six seconds on,
        // after the pictures (a fade by transition, which the page's Reduce Motion rule keeps, would show here).
        const named = (await gold.getAttribute('aria-label'))!;
        // Gold greyed by a filter, faded by opacity, mixed with the scene by a blend, or cut by a mask or clip, on the
        // button or a box that holds it, is no gold, nor is a button that is hidden (after the first look). The first look
        // is the buttons' as they were put on the page: gold from the first frame, however slowly this test reads.
        const expectGold = async (when: string) => {
          const looks = when === 'as it was put on the page' ? await firstJugButtonLooks(page, named) : await jugButtonLooks(page);
          const seen = `the buttons over the jug, ${when}: ${JSON.stringify(looks)}`;
          expect(looks.find((l) => l.name === named)?.gold, `"${named}", the hinted move's button, is drawn gold, ${when} (${seen})`).toBe(true);
          expect(looks.find((l) => l.name === named)?.veils, `what greys or fades the gold of "${named}", ${when} (${seen})`).toEqual([]);
          expect(looks.filter((l) => l.name !== named && l.gold).map((l) => l.name), `other buttons drawn gold, ${when} (${seen})`).toEqual([]);
        };
        await expectGold('as it was put on the page');
        await expectGold('at once');
        const shown = Date.now();
        await page.waitForTimeout(600);
        const box = await boxOf(gold);
        // Four pictures of the whole page at uneven gaps, so that no pulse can match one gap by its own beat.
        const shots = [await pagePicture(page)];
        for (const gap of [300, 450, 700]) {
          await page.waitForTimeout(gap);
          shots.push(await pagePicture(page));
        }
        for (let i = 1; i < shots.length; i++) {
          expect(await shareIn(page, shots[i - 1], shots[i], box), `share of the gold button's pixels that changed, pictures ${i} and ${i + 1}`).toBeLessThanOrEqual(STILL_MARK);
          expect(await diffShare(page, shots[i - 1], shots[i]), `share of the page that changed, pictures ${i} and ${i + 1}`).toBeLessThanOrEqual(STILL);
        }
        await page.waitForTimeout(Math.max(0, 6000 - (Date.now() - shown)));
        await expectGold('six seconds on');
      });

      test('a won riddle holds still behind its win card, and the next riddle opens with no fly-in', async ({ page }) => {
        await openEndless(page);
        await page.waitForTimeout(800);
        const rest = await cameraAt(page);
        await winRiddle(page);
        // The win: no camera move, and once the card is up, the scene and the card hold still.
        expect(await cameraAt(page), 'the camera after the win').toEqual(rest);
        await page.waitForTimeout(2500);
        const a = await pagePicture(page);
        await page.waitForTimeout(1000);
        const b = await pagePicture(page);
        expect(await diffShare(page, a, b), `share of the page that changed in a second under the win card (at most ${STILL})`).toBeLessThanOrEqual(STILL);
        // The next riddle is a new screen: it opens as the first did.
        // Counted from the tap to 2.6 s after riddle 2 is up: before that the camera stands where riddle 1 left it,
        // which is where riddle 2's view starts.
        await page.evaluate(watchCamera, { ms: 4000, number: 2 });
        await page.getByRole('button', { name: 'Next riddle' }).tap();
        const seen = await cameraMoves(page);
        await passRiddleCard(page, 2);
        expectNoFlyIn(seen, 'while riddle 2 opens', ENDLESS_CUTS);
        await page.waitForTimeout(1500);
        expect(await changedShare(page), `share of riddle 2's scene that changed in a second (at most ${STILL})`).toBeLessThanOrEqual(STILL);
      });
    });
  }
});

test.describe('with Reduce Motion off', () => {
  test.use({ reducedMotion: 'no-preference' });

  // The same measures see motion when the setting is off, so a pass above is not a blind spot.
  // (The fly-in is not checked here: drawn in software, the scene's first frames can come after the 2.2 s
  // the fly-in lasts, and the camera then starts at its end, setting or no setting.)
  test('level 01 wolf-two-sheep: the scene moves as before', async ({ page }) => {
    const level = LEVELS.find((l) => l.id === 'wolf-two-sheep')!;
    await openLevel(page, level);
    await page.waitForTimeout(1500);
    expect(await changedShare(page)).toBeGreaterThan(STILL * 5);
  });

  test('Endless Jugs: the scene moves, and the hinted move\'s gold button pulses, as before', async ({ page }) => {
    await openEndless(page);
    await page.waitForTimeout(1500);
    expect(await changedShare(page), 'share of the scene that changed in a second').toBeGreaterThan(STILL * 5);
    const { button: gold } = await hintedJugButton(page);
    await page.waitForTimeout(600);
    const box = await boxOf(gold);
    // The pulse takes a second: of four pictures at uneven gaps, some pair differs.
    const shots = [await pagePicture(page)];
    for (const gap of [300, 450, 700]) {
      await page.waitForTimeout(gap);
      shots.push(await pagePicture(page));
    }
    const shares: number[] = [];
    for (let i = 1; i < shots.length; i++) shares.push(await shareIn(page, shots[i - 1], shots[i], box));
    expect(Math.max(...shares), `share of the gold button's pixels that changed between pictures: ${shares.map((n) => n.toFixed(3)).join(', ')}`).toBeGreaterThan(STILL_MARK * 2);
    // The pulse sits on the gold button alone: read by how each button over the jug is drawn, scaled or not, ten times
    // over a second and a half, it swells and every other button, live or greyed, keeps its size, neither swelling nor
    // shrinking. (Pictures can't tell this apart: the gold one's shadow swells over its neighbours.)
    const named = (await gold.getAttribute('aria-label'))!;
    const swells = new Map<string, number>();
    const sizes = new Map<string, number[]>();
    for (let i = 0; i < 10; i++) {
      for (const { name, scale } of await jugButtons(page).evaluateAll((bs) => bs.map((b) => ({ name: b.getAttribute('aria-label') ?? '', scale: new DOMMatrixReadOnly(getComputedStyle(b).transform === 'none' ? undefined : getComputedStyle(b).transform).a })))) {
        swells.set(name, Math.max(swells.get(name) ?? 1, scale));
        sizes.set(name, [...(sizes.get(name) ?? []), Math.round(scale * 1000) / 1000]);
      }
      await page.waitForTimeout(150);
    }
    const seen = `scales read: ${JSON.stringify(Object.fromEntries(sizes))}`;
    expect(swells.get(named), `the most the gold "${named}" swelled (${seen})`).toBeGreaterThan(1.02);
    expect([...sizes].filter(([name, read]) => name !== named && read.some((v) => Math.abs(v - 1) > 0.001)).map(([name]) => name), `other buttons over the jug that swelled or shrank (${seen})`).toEqual([]);
  });
});
