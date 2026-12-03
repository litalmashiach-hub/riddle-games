import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectClean, mapButton, passRulesCard, playMove, test, waitForSession, type PageFaults } from './fixtures';

/**
 * One 3D context for a whole sitting (docs/one-3d-context.md).
 *
 * WebKit keeps memory for every 3D context a page has opened: in the iPhone app about 21 MB of its graphics
 * process for each level a player opened. So the play screen draws every level in one canvas and one context,
 * made with the first level and kept. These tests count the contexts the page is handed, and fail when a
 * second one is made where the first was still good: from level to level, by "Next level", from riddle to
 * riddle in Endless Jugs, by the SD/HD button, or by "Try again" on a scene that was only slow.
 *
 * A context that is really gone (the device took it and did not give it back) is replaced by one new one,
 * and that one is kept in its turn.
 *
 * The same scene at every phone size: one size is enough.
 */

const here = dirname(fileURLToPath(import.meta.url));
/** Counts every WebGL object the page makes and frees (e2e/memory/gl-ledger.js). */
const LEDGER = readFileSync(join(here, '..', 'memory', 'gl-ledger.js'), 'utf8');

const [one, two, three] = LEVELS;
const curtain = (page: Page) => page.getByRole('status', { name: 'Loading level' });
const message = (page: Page) => page.getByRole('alertdialog', { name: "This level can't be shown" });
const mapHeading = (page: Page) => page.getByRole('heading', { name: 'Riddle Games' });

/** Counts the canvases that were handed a 3D context, from the page's first script on. */
async function countContexts(page: Page) {
  await page.addInitScript(LEDGER);
  await page.addInitScript(() => {
    const count = { made: 0 };
    (window as any).__contexts = count;
    const seen = new WeakSet<object>();
    for (const C of [HTMLCanvasElement, (window as any).OffscreenCanvas]) {
      if (!C) continue;
      const getContext = C.prototype.getContext;
      C.prototype.getContext = function (this: object, type: string, ...rest: unknown[]) {
        const got = getContext.call(this, type, ...rest);
        if (got && /webgl/i.test(type) && !seen.has(this)) {
          seen.add(this);
          count.made++;
        }
        return got;
      };
    }
  });
}

interface Count {
  /** Canvases that were handed a 3D context since the page loaded. */
  made: number;
  /** The game's own count of the stages it built (sceneStage.ts), or null before the first. */
  stages: number | null;
  /** Canvases in the page now. */
  canvases: number;
  /** WebGL objects alive in contexts that are not lost. */
  live: Record<string, number>;
}

const read = (page: Page): Promise<Count> =>
  page.evaluate(() => {
    const w = window as any;
    return { made: w.__contexts.made, stages: w.__stage ? w.__stage.made() : null, canvases: document.querySelectorAll('canvas').length, live: w.__glLedger.read().live };
  });

/** What takes a 3D context faults that the test plants: taken out, anything else still fails the test. */
const PLANTED = /WebGL|context|3D scene could not be drawn/i;
function dropPlanted(faults: PageFaults) {
  faults.consoleErrors = faults.consoleErrors.filter((t) => !PLANTED.test(t));
  faults.pageErrors = faults.pageErrors.filter((t) => !PLANTED.test(t));
}

/** The level is open and its scene drawn: the rules card passed, the loading sign gone. */
async function enter(page: Page, level: { id: string; title: string }) {
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await expect(curtain(page)).toHaveCount(0, { timeout: 120_000 });
}

/** A fresh frame holds a picture, not one flat colour: read from the canvas right after the scene's own drawing. */
async function expectSceneDrawn(page: Page, what: string) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<number>((done) => {
              requestAnimationFrame(() => {
                const canvas = document.querySelector('canvas');
                const gl = (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')) as WebGL2RenderingContext | null | undefined;
                if (!canvas || !gl || gl.isContextLost()) return done(0);
                const colours = new Set<number>();
                const px = new Uint8Array(4);
                for (let x = 1; x < 12; x++) {
                  for (let y = 1; y < 8; y++) {
                    gl.readPixels(Math.floor((canvas.width * x) / 12), Math.floor((canvas.height * y) / 8), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
                    colours.add((px[0] << 16) | (px[1] << 8) | px[2]);
                  }
                }
                done(colours.size);
              });
            }),
        ),
      { message: `${what}: the scene is drawn (colours found at 77 points of a fresh frame)`, timeout: 30_000 },
    )
    .toBeGreaterThan(8);
}

