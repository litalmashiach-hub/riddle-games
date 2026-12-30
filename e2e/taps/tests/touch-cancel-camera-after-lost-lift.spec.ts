import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, waitCameraStill, waitIdle } from '../harness';

/**
 * The camera after a press whose lift never came. A one-finger slide on the scenery turns the camera around the
 * scene. If the camera's controls still count a finger whose lift was lost, the next one-finger slide is taken
 * as a pinch of two fingers. Measured on level 1: the camera's distance from the scene's middle and its turn,
 * after the same slide, with and without a lost lift before it.
 */
const level = LEVELS.find((l) => l.number === 1)!;

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
}

/** The camera's distance from the world's middle, and its angle around it, in degrees. */
async function pose(page: Page) {
  const c = (await page.evaluate(() => window.__taps.camera()))!;
  return { dist: Math.hypot(c[0], c[1], c[2]), angle: (Math.atan2(c[0], c[2]) * 180) / Math.PI };
}

async function slide(page: Page) {
  const size = page.viewportSize()!;
  const y = Math.round(size.height * 0.25);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] });
  const x0 = Math.round(size.width * 0.3);
  await send('touchStart', x0);
  for (let k = 1; k <= 10; k++) {
    await send('touchMove', x0 + k * 12);
    await page.waitForTimeout(30);
  }
  await send('touchEnd');
  await cdp.detach();
  await waitCameraStill(page);
}

/**
 * Two fingers put down one after the other on the scenery, spread apart and lifted: a pinch. The second finger
 * comes down while the first is held, so the browser marks it as no primary finger, and the camera must take both.
 */
async function pinch(page: Page) {
  const size = page.viewportSize()!;
  const y = Math.round(size.height * 0.3);
  const mid = Math.round(size.width * 0.5);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y, id: p.id })) });
  await send('touchStart', [{ x: mid - 30, id: 1 }]);
  await page.waitForTimeout(40);
  await send('touchStart', [{ x: mid - 30, id: 1 }, { x: mid + 30, id: 2 }]);
  for (let k = 1; k <= 10; k++) {
    await send('touchMove', [{ x: mid - 30 - k * 3, id: 1 }, { x: mid + 30 + k * 3, id: 2 }]);
    await page.waitForTimeout(30);
  }
  await send('touchEnd', [{ x: mid - 60, id: 1 }]);
  await send('touchEnd', []);
  await cdp.detach();
  await waitCameraStill(page);
}

/** A press on the scenery whose lift never comes (the browser can't lose one: it is made by hand). */
async function lostLift(page: Page) {
  await page.evaluate((id) => {
    const c = document.querySelector('canvas')!;
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width * 0.5, clientY: r.top + r.height * 0.2, pointerId: id, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 }));
  }, FAKE_POINTER);
}

async function reopen(page: Page) {
  await page.reload();
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
}

test('a pinch zooms the camera the same after a lost lift, and a held second finger is kept', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const a0 = await pose(page);
  await pinch(page);
  const a1 = await pose(page);
  await reopen(page);
  const b0 = await pose(page);
  await lostLift(page);
  await pinch(page);
  const b1 = await pose(page);
  const plain = a1.dist - a0.dist;
  const after = b1.dist - b0.dist;
  console.log('pinch', JSON.stringify({ plain, after }));
  expect(plain, 'a plain pinch spreading the fingers zooms in').toBeLessThan(-0.5);
  expect(Math.abs(after - plain), 'zoom after a lost lift, against a plain pinch').toBeLessThan(0.2);
  expect(errors).toEqual([]);
});

test('a one-finger slide turns the camera the same after a lost lift', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const a0 = await pose(page);
  await slide(page);
  const a1 = await pose(page);
  await reopen(page);
  const b0 = await pose(page);
  await lostLift(page);
  await slide(page);
  const b1 = await pose(page);
  const plain = { turn: a1.angle - a0.angle, zoom: a1.dist - a0.dist };
  const after = { turn: b1.angle - b0.angle, zoom: b1.dist - b0.dist };
  test.info().annotations.push({ type: 'camera', description: JSON.stringify({ plain, after }) });
  console.log('camera', JSON.stringify({ plain, after }));
  expect(Math.abs(after.zoom - plain.zoom), 'zoom change, against a plain slide').toBeLessThan(0.2);
  expect(Math.abs(after.turn - plain.turn), 'turn, against a plain slide (degrees)').toBeLessThan(3);
  expect(errors).toEqual([]);
});
