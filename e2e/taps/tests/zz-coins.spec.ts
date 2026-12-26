// TEST ONLY: level 12, which coins a finger can reach before and after the player turns or zooms the view.
import { LEVELS } from '../../levels';
import { passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, waitCameraStill, waitIdle } from '../harness';
import { insets, parse } from '../duo';
const tray = (i: number) => [((i % 6) - 2.5) * 0.8, 0.95, 1.15 + Math.floor(i / 6) * 0.72] as [number, number, number];
test('coins', async ({ page }, info) => {
  const s = parse(info.project.name);
  const cdp = await page.context().newCDPSession(page);
  await insets(cdp, s);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < 12).map((l) => [l.id, 3])));
  await page.goto('?debug&quality=low#/level/twelve-coins');
  await waitForSession(page, 'twelve-coins');
  await passRulesCard(page, LEVELS.find((l) => l.number === 12)!.title);
  await page.waitForFunction(() => window.__taps.ready());
  const see = async (what: string) => {
    await waitCameraStill(page); await waitIdle(page);
    const r = await page.evaluate((ps) => ps.map((p, i) => { const q = window.__taps.project(p)!; const e = document.elementFromPoint(q.x, q.y); return { coin: i + 1, x: Math.round(q.x), y: Math.round(q.y), on: e?.tagName === 'CANVAS' ? '' : (e?.textContent ?? 'none').slice(0, 20) }; }), Array.from({ length: 12 }, (_, i) => tray(i)));
    console.log(info.project.name, what, 'hidden:', JSON.stringify(r.filter((x) => x.on)));
    await page.screenshot({ path: `../qa/coins-${info.project.name}-${what}.png` });
  };
  await see('start');
  const t = (type: string, pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts.map((p, id) => ({ ...p, id })) });
  const Y = s.height * 0.8, X = s.width * 0.35;
  await t('touchStart', [{ x: X, y: Y }]);
  for (let k = 1; k <= 12; k++) { await t('touchMove', [{ x: X + k * 9, y: Y }]); await page.waitForTimeout(30); }
  await t('touchEnd', []);
  await see('dragged-right');
  await t('touchStart', [{ x: X + 108, y: Y }]);
  for (let k = 1; k <= 24; k++) { await t('touchMove', [{ x: X + 108 - k * 9, y: Y }]); await page.waitForTimeout(30); }
  await t('touchEnd', []);
  await see('dragged-left');
});
