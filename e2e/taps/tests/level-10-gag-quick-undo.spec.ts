import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Vec3 } from '../harness';

/**
 * Level 10: an Undo or a Restart pressed at any moment of the "too big" gag ends it, comic word and all.
 *
 * A lifted cog tapped onto a smaller one glides over, squashes it (0.47 s after the tap), boings and flies back. The
 * comic word ("BONK!", "BOING!", "SQUISH!" or "OOF!", BonkFx.tsx) pops at the squash and goes a second later. Since
 * the word was made to run its own time after the gag ends (so that a put-back or a move right as taps reopen no
 * longer leaves it stuck), an Undo or Restart in the first 0.47 s, before the cogs meet, still made the word, its
 * puffs and the dizzy stars pop a moment later, over a tower that had been set back, with no gag playing there. And
 * an Undo or Restart while the word showed left it on screen for the rest of its second. Now either takes it away
 * in the very frame of the press, and nothing of the gag pops after it.
 *
 * Real touches on the 3D scene and on the Undo and Restart buttons (docs/real-tap-tests.md); the one setup move (the
 * smallest cog to the second pillar) is played through the debug hook, and is not what is tested. A word that shows
 * for a frame or two can't be caught by reading frames as this machine draws them, so the page's clock is held and
 * stepped 16 ms at a time (60 frames a second), and every frame is read.
 */

const level = LEVELS.find((l) => l.id === 'four-pillar-tower')!;

// From levels/10-four-pillar-tower/src/Scene.tsx: pillar places (PX), the lowest cog (BASE), one cog's height (T) and
// where a lifted cog hovers (LIFT).
const PX = [-3.75, -1.25, 1.25, 3.75];
const BASE = 0.46;
const T = 0.24;
const LIFT = BASE + 6 * T + 0.62;
/** The setup move: the smallest cog onto the second pillar. The next cog of the first pillar is then too big for it. */
const SETUP = { from: 0, to: 1 };
/** Where the cog tried on the smallest one rests after the setup: four cogs under it. */
const HOME: Vec3 = [PX[0], BASE + 4 * T, 0];
const WORDS = ['BONK!', 'BOING!', 'SQUISH!', 'OOF!'];
/** One frame at 60 frames a second. */
const FRAME_MS = 16;
/** When the big cog meets the small one after the gag's tap (BONK_IMPACT), and the word shows. */
const IMPACT_MS = 470;
/**
 * The moments of the gag, from its tap, to press Undo or Restart at: four before the cogs meet (the word was still to
 * come), one right at the squash, two while the word shows, and one after the cog has flown back to hover.
 */
const MOMENTS = [50, 200, 350, 450, 480, 700, 1100, 1350];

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

/** The comic word on screen now, if any. */
const wordOn = (page: Page) =>
  page.evaluate((words) => {
    const el = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && words.includes((d.textContent ?? '').trim()));
    const r = el?.getBoundingClientRect();
    return !!r && r.width > 0 && getComputedStyle(el!).visibility !== 'hidden' ? el!.textContent!.trim() : null;
  }, WORDS);

/** One frame on the stepped clock, with the scene's work between frames that runs on the real clock (React's). */
async function frame(page: Page) {
  await page.clock.runFor(FRAME_MS);
  await page.waitForTimeout(4);
}

/** Back to the start (through the debug hook), then the setup move, with the clock running. */
async function setUp(page: Page, taps: Taps) {
  await page.clock.resume();
  await page.evaluate(() => window.__riddle!.getState().restart());
  await waitIdle(page);
  await page.evaluate((m) => window.__riddle!.getState().play(m), SETUP);
  await waitIdle(page);
  // Let any word or stars of an earlier gag run out.
  await page.waitForTimeout(2200);
  expect(await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 }), 'the second smallest cog rests on top of the first pillar').toBeTruthy();
  expect(await wordOn(page), 'no comic word before the gag').toBeNull();
}

interface Run {
  /** The frame (from the gag's tap) the press was taken in, and the frames a word was seen in after it. */
  pressedAt: number;
  wordAfter: { at: number; word: string }[];
  /** Whether the word showed at all before the press. */
  wordBefore: boolean;
}

