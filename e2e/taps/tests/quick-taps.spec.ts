import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { padPos } from '../../../levels/14-firefly-lanterns/src/layout';
import { LAYOUT as MIRRORS } from '../../../levels/17-moonbeam-mirrors/src/rules';
import { cellPos } from '../../../levels/15-slippery-pond/src/layout';
import { DIRS, POND, SIZE, type PondPuzzle } from '../../../levels/15-slippery-pond/src/rules';
import { pond as FROSTY } from '../../../levels/24-frosty-maze/src/rules';

/** Where level 17's crystal of a mirror stands. From e2e/taps/players/17-moonbeam-mirrors.ts. */
const crystalAt = (mirror: number): Vec3 => {
  const m = MIRRORS.mirrors[mirror];
  return [(m.c - 2) * 1.3, 0, (m.r - 2) * 1.3];
};

/**
 * Quick taps: a player who taps every 0.4 s makes the next tap while the last move still animates. Such a
 * tap is held and taken when the move is over (packages/fx/src/heldTaps.tsx), so every move they meant is
 * made, in order. Before, the tap was dropped without a sign and the one after it was misread: in level 4
 * the tower ended where it began. Real touches on the scene, timed by the clock, with no wait for the scene.
 *
 * The targets tapped here stand still (pillars, lily pads, crystals), so their screen points are read once.
 *
 * Timed by the wall clock: run this file with one worker (E2E_WORKERS=1). With two browsers drawing in
 * software side by side, a single touch can take longer than a move, and the Undo and Restart checks below
 * then find no touch during a move to hold.
 */

const GAP_MS = 400;
/**
 * A slow test machine can stretch a touch past a whole move, so that the case this file is about (a touch
 * while a move animates) does not come up at all. Such a try proves nothing either way: the level is
 * restarted and tapped again, at most this many times. A try that came up and went wrong fails at once.
 */
const TRIES = 3;

/** Back to the level's start, through the game's own Restart button, with the touch count at 0. */
async function restart(page: import('@playwright/test').Page) {
  await page.evaluate(() => (document.querySelector('button[aria-label="Restart"]') as HTMLButtonElement).click());
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
  await waitIdle(page);
  await page.evaluate(() => ((window as any).__busyTouches = 0));
}

interface Case {
  id: string;
  /** How many moves of the solution are tapped quickly; the rest are tapped at a calm pace. */
  quick: number;
  /** The world points tapped, in order, for one move. */
  touches(move: any): Vec3[];
  /**
   * One tap a move, and moves of about 1 s: on a slow test machine a touch takes about as long, so whether
   * any of them lands during a move is up to the machine. Not asked of this case.
   */
  overlapUnsure?: boolean;
}

const PEG_X = [-2.7, 0, 2.7];
/*
 * How many moves are tapped quickly. The game keeps at most HELD_TAPS_MAX (6) taps waiting, and drops one
 * more with its short "no" sound, as it is made to. A held tap is taken once the scene has been drawn after
 * the move: on a phone a frame or two, but here, drawn in software, the frame after each move of level 4
 * takes about 0.8 s. Twelve taps 0.4 s apart then fill all six places, and whether the twelfth finds one free
 * is a matter of a few milliseconds: at 667 by 375, where a touch comes down a little sooner, it found none
 * in 4 runs of 4 (on 27fabe0 and 3fc9614 alike), and the tower stopped one move short with every touch seen.
 * Eight taps (four moves) still come while a move animates, and leave the waiting line room to spare even
 * with a full second between a move's end and the next tap taken: only a tap that the game truly loses
 * makes it short. The limit itself is tested in packages/fx/src/heldTaps.test.ts.
 *
 * Level 10 (four pillars, 1.0 s moves) is tapped the same way, four moves, for the same reason. With six it
 * filled all six places in 7 of 8 runs with the browser's CPU slowed fourfold, and in the eighth the twelfth
 * tap found none, so the tower stopped a move short with all 12 touches seen. It holds by the order of
 * events, not by the clock: the first of eight taps is taken at once, so a refused tap (the eighth) needs
 * the six between them all waiting, which means the scene was not drawn once in the whole run of taps, the
 * lift of the first move included. A lost tap still leaves the tower a move short.
 */