/**
 * Back on the map, with the level's scene taken down: the kept canvas is out of the page. Returns what the kept
 * context still holds, once that has stopped changing (the scene is taken down a moment after it has left the page).
 */
async function onMap(page: Page, what: string): Promise<Record<string, number>> {
  await expect(mapHeading(page)).toBeVisible();
  await expect(page.locator('canvas'), `${what}: no canvas in the page on the map`).toHaveCount(0);
  let live: Record<string, number> = {};
  let before = '';
  await expect
    .poll(
      async () => {
        live = (await read(page)).live;
        const now = JSON.stringify(live);
        const settled = now === before && live.Texture + live.Buffer + live.VertexArray < 40;
        before = now;
        return settled;
      },
      { message: `${what}: the level's 3D objects are freed`, timeout: 20_000, intervals: [700] },
    )
    .toBe(true);
  return live;
}

/** Wins the open level, or the open Endless Jugs riddle, by the shortest way its own rules give. */
async function win(page: Page) {
  const moves = await page.evaluate(() => {
    const { level } = window.__riddle!.getState();
    const { rules } = level;
    const from = new Map<string, { prev: string; move: unknown } | null>([[rules.key(rules.initialState), null]]);
    let edge = [rules.initialState];
    while (edge.length) {
      const next: unknown[] = [];
      for (const state of edge) {
        for (const move of rules.legalMoves(state)) {
          const to = rules.apply(state, move);
          const key = rules.key(to);
          if (from.has(key)) continue;
          const kind = rules.status(to).kind;
          if (kind === 'lost') continue;
          from.set(key, { prev: rules.key(state), move });
          if (kind === 'won') {
            const path: unknown[] = [];
            for (let k = key; from.get(k); k = from.get(k)!.prev) path.unshift(from.get(k)!.move);
            return path;
          }
          next.push(to);
        }
      }
      edge = next;
    }
    return null;
  });
  expect(moves, 'the riddle can be won').not.toBeNull();
  for (const [i, move] of moves!.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
}

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape');
});

