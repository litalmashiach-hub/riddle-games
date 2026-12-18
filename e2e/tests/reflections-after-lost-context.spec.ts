import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectClean, passRulesCard, playMove, test, waitForSession, type PageFaults } from './fixtures';

/**
 * A level looks the same after its 3D context was lost and handed back while it was played.
 *
 * Each world's soft reflections are drawn once, into a picture the GPU holds (WorldStage.tsx). A lost context
 * takes that picture with it, and an iPhone can lose the context when the app comes back from the background.
 * Before, nothing drew the reflections again, and the level stayed about 14% darker until it was left. Now they
 * are drawn again once the context is back: once for each return, and not at every frame, and the picture of
 * before is let go.
 *
 * What the test reads, at both iPhone sizes:
 * - how bright the level is: the mean of 77 points of a fresh frame, before the loss and after each return;
 * - how often the reflections are drawn: at the renderer's call that points the drawing at the last of the six
 *   faces of their picture (a cube);
 * - how many textures the renderer holds, before the loss and after each return: the old picture is let go.
 *
 * And that they are drawn once per level otherwise: not again at each move (the play screen renders the world
 * at a move's start and end, and each of those drew them again, about 0.9 s a time in software), but again at
 * each switch between SD and HD, which makes their picture anew at another size.
 */

const [one] = LEVELS;
const curtain = (page: Page) => page.getByRole('status', { name: 'Loading level' });

/**
 * Counts the drawings of the world's reflections from here on. Each is one `CubeCamera.update` of three.js: it
 * draws a scene six times, once into each face of a picture with six faces (a cube), the last one last. three.js's
 * blurring of that picture uses a cube camera too, but it draws a single box, not a scene, so it is not counted.
 * The renderer is the stage's own, kept through a lost context.
 */
const countReflections = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    const gl = w.__stage.gl;
    const real = gl.render;
    w.__reflections = 0;
    gl.render = function (scene: any, camera: any) {
      if (scene?.isScene && camera?.parent?.type === 'CubeCamera' && gl.getActiveCubeFace() === 5) w.__reflections++;
      return real.call(this, scene, camera);
    };
  });
const reflections = (page: Page) => page.evaluate(() => (window as any).__reflections as number);
const textures = (page: Page) => page.evaluate(() => (window as any).__stage.gl.info.memory.textures as number);

/**
 * Mean brightness (0 to 255) of 77 points of a fresh frame, read right after the scene's own drawing, or -1
 * while no picture is drawn (the context lost, or one flat colour while the scene is made again).
 */
const brightness = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        requestAnimationFrame(() => {
          const canvas = document.querySelector('canvas');
          const gl = canvas?.getContext('webgl2') as WebGL2RenderingContext | null | undefined;
          if (!canvas || !gl || gl.isContextLost()) return done(-1);
          const px = new Uint8Array(4);
          const colours = new Set<number>();
          let sum = 0;
          for (let x = 1; x < 12; x++) {
            for (let y = 1; y < 8; y++) {
              gl.readPixels(Math.floor((canvas.width * x) / 12), Math.floor((canvas.height * y) / 8), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
              colours.add((px[0] << 16) | (px[1] << 8) | px[2]);
              sum += (px[0] + px[1] + px[2]) / 3;
            }
          }
          done(colours.size > 8 ? sum / 77 : -1);
        });
      }),
  );

/** The last three readings of the level's brightness, a little apart, once they are drawn frames that agree within a point. */
async function settled(page: Page, last: number[]): Promise<number | null> {
  last.push(await brightness(page));
  if (last.length > 3) last.shift();
  if (last.length < 3 || last.some((b) => b < 0) || Math.max(...last) - Math.min(...last) >= 1) return null;
  return last.reduce((a, b) => a + b, 0) / 3;
}

/** The level's brightness once it is drawn and has settled. */
async function settledBrightness(page: Page, what: string): Promise<number> {
  const last: number[] = [];
  let mean: number | null = null;
  await expect
    .poll(async () => (mean = await settled(page, last)) !== null, { message: `${what}: the level's brightness settles`, timeout: 30_000, intervals: [400] })
    .toBe(true);
  return mean!;
}