/** From levels/10-four-pillar-tower/src/Scene.tsx (PX). */
const PX = [-3.75, -1.25, 1.25, 3.75];
const CASES: Case[] = [
  // Lift and drop: two taps a move, 1.2 s of animation a move. Four moves, not six (see above).
  { id: 'tower-of-hanoi', quick: 4, touches: (m) => [[PEG_X[m.from], 0, 0], [PEG_X[m.to], 0, 0]] },
  // The same with four pillars and 1.0 s moves, found by a first-time player as well. Four moves too.
  { id: 'four-pillar-tower', quick: 4, touches: (m) => [[PX[m.from], 0, 0], [PX[m.to], 0, 0]] },
  // One tap a move, on a button that the scene disables while busy (the shared Clickable).
  { id: 'firefly-lanterns', quick: 99, touches: (m) => [padPos(m.cell)], overlapUnsure: true },
];

async function open(page: import('@playwright/test').Page, id: string) {
  const level = LEVELS.find((l) => l.id === id)!;
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  // Counts the touches that land while a move still animates: the ones this file is about.
  await page.evaluate(() => {
    const w = window as any;
    w.__busyTouches = 0;
    document.addEventListener('pointerdown', () => w.__riddle.getState().busy && w.__busyTouches++, true);
  });
  return level;
}

/** The screen point of each listening thing at these world points, read now. */
async function pointsOf(taps: Taps, worlds: Vec3[]): Promise<Point[]> {
  const out: Point[] = [];
  for (const w of worlds) {
    const t = await taps.targetNear(w, { handler: 'onClick', within: 0.5 });
    expect(t, `something listens at ${JSON.stringify(w)}`).toBeTruthy();
    out.push(taps.middleOf(t!));
  }
  return out;
}

/** Taps at these points on a fixed beat, never waiting for the scene. */
async function tapOnBeat(page: import('@playwright/test').Page, points: Point[]) {
  const start = Date.now();
  for (const [i, p] of points.entries()) {
    const wait = start + i * GAP_MS - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    await page.touchscreen.tap(p.x, p.y);
  }
}

/** The session's moves lead where the solution's first `n` lead. */
async function expectSolutionPrefix(page: import('@playwright/test').Page, moves: unknown[], n: number) {
  await page.waitForFunction((k) => window.__riddle!.getState().moves.length >= k, n, { timeout: 60_000 });
  await waitIdle(page);
  const same = await page.evaluate(
    ([want, k]) => {
      const s = window.__riddle!.getState();
      const r = s.level.rules;
      let st = r.initialState;
      for (const m of (want as unknown[]).slice(0, k as number)) st = r.apply(st, m);
      return { count: s.moves.length, same: r.key(s.history[s.history.length - 1]) === r.key(st) };
    },
    [moves, n] as const,
  );
  expect(same.count, 'exactly one move for each move tapped').toBe(n);
  expect(same.same, 'the moves made are the ones tapped').toBe(true);
}

for (const c of CASES) {
  test(`${c.id}: taps 0.4 s apart all count`, async ({ page, faults }) => {
    const level = await open(page, c.id);
    const taps = new Taps(page, level, page.viewportSize()!);
    const moves = level.moves as any[];
    const quick = Math.min(c.quick, moves.length);
    const worlds = moves.slice(0, quick).flatMap((m) => c.touches(m));
    for (let tri = 1; ; tri++) {
      await tapOnBeat(page, await pointsOf(taps, worlds));
      await expectSolutionPrefix(page, moves, quick);
      // A slow machine stretches the beat, so check that some touches really came while a move animated.
      const overlap = await page.evaluate(() => (window as any).__busyTouches);
      if (c.overlapUnsure || overlap > 0) break;
      if (tri === TRIES) expect(overlap, `touches made while a move animated, in ${TRIES} tries`).toBeGreaterThan(0);
      await restart(page);
    }
    // The rest at a calm pace, so the level is won.
    for (let i = quick; i < moves.length; i++) {
      for (const p of await pointsOf(taps, c.touches(moves[i]))) {
        await page.touchscreen.tap(p.x, p.y);
        await page.waitForTimeout(GAP_MS);
      }
      await expectSolutionPrefix(page, moves, i + 1);
    }
    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
    expectClean(faults);
  });
}

