import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point } from '../harness';
import { slot } from '../../../levels/07-jealous-couples/src/places';
import { BIRDS, type Bird, type Side } from '../../../levels/07-jealous-couples/src/rules';

/**
 * Level 7: a bird tapped just after another one boards, or just after an Undo, boards, and the birds standing on the
 * islands stand still meanwhile.
 *
 * Every bird's path started again whenever any of them got into the basket or out of it, and one already standing in
 * its place then hopped on the spot, 0.4 high, for 380 ms: each pick sent the five other birds up, on both islands. An
 * Undo or a Restart started every path again too, with taps open at once, and each bird at home hopped so as well.
 *
 * Each case reads where the birds are drawn in every frame from just before the touch that changes the basket or the
 * islands, then taps a bird with no pause. No bird but the one that boards may leave its place before a finger
 * touches the next one.
 *
 * Timed by the wall clock: run this file with one worker (E2E_WORKERS=1).
 */

const level = LEVELS.find((l) => l.id === 'jealous-couples')!;
const fly = (page: Page) => page.getByRole('button', { name: /^Fly (over|back)/ });

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, {});
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  return new Taps(page, level, page.viewportSize()!);
}

/** Every bird, where it stands now, and where a finger taps it. */
async function birds(taps: Taps, at: (b: Bird) => Side) {
  const out: Record<string, { uuid: string; at: Point }> = {};
  for (const b of BIRDS) {
    const t = await taps.targetNear(slot(b, at(b)), { handler: 'onClick', within: 1.2 });
    expect(t, `${b} listens for taps`).toBeTruthy();
    out[b] = { uuid: t!.uuid, at: await taps.clearMiddleOf(t!) };
  }
  return out;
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
async function mostAwayBefore(page: Page, n: number, count: number): Promise<{ between: number; most: number[] }> {
  await page.waitForFunction(() => (window as any).__still.done, undefined, { timeout: 20_000 });
  const rec = await page.evaluate(() => (window as any).__still as { frames: { t: number; away: number[] }[]; downs: number[] });
  expect(rec.downs.length, 'touches seen since the watch began').toBeGreaterThanOrEqual(n);
  const before = rec.frames.filter((f) => f.t < rec.downs[n - 1]);
  const between = before.filter((f) => f.t > rec.downs[n - 2]).length;
  return { between, most: before.reduce((m, f) => m.map((v, i) => Math.max(v, f.away[i])), Array<number>(count).fill(0)) };
}

const tap = (page: Page, p: Point) => page.touchscreen.tap(p.x, p.y);

test.describe('level 7: a bird tapped just after a change', () => {
  test('a real tap on Mr Coral, then at once on Mrs Teal: she boards too, and no other bird hopped meanwhile', async ({ page, faults }) => {
    const taps = await open(page);
    const at = await birds(taps, () => 'L');
    await expect(fly(page)).toContainText('tap birds to board');
    // Every bird but Mr Coral, who hops into the basket.
    const still = BIRDS.filter((b) => b !== 'g0');
    await watch(
      page,
      still.map((b) => at[b].uuid),
      2,
      10_000,
    );
    await tap(page, at.g0.at);
    await tap(page, at.l1.at);
    await expect(fly(page), 'both birds tapped are in the basket').toContainText('Mr Coral + Mrs Teal', { timeout: 15_000 });
    const { between, most } = await mostAwayBefore(page, 2, still.length);
    // With none, the birds had no time to move: the case this file is about did not come up.
    expect(between, 'frames drawn between the two touches').toBeGreaterThan(0);
    still.forEach((b, i) => expect(most[i], `how far ${b} moved before the second touch`).toBeLessThanOrEqual(0.05));
    expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'no move was made').toBe(0);
    expectClean(faults);
  });

  test('Undo, then at once a real tap on a bird at home: it boards, and no bird at home hopped meanwhile', async ({ page, faults }) => {
    const taps = await open(page);
    // The two ladies fly over (through the debug hook: the Undo and the tap after it are what this case is about).
    await playMove(page, { riders: ['l0', 'l1'] }, 1);
    await waitIdle(page);
    await page.waitForTimeout(600);
    const flew = (b: Bird) => b === 'l0' || b === 'l1';
    const at = await birds(taps, (b) => (flew(b) ? 'R' : 'L'));
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeEnabled();
    const box = (await undo.boundingBox())!;
    // The four birds that stayed on the left island: Undo leaves them where they are.
    const home = BIRDS.filter((b) => !flew(b));
    await watch(
      page,
      home.map((b) => at[b].uuid),
      2,
      10_000,
    );
    await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await tap(page, at.g2.at);
    await expect(fly(page), 'the bird tapped after Undo is in the basket').toContainText('Mr Plum', { timeout: 15_000 });
    expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'the flight was undone, and nothing else was moved').toBe(0);
    const { between, most } = await mostAwayBefore(page, 2, home.length);
    expect(between, 'frames drawn between Undo and the touch on the bird').toBeGreaterThan(0);
    home.forEach((b, i) => expect(most[i], `how far ${b} moved before the touch on Mr Plum`).toBeLessThanOrEqual(0.05));
    expectClean(faults);
  });
});
