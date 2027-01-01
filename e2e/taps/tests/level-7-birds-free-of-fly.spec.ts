import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { setSystemBodySize, SYSTEM_BODY } from '../../textFit';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { seat, slot } from '../../../levels/07-jealous-couples/src/places';
import { BIRDS, nameOf, type Bird, type Move, type State } from '../../../levels/07-jealous-couples/src/rules';

/**
 * Level 7 on the narrowest iPhone screen (an SE with Display Zoom, 568 by 320) at large text: the Fly button leaves
 * every bird free to tap, without the view being turned.
 *
 * There the button's words need two lines, and it grew up over the birds from a fixed bottom edge: at body text 40 and
 * 53, three or four of them had no part left that a finger could reach. It now stands low there (flyButton.ts).
 *
 * At the start and before move 10, when most birds stand on the other island, the button must keep off all that is
 * drawn of every bird, be whole on the screen and clear of the shell's buttons, be at least 44 points high, and show
 * its words at the size the player chose. Each bird that can board is then picked by a real touch, with one aboard and
 * with two, and the button is read again each time, since its words grow with the crew.
 *
 * The test sets its own window, so it runs on `iphone-landscape` alone.
 */
const SCREEN = { width: 568, height: 320 };
const level = LEVELS.find((l) => l.id === 'jealous-couples')!;
const flyButton = (page: Page) => page.getByRole('button', { name: /^Fly / });

/** What is wrong with where the Fly button stands: a line for each bird it lies over, and for each thing of the shell it meets. */
async function flyFaults(page: Page, taps: Taps, at: State['at'], aboard: Bird[]) {
  const figs = await taps.targets();
  const birds = BIRDS.map((b) => {
    const [x, , z] = aboard.includes(b) ? seat(at[b], aboard.indexOf(b)) : slot(b, at[b]);
    const t = figs.find((f) => f.handlers.includes('onClick') && f.drawn && Math.hypot(f.world[0] - x, f.world[2] - z) < 0.1);
    expect(t, `${nameOf(b)} stands at its place`).toBeTruthy();
    return { name: nameOf(b), box: t!.drawn! };
  });
  return flyButton(page).evaluate((fly, birds) => {
    const r = fly.getBoundingClientRect();
    const where = `at (${[r.left, r.top].map(Math.round)}) to (${[r.right, r.bottom].map(Math.round)}), "${fly.textContent}"`;
    const faults: string[] = [];
    const on = (b: { left: number; top: number; right: number; bottom: number }) => Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) faults.push(`not whole on the screen, ${where}`);
    if (r.height < 44) faults.push(`${Math.round(r.height)} points high, ${where}`);
    for (const { name, box } of birds) if (on({ left: box.x0, top: box.y0, right: box.x1, bottom: box.y1 })) faults.push(`over ${name}, ${where}`);
    for (const e of document.querySelectorAll<HTMLElement>('[data-hud-panel], button, [role="switch"]')) {
      const b = e.getBoundingClientRect();
      if (e !== fly && b.width >= 8 && b.height >= 8 && on(b)) faults.push(`meets "${(e.getAttribute('aria-label') || e.textContent || '').trim()}", ${where}`);
    }
    // 17 and 13 points at the standard size (goButton.ts), twice that here.
    const sizes = [...fly.querySelectorAll('span')].map((s) => parseFloat(getComputedStyle(s).fontSize));
    if (sizes.length !== 2 || sizes[0] < 33.9 || sizes[1] < 25.9) faults.push(`words at ${sizes.join(' and ')} points, ${where}`);
    return faults;
  }, birds);
}

for (const body of [40, SYSTEM_BODY.ax5]) {
  for (const { when, moves } of [
    { when: 'at the start', moves: 0 },
    { when: 'before move 10', moves: 9 },
  ]) {
    test(`level 7: every bird is free of the Fly button at text size ${body} on a zoomed iPhone SE, ${when}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'iphone-landscape', 'It sets its own window, so one size is enough.');
      await page.setViewportSize(SCREEN);
      await setSystemBodySize(page, body);
      await page.addInitScript(READ_SCENE);
      await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      await page.waitForFunction(() => window.__taps.ready());
      await expect(page.locator('html')).toHaveAttribute('data-text-grow', '2');
      for (const [i, m] of (level.moves as Move[]).slice(0, moves).entries()) {
        await playMove(page, m, i + 1);
        await waitIdle(page);
      }
      await waitCameraStill(page);
      await waitIdle(page);

      const taps = new Taps(page, level, SCREEN);
      const state = await page.evaluate(() => window.__riddle!.getState().history.at(-1) as State);
      const faults: string[] = await flyFaults(page, taps, state.at, []);
      const here = BIRDS.filter((b) => state.at[b] === state.balloon);
      /** A real touch on what a finger can see of a bird, and nothing of the page over it. False when nothing of it is left to touch. */
      const touch = async (b: Bird, place: readonly number[]) => {
        const fig = (await taps.targets()).find((t) => t.handlers.includes('onClick') && Math.hypot(t.world[0] - place[0], t.world[2] - place[2]) < 0.1);
        expect(fig, `${nameOf(b)} is at its place`).toBeTruthy();
        const at = await page.evaluate((u) => window.__taps.visibleMiddle(u, 2, true), fig!.uuid);
        if (!at) return false;
        await taps.tapAt(at, nameOf(b));
        // Let it land before the next touch.
        await page.waitForTimeout(700);
        return true;
      };
      for (const [i, first] of here.entries()) {
        // The first pair with a fault ends the test: its touches say what a player meets.
        const crew: Bird[] = [first, here[(i + 1) % here.length]];
        for (const [n, b] of crew.entries()) {
          if (!(await touch(b, slot(b, state.balloon)))) {
            faults.push(`nothing of ${nameOf(b)} is left to touch, with ${n} aboard`);
            break;
          }
          const words = (await flyButton(page).getAttribute('aria-label'))!;
          if (!words.endsWith(crew.slice(0, n + 1).map(nameOf).join(' + '))) {
            faults.push(`a touch on ${nameOf(b)}, with ${n} aboard, picked nobody or another bird ("${words}"): ${taps.lastTouch()}`);
            break;
          }
          faults.push(...(await flyFaults(page, taps, state.at, crew.slice(0, n + 1))));
        }
        if (faults.length) break;
        // Everyone out again: Restart would undo the moves, so the riders are touched where they sit, the last one first.
        for (let tries = 0; tries < 6; tries++) {
          const aboard = (await flyButton(page).getAttribute('aria-label'))!;
          const left = crew.filter((b) => aboard.includes(nameOf(b)));
          if (!left.length) break;
          const b = left.at(-1)!;
          if (!(await touch(b, seat(state.balloon, left.length - 1)))) {
            faults.push(`nothing of ${nameOf(b)}, aboard, is left to touch`);
            break;
          }
        }
      }
      expect(faults).toEqual([]);
    });
  }
}
