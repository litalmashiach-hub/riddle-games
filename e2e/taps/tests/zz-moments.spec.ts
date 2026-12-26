// TEST ONLY: the phone folded at awkward moments: a figure picked, a finger on a log, Settings open, Endless Jugs, two folds in a row.
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { PLAYERS } from '../players';
import { insets, kept, look, parse, toScreen } from '../duo';
const open = async (page: any, info: any, id: string) => {
  const [a, b] = info.project.name.split('_').map(parse);
  const cdp = await page.context().newCDPSession(page);
  await insets(cdp, a);
  await page.addInitScript(READ_SCENE);
  const level = LEVELS.find((l) => l.id === id)!;
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${id}`);
  await waitForSession(page, id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page); await waitIdle(page);
  return { a, b, cdp, level };
};
const shot = (page: any, n: string) => page.screenshot({ path: `../qa/moment-${n}.png` });
test('a picked explorer stays picked, and crosses', async ({ page }, info) => {
  const { a, b, cdp, level } = await open(page, info, 'bridge-and-torch');
  const taps = new Taps(page, level, { width: a.width, height: a.height });
  await page.getByText('Pip · 1 min').tap();
  await expect(page.getByRole('button', { name: /Cross/ })).toBeVisible();
  await page.waitForTimeout(1500);
  await toScreen(page, cdp, b);
  await page.waitForTimeout(800);
  await shot(page, 'picked');
  await taps.tapButton(page.getByRole('button', { name: /Cross/ }), 'Cross');
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1);
  console.log('MOMENT picked:', await kept(page));
});
test('folded with a finger on a log', async ({ page }, info) => {
  const { a, b, cdp, level } = await open(page, info, 'log-jam');
  const taps = new Taps(page, level, { width: a.width, height: a.height });
  const first = await kept(page);
  // the finger goes down where the player's own drag for move 1 starts, and the phone opens before it lifts
  const real = (taps as any).dragAt.bind(taps);
  let from: any = null, to: any = null;
  (taps as any).dragAt = async (f: any, t: any) => { from = f; to = t; throw new Error('held'); };
  (taps as any).tapAt = async (f: any) => { from = f; throw new Error('held'); };
  await PLAYERS['log-jam'].move(taps, level.moves[0], JSON.parse(first).history[0], 0).catch(() => {});
  const t = (type: string, p?: any) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
  await t('touchStart', from);
  if (to) await t('touchMove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  await page.waitForTimeout(150);
  await toScreen(page, cdp, b);
  await page.waitForTimeout(300);
  await t('touchCancel');
  await page.waitForTimeout(1500);
  const n = await page.evaluate(() => window.__riddle!.getState().moves.length);
  console.log('MOMENT finger on a log, called off: moves', n, 'drag', !!to);
  // then the level still takes moves
  const again = new Taps(page, level, { width: b.width, height: b.height });
  const s = JSON.parse(await kept(page));
  if (n === 0) { await PLAYERS['log-jam'].move(again, level.moves[0], s.history[0], 0); await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1); }
  console.log('MOMENT after it:', (await kept(page)).slice(0, 120));
  void real;
});
test('opened and closed at once, five times', async ({ page }, info) => {
  const { a, b, cdp, level } = await open(page, info, 'tower-of-hanoi');
  const taps = new Taps(page, level, { width: a.width, height: a.height });
  for (let i = 0; i < 2; i++) { const s = await taps.snapshot(); await PLAYERS[level.id].move(taps, level.moves[i], s.state, i); await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, i + 1); await waitIdle(page); }
  const before = await kept(page);
  for (let i = 0; i < 5; i++) { await toScreen(page, cdp, b); await page.waitForTimeout(80); await toScreen(page, cdp, a); await page.waitForTimeout(80); }
  await waitCameraStill(page);
  expect(await kept(page)).toBe(before);
  const v = await look(page);
  console.log('MOMENT five quick folds:', JSON.stringify(v));
  expect(v.scene).toBe(`${a.width}x${a.height}@0,0`);
  await page.getByRole('button', { name: 'Undo' }).tap();
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1);
});
test('Settings and Endless Jugs', async ({ page }, info) => {
  const [a, b] = info.project.name.split('_').map(parse);
  const cdp = await page.context().newCDPSession(page);
  await insets(cdp, a);
  await seedProgress(page, Object.fromEntries(LEVELS.map((l) => [l.id, 3])));
  await page.goto('?debug&quality=low#/about');
  await page.waitForTimeout(1500); await shot(page, 'settings-a');
  await toScreen(page, cdp, b); await page.waitForTimeout(800); await shot(page, 'settings-b');
  console.log('MOMENT settings:', JSON.stringify((await look(page)).hidden));
  await page.goto('?debug&quality=low&seed=7#/endless');
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await page.waitForTimeout(3000);
  const k = await kept(page);
  await toScreen(page, cdp, a); await page.waitForTimeout(1500);
  expect(await kept(page)).toBe(k);
  await shot(page, 'endless-a');
  console.log('MOMENT endless:', JSON.stringify(await look(page)));
});
