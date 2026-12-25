import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, test, waitForSession } from '../../tests/fixtures';
import { waitIdle } from '../harness';

/**
 * Back to levels leaves the level at once, and its screen fades out for 0.4 s or more after that (App.tsx). In that
 * fade the screen takes no tap, held or new, and its session writes no save (PlayScreen.tsx, `left`). The keyboard's
 * shortcuts (Z undo, Y redo, R restart, H hint) still acted on that session: harmless for the saves, but the level
 * the player had left still changed under the fading screen. Now a leaving screen ignores them, as it ignores taps.
 *
 * Real key presses, sent once Back is pressed. Each key is judged by what the page saw as it came down: the leaving screen
 * was still in the page (a try where it had gone proves nothing, and is tried again), and the left session's moves,
 * redo list, restarts and hints were the same after it as before. What a key would do is counted on the session
 * itself, not on the clock.
 */

const IS_MAP = `(() => (location.hash === '' || location.hash === '#' || location.hash === '#/') && !!document.querySelector('button[aria-label^="Level 1:"]'))()`;
const TRIES = 5;
const level = LEVELS.find((l) => l.id === 'tower-of-hanoi')!;

/** What a key acts on, in the session of the level: the screen reads these, and a shortcut changes one of them. */
const SESSION = `(() => { const s = window.__riddle.getState(); return { moves: s.moves.length, future: s.future.length, resets: s.resetCount, hints: s.hintsUsed }; })()`;

test('keys pressed as the level fades out after Back change nothing in the level left', async ({ page, faults }) => {
  const cdp = await page.context().newCDPSession(page);
  let checked = false;
  for (let tri = 1; tri <= TRIES && !checked; tri++) {
    await page.goto(`?all&debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await waitIdle(page);
    // Two moves and one taken back: Undo, Redo and Restart each have something to do.
    for (const m of level.moves.slice(0, 2)) {
      await page.evaluate((mv) => window.__riddle!.getState().play(mv), m);
      await waitIdle(page);
    }
    await page.evaluate(() => window.__riddle!.getState().undo());
    await waitIdle(page);
    // Each key as it reaches the page (before the screen's own listener): whether the leaving screen was still there.
    // Once per page: a try opens the level again by its address, and that loads no new page.
    await page.evaluate(() => {
      const w = window as any;
      w.__keys = [];
      if (w.__keysWatched) return;
      w.__keysWatched = true;
      window.addEventListener('keydown', (e) => w.__keys.push({ key: e.key, leaving: !!document.querySelector('[inert] canvas') }), true);
    });
    const before = await page.evaluate(SESSION);
    expect(before).toEqual({ moves: 1, future: 1, resets: 0, hints: 0 });
    await page.evaluate(() => (document.querySelector('button[aria-label="Back to levels"]') as HTMLButtonElement).click());
    // All sent back to back, before the first is answered: one by one, each waits for the page, and drawn in software
    // the fade can be over before the last.
    const sent: Promise<unknown>[] = [];
    for (const k of ['z', 'y', 'r', 'h']) {
      const code = `Key${k.toUpperCase()}`;
      const keyCode = k.toUpperCase().charCodeAt(0);
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k, windowsVirtualKeyCode: keyCode }));
      sent.push(cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: keyCode }));
    }
    await Promise.all(sent);
    const keys = (await page.evaluate(() => (window as any).__keys)) as { key: string; leaving: boolean }[];
    if (keys.length !== 4 || !keys.every((k) => k.leaving)) {
      // The fade was over before a key came: nothing was checked. Again.
      await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
      continue;
    }
    checked = true;
    await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
    const after = await page.evaluate(SESSION);
    expect(after, `the level left after Back, with keys ${keys.map((k) => k.key).join(' ')} pressed in its fade`).toEqual(before);
  }
  expect(checked, `four keys pressed in the fade in ${TRIES} tries`).toBe(true);
  expectClean(faults);
});
