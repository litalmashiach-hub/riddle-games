import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, savedStars, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { setSystemBodySize, SYSTEM_BODY } from '../../textFit';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { PLAYERS } from '../players';

/**
 * Level 12 on a screen with a border on one side only: Apple's folding iPhone, whose outer screen (678 by 466) and
 * inner one (951 by 669) an app built with Xcode 27 fills. Apple says that its status bar stands on the right edge;
 * the borders here, 84 points on that side and 34 below, are other developers' readings, and no app built with Xcode
 * 27 was measured for this test.
 *
 * The buttons' panel keeps off that border, and stood 84 points further in, over coins 6 and 12 on the table: once a
 * coin was on a pan, "Clues on" lay over coin 6, and the level could be won only after turning the view with a
 * finger. On the inner screen "Name the fake" lay over coin 6 at the largest text size. Now the scene is drawn in the
 * middle of the room between the panels (ClearOfBorders in levels/12-twelve-coins/src/Scene.tsx).
 *
 * The level is won by touches alone, and the view is never turned. At rest before the first touch, after each touch
 * on a coin, before each weighing and with the fake coin picked, no coin may lie under a panel, a button or the
 * ledger, or closer than NEAR beside one, no pan may reach under one, level or at its full tilt, and no button may
 * lie under another thing. The page must have the borders in force, or the test would pass on any screen. At the
 * standard text size and the largest.
 *
 * The same in small iPad windows, which have no such border, down to the smallest that iPadOS gives an app built with
 * the iOS 27 SDK, with the window's own controls marked as GameViewController.swift marks them. There the buttons'
 * panel lay over or right beside coins 6 and 12 at the standard text size (SMALL_WINDOW in Scene.tsx).
 * Run in the `iphone-landscape` project only: the test sets its window.
 */
const NO_BORDERS = { top: 0, left: 0, right: 0, bottom: 0 };
const SCREENS: { name: string; width: number; height: number; borders: typeof NO_BORDERS; windowed?: true }[] = [
  { name: 'the outer screen, its border on the right', width: 678, height: 466, borders: { top: 0, left: 0, right: 84, bottom: 34 } },
  { name: 'the outer screen, turned end for end', width: 678, height: 466, borders: { top: 0, left: 84, right: 0, bottom: 34 } },
  { name: 'the inner screen, its border on the right', width: 951, height: 669, borders: { top: 0, left: 0, right: 84, bottom: 34 } },
  { name: "an iPad's smallest window", width: 486, height: 375, borders: NO_BORDERS, windowed: true },
  { name: "an iPad's narrowest window, taller", width: 486, height: 457, borders: NO_BORDERS, windowed: true },
  { name: "an iPad's narrowest window, taller than wide", width: 486, height: 500, borders: NO_BORDERS, windowed: true },
  { name: 'a small iPad window', width: 540, height: 400, borders: NO_BORDERS, windowed: true },
  { name: 'a larger one', width: 600, height: 500, borders: NO_BORDERS, windowed: true },
];
/** Where the window's own controls end, as in e2e/tests/ipad-window-controls.spec.ts. */
const CONTROLS = { left: 64, top: 44 };
const level = LEVELS.find((l) => l.id === 'twelve-coins')!;

/** The least room between a coin and a panel beside it, in points: 2 points off, touches near a coin's edge went to the panel. */
const NEAR = 5;

/** The rims of the two pans, level and at the full tilt either way. From Balance.tsx (panCentre, PAN_R) and Scene.tsx (TILT_ANGLE). */
const RIMS = [0, 0.24, -0.24].flatMap((angle) =>
  [-1, 1].map((side) => ({
    name: `the ${side < 0 ? 'left' : 'right'} pan${angle ? ', tilted,' : ''}`,
    points: Array.from({ length: 48 }, (_, i): [number, number, number] => {
      const turn = (i * Math.PI) / 24;
      return [side * 1.9 * Math.cos(angle) + 0.82 * Math.cos(turn), 3.15 + side * 1.9 * Math.sin(angle) - 1.5, -0.7 + 0.82 * Math.sin(turn)];
    }),
  })),
);

/** The borders in force on the page, as its styles read them. */
function bordersInForce(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
    const c = getComputedStyle(probe);
    const read = { top: parseFloat(c.paddingTop), left: parseFloat(c.paddingLeft), right: parseFloat(c.paddingRight), bottom: parseFloat(c.paddingBottom) };
    probe.remove();
    return read;
  });
}

