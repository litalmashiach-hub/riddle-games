import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 1: through the fail scene, only the wolf and the lone sheep in the scuffle move. The animal that has just
 * crossed stays where it hopped off, and a sheep out of the scuffle stands still.
 *
 * Every animal's path started again at each beat of the fail scene (the windup, the fight and the end). The animal
 * that had just crossed then rode the boat again from the start: it was put back in the boat, and sat there for most
 * of the scene, behind the scuffle and the "Oh no!" card. A sheep standing with the farmer, out of the scuffle, hopped
 * 0.7 on the spot at each beat.
 *
 * Each case makes the losing crossing with real taps, waits until the boat has landed, and then reads where the
 * animal out of the scuffle is drawn in every frame, through the scene and past the card's coming up. It is read
 * from the docked boat, which stands still then: the fight shakes the whole scene, boat and banks with it, by up to
 * 0.08 each way, and that is no move of the animal's.
 */

const level = LEVELS.find((l) => l.id === 'wolf-two-sheep')!;

/** Where the animals stand on the near bank (levels/01-wolf-two-sheep/src/Scene.tsx, SLOTS, mirrored). */
const SHEEP_A: Vec3 = [-3.9, 0, 1.4];
const SHEEP_B: Vec3 = [-5.0, 0, 0.8];
/** Where the boat docks on the far bank, mirrored on the near one (levels/01-wolf-two-sheep/src/Scene.tsx, boatX). */
const BOAT_X = 1.55;
const row = (page: Page) => page.getByRole('button', { name: /^Row (across|back)/ });
/** From the boat's landing past the "Oh no!" card (FAIL_MS, 3.9 s, in the level's Scene.tsx). */
const SCENE_MS = 5500;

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
  return async (place: Vec3, what: string) => {
    if (what === 'the boat') {
      const t = await taps.targetNear(place, { handler: 'onClick', within: 0.5 });
      expect(t, `${what} listens for taps`).toBeTruthy();
      return { uuid: t!.uuid, at: taps.middleOf(t!) };
    }
    const t = await taps.targetNear(place, { handler: 'onClick', within: 1.2 });
    expect(t, `${what} listens for taps`).toBeTruthy();
    return { uuid: t!.uuid, at: await taps.clearMiddleOf(t!) };
  };
}

const tap = (page: Page, p: Point) => page.touchscreen.tap(p.x, p.y);
const tapRow = async (page: Page) => {
  const b = (await row(page).boundingBox())!;
  await tap(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
};

/**
 * Once the boat of the losing crossing has landed: the most that `uuid` moves from where it is then, seen from the
 * docked boat (`boat`), in every frame for `ms`.
 */
async function mostAwayThroughLoss(page: Page, uuid: string, boat: string, ms: number): Promise<{ frames: number; most: number }> {
  await page.waitForFunction(() => window.__riddle!.getState().status.kind === 'lost', undefined, { timeout: 15_000 });
  await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { timeout: 15_000 });
  return page.evaluate(
    ([id, boat, ms]) =>
      new Promise<{ frames: number; most: number }>((done) => {
        const where = () => {
          const a = window.__taps.beside(id)!.world;
          const b = window.__taps.beside(boat)!.world;
          return a.map((v, k) => v - b[k]);
        };
        const from = where();
        const t0 = performance.now();
        let frames = 0;
        let most = 0;
        const tick = () => {
          frames++;
          most = Math.max(most, Math.hypot(...where().map((v, k) => v - from[k])));
          if (performance.now() - t0 >= ms) done({ frames, most });
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    [uuid, boat, ms] as const,
  );
}

test.describe('level 1: the fail scene', () => {
  test('a sheep rowed across by taps, leaving the wolf with the other: the sheep stays on the far bank through the scene', async ({ page, faults }) => {
    const find = await open(page);
    const sheep = await find(SHEEP_A, 'a sheep');
    await tap(page, sheep.at);
    await expect(row(page)).toContainText('with sheep', { timeout: 15_000 });
    // The boat, found where it waits on the near bank; it docks on the far bank.
    const boat = await find([-BOAT_X, 0, 0], 'the boat');
    await tapRow(page);
    const { frames, most } = await mostAwayThroughLoss(page, sheep.uuid, boat.uuid, SCENE_MS);
    expect(frames, 'frames drawn through the scene').toBeGreaterThan(10);
    expect(most, 'how far the sheep that crossed moved from its place on the far bank').toBeLessThanOrEqual(0.05);
    await expect(page.getByRole('heading', { name: /Oh no!/ }), 'the loss card').toBeVisible();
    expectClean(faults);
  });

  test('rowed back alone by a tap, leaving the wolf with a sheep: the other sheep, with the farmer, stands still through the scene', async ({ page, faults }) => {
    const find = await open(page);
    const other = await find(SHEEP_B, 'the other sheep');
    // The wolf across, back alone, a sheep across (through the debug hook: the losing crossing is what this case is about).
    await playMove(page, { passenger: 'wolf' }, 1);
    await playMove(page, { passenger: null }, 2);
    await playMove(page, { passenger: 'sheepA' }, 3);
    await expect(row(page)).toHaveAttribute('aria-label', 'Row back, alone');
    // The boat, found where it waits on the far bank; it docks on the near bank.
    const boat = await find([BOAT_X, 0, 0], 'the boat');
    await tapRow(page);
    const { frames, most } = await mostAwayThroughLoss(page, other.uuid, boat.uuid, SCENE_MS);
    expect(frames, 'frames drawn through the scene').toBeGreaterThan(10);
    expect(most, 'how far the sheep out of the scuffle moved from its place').toBeLessThanOrEqual(0.05);
    await expect(page.getByRole('heading', { name: /Oh no!/ }), 'the loss card').toBeVisible();
    expectClean(faults);
  });
});
