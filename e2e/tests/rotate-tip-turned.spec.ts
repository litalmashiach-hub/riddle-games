import type { Page } from '@playwright/test';
import { measureContrast, TEXT_BAR } from '../contrast';
import { LEVELS } from '../levels';
import { ROTATE_TIP } from '../rotateTip';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The website's "Turn your phone sideways" tip: it goes as the phone is turned, and it can be read on any sky.
 *
 * It used to stay for its 4.5 seconds whatever the player did, so it still said "Turn your phone sideways" on a phone
 * held sideways. And its white words lay on the plain glass, which over the white sky of level 8 gave a contrast of
 * 1.05 to 1. It now wears the top bar's tinted glass (`glass-readout`).
 * Where it sits is read by rotate-tip-clear.spec.ts, and the hint that ends it by rotate-tip-hint.spec.ts.
 * Run in the `iphone-landscape` project only: each test sets its window.
 */

const UPRIGHT = { width: 390, height: 664 };
const SIDEWAYS = { width: 750, height: 334 };

async function open(page: Page, id: string) {
  const level = LEVELS.find((l) => l.id === id)!;
  await page.setViewportSize(UPRIGHT);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${id}`);
  await waitForSession(page, id);
  await passRulesCard(page, level.title);
  await expect(page.getByText(ROTATE_TIP), 'the website shows the tip on an upright phone').toBeVisible({ timeout: 5000 });
}

test.beforeEach(() => test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here'));

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`turning the phone takes the tip away at once, and it stays away (Reduce Motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    // Without its own end, only the turn can take it away, however slow the machine.
    await page.addInitScript(() => {
      const real = window.setTimeout;
      window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => (ms === 4500 ? 0 : real(f, ms, ...a))) as typeof window.setTimeout;
    });
    await open(page, 'pumpkin-shuffle');
    // Each frame as it was painted: a message sent from the frame arrives after its painting.
    await page.evaluate((tip) => {
      const seen = { up: 0, side: 0, sideWithTip: 0, turnedBack: 0, backWithTip: 0 };
      (window as any).__turn = seen;
      const shown = () => {
        const pill = [...document.querySelectorAll<HTMLElement>('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
        if (!pill || getComputedStyle(pill).visibility === 'hidden') return false;
        let o = 1;
        for (let e: Element | null = pill; e && e !== document.body; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
        return o > 0.05;
      };
      const painted = new MessageChannel();
      painted.port1.onmessage = () => {
        if (innerWidth > innerHeight) {
          seen.side++;
          if (shown()) seen.sideWithTip++;
        } else if (seen.side) {
          seen.turnedBack++;
          if (shown()) seen.backWithTip++;
        } else if (shown()) seen.up++;
      };
      const tick = () => {
        painted.port2.postMessage(0);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, ROTATE_TIP);
    const frames = (key: string) => page.waitForFunction((k) => (window as any).__turn[k] > 5, key, { timeout: 60_000 });
    await frames('up');
    await page.setViewportSize(SIDEWAYS);
    await frames('side');
    await page.setViewportSize(UPRIGHT);
    await frames('turnedBack');
    const seen = await page.evaluate(() => (window as any).__turn);
    expect(seen.sideWithTip, 'sideways frames that showed the tip').toBe(0);
    expect(seen.backWithTip, 'frames that showed it once the phone was turned back').toBe(0);
    await expect(page.getByText(ROTATE_TIP), 'the tip is not in the page').toHaveCount(0);
  });
}

for (const sky of ['the light sky of level 8', 'a sheet of pure white, the lightest a sky can be']) {
  test(`the tip's words can be read over ${sky}, and touches go through it`, async ({ page }) => {
    // Measured from several pictures, which take longer than the tip's 4.5 seconds: it is held up.
    await page.addInitScript(() => {
      const real = window.setTimeout;
      window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => (ms === 4500 ? 0 : real(f, ms, ...a))) as typeof window.setTimeout;
    });
    await open(page, 'three-jugs');
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
    const tip = page.getByText(ROTATE_TIP);
    const under = await tip.evaluate((e) => {
      const r = e.closest('[data-hud-panel]')!.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.tagName;
    });
    expect(under, 'what a touch on the tip reaches').toBe('CANVAS');
    if (sky.startsWith('a sheet')) {
      await page.locator('canvas').first().evaluate((canvas) => {
        const sheet = document.createElement('div');
        sheet.style.cssText = 'position:absolute;inset:0;background:#fff;pointer-events:none';
        canvas.parentElement!.append(sheet);
      });
    }
    const words = (await measureContrast(page)).filter((r) => r.text.includes('Turn your phone'));
    expect(words.length, 'the tip was measured').toBe(1);
    expect(words[0].worst, `${words[0].ink} on ${words[0].behind}`).toBeGreaterThanOrEqual(TEXT_BAR);
    // Said to VoiceOver as well as shown: its live region was in the page before it.
    await expect(page.getByTestId('tip-spoken')).toHaveRole('status');
    await expect(page.getByTestId('tip-spoken')).toMatchAriaSnapshot(`- status: ${ROTATE_TIP}`);
  });
}
