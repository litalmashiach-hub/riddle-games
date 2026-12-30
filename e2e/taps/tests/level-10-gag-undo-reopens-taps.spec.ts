import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Vec3 } from '../harness';

/**
 * Level 10: an Undo or a Restart pressed during the "too big" gag reopens taps on the tower at once.
 *
 * A lifted cog tapped onto a smaller one plays a gag (glide, squash, boing, fly back), and taps on the tower are
 * ignored until it has played out: 1.29 s from the gag's tap (BONK_MS + 60 in Scene.tsx). An Undo or Restart takes
 * the gag's word and stars away at once (level-10-gag-quick-undo.spec.ts), so the tower looks ready, but taps stayed
 * dead for the rest of those 1.29 s, with no sound: a tap on the tower right after a quick Undo did nothing. Now the
 * very next tap after the Undo or Restart lifts a cog. With no Undo or Restart, the gag keeps its time, as before.
 *
 * Real touches on the 3D scene and on the Undo and Restart buttons (docs/real-tap-tests.md); the one setup move (the
 * smallest cog to the second pillar) is played through the debug hook, and is not what is tested. The page's clock is
 * held and stepped 16 ms at a time (60 frames a second), so each tap lands at a known moment of the gag, well inside
 * its locked time, on however slow a machine.
 */

const level = LEVELS.find((l) => l.id === 'four-pillar-tower')!;

// From levels/10-four-pillar-tower/src/Scene.tsx: pillar places (PX), the lowest cog (BASE), one cog's height (T) and
// where a lifted cog hovers (LIFT).
const PX = [-3.75, -1.25, 1.25, 3.75];
const BASE = 0.46;
const T = 0.24;
const LIFT = BASE + 6 * T + 0.62;
/** How long taps were locked from the gag's tap (BONK_MS + 60). */
const LOCK_MS = 300 + 170 + 420 + 340 + 60;
/** The setup move: the smallest cog onto the second pillar. The next cog of the first pillar is then too big for it. */
const SETUP = { from: 0, to: 1 };
/** Where the smallest cog rests on top of the full first pillar: five cogs under it. */
const TOP_OF_SIX: Vec3 = [PX[0], BASE + 5 * T, 0];
/** Where the cog tried on the smallest one rests after the setup: four cogs under it. */
const HOME: Vec3 = [PX[0], BASE + 4 * T, 0];
/** One frame at 60 frames a second. */
const FRAME_MS = 16;
/** Frames from the Undo or Restart to the tap on the tower: a person's quickest next tap, about 0.1 s. */
const TAP_AFTER_FRAMES = 6;
/** The moments of the gag, from its tap, to press Undo or Restart at: before the cogs meet, and while the word shows. */
const MOMENTS = [200, 700];

/** As in level-10-long-frame.spec.ts: three.js lays the scene out each frame, but draws nothing, so frames come fast. */
const NO_DRAWING = () => {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext] as any[]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
      if (typeof C.prototype[name] === 'function') C.prototype[name] = function () {};
    }
  }
};

async function open(page: Page) {
  await page.clock.install();
  await page.addInitScript(NO_DRAWING);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  return new Taps(page, level, page.viewportSize()!);
}

/** One frame on the stepped clock, with the scene's work between frames that runs on the real clock (React's). */
async function frame(page: Page) {
  await page.clock.runFor(FRAME_MS);
  await page.waitForTimeout(4);
}

const heightOf = (page: Page, uuid: string) =>
  page.evaluate((u) => window.__taps.targets().find((t: any) => t.uuid === u)?.world[1] as number | undefined, uuid);

/**
 * Back to the start (through the debug hook), then the setup move, with the clock running. Returns the smallest cog,
 * which an Undo or a Restart puts back on top of the first pillar.
 */
async function setUp(page: Page, taps: Taps) {
  await page.clock.resume();
  await page.evaluate(() => window.__riddle!.getState().restart());
  await waitIdle(page);
  await page.waitForTimeout(600);
  const smallest = await taps.targetNear(TOP_OF_SIX, { handler: 'onClick', within: 0.05 });
  expect(smallest, 'after a restart the smallest cog rests on top of the first pillar').toBeTruthy();
  await page.evaluate((m) => window.__riddle!.getState().play(m), SETUP);
  await waitIdle(page);
  // Let any word, stars or lock of an earlier gag run out.
  await page.waitForTimeout(2200);
  const cog = await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 });
  expect(cog, 'the second smallest cog rests on top of the first pillar').toBeTruthy();
  return { smallest: smallest!.uuid, cog: cog!.uuid };
}

interface Run {
  /** When (from the gag's tap) the button was pressed, if one was, and when the tower was tapped. */
  pressedAt: number | null;
  tappedAt: number;
  /** Whether the tap lifted the cog on top of the first pillar, and when (from the gag's tap) it hovered. */
  lifted: boolean;
  liftedAt: number | null;
}

/**
 * Lifts a cog, tries it on the smallest one, presses `action` at `at` ms of the gag (or nothing), then taps the first
 * pillar six frames later and reads 0.6 s of frames for its top cog to lift.
 */
