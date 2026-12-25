import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 2: a figure tapped just after an Undo or a Restart gets into the boat, and the figures standing on the near
 * bank stand still meanwhile.
 *
 * An Undo or a Restart started every figure's path again, with taps open at once, and one already standing in its
 * place then hopped on the spot, 0.7 high, for 480 ms. A quick tap on the wolf then fell on the place where it had
 * stood while it was up in the air: in 2 runs of 7 it hit nothing, and was lost, with the boat left empty.
 *
 * Each case reads where the wolf and the cabbage are drawn in every frame from just before the touch on Undo or
 * Restart, then taps the wolf with no pause. Neither may leave its place before the finger touches the wolf.
 *
 * Timed by the wall clock: run this file with one worker (E2E_WORKERS=1).
 */

const level = LEVELS.find((l) => l.id === 'wolf-goat-cabbage')!;

/** Where the wolf and the cabbage stand on the near bank (levels/02-wolf-goat-cabbage/src/Scene.tsx, SLOTS, mirrored). */
const WOLF: Vec3 = [-4.3, 0, -0.7];
const CABBAGE: Vec3 = [-5.5, 0, 0.35];
const row = (page: Page) => page.getByRole('button', { name: /^Row (across|back)/ });

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, {});
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  const find = async (place: Vec3, what: string) => {
    const t = await taps.targetNear(place, { handler: 'onClick', within: 1.2 });
    expect(t, `${what} listens for taps`).toBeTruthy();
    return { uuid: t!.uuid, at: await taps.clearMiddleOf(t!) };
  };
  return { wolf: await find(WOLF, 'the wolf'), cabbage: await find(CABBAGE, 'the cabbage') };
}

/**
 * From now on, in every frame, how far each of these things is drawn from where it stands now, and when each touch on
 * the page goes down: until `touches` touches have gone down and a frame after them is read, or `ms` at most.
 */
const watch = (page: Page, uuids: string[], touches: number, ms: number) =>
  page.evaluate(
    ([ids, touches, ms]) => {
      const w = window as any;
      const where = (id: string) => window.__taps.beside(id)!.world;
      const from = ids.map(where);
      const rec = (w.__still = { frames: [] as { t: number; away: number[] }[], downs: [] as number[], done: false });
      window.addEventListener('pointerdown', () => rec.downs.push(performance.now()), true);
      const t0 = performance.now();
      const tick = () => {
        const t = performance.now();
        rec.frames.push({ t, away: ids.map((id, i) => Math.hypot(...where(id).map((v, k) => v - from[i][k]))) });
        const seen = rec.downs.length >= touches && t > rec.downs[touches - 1];
        if (seen || t - t0 >= ms) rec.done = true;
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [uuids, touches, ms] as const,
  );

/**
 * The most each watched thing moved from its place in the frames drawn before the `n`-th touch since the watch began
 * (from 1), and how many frames were drawn between that touch and the one before it.
 */
async function mostAwayBefore(page: Page, n: number): Promise<{ between: number; most: number[] }> {
  await page.waitForFunction(() => (window as any).__still.done, undefined, { timeout: 20_000 });
  const rec = await page.evaluate(() => (window as any).__still as { frames: { t: number; away: number[] }[]; downs: number[] });
  expect(rec.downs.length, 'touches seen since the watch began').toBeGreaterThanOrEqual(n);
  const before = rec.frames.filter((f) => f.t < rec.downs[n - 1]);
  const between = before.filter((f) => f.t > rec.downs[n - 2]).length;
  return { between, most: before.reduce((m, f) => m.map((v, i) => Math.max(v, f.away[i])), [0, 0]) };
}

const tap = (page: Page, p: Point) => page.touchscreen.tap(p.x, p.y);
const middle = async (page: Page, name: string) => {
  const b = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

for (const how of ['Undo', 'Restart'] as const) {
  test(`level 2: ${how}, then at once a real tap on the wolf: the wolf boards, and neither it nor the cabbage hopped meanwhile`, async ({ page, faults }) => {
    const { wolf, cabbage } = await open(page);
    // The goat across, and back alone for Restart (through the debug hook: the touch on the button and the tap after
    // it are what this case is about).
    await playMove(page, { passenger: 'goat' }, 1);
    if (how === 'Restart') await playMove(page, { passenger: null }, 2);
    await waitIdle(page);
    await page.waitForTimeout(600);
    const button = await middle(page, how);
    await expect(page.getByRole('button', { name: how, exact: true })).toBeEnabled();
    await watch(page, [wolf.uuid, cabbage.uuid], 2, 10_000);
    await tap(page, button);
    await tap(page, wolf.at);
    await expect(row(page), `the wolf tapped after ${how} is in the boat`).toContainText('with wolf', { timeout: 15_000 });
    expect(await page.evaluate(() => window.__riddle!.getState().moves.length), `${how} took the level back to the start, and nothing else was moved`).toBe(0);
    const { between, most } = await mostAwayBefore(page, 2);
    // With none, the figures had no time to move: the case this file is about did not come up.
    expect(between, `frames drawn between ${how} and the touch on the wolf`).toBeGreaterThan(0);
    expect(most[0], 'how far the wolf moved before the finger touched it').toBeLessThanOrEqual(0.05);
    expect(most[1], 'how far the cabbage moved before then').toBeLessThanOrEqual(0.05);
    expectClean(faults);
  });
}