/** Lifts the cog, tries it on the smallest one, presses the button at `at` ms of the gag, and reads 2.5 s of frames. */
async function gagThenPress(page: Page, taps: Taps, action: 'Undo' | 'Restart', at: number): Promise<Run> {
  const pillar = async (p: number) => taps.middleOf((await taps.targetNear([PX[p], 0, 0], { handler: 'onClick', within: 0.3 }))!);
  const lift = await pillar(0);
  const gag = await pillar(1);
  const button = page.getByRole('button', { name: action, exact: true }).filter({ visible: true });
  const box = (await button.boundingBox())!;

  // From here the page's clock moves only as the test steps it.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
  await page.touchscreen.tap(lift.x, lift.y);
  const cog = (await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 }))!;
  for (let i = 0; i < 40; i++) {
    await frame(page);
    const y = await page.evaluate((u) => window.__taps.targets().find((t: any) => t.uuid === u)?.world[1], cog.uuid);
    if (y !== undefined && Math.abs(y - LIFT) < 0.005) break;
  }
  const y = await page.evaluate((u) => window.__taps.targets().find((t: any) => t.uuid === u)?.world[1], cog.uuid);
  expect(y, 'a tap on the first pillar lifted its top cog').toBeCloseTo(LIFT, 2);

  await page.touchscreen.tap(gag.x, gag.y);
  const t0 = await page.evaluate(() => performance.now());
  let wordBefore = false;
  while ((await page.evaluate(() => performance.now())) - t0 + FRAME_MS <= at) {
    await frame(page);
    if (await wordOn(page)) wordBefore = true;
  }
  const moves0 = await page.evaluate(() => window.__riddle!.getState().moves.length);
  const resets0 = await page.evaluate(() => window.__riddle!.getState().resetCount);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const pressedAt = Math.round((await page.evaluate(() => performance.now())) - t0);
  const taken = await page.evaluate(() => ({ moves: window.__riddle!.getState().moves.length, resets: window.__riddle!.getState().resetCount }));
  if (action === 'Undo') expect(taken.moves, `the tap on Undo at ${pressedAt} ms took the setup move back`).toBe(moves0 - 1);
  else expect(taken.resets, `the tap on Restart at ${pressedAt} ms restarted the level`).toBe(resets0 + 1);

  const wordAfter: Run['wordAfter'] = [];
  // The press's own frame, then 2.5 s: the word, had it come, would have come by 0.47 s and stayed a second.
  for (let i = 0; i <= Math.ceil(2500 / FRAME_MS); i++) {
    if (i > 0) await frame(page);
    const word = await wordOn(page);
    if (word) wordAfter.push({ at: Math.round((await page.evaluate(() => performance.now())) - t0), word });
  }
  await page.clock.resume();
  return { pressedAt, wordAfter, wordBefore };
}

for (const action of ['Undo', 'Restart'] as const) {
  test(`level 10: ${action} at any moment of the "too big" gag leaves no comic word after it`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the gag timing, not the layout');
    const taps = await open(page);
    const runs: string[] = [];
    const late: string[] = [];
    const noWordLate: number[] = [];
    for (const at of MOMENTS) {
      await setUp(page, taps);
      const r = await gagThenPress(page, taps, action, at);
      // Pressed well after the squash, the word had shown: the watch reads it.
      if (at >= IMPACT_MS + 200 && !r.wordBefore) noWordLate.push(at);
      const first = r.wordAfter[0];
      runs.push(`${action} at ${r.pressedAt} ms: ${first ? `"${first.word}" seen in ${r.wordAfter.length} frames after it, from ${first.at} ms` : 'no word after it'}`);
      if (first) late.push(runs[runs.length - 1]);
    }
    testInfo.annotations.push({ type: 'word after the press', description: runs.join('; ') });
    expect(noWordLate, `the gag showed its comic word before each press well after the squash (${runs.join('; ')})`).toEqual([]);
    expect(late, `no comic word after the ${action} (${runs.join('; ')})`).toEqual([]);
  });
}
