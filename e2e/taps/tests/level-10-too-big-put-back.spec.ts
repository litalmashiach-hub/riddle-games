import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Vec3 } from '../harness';

/**
 * Level 10: the "too big" gag, and what comes after it. Real touches on the 3D scene (docs/real-tap-tests.md); the one
 * setup move (the smallest cog to the second pillar) is played through the debug hook, and is not what is tested.
 *
 * A lifted cog tapped onto a smaller one plays a gag: it glides over, squashes the small cog, boings and flies back to
 * hover, still lifted, over its own pillar. The gag was kept on after it ended, until the next move or restart, and
 * the cog's path played it whenever anything about the cog changed. So:
 * - a tap on the cog's own pillar, to put it back, played the whole gag again (the cog flew to the small cog and back)
 *   and then left it hovering at lift height, though it was no longer lifted;
 * - the next real move's cog did not lift, glide and drop: the gag's path was swapped, a frame later, for the short
 *   low hop of an undo, so the cog skimmed across at half height.
 * Now the gag ends when its time is up, or at once when the cog is put back or moved.
 *
 * Judged by where the cog is, read in the page's own frames, never by how long anything took.
 */

const level = LEVELS.find((l) => l.id === 'four-pillar-tower')!;

// From levels/10-four-pillar-tower/src/Scene.tsx: pillar places (PX), the lowest cog (BASE), one cog's height (T) and
// where a lifted cog hovers (LIFT).
const PX = [-3.75, -1.25, 1.25, 3.75];
const BASE = 0.46;
const T = 0.24;
const LIFT = BASE + 6 * T + 0.62;
const NAME = ['the first pillar', 'the second pillar', 'the third pillar', 'the fourth pillar'];
/** The gag's length in the level (BONK_MS): glide, drop, bounce and fly back. */
const GAG_MS = 300 + 170 + 420 + 340;

/** The setup move: the smallest cog onto the second pillar. The next cog of the first pillar is then too big for it. */
const SETUP = { from: 0, to: 1 };
/** Where the cog tried on the smallest one (the second smallest, on top of the first pillar after the setup) rests: four cogs under it. */
const HOME: Vec3 = [PX[0], BASE + 4 * T, 0];

/** As in level-10-long-frame.spec.ts: three.js lays the scene out each frame, but draws nothing, so frames come fast. */
const NO_DRAWING = () => {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext] as any[]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
      if (typeof C.prototype[name] === 'function') C.prototype[name] = function () {};
    }
  }
};

async function open(page: Page) {
  await page.addInitScript(NO_DRAWING);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  await page.evaluate((m) => window.__riddle!.getState().play(m), SETUP);
  await waitIdle(page);
  const cog = await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 });
  expect(cog, 'the second smallest cog rests on top of the first pillar').toBeTruthy();
  return { taps, cog: cog!.uuid };
}

/** One real tap on the middle of a pillar as drawn (pillars stand still). */
async function tapPillar(taps: Taps, p: number) {
  const pillar = await taps.targetNear([PX[p], 0, 0], { handler: 'onClick', within: 0.3 });
  expect(pillar, `${NAME[p]} listens`).toBeTruthy();
  await taps.tapTarget(pillar!, NAME[p]);
}