/**
 * Waits until the level is drawn and settled within 4% of `before`. The scene moves a little (the water, the
 * boat), so it is never exactly as before; before the fix it stayed about 14% darker after a return.
 */
async function expectAsBright(page: Page, before: number, what: string) {
  const last: number[] = [];
  await expect
    .poll(async () => {
      const mean = await settled(page, last);
      return mean === null ? null : Math.abs(mean - before) < before * 0.04;
    }, {
      message: `${what}: as bright as before the loss (${before.toFixed(1)}), within 4%`,
      timeout: 30_000,
      intervals: [400],
    })
    .toBe(true);
}

/** Takes the context away, as an iPhone can, and hands it back 600 ms later. */
const loseAndHandBack = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        const ext = (window as any).__stage.gl.getContext().getExtension('WEBGL_lose_context');
        const canvas = document.querySelector('canvas')!;
        canvas.addEventListener('webglcontextrestored', () => done(), { once: true });
        ext.loseContext();
        setTimeout(() => ext.restoreContext(), 600);
      }),
  );

/** Messages of the planted loss itself, which are not faults of the game. */
const PLANTED = /WebGL|context/i;
function dropPlanted(faults: PageFaults) {
  faults.consoleErrors = faults.consoleErrors.filter((t) => !PLANTED.test(t));
  faults.pageErrors = faults.pageErrors.filter((t) => !PLANTED.test(t));
}

test('a context lost and handed back during play: the world is drawn with its reflections again, once for each return', async ({ page, faults }) => {
  await page.goto(`?all&debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  await expect(curtain(page)).toHaveCount(0, { timeout: 120_000 });
  await playMove(page, one.moves[0], 1);

  const before = await settledBrightness(page, 'before the loss');
  const held = await textures(page);
  await countReflections(page);
  await page.waitForTimeout(1000);
  expect(await reflections(page), 'the reflections are not drawn at every frame').toBe(0);

  for (const time of [1, 2]) {
    await loseAndHandBack(page);
    await expectAsBright(page, before, `return ${time}`);
    expect(await reflections(page), `return ${time}: the reflections are drawn again, once`).toBe(time);
    await page.waitForTimeout(1000);
    expect(await reflections(page), `return ${time}: and not at every frame after`).toBe(time);
    expect(await textures(page), `return ${time}: the renderer holds as many textures as before the loss`).toBe(held);
  }

  // The level still plays.
  await playMove(page, one.moves[1], 2);
  dropPlanted(faults);
  expectClean(faults);
});

test('the reflections are drawn once per level: not at each move, and again at each switch between SD and HD', async ({ page, faults }) => {
  await page.goto(`?all&debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  await expect(curtain(page)).toHaveCount(0, { timeout: 120_000 });
  await countReflections(page);

  // Each move renders the world at its start and at its end.
  for (const [i, move] of one.moves.slice(0, 3).entries()) await playMove(page, move, i + 1);
  await page.waitForTimeout(1000);
  expect(await reflections(page), 'three moves draw the reflections no more').toBe(0);

  const quality = page.getByRole('switch', { name: 'HD graphics' });
  for (const [press, checked] of [[1, true], [2, false]] as const) {
    await quality.tap();
    if (checked) await expect(quality).toBeChecked();
    else await expect(quality).not.toBeChecked();
    await expect.poll(() => reflections(page), { message: `switch ${press}: the reflections are drawn again, once`, timeout: 30_000 }).toBe(press);
    await page.waitForTimeout(1000);
    expect(await reflections(page), `switch ${press}: and once only`).toBe(press);
  }

  // A move after the switches draws them no more either.
  await playMove(page, one.moves[3], 4);
  await page.waitForTimeout(1000);
  expect(await reflections(page), 'a move after the switches draws them no more').toBe(2);
  expectClean(faults);
});
