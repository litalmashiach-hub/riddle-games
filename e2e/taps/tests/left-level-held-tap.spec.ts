import type { CDPSession, Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../../levels';
import { expect, expectClean, passRulesCard, PROGRESS_KEY, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point } from '../harness';
import { lanternPos } from '../../../levels/35-lantern-lock/src/layout';
import { padPos } from '../../../levels/14-firefly-lanterns/src/layout';

/**
 * A scene tap made while a move still runs is held, and acted on when the move ends (packages/fx/src/heldTaps.tsx).
 * Back to levels pressed before then leaves the level: its save is cleared (App.tsx), and the level fades out for
 * 0.4 s or more. A held tap that came due in that fade used to be acted on all the same, as a move of the level
 * just left, and that move wrote the level's save back. The next start of the app with no address (as after iOS
 * ended it) then opened that level again, with its moves, in place of the map.
 *
 * Now a level that is being left takes no more taps and lets its held ones go, and its session writes no save
 * (PlayScreen.tsx, `left` in keepLevelSaved). A win made before Back keeps its stars, as before.
 *
 * Real time, not the page clock held and stepped: under the stepped clock the leaving screen goes in the same
 * frame as Back, and there is no fade for a held tap to land in. The first move is made through the debug hook,
 * so the move is surely running when the tap comes; the tap is a raw touch on the scene, and Back is pressed as
 * soon as the page has taken it (the finger goes down before the move, and lifts during it). A try whose tap came after the move had ended (nothing held) proves nothing: the
 * level is opened again and tried once more.
 */

const IS_MAP = `(() => (location.hash === '' || location.hash === '#' || location.hash === '#/') && !!document.querySelector('button[aria-label^="Level 1:"]'))()`;
const LEVEL_KEY = 'riddle-games:level:v1';
const TRIES = 5;

/** Where a player taps to make a move of the level: the lantern of level 35, the lily pad of level 14. */
const WHERE: Record<string, (taps: Taps, move: any) => Promise<Point>> = {
  'lantern-lock': (taps, move) => taps.screenOf(lanternPos(move.i)),
  'firefly-lanterns': async (taps, move) => {
    const pad = await taps.targetNear(padPos(move.cell), { handler: 'onClick', within: 0.5 });
    expect(pad, `a lily pad listens at cell ${move.cell}`).toBeTruthy();
    return taps.clearMiddleOf(pad!);
  },
};

async function open(page: Page, level: LevelCase, fromMap: boolean) {
  if (fromMap) {
    await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
    await page.locator(`button[aria-label^="Level ${level.number}:"]`).tap();
  } else {
    await page.goto(`?all&debug&quality=low#/level/${level.id}`);
  }
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  // Whether each touch on the scene lifted (where a scene takes its tap) while a move ran.
  await page.evaluate(() => {
    const w = window as any;
    w.__lifts = [];
    document.querySelector('canvas')!.addEventListener('pointerup', () => w.__lifts.push(w.__riddle.getState().busy), true);
  });
}

const down = (cdp: CDPSession, p: Point) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }] });
const lift = (cdp: CDPSession) => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

for (const id of Object.keys(WHERE)) {
  const level = LEVELS.find((l) => l.id === id)!;

  test(`level ${level.number} ${id}: a scene tap held during a move, then Back, writes no save of the level left`, async ({ page, faults }) => {
    await page.addInitScript(READ_SCENE);
    const cdp = await page.context().newCDPSession(page);
    let checked = false;
    for (let tri = 1; tri <= TRIES && !checked; tri++) {
      await open(page, level, tri > 1);
      const taps = new Taps(page, level, page.viewportSize()!);
      const at = await WHERE[id](taps, level.moves[1]);
      // The finger goes down on the second move's place; the first move is made; the finger lifts while it runs
      // (a scene takes a tap at its lift). Level 35's moves last 0.38 s: a whole touch sent after the move began
      // came too late here, drawn in software.
      await down(cdp, at);
      await page.evaluate((m) => window.__riddle!.getState().play(m), level.moves[0]);
      await lift(cdp);
      // Back at once, if the tap came while the move still ran (and so was held).
      const pressed = await page.evaluate(() => {
        const s = window.__riddle!.getState();
        const held = (window as any).__lifts.at(-1) === true && s.moves.length === 1;
        if (held) (document.querySelector('button[aria-label="Back to levels"]') as HTMLButtonElement).click();
        return { held, moves: s.moves.length };
      });
      if (!pressed.held) {
        // The tap came after the move: nothing was held. Out, and again.
        await waitIdle(page);
        await page.getByRole('button', { name: 'Back to levels' }).tap();
        continue;
      }
      checked = true;
      await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
      // Well past the level's fade-out and its leaving screen's last frame.
      await page.waitForTimeout(2000);
      const after = await page.evaluate((k) => ({ save: localStorage.getItem(k) ?? '', moves: window.__riddle!.getState().moves.length }), LEVEL_KEY);
      expect(after.save, `the save of ${id} after Back (the left session has ${after.moves} moves)`).toBe('');
      expect(after.moves, 'the tap held when Back was pressed was let go, not played on the level left').toBe(1);
      // The app opened again with no address, as after iOS ended it: the map, not the level just left.
      await page.goto('?all&debug&quality=low');
      await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
      await page.waitForTimeout(1000);
      expect(await page.evaluate(() => location.hash)).not.toContain(id);
    }
    expect(checked, `a tap held during a move in ${TRIES} tries`).toBe(true);
    expectClean(faults);
  });
}

test('level 35: a win made just before Back keeps its stars, and leaves no save', async ({ page, faults }) => {
  const level = LEVELS.find((l) => l.id === 'lantern-lock')!;
  await page.addInitScript(READ_SCENE);
  await open(page, level, false);
  for (const m of level.moves.slice(0, -1)) {
    await page.evaluate((mv) => window.__riddle!.getState().play(mv), m);
    await waitIdle(page);
  }
  const won = await page.evaluate((m) => {
    const s = window.__riddle!.getState();
    s.play(m);
    const kind = window.__riddle!.getState().status.kind;
    (document.querySelector('button[aria-label="Back to levels"]') as HTMLButtonElement).click();
    return kind;
  }, level.moves[level.moves.length - 1]);
  expect(won).toBe('won');
  await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
  await page.waitForTimeout(2000);
  const kept = await page.evaluate(([pk, lk]) => ({ stars: JSON.parse(localStorage.getItem(pk) ?? '{"stars":{}}').stars ?? {}, save: localStorage.getItem(lk) ?? '' }), [PROGRESS_KEY, LEVEL_KEY] as const);
  expect(kept.stars[level.id], 'the win made before Back is kept').toBe(3);
  expect(kept.save).toBe('');
  expectClean(faults);
});