/**
 * Level 17: one tap turns a crystal, and the beam takes 1.9 s to settle. The first tap makes a move; the
 * second, made while that move animates, is held. The game's own button is then pressed at once, from the
 * page, right after that second touch (a finger is too slow here to be sure to come before the move ends):
 * nothing that was held may act afterwards.
 *
 * On a slow machine the second touch can come down only after the first move is over. It is then no held
 * tap but a move of its own, and the try proves nothing: the level is restarted and tapped again, as when
 * the move ends between that touch and the press. Such tries are cheap (a few seconds), so there are more
 * of them here than elsewhere. A try where the case came up is checked at once, and fails at once.
 */
const HELD_TRIES = 8;
for (const button of ['Undo', 'Restart']) {
  test(`moonbeam-mirrors: a tap held during a move is let go at ${button}`, async ({ page, faults }) => {
    const level = await open(page, 'moonbeam-mirrors');
    const taps = new Taps(page, level, page.viewportSize()!);
    const [first, second] = level.moves as any[];
    const points = await pointsOf(taps, [crystalAt(first.mirror), crystalAt(second.mirror)]);
    const misses: string[] = [];
    for (let tri = 1; ; tri++) {
      await page.evaluate((label) => {
        const w = window as any;
        // A listener left from a try that missed must not press during this one.
        if (w.__heldListener) document.removeEventListener('pointerdown', w.__heldListener, true);
        w.__pressed = null;
        w.__busyAtPress = null;
        // Whether each touch of this try came down while a move animated, in order.
        w.__downs = [];
        // The first touch that comes down while a move animates: once it is lifted (and the scene has held it), press.
        const down = () => {
          const busy = w.__riddle.getState().busy;
          w.__downs.push(busy);
          if (!busy) return;
          document.removeEventListener('pointerdown', down, true);
          w.__heldListener = null;
          const up = () => {
            document.removeEventListener('pointerup', up, true);
            setTimeout(() => {
              w.__busyAtPress = w.__riddle.getState().busy;
              (document.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
              w.__pressed = w.__riddle.getState().moves.length;
            }, 0);
          };
          document.addEventListener('pointerup', up, true);
        };
        w.__heldListener = down;
        document.addEventListener('pointerdown', down, true);
      }, button);
      // The second touch goes down as soon as the first move is seen to start (1.9 s of animation follow).
      await tapOnBeat(page, points.slice(0, 1));
      await page.waitForFunction(() => window.__riddle!.getState().busy, undefined, { timeout: 20_000 });
      await tapOnBeat(page, points.slice(1));
      // Either the button was pressed, or the second touch came down with no move animating: then it was
      // no held tap, and nothing will be pressed.
      await page.waitForFunction(
        () => {
          const w = window as any;
          return w.__pressed !== null || (w.__downs.length >= 2 && w.__downs.every((b: boolean) => !b));
        },
        undefined,
        { timeout: 20_000 },
      );
      const seen = await page.evaluate(() => ({ pressed: (window as any).__pressed, busyAtPress: (window as any).__busyAtPress, downs: (window as any).__downs }));
      // The case came up: a touch held during the move, and the button pressed while that move still ran.
      if (seen.pressed !== null && seen.busyAtPress) break;
      misses.push(seen.pressed === null ? 'second touch after the move' : 'move over before the press');
      if (tri === HELD_TRIES) {
        expect(misses, `the second touch held and ${button} pressed while the first move animated, in ${HELD_TRIES} tries`).toEqual([]);
      }
      // Let whatever was set going end before going back to the start.
      await page.waitForTimeout(3000);
      await waitIdle(page);
      await restart(page);
    }
    expect(await page.evaluate(() => (window as any).__pressed), `no move left once ${button} was pressed`).toBe(0);
    // Long enough for a held tap to have acted, had it been kept.
    await page.waitForTimeout(3000);
    await waitIdle(page);
    expect((await taps.snapshot()).moves.length, `nothing played after ${button}`).toBe(0);
    if (misses.length) test.info().annotations.push({ type: 'tries that missed the case', description: misses.join('; ') });
    expectClean(faults);
  });
}

/**
 * Levels 15 and 24 (the slippery pond scene): a tap on the ice slides the otter towards it, in line with
 * where the otter is when the tap is taken. A tap held during a slide is measured from where that slide
 * stopped, and the slide it asks for is made right then, not put behind taps that came after it: once it
 * was, the next held tap was measured from where the otter stood before, and slid it a way nobody tapped.
 *
 * The first tap starts a slide; two more come while it runs (or just after): the first of them is in line
 * with where the slide stops, and slides on; the second is in line with that stop but not with the next,
 * so it is refused ("Tap in line with the otter"). Exactly two moves, ending where the second one ends.
 */
const PONDS: { id: string; pond: PondPuzzle }[] = [
  { id: 'slippery-pond', pond: POND },
  { id: 'frosty-maze', pond: FROSTY },
];

/** A first slide, a second from where it stops, and a cell in line with the first stop only. From the rules. */
function pondCase(pond: PondPuzzle) {
  const plain = (s: { x: number; y: number }) => pond.cellAt(s.x, s.y) === '.';
  const playing = (s: { x: number; y: number }) => pond.rules.status(s).kind === 'playing';
  const s0 = pond.start;
  let best: { p1: { x: number; y: number }; p2: { x: number; y: number }; off: { x: number; y: number }; steps: number } | null = null;
  for (const d1 of DIRS) {
    const a = pond.slide(s0, d1);
    if (a.steps < 2 || !plain(a.to) || !playing(a.to)) continue;
    for (const d2 of DIRS) {
      const b = pond.slide(a.to, d2);
      if (b.steps === 0 || !plain(b.to) || !playing(b.to)) continue;
      for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++) {
          const c = { x, y };
          const inLineWithP1 = (x === a.to.x) !== (y === a.to.y);
          if (!inLineWithP1 || x === b.to.x || y === b.to.y || !plain(c)) continue;
          if (!best || a.steps > best.steps) best = { p1: a.to, p2: b.to, off: c, steps: a.steps };
        }
    }
  }
  if (!best) throw new Error('no such case on this pond');
  return best;
}

