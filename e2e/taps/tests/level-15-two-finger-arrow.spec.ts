import type { Page } from '@playwright/test';
import { cellPos } from '../../../levels/15-slippery-pond/src/layout';
import { STEP, type Move, type State } from '../../../levels/15-slippery-pond/src/rules';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * Level 15's arrows, with a touch cut off before it ends. Everywhere else in the scenes, a press that a second
 * finger joins is a two-finger camera gesture and no tap, whichever finger lifts first (pressOnLift.ts); the
 * arrows took it as a tap, and slid the otter. Here: a finger on the arrow, a second finger beside it, and both
 * lifted, either order, must move nothing; a touch on the arrow that the system cancels must move nothing; and
 * the plain tap after each still slides the otter, once.
 */
const level = LEVELS.find((l) => l.id === 'slippery-pond')!;

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
}

test('level 15: a two-finger touch or a cancelled touch on an arrow moves nothing; a tap still does', async ({ page, faults }) => {
  const size = page.viewportSize()!;
  const taps = new Taps(page, level, size);
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchEnd' | 'touchCancel', pts: { p: Point; id: number }[] = []) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(({ p, id }) => ({ x: Math.round(p.x), y: Math.round(p.y), id })) });
  const moves = () => page.evaluate(() => window.__riddle!.getState().moves.length);

  for (const [i, move] of (level.moves as Move[]).slice(0, 4).entries()) {
    const state = (await taps.snapshot()).state as State;
    const [dx, dy] = STEP[move.dir];
    const here = cellPos(state.x, state.y);
    const place: Vec3 = [here[0] + dx * 0.76, 0.06, here[2] + dy * 0.76];
    await expect.poll(async () => !!(await taps.targetNear(place, { within: 0.2 })), { timeout: 10_000 }).toBe(true);
    const at = await taps.screenOf(place);
    const other = { x: at.x + 70 < size.width - 4 ? at.x + 70 : at.x - 70, y: Math.min(size.height - 4, at.y + 20) };

    // Second finger lifts first, then the first: a pinch begun on the arrow.
    await send('touchStart', [{ p: at, id: 1 }]);
    await page.waitForTimeout(100);
    await send('touchStart', [{ p: at, id: 1 }, { p: other, id: 2 }]);
    await page.waitForTimeout(100);
    await send('touchEnd', [{ p: at, id: 1 }]);
    await page.waitForTimeout(100);
    await send('touchEnd');
    await page.waitForTimeout(600);
    expect(await moves(), `move ${i + 1}: two fingers, the second lifted first`).toBe(i);

    // The first finger lifts first.
    await send('touchStart', [{ p: at, id: 1 }]);
    await page.waitForTimeout(100);
    await send('touchStart', [{ p: at, id: 1 }, { p: other, id: 2 }]);
    await page.waitForTimeout(100);
    await send('touchEnd', [{ p: other, id: 2 }]);
    await page.waitForTimeout(100);
    await send('touchEnd');
    await page.waitForTimeout(600);
    expect(await moves(), `move ${i + 1}: two fingers, the first lifted first`).toBe(i);

    // The system cancels the touch.
    await send('touchStart', [{ p: at, id: 1 }]);
    await page.waitForTimeout(150);
    await send('touchCancel');
    await page.waitForTimeout(600);
    expect(await moves(), `move ${i + 1}: a cancelled touch`).toBe(i);

    // A plain tap slides the otter, once.
    await send('touchStart', [{ p: at, id: 1 }]);
    await page.waitForTimeout(80);
    await send('touchEnd');
    await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, i + 1, { timeout: 15_000 });
    const s = await page.evaluate(() => {
      const st = window.__riddle!.getState();
      return { count: st.moves.length, last: st.moves[st.moves.length - 1] };
    });
    expect(s, `move ${i + 1} (${move.dir})`).toEqual({ count: i + 1, last: move });
    await waitIdle(page);
    await waitCameraStill(page);
  }
  await cdp.detach();
  expectClean(faults);
});