async function gagThenTap(page: Page, taps: Taps, action: 'Undo' | 'Restart' | null, at: number): Promise<Run> {
  const { smallest, cog } = await setUp(page, taps);
  const pillar = async (p: number) => taps.middleOf((await taps.targetNear([PX[p], 0, 0], { handler: 'onClick', within: 0.3 }))!);
  const first = await pillar(0);
  const second = await pillar(1);

  // From here the page's clock moves only as the test steps it.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
  await page.touchscreen.tap(first.x, first.y);
  for (let i = 0; i < 40; i++) {
    await frame(page);
    const y = await heightOf(page, cog);
    if (y !== undefined && Math.abs(y - LIFT) < 0.005) break;
  }
  expect(await heightOf(page, cog), 'a tap on the first pillar lifted its top cog').toBeCloseTo(LIFT, 2);

  await page.touchscreen.tap(second.x, second.y);
  const t0 = await page.evaluate(() => performance.now());
  const since = async () => Math.round((await page.evaluate(() => performance.now())) - t0);
  while ((await since()) + FRAME_MS <= at) await frame(page);

  let pressedAt: number | null = null;
  // After an Undo or a Restart the smallest cog is on top of the first pillar; with neither, the tried cog still hovers.
  let watched = cog;
  if (action) {
    const button = page.getByRole('button', { name: action, exact: true }).filter({ visible: true });
    const box = (await button.boundingBox())!;
    const before = await page.evaluate(() => ({ moves: window.__riddle!.getState().moves.length, resets: window.__riddle!.getState().resetCount }));
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    pressedAt = await since();
    const taken = await page.evaluate(() => ({ moves: window.__riddle!.getState().moves.length, resets: window.__riddle!.getState().resetCount }));
    if (action === 'Undo') expect(taken.moves, `the tap on Undo at ${pressedAt} ms took the setup move back`).toBe(before.moves - 1);
    else expect(taken.resets, `the tap on Restart at ${pressedAt} ms restarted the level`).toBe(before.resets + 1);
    watched = smallest;
  }
  for (let i = 0; i < TAP_AFTER_FRAMES; i++) await frame(page);
  if (action) {
    // The smallest cog is back home (an undo's hop is short) and nothing is moving: the tower looks ready.
    for (let i = 0; i < 30 && (await page.evaluate(() => window.__riddle!.getState().busy)); i++) await frame(page);
    expect(await page.evaluate(() => window.__riddle!.getState().busy), 'no move is playing before the tap').toBe(false);
  }

  const tappedAt = await since();
  expect(tappedAt, `the tap on the tower comes well inside the gag's locked time (${LOCK_MS} ms)`).toBeLessThan(LOCK_MS - 200);
  await page.touchscreen.tap(first.x, first.y);
  let liftedAt: number | null = null;
  for (let i = 0; i < Math.ceil(600 / FRAME_MS); i++) {
    await frame(page);
    const y = await heightOf(page, watched);
    if (action && y !== undefined && Math.abs(y - LIFT) < 0.005) {
      liftedAt = await since();
      break;
    }
  }
  if (!action) {
    // With no Undo or Restart the tap is ignored, as before: the tried cog flies back and hovers, still lifted.
    for (let i = 0; i < Math.ceil((LOCK_MS - (await since()) + 100) / FRAME_MS); i++) await frame(page);
    const y = await heightOf(page, watched);
    liftedAt = y !== undefined && Math.abs(y - LIFT) < 0.005 ? await since() : null;
  }
  await page.clock.resume();
  return { pressedAt, tappedAt, lifted: liftedAt !== null, liftedAt };
}

for (const action of ['Undo', 'Restart'] as const) {
  test(`level 10: a tap on the tower right after ${action} during the "too big" gag lifts a cog`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the gag timing, not the layout');
    const taps = await open(page);
    const runs: string[] = [];
    const dead: string[] = [];
    for (const at of MOMENTS) {
      const r = await gagThenTap(page, taps, action, at);
      runs.push(`${action} at ${r.pressedAt} ms, tap at ${r.tappedAt} ms: ${r.lifted ? `lifted, hovering at ${r.liftedAt} ms` : 'nothing lifted'}`);
      if (!r.lifted) dead.push(runs[runs.length - 1]);
    }
    testInfo.annotations.push({ type: 'tap after the press', description: runs.join('; ') });
    expect(dead, `the first tap after the ${action} lifts the top cog of the first pillar (${runs.join('; ')})`).toEqual([]);
  });
}

test('level 10: with no Undo or Restart, taps still wait for the "too big" gag to play out', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the gag timing, not the layout');
  const taps = await open(page);
  // A tap on the tried cog's own pillar is a put-back once taps reopen; during the gag it is ignored, so the cog still
  // hovers when the gag has played out.
  const r = await gagThenTap(page, taps, null, 700);
  expect(r.lifted, `a tap at ${r.tappedAt} ms of the gag was ignored, and the tried cog still hovers when the gag is over`).toBe(true);
});