/** Every coin (or its empty place) and pan that lies under something of the page, and every button that lies under another thing. */
function covered(page: Page): Promise<string[]> {
  return page.evaluate(({ rims, near }) => {
    const out: string[] = [];
    const seen = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 3 && r.height > 3 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]');
    };
    const name = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30) || e.className.toString().slice(0, 30);
    const boxes = [...document.querySelectorAll('.tc-left, .tc-ledger, .tc-status, .tc-controls > div, [data-hud-panel], .glass, button')]
      // The left column, where the words are grown, scrolls: it is one box, and its edge cuts what is in it.
      // The website's turn-your-phone tip lets touches through and goes by itself.
      .filter((e) => seen(e) && !e.parentElement?.closest('.tc-left') && !e.closest('[data-tip-drop]'));
    const targets = window.__taps.targets().filter((t) => t.handlers.includes('onClick') && t.visible && t.drawn);
    for (const t of targets) {
      const d = t.drawn!;
      for (const e of boxes) {
        const r = e.getBoundingClientRect();
        const w = Math.min(d.x1, r.right) - Math.max(d.x0, r.left) + near;
        const h = Math.min(d.y1, r.bottom) - Math.max(d.y0, r.top);
        if (w > 1 && h > 1) out.push(`the coin at ${Math.round((d.x0 + d.x1) / 2)}, ${Math.round((d.y0 + d.y1) / 2)} lies ${w > near ? `${Math.round(w - near)} by ${Math.round(h)} under` : `${Math.round(near - w)} points beside`} "${name(e)}"`);
      }
    }
    for (const rim of rims) {
      const drawn = rim.points.map((p) => window.__taps.project(p)!);
      for (const e of boxes) {
        const r = e.getBoundingClientRect();
        const under = drawn.filter((p) => p.x > r.left + 1 && p.x < r.right - 1 && p.y > r.top + 1 && p.y < r.bottom - 1);
        if (under.length) out.push(`${rim.name} reaches under "${name(e)}"`);
      }
    }
    for (const b of boxes.filter((e) => e.tagName === 'BUTTON')) {
      const r = b.getBoundingClientRect();
      // The buttons' column scrolls where they don't all fit in it, and its edges cut what is past them.
      const column = b.closest('.tc-controls')?.getBoundingClientRect();
      // Its middle, and just inside its four sides.
      for (const [x, y] of [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5], [0.5, 0.1], [0.5, 0.9]]) {
        const at = r.top + r.height * y;
        if (column && (at < column.top || at > column.bottom)) continue;
        const top = document.elementFromPoint(r.left + r.width * x, at);
        // A switched-off button lets a touch through to what holds it, which lies behind it.
        if (!top || !(top === b || b.contains(top) || top.contains(b))) {
          out.push(`button "${name(b)}" lies under "${top ? name(top) || top.tagName : 'nothing'}"`);
          break;
        }
      }
    }
    return out;
  }, { rims: RIMS, near: NEAR });
}

for (const screen of SCREENS)
  for (const text of [
    { name: 'the standard text size', body: SYSTEM_BODY.standard, grow: 1 },
    { name: 'the largest text size', body: SYSTEM_BODY.ax5, grow: 2 },
  ] as const) {
    test(`level 12 at ${screen.width} by ${screen.height} (${screen.name}), ${text.name}: won by touches, with no coin or pan under a panel`, async ({ page, faults }) => {
      test.skip(test.info().project.name !== 'iphone-landscape', 'the test sets its window');
      await page.setViewportSize({ width: screen.width, height: screen.height });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: screen.borders });
      await setSystemBodySize(page, text.body);
      await page.addInitScript(READ_SCENE);
      if (screen.windowed)
        await page.addInitScript((c) => {
          const mark = () => {
            const r = document.documentElement;
            r.setAttribute('data-windowed', '');
            r.style.setProperty('--window-controls-left', `${c.left}px`);
            r.style.setProperty('--window-controls-top', `${c.top}px`);
          };
          if (document.documentElement) mark();
          else document.addEventListener('DOMContentLoaded', mark);
        }, CONTROLS);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction(() => window.__taps.ready());
      expect(await bordersInForce(page), 'the borders in force').toEqual(screen.borders);
      await expect(page.locator('html'), 'the text size in force').toHaveAttribute('data-text-grow', String(text.grow));
      await waitCameraStill(page);
      await waitIdle(page);

      const found: string[] = [];
      const look = async (when: string) => {
        for (const f of await covered(page)) found.push(`${when}: ${f}`);
      };
      // The player's own touches, with a look at the screen before each: the coins are at rest then.
      const taps = new (class extends Taps {
        override async tapAt(...[at, what]: Parameters<Taps['tapAt']>) {
          await look(`move ${this.step}, before ${what}`);
          return super.tapAt(at, what);
        }
        override async tapButton(...[button, what, timeout]: Parameters<Taps['tapButton']>) {
          await button.waitFor({ state: 'visible' });
          // The last coin has landed on its pan.
          await page.waitForTimeout(600);
          await look(`move ${this.step}, before ${what}`);
          return super.tapButton(button, what, timeout);
        }
      })(page, level, screen);
      const player = PLAYERS[level.id];
      await player.setup?.(taps);
      for (const [i, move] of level.moves.entries()) {
        taps.step = i + 1;
        const before = await taps.snapshot();
        await player.move(taps, move, before.state, i);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, i + 1, { timeout: 12_000 });
        await waitIdle(page);
      }
      await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
      expect((await savedStars(page))[level.id], 'stars saved on the device').toBe(3);
      expect(found, 'coins, pans and buttons under other things').toEqual([]);
      expectClean(faults);
    });
  }