for (const { id, pond } of PONDS) {
  test(`${id}: a tap held during a slide is measured from where the otter stopped`, async ({ page, faults }) => {
    const level = await open(page, id);
    const taps = new Taps(page, level, page.viewportSize()!);
    const { p1, p2, off } = pondCase(pond);
    const [first, second, third] = [await taps.screenOf(cellPos(p1.x, p1.y)), await taps.screenOf(cellPos(p2.x, p2.y)), await taps.screenOf(cellPos(off.x, off.y))];
    await page.touchscreen.tap(first.x, first.y);
    await page.waitForFunction(() => window.__riddle!.getState().busy, undefined, { timeout: 20_000 });
    await page.touchscreen.tap(second.x, second.y);
    await page.touchscreen.tap(third.x, third.y);
    expect(await page.evaluate(() => (window as any).__busyTouches), 'a touch made while the first slide ran').toBeGreaterThan(0);
    // Long enough for both slides, and for a third, had one been made.
    await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 2, undefined, { timeout: 30_000 });
    await page.waitForTimeout(3000);
    await waitIdle(page);
    const at = await page.evaluate(() => {
      const s = window.__riddle!.getState();
      return { moves: s.moves.length, at: s.history[s.history.length - 1] };
    });
    expect(at.moves, `two slides, to (${p1.x},${p1.y}) then (${p2.x},${p2.y}); the tap on (${off.x},${off.y}) is not in line`).toBe(2);
    expect(at.at, 'the otter is where the second tap sent it').toEqual(p2);
    expectClean(faults);
  });
}