/** Starts reading where the cog is in every frame the page draws. */
async function track(page: Page, uuid: string) {
  await page.evaluate((u) => {
    const w = window as any;
    w.__track = [] as Vec3[];
    w.__tracking = true;
    const where = () => (w.__taps.beside ? w.__taps.beside(u)?.world : w.__taps.targets().find((t: any) => t.uuid === u)?.world);
    const tick = () => {
      if (!w.__tracking) return;
      const p = where();
      if (p) w.__track.push(p);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, uuid);
}

/** Waits until the cog has stood still for a second, stops reading, and gives every place it was seen in. */
async function untilStill(page: Page): Promise<{ path: Vec3[]; rest: Vec3 }> {
  const end = Date.now() + 20_000;
  let seen = 0;
  let since = Date.now();
  let last: Vec3 | null = null;
  while (Date.now() < end) {
    await page.waitForTimeout(100);
    const { n, p } = await page.evaluate(() => {
      const t = (window as any).__track as Vec3[];
      return { n: t.length, p: t[t.length - 1] ?? null };
    });
    const moved = !last || !p || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 0.002;
    if (moved || n === seen) {
      last = p;
      since = Date.now();
    }
    seen = n;
    if (Date.now() - since >= 1000 && !(await page.evaluate(() => window.__riddle!.getState().busy))) break;
  }
  const path = await page.evaluate(() => {
    const w = window as any;
    w.__tracking = false;
    return w.__track as Vec3[];
  });
  expect(path.length, 'the cog was seen in the page frames').toBeGreaterThan(0);
  return { path, rest: path[path.length - 1] };
}

const near = (a: Vec3, b: Vec3, within = 0.03) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < within;
const r2 = (p: Vec3) => JSON.stringify(p.map((n) => Math.round(n * 100) / 100));

/** Lifts the cog by a tap on the first pillar, then taps the second, where the smallest cog sits: the gag. */
async function tooBig(taps: Taps, uuid: string) {
  const page = taps.page;
  await track(page, uuid);
  await tapPillar(taps, 0);
  const lift = await untilStill(page);
  expect(near(lift.rest, [PX[0], LIFT, 0]), `a tap on ${NAME[0]} lifts its top cog (at ${r2(lift.rest)})`).toBe(true);

  await track(page, uuid);
  await tapPillar(taps, 1);
  const gag = await untilStill(page);
  const farthest = Math.max(...gag.path.map((p) => p[0]));
  expect(farthest, `the gag played: the cog flew over to ${NAME[1]}`).toBeGreaterThan(PX[1] - 0.05);
  expect(near(gag.rest, [PX[0], LIFT, 0]), `after the gag the cog hovers, still lifted, over ${NAME[0]} (at ${r2(gag.rest)})`).toBe(true);
  // Taps are not taken while the gag plays (a little longer than it moves): make sure that time is over.
  await page.waitForTimeout(GAG_MS);
}

test('level 10: after the "too big" gag, a tap on the cog\'s own pillar sets it down there, with no second gag', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the cog path, not the layout');
  const { taps, cog } = await open(page);
  await tooBig(taps, cog);

  await track(page, cog);
  await tapPillar(taps, 0);
  const back = await untilStill(page);
  const farthest = Math.max(...back.path.map((p) => Math.abs(p[0] - PX[0])));
  testInfo.annotations.push({ type: 'put back', description: `farthest from ${NAME[0]}: ${farthest.toFixed(2)}; came to rest at ${r2(back.rest)}` });
  expect(farthest, `put back, the cog stays over ${NAME[0]}: it does not fly to ${NAME[1]} again`).toBeLessThan(0.05);
  expect(near(back.rest, HOME), `put back, the cog rests on ${NAME[0]} at ${r2(HOME)}, not hovering (it is at ${r2(back.rest)})`).toBe(true);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'no move was made').toBe(1);
});

test('level 10: after the "too big" gag, the next move\'s cog glides over at lift height and drops onto its pillar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the cog path, not the layout');
  const { taps, cog } = await open(page);
  await tooBig(taps, cog);

  // Still lifted after the gag: a tap on the empty third pillar moves it there.
  await track(page, cog);
  await tapPillar(taps, 2);
  const move = await untilStill(page);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), `the cog was moved to ${NAME[2]}`).toBe(2);
  // Halfway across (over the second pillar, where the smallest cog sits), a glide is at lift height or above; the
  // undo's low hop that took its place was more than half a metre lower.
  const mid = (PX[0] + PX[2]) / 2;
  const crossing = move.path.filter((p) => Math.abs(p[0] - mid) < 0.6);
  expect(crossing.length, 'the cog was seen halfway across').toBeGreaterThan(0);
  const lowest = Math.min(...crossing.map((p) => p[1]));
  testInfo.annotations.push({ type: 'next move', description: `lowest halfway across: ${lowest.toFixed(2)} (lift height ${LIFT.toFixed(2)}); came to rest at ${r2(move.rest)}` });
  expect(lowest, `halfway across, the cog flies at lift height (${LIFT.toFixed(2)}) or above`).toBeGreaterThan(LIFT - 0.05);
  expect(near(move.rest, [PX[2], BASE, 0]), `the cog rests on the floor of ${NAME[2]} (it is at ${r2(move.rest)})`).toBe(true);
});
