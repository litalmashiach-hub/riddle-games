import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 1: a sheep tapped just after the wolf boards, or just after an Undo, boards. The other animals stand still
 * meanwhile.
 *
 * Every animal's path started again whenever any of them got into the boat or out of it, and one already standing in
 * its place then hopped on the spot, 0.7 high, for half a second. So a tap on the wolf sent both sheep up, and a quick
 * tap on a sheep fell on the empty place where it had stood: it hit nothing, and was lost, with the wolf left in the
 * boat. An Undo started every path again too, with taps open at once. It showed once the play screen stopped drawing
 * the world's reflections again at every change (#361): that stall, about 0.75 s here, drew no frame between the two
 * touches, and the sheep was back at rest by the time the second came.
 *
 * Each case reads where both sheep are drawn in every frame from just before the touch that changes the boat or the
 * bank, then taps a sheep with no pause. A sheep must not leave its place before a finger touches it.
 *
 * Timed by the wall clock: run this file with one worker (E2E_WORKERS=1).
 */

const level = LEVELS.find((l) => l.id === 'wolf-two-sheep')!;

/** Where the animals stand on the near bank (levels/01-wolf-two-sheep/src/Scene.tsx, SLOTS, mirrored). */
const WOLF: Vec3 = [-4.1, 0, -0.3];
const SHEEP: Vec3[] = [
  [-3.9, 0, 1.4],
  [-5.0, 0, 0.8],
];
const row = (page: Page) => page.getByRole('button', { name: /Row across/ });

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
  return { taps, wolf: await find(WOLF, 'the wolf'), sheep: [await find(SHEEP[0], 'a sheep'), await find(SHEEP[1], 'the other sheep')] };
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

test.describe('level 1: a sheep tapped just after a change', () => {
  test('a real tap on the wolf, then at once on a sheep: the sheep boards, and neither sheep hopped meanwhile', async ({ page, faults }) => {
    const { wolf, sheep } = await open(page);
    await expect(row(page)).toContainText('alone');
    await watch(
      page,
      sheep.map((s) => s.uuid),
      2,
      10_000,
    );
    await tap(page, wolf.at);
    await tap(page, sheep[0].at);
    await expect(row(page), 'the sheep tapped second is in the boat').toContainText('with sheep', { timeout: 15_000 });
    const { between, most } = await mostAwayBefore(page, 2);
    // With none, the sheep had no time to move: the case this file is about did not come up.
    expect(between, 'frames drawn between the two touches').toBeGreaterThan(0);
    expect(most[0], 'how far the sheep tapped moved before the finger touched it').toBeLessThanOrEqual(0.05);
    expect(most[1], 'how far the other sheep moved before then').toBeLessThanOrEqual(0.05);
    await page.waitForTimeout(1500);
    await expect(row(page)).toContainText('with sheep');
    expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'no move was made').toBe(0);
    expectClean(faults);
  });

  test('Undo, then at once a real tap on a sheep: the sheep boards, and neither sheep hopped meanwhile', async ({ page, faults }) => {
    const { wolf, sheep } = await open(page);
    await tap(page, wolf.at);
    await expect(row(page)).toContainText('with wolf', { timeout: 15_000 });
    await row(page).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1, undefined, { timeout: 15_000 });
    await waitIdle(page);
    await page.waitForTimeout(600);
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeEnabled();
    const box = (await undo.boundingBox())!;
    await watch(
      page,
      sheep.map((s) => s.uuid),
      2,
      10_000,
    );
    await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await tap(page, sheep[0].at);
    await expect(row(page), 'the sheep tapped after Undo is in the boat').toContainText('with sheep', { timeout: 15_000 });
    expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'the crossing was undone, and nothing else was moved').toBe(0);
    const { between, most } = await mostAwayBefore(page, 2);
    expect(between, 'frames drawn between Undo and the touch on the sheep').toBeGreaterThan(0);
    expect(most[0], 'how far the sheep tapped moved before the finger touched it').toBeLessThanOrEqual(0.05);
    expect(most[1], 'how far the other sheep moved before then').toBeLessThanOrEqual(0.05);
    expectClean(faults);
  });
});