/**
 * Level 17 again, the gap just after a move ends: the move is over in the store, but the scene has not yet
 * been drawn after it, and the held tap is still waiting to be taken. Undo or Restart, touched by finger in
 * that gap, must let the held tap go before it can act: the player pressed Undo, not another turn. Once, the
 * queue only learned of Undo from the next render, and the waiting tap acted first (3 of 4 runs here).
 *
 * A try counts only if the button's touch came down after the move ended and before the held tap was taken
 * (one move made, none animating). A slow or quick machine can miss that gap: then the try proves nothing,
 * and the level is restarted, at most TRIES times.
 */
const GAP_TRIES = 6;
/** How long before the move's end each try puts the finger down on the button. */
const LEADS_MS = [150, 0, 300, 75, 450, 225];
for (const button of ['Undo', 'Restart']) {
  test(`moonbeam-mirrors: ${button} touched just after a move ends lets the held tap go`, async ({ page, faults }) => {
    const level = await open(page, 'moonbeam-mirrors');
    const taps = new Taps(page, level, page.viewportSize()!);
    const [first, second] = level.moves as any[];
    const [pa, pb] = await pointsOf(taps, [crystalAt(first.mirror), crystalAt(second.mirror)]);
    const box = (await page.locator(`button[aria-label="${button}"]`).boundingBox())!;
    for (let tri = 1; ; tri++) {
      await page.evaluate((label) => {
        const w = window as any;
        w.__atButton = null;
        w.__heldDown = null;
        const onDown = (e: PointerEvent) => {
          const st = w.__riddle.getState();
          const onButton = !!(e.target as Element).closest?.(`button[aria-label="${label}"]`);
          if (onButton && w.__atButton === null) w.__atButton = { busy: st.busy, moves: st.moves.length };
          else if (!onButton && st.busy && w.__heldDown === null) w.__heldDown = st.moves.length;
        };
        document.addEventListener('pointerdown', onDown, true);
        // When the move started, by the page's clock, to aim the button's touch at its end.
        w.__moveStart = null;
        const stop = w.__riddle.subscribe((now: any, before: any) => {
          if (now.busy && !before.busy) {
            w.__moveStart = performance.now();
            stop();
          }
        });
      }, button);
      await page.touchscreen.tap(pa.x, pa.y);
      await page.waitForFunction(() => window.__riddle!.getState().busy, undefined, { timeout: 20_000 });
      await page.touchscreen.tap(pb.x, pb.y);
      // The finger goes on the button a little before the move is due to end: a touch takes a while to come
      // down here, and how long differs from one machine to the next, so each try aims a little earlier.
      const lead = LEADS_MS[(tri - 1) % LEADS_MS.length];
      const wait = await page.evaluate((ms) => {
        const w = window as any;
        return w.__moveStart + w.__riddle.getState().level.moveDurationMs - ms - performance.now();
      }, lead);
      if (wait > 0) await page.waitForTimeout(wait);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      // Long enough for a held tap to have acted, had it been kept.
      await page.waitForTimeout(3000);
      await waitIdle(page);
      const seen = await page.evaluate(() => ({ at: (window as any).__atButton, held: (window as any).__heldDown, moves: window.__riddle!.getState().moves.length }));
      const inGap = seen.held === 1 && seen.at && !seen.at.busy && seen.at.moves === 1;
      if (inGap || tri === GAP_TRIES) {
        expect(inGap, `${button} touched after the move ended, with the held tap not yet taken (${JSON.stringify(seen)}), in ${GAP_TRIES} tries`).toBe(true);
        expect(seen.moves, `nothing played after ${button}`).toBe(0);
        break;
      }
      await restart(page);
    }
    expectClean(faults);
  });
}