test('a sitting draws in one 3D context: map, levels, "Next level", SD and HD, Endless Jugs', async ({ page, faults }) => {
  await countContexts(page);
  await page.goto('?all&debug&quality=low&seed=7#/');
  await expect(mapHeading(page)).toBeVisible();
  // The map is drawn without one.
  expect(await read(page)).toMatchObject({ made: 0, stages: null, canvases: 0 });

  // The first level makes the context.
  await mapButton(page, one.number, one.title).tap();
  await enter(page, one);
  expect(await read(page)).toMatchObject({ made: 1, stages: 1, canvases: 1 });
  await expectSceneDrawn(page, 'level 1');
  const canvas = await page.locator('canvas').elementHandle();

  // From its win card straight on to the next level: the same canvas, the same context.
  await win(page);
  await page.getByRole('button', { name: 'Next level' }).tap();
  await enter(page, two);
  expect(await read(page), 'after "Next level"').toMatchObject({ made: 1, stages: 1, canvases: 1 });
  expect(await page.locator('canvas').evaluate((now, before) => now === before, canvas), 'level 2 is drawn in the canvas level 1 was').toBe(true);
  await expectSceneDrawn(page, 'level 2');
  // It is named for the level it shows now.
  await expect(page.getByRole('img', { name: new RegExp(`^Level ${two.number}: `) })).toHaveCount(1);
  await playMove(page, two.moves[0], 1);

  // Back on the map the canvas is out of the page, and holds next to nothing.
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  const kept = await onMap(page, 'after two levels');
  expect(kept.Program, 'programs kept between levels').toBeLessThan(12);
  expect(kept.Framebuffer, 'frame buffers kept between levels').toBeLessThan(12);

  // A third level, with the SD/HD button pressed twice while it is open.
  await mapButton(page, three.number, three.title).tap();
  await enter(page, three);
  const quality = page.getByRole('button', { name: /^(HD|SD) graphics$/ });
  await expect(quality).toHaveAccessibleName('SD graphics');
  await quality.tap();
  await expect(quality).toHaveAccessibleName('HD graphics');
  await page.waitForTimeout(1500);
  await expectSceneDrawn(page, 'level 3 in HD');
  await quality.tap();
  await expect(quality).toHaveAccessibleName('SD graphics');
  await page.waitForTimeout(1500);
  await expectSceneDrawn(page, 'level 3 back in SD');
  expect(await read(page), 'after SD, HD and SD').toMatchObject({ made: 1, stages: 1, canvases: 1 });
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  expect(await onMap(page, 'after a level that switched to HD and back'), 'the kept context holds what it held before this level').toEqual(kept);

  // Endless Jugs: two riddles, one after the other, with no map between them.
  await page.getByRole('button', { name: /^Endless Jugs: / }).tap();
  await expect(page.getByRole('dialog', { name: 'Rules: riddle 1, Endless Jugs' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(curtain(page)).toHaveCount(0, { timeout: 120_000 });
  await win(page);
  await page.getByRole('button', { name: 'Next riddle' }).tap();
  await expect(page.getByRole('dialog', { name: 'Rules: riddle 2, Endless Jugs' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(curtain(page)).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByRole('img', { name: "Riddle 2: Endless Jugs, the riddle's scene" })).toHaveCount(1);
  await expectSceneDrawn(page, 'riddle 2');
  expect(await read(page), 'after two riddles').toMatchObject({ made: 1, stages: 1, canvases: 1 });
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  expect(await onMap(page, 'after Endless Jugs'), 'the kept context holds what it held before Endless Jugs').toEqual(kept);

  // And a level opened after all that still plays.
  await mapButton(page, one.number, one.title).tap();
  await enter(page, one);
  await playMove(page, one.moves[0], 1);
  expect(await read(page), 'at the end of the sitting').toMatchObject({ made: 1, stages: 1, canvases: 1 });
  expect(await page.evaluate(() => (window as any).__glLedger.read().contextsMade), 'contexts that ever held a 3D object').toBe(1);
  expectClean(faults);
});

test('"Try again" on a scene that was only slow keeps the context', async ({ page, faults }) => {
  await countContexts(page);
  // The browser says "still compiling" for every shader until the test lets go, and the game waits 8 seconds, not 30.
  // The page itself counts how often the card came and went: on a slow test machine a tap can take seconds.
  await page.addInitScript(() => {
    const w = window as any;
    w.__sceneWaitMs = 8000;
    w.__card = { up: false, came: 0, went: 0 };
    new MutationObserver(() => {
      const up = !!document.querySelector('[role="alertdialog"]');
      if (up === w.__card.up) return;
      w.__card.up = up;
      if (up) w.__card.came++;
      else w.__card.went++;
    }).observe(document, { childList: true, subtree: true });
    const STATUS = 0x91b1; // COMPLETION_STATUS_KHR
    for (const GL of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const getExtension: (this: WebGLRenderingContextBase, name: string) => unknown = GL.prototype.getExtension;
      GL.prototype.getExtension = function (this: any, name: string) {
        const real = getExtension.call(this, name);
        return name === 'KHR_parallel_shader_compile' ? (real ?? { COMPLETION_STATUS_KHR: STATUS }) : real;
      } as any;
      const getProgramParameter = GL.prototype.getProgramParameter;
      GL.prototype.getProgramParameter = function (this: any, program: WebGLProgram, pname: number) {
        if (pname === STATUS) return (window as any).__compiled === true;
        return getProgramParameter.call(this, program, pname);
      };
    }
  });
  const card = () => page.evaluate(() => (window as any).__card as { up: boolean; came: number; went: number });
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  for (let i = 1; i <= 2; i++) {
    // The card comes after the wait; "Try again" takes it away and builds the scene again, in the same canvas.
    await expect.poll(async () => (await card()).came, { message: `the card comes, time ${i}`, timeout: 60_000 }).toBe(i);
    await message(page).getByRole('button', { name: 'Try again' }).tap();
    await expect.poll(async () => (await card()).went, { message: `"Try again" takes the card away, time ${i}`, timeout: 60_000 }).toBe(i);
    await expect(page.locator('canvas')).toHaveCount(1);
    expect(await read(page), `after try ${i}`).toMatchObject({ made: 1, stages: 1, canvases: 1 });
  }
  await page.evaluate(() => ((window as any).__compiled = true));
  await expect(message(page)).toHaveCount(0);
  await enter(page, one);
  await playMove(page, one.moves[0], 1);
  expect(await read(page)).toMatchObject({ made: 1, stages: 1, canvases: 1 });
  expectClean(faults);
});

test('a context lost for good while playing is replaced by one new one, and that one is kept', async ({ page, faults }) => {
  await countContexts(page);
  await page.goto(`?all&debug&quality=low#/level/${one.id}`);
  await enter(page, one);
  await playMove(page, one.moves[0], 1);

  // As a device that takes the context and does not hand it back.
  await page.evaluate(() => (window as any).__stage.gl.getContext().getExtension('WEBGL_lose_context').loseContext());
  await expect(message(page)).toBeVisible();
  expect(await read(page), 'while the card is up: no new context yet').toMatchObject({ made: 1, stages: 1 });
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toHaveCount(0);
  await expect(curtain(page)).toHaveCount(0, { timeout: 120_000 });
  expect(await read(page), 'after "Try again"').toMatchObject({ made: 2, stages: 2, canvases: 1 });
  await expectSceneDrawn(page, 'level 1, in the new context');
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'the move made before the loss').toBe(1);
  await playMove(page, one.moves[1], 2);

  // The new context serves the levels after it.
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await onMap(page, 'after the loss');
  await mapButton(page, two.number, two.title).tap();
  await enter(page, two);
  await playMove(page, two.moves[0], 1);
  expect(await read(page), 'a level later').toMatchObject({ made: 2, stages: 2, canvases: 1 });
  expect(await page.evaluate(() => (window as any).__glLedger.read().contextsLive), 'contexts alive').toBe(1);

  dropPlanted(faults);
  expectClean(faults);
});

for (const back of [true, false]) {
  test(`a context taken away on the map, as an iPhone does to an app in the background, and ${back ? 'handed back: the next level draws in it' : 'not handed back: the next level gets one new one'}`, async ({ page, faults }) => {
    await countContexts(page);
    await page.goto(`?all&debug&quality=low#/level/${one.id}`);
    await enter(page, one);
    await page.getByRole('button', { name: 'Back to levels' }).tap();
    await onMap(page, 'before the loss');

    await page.evaluate(async (handBack) => {
      const gl = (window as any).__stage.gl.getContext() as WebGL2RenderingContext;
      const ext = gl.getExtension('WEBGL_lose_context')!;
      ext.loseContext();
      await new Promise((r) => setTimeout(r, 500));
      if (handBack) {
        ext.restoreContext();
        await new Promise((r) => setTimeout(r, 500));
      }
    }, back);

    await mapButton(page, two.number, two.title).tap();
    await enter(page, two);
    await expect(message(page)).toHaveCount(0);
    await expectSceneDrawn(page, 'level 2');
    await playMove(page, two.moves[0], 1);
    const want = back ? 1 : 2;
    expect(await read(page)).toMatchObject({ made: want, stages: want, canvases: 1 });

    dropPlanted(faults);
    expectClean(faults);
  });
}

test('a device that gives no 3D context is asked again at each try, and the first context it gives is kept', async ({ page, faults }) => {
  await countContexts(page);
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: any[]) {
      if (/webgl/.test(type) && !(window as any).__allow3d) return null;
      return (getContext as any).call(this, type, ...rest);
    } as any;
  });
  await page.goto(`?all&debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await expect(message(page)).toBeVisible();
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toBeVisible();
  expect(await read(page), 'while the device gives none').toMatchObject({ made: 0, canvases: 0 });

  await page.evaluate(() => ((window as any).__allow3d = true));
  await message(page).getByRole('button', { name: 'Try again' }).tap();
  await expect(message(page)).toHaveCount(0);
  await enter(page, one);
  await playMove(page, one.moves[0], 1);
  expect(await read(page), 'once it gives one').toMatchObject({ made: 1, stages: 1, canvases: 1 });

  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await onMap(page, 'after level 1');
  await mapButton(page, two.number, two.title).tap();
  await enter(page, two);
  expect(await read(page), 'a level later').toMatchObject({ made: 1, stages: 1, canvases: 1 });

  dropPlanted(faults);
  expectClean(faults);
});
