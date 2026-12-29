import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { setSystemBodySize, SYSTEM_BODY } from '../../textFit';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { FLASKS, type Flask } from '../../../levels/08-three-jugs/src/rules';

/**
 * Level 8: "Pour into…", the label over the flask the player has picked up, can be read.
 *
 * The tall left flask's mouth is drawn so high on a phone held sideways that at the standard text size its label lay
 * under the pour counter in the top bar: all of its words at 667 by 375, about half of them at 852 by 393. (With the
 * words grown it already stepped off the bars.)
 *
 * Each of the three flasks is picked up here by a real touch, at the standard text size and at the largest. The label
 * must then stand whole on the screen, inside the safe area (the Dynamic Island's side), clear of the shell's bars and
 * buttons, and it must still be its own flask's: over the flask's middle, not down over its body, and over no other flask.
 *
 * On each iPhone project at its own size, and on `iphone-landscape` also on the narrowest iPhone screens (Display
 * Zoom), the folding iPhone's two screens, and an iPad.
 */

interface Screen {
  name: string;
  width: number;
  height: number;
  left: number;
  right: number;
  bottom: number;
}

const OWN: Record<number, Screen> = {
  667: { name: 'iPhone SE', width: 667, height: 375, left: 0, right: 0, bottom: 0 },
  852: { name: 'iPhone 15', width: 852, height: 393, left: 59, right: 59, bottom: 21 },
  956: { name: 'iPhone Pro Max', width: 956, height: 440, left: 62, right: 62, bottom: 21 },
};
const MORE: Screen[] = [
  { name: 'iPhone SE with Display Zoom', width: 568, height: 320, left: 0, right: 0, bottom: 0 },
  { name: 'iPhone 15 with Display Zoom', width: 693, height: 320, left: 48, right: 48, bottom: 17 },
  { name: 'folding iPhone, outer screen', width: 678, height: 466, left: 0, right: 84, bottom: 34 },
  { name: 'folding iPhone, inner screen', width: 951, height: 669, left: 0, right: 84, bottom: 34 },
  { name: 'iPad', width: 1024, height: 768, left: 0, right: 0, bottom: 0 },
];

/** Where each flask stands (levels/08-three-jugs/src/Scene.tsx: X), and its name. */
const X: Record<Flask, number> = { 0: -1.95, 1: 0, 2: 1.95 };
const NAME: Record<Flask, string> = { 0: 'the 8 L flask', 1: 'the 5 L flask', 2: 'the 3 L flask' };
/** The label's middle may stand this far to the side of its flask's, in points: the wider label keeps inside the safe area. */
const ASIDE = 20;
/** How far down its own flask the label may reach, as a share of the flask's height: its empty neck, not the potion's marks. */
const NECK = 0.4;

const level = LEVELS.find((l) => l.id === 'three-jugs')!;

/** Picks up flask `f`, which holds potion, by a real touch on what shows of it, and tells what is wrong with where its label stands. */
async function readLabel(page: Page, taps: Taps, f: Flask, screen: Screen) {
  const flask = async (g: Flask) => (await taps.targetNear([X[g], 0.36, 0], { handler: 'onClick', within: 0.5 }))!;
  await taps.tapSeen(await flask(f), NAME[f]);
  const label = page.getByText('Pour into…', { exact: true });
  await expect(label, `the touch picks up ${NAME[f]}`).toBeVisible();
  // The flask rises a little, and drei places the label anew on each frame.
  await page.waitForTimeout(500);
  const drawn = await Promise.all(FLASKS.map(async (g) => (await flask(g)).drawn!));
  return label.evaluate(
    (el, [screen, drawn, f, aside, neck]) => {
      const r = el.getBoundingClientRect();
      const at = `at (${[r.left, r.top].map(Math.round)}) to (${[r.right, r.bottom].map(Math.round)})`;
      const faults: string[] = [];
      if (r.top < 0 || r.left < screen.left || r.right > innerWidth - screen.right || r.bottom > innerHeight - screen.bottom) faults.push(`not whole on the screen, ${at}`);
      const on = (b: { left: number; top: number; right: number; bottom: number }) => Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1;
      for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
        const b = e.getBoundingClientRect();
        if (b.width >= 8 && b.height >= 8 && on(b)) faults.push(`meets "${(e.getAttribute('aria-label') || e.textContent || '').trim()}", ${at}`);
      }
      const own = drawn[f];
      const off = (r.left + r.right) / 2 - (own.x0 + own.x1) / 2;
      if (Math.abs(off) > aside) faults.push(`${Math.round(off)} points to the side of its flask, ${at}`);
      const down = (r.bottom - own.y0) / (own.y1 - own.y0);
      if (down > neck || down < -0.4) faults.push(`its lower edge ${Math.round(100 * down)}% down its flask, ${at}`);
      drawn.forEach((d, g) => {
        if (g !== f && on({ left: d.x0, top: d.y0, right: d.x1, bottom: d.y1 })) faults.push(`over flask ${g + 1}, ${at}`);
      });
      return { at, faults };
    },
    [screen, drawn, f, ASIDE, NECK] as const,
  );
}

for (const text of [
  { name: 'the standard text size', body: SYSTEM_BODY.standard, grow: 1 },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5, grow: 2 },
]) {
  for (const own of [true, false]) {
    test(`level 8: "Pour into…" stands whole over each flask at ${text.name}${own ? '' : ', on the other screens'}`, async ({ page }, info) => {
      test.skip(!own && info.project.name !== 'iphone-landscape', 'The other screens are read once.');
      const screens = own ? [OWN[page.viewportSize()!.width]] : MORE;
      const cdp = await page.context().newCDPSession(page);
      const fit = async (s: Screen) => {
        await page.setViewportSize({ width: s.width, height: s.height });
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: s.left, right: s.right, bottom: s.bottom } });
      };
      await fit(screens[0]);
      await setSystemBodySize(page, text.body);
      await page.addInitScript(READ_SCENE);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction(() => window.__taps.ready());
      await expect(page.locator('html')).toHaveAttribute('data-text-grow', String(text.grow));

      const faults: string[] = [];
      for (const s of screens) {
        await fit(s);
        // The scene takes its new size on the next frames.
        await page.waitForTimeout(400);
        await waitCameraStill(page);
        await waitIdle(page);
        const taps = new Taps(page, level, { width: s.width, height: s.height });
        // The 8 L flask is full at the start; pouring from it, and on into the 3 L one, gives the others something to pick them up by.
        for (const f of FLASKS) {
          const seen = await readLabel(page, taps, f, s);
          const where = `${s.name} (${s.width} by ${s.height}), ${NAME[f]}`;
          faults.push(...seen.faults.map((x) => `${where}: ${x}`));
          info.annotations.push({ type: 'label', description: `${where}: ${seen.at}` });
          if (f === 2) break;
          await taps.tapSeen((await taps.targetNear([X[(f + 1) as Flask], 0.36, 0], { handler: 'onClick', within: 0.5 }))!, NAME[(f + 1) as Flask]);
          await expect.poll(() => page.evaluate(() => window.__riddle!.getState().history.length), { message: `${NAME[f]} is poured out` }).toBe(f + 2);
          await waitIdle(page);
        }
        await page.evaluate(() => window.__riddle!.getState().restart());
        await waitIdle(page);
      }
      expect(faults).toEqual([]);
    });
  }
}
