import type { Page } from '@playwright/test';
import { slot as explorerSlot } from '../../../levels/05-bridge-and-torch/src/layout';
import { padPos } from '../../../levels/14-firefly-lanterns/src/layout';
import { cellPos } from '../../../levels/15-slippery-pond/src/layout';
import { DIRS, POND, STEP, type Move as PondMove, type State as PondState } from '../../../levels/15-slippery-pond/src/rules';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, Taps, pressWithoutClick, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { PLAYERS } from '../players';

/**
 * One touch on the scene is one tap, however late the browser's click for it comes.
 *
 * A tap counts when the finger lifts, and the click that follows the same touch is held off
 * (packages/fx/src/pressOnLift.ts). It was held off for one second by the events' own time stamps. On the
 * 13-inch iPad the click of level 5's first tap came 2964 ms after the lift, stamped that late (iOS hands a
 * click over late while the page is busy, and a level's first tap is when it is busiest): it was let
 * through as a second tap on Pip, which put him back, so the tap did nothing. The click is now known by the
 * order of things and by its touch's own number, not by the clock.
 *
 * How each case is made is said in its name:
 *
 * - "a real touch": the browser's own touch input (`page.touchscreen.tap`, or finger by finger), which
 *   brings real pointer events and the browser's own click.
 * - "its click handed over N ms late": that real click is taken off the page before the game sees it, and
 *   given back N ms later as a click of the same pointer at the same place, stamped with the late time, as
 *   iOS stamps it. Chromium cannot be made to do this by itself: its own click keeps the lift's time stamp
 *   even when the page was busy for seconds in between (the "browser's own late click" cases show that it
 *   is then one tap too, but they pass on the old rule as well). Meanwhile the page is either kept busy,
 *   drawing nothing, or left to draw.
 * - "by script": pointer events and a click made in the page, as the iPad play's own trial made them
 *   (a click with no pointer at all, as an older browser's).
 *
 * Timed by the wall clock: run this file with one worker (E2E_WORKERS=1).
 */

/** Goes on the page before the game: takes the scene's real clicks and hands them over late, when asked to. */
const HAND_CLICKS_OVER_LATE = () => {
  const w = window as any;
  const late = (w.__late = {
    /** How late the scene's clicks are handed over. 0: left alone. */
    ms: 0,
    /** What the page does meanwhile: nothing at all (busy), or go on drawing (idle). */
    how: 'busy' as 'busy' | 'idle',
    /** Keeps the page busy this long right after the next lift on the scene, once, with the click left alone. */
    stallMs: 0,
    /**
     * What a click handed over carries of its touch: its own pointer number (Chromium, iOS 18.2 and later), none
     * (iOS and Safari before 18.2 send a plain mouse event), or the number 1, a number that is not the touch's.
     */
    ids: 'same' as 'same' | 'none' | 'one',
    /**
     * Also hand over late, in their turn, the clicks on the page's own buttons, as a system that is late with every
     * click would be. Else they come at once, and may come before an earlier touch's late click on the scene.
     */
    page: false,
    lifts: {} as Record<number, number>,
    /** How many presses the page has had, anywhere, since the test began to hand clicks over late. */
    presses: 0,
    /**
     * Every click meant for the scene: whose, how long after its lift by its own time stamp and by the page's
     * clock, how many presses the page had had by then, and, for one handed over late, whether the game
     * stopped it (it must: its touch was counted on the lift).
     */
    clicks: [] as { id: number; stampedMs: number; cameMs: number; real: boolean; presses: number; stopped: boolean }[],
  });
  const onScene = (e: Event) => e.target instanceof HTMLCanvasElement;
  window.addEventListener('pointerdown', () => late.presses++, true);
  window.addEventListener('pointerup', (e) => onScene(e) && (late.lifts[e.pointerId] = e.timeStamp), true);
  window.addEventListener(
    'click',
    (e) => {
      const scene = onScene(e);
      if (!e.isTrusted || !(scene || (late.ms && late.page))) return;
      const c = e as PointerEvent;
      const lift = late.lifts[c.pointerId];
      if (!late.ms) {
        late.clicks.push({ id: c.pointerId, stampedMs: c.timeStamp - lift, cameMs: performance.now() - lift, real: true, presses: late.presses, stopped: false });
        return;
      }
      // Not now: the game never sees this one.
      c.stopImmediatePropagation();
      c.preventDefault();
      const ids = late.ids;
      const handOver = () => {
        const init = {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          detail: c.detail,
          clientX: c.clientX,
          clientY: c.clientY,
          screenX: c.screenX,
          screenY: c.screenY,
          button: c.button,
        };
        const again =
          ids === 'none'
            ? new MouseEvent('click', init)
            : new PointerEvent('click', { ...init, pointerId: ids === 'one' ? 1 : c.pointerId, pointerType: ids === 'one' ? 'mouse' : c.pointerType, isPrimary: c.isPrimary });
        const rec = { id: c.pointerId, stampedMs: again.timeStamp - lift, cameMs: performance.now() - lift, real: false, presses: late.presses, stopped: false };
        if (scene) late.clicks.push(rec);
        // False when a listener called preventDefault: the game's guard does, on the click it stops.
        rec.stopped = !c.target!.dispatchEvent(again);
      };
      // A little over, so that the copy's own time stamp is never a hair under `ms` after the lift.
      if (late.how === 'idle') setTimeout(handOver, late.ms + 5);
      else {
        const until = performance.now() + late.ms;
        while (performance.now() < until) {
          /* the page is busy: nothing is drawn */
        }
        handOver();
      }
    },
    true,
  );
  // After the scene has had the lift.
  window.addEventListener('pointerup', (e) => {
    if (!late.stallMs || !onScene(e)) return;
    const until = performance.now() + late.stallMs;
    late.stallMs = 0;
    while (performance.now() < until) {
      /* busy */
    }
  });
};

type Late = { ms: number; how: 'busy' | 'idle'; ids?: 'same' | 'none' | 'one'; page?: boolean };
/** From here on the scene's clicks are handed over late, and presses are counted from none. */
const lateClicks = (page: Page, late: Late) => page.evaluate((l) => void Object.assign((window as any).__late, { ids: 'same', page: false }, l, { presses: 0 }), late);
type SeenClick = { id: number; stampedMs: number; cameMs: number; real: boolean; presses: number; stopped: boolean };
const clicksSeen = (page: Page) => page.evaluate(() => (window as any).__late.clicks as SeenClick[]);
const moves = (page: Page) => page.evaluate(() => window.__riddle!.getState().moves as unknown[]);

/**
 * Waits until `n` clicks have been handed over, and says of each that it was stamped at least `ms` after its
 * lift and that the game stopped it. That last is the guard's own answer, whatever the scene looks like by
 * then: a click let through shows here even where the figure has walked away from under it.
 */
async function expectLate(page: Page, n: number, ms: number) {
  await expect.poll(async () => (await clicksSeen(page)).length, { message: `${n} click(s) handed over`, timeout: ms + 20_000 }).toBeGreaterThanOrEqual(n);
  const seen = await clicksSeen(page);
  for (const c of seen) {
    expect(c.real, 'the click the game saw is the one handed over late').toBe(false);
    expect(c.stampedMs, 'its own time stamp, after the lift').toBeGreaterThanOrEqual(ms);
    expect(c.stopped, `the game stopped the late click of pointer ${c.id}`).toBe(true);
  }
  return seen;
}

/** No click of the browser's own has come for the scene: the press or drag just made brought none. */
async function expectNoClick(page: Page) {
  expect(await clicksSeen(page), 'no click came for the scene').toEqual([]);
}

/**
 * A click that a pointer made (a press counted) on an empty place of the scene, by script, with no press
 * before it. Says whether it got through to the scene. Nothing may be owed that would stop it.
 */
async function clickByScript(page: Page, at: Point, detail: number) {
  return page.evaluate(
    ([x, y, d]) => {
      let reached = false;
      const el = document.elementFromPoint(x, y)!;
      const seen = () => (reached = true);
      el.addEventListener('click', seen);
      const c = new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, detail: d, pointerId: d ? 77 : -1 });
      el.dispatchEvent(c);
      el.removeEventListener('click', seen);
      return { on: el.tagName, reached, stopped: c.defaultPrevented };
    },
    [at.x, at.y, detail] as const,
  );
}

/** A place on the scene's canvas with nothing under it that listens: open sky, near the top. */
async function openSky(page: Page): Promise<Point> {
  const { width } = page.viewportSize()!;
  for (const y of [70, 85, 100]) {
    for (const k of [0.5, 0.6, 0.4, 0.7, 0.3]) {
      const p = { x: Math.round(width * k), y };
      const free = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS' && !window.__taps.firstHit(x, y), p);
      if (free) return p;
    }
  }
  throw new Error('no open place found on the scene');
}

async function open(page: Page, id: string) {
  const level = LEVELS.find((l) => l.id === id)!;
  await page.addInitScript(HAND_CLICKS_OVER_LATE);
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  return { level, taps: new Taps(page, level, page.viewportSize()!) };
}

/**
 * A touch and its click as the iPad play's trial made them, all in the page: pointer down, 44 ms, pointer
 * up; the page busy for `busyMs`, drawing nothing; then a click with no pointer of its own.
 */
async function touchThenLateClickByScript(page: Page, at: Point, busyMs: number) {
  return page.evaluate(
    async ([x, y, busy, id]) => {
      const el = document.elementFromPoint(x, y)!;
      const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: window, button: 0 };
      const ptr = (type: string, buttons: number) => {
        const e = new PointerEvent(type, { ...o, buttons, pointerId: id, pointerType: 'touch', isPrimary: true });
        el.dispatchEvent(e);
        return e.timeStamp;
      };
      ptr('pointerdown', 1);
      await new Promise((r) => setTimeout(r, 44));
      const up = ptr('pointerup', 0);
      await Promise.resolve();
      const until = performance.now() + busy;
      while (performance.now() < until) {
        /* busy */
      }
      const c = new MouseEvent('click', { ...o, detail: 1 });
      el.dispatchEvent(c);
      return Math.round(c.timeStamp - up);
    },
    [at.x, at.y, busyMs, FAKE_POINTER] as const,
  );
}

/** A figure whose second tap undoes its first: where to touch it, and whether the tap shows. */
interface Figure {
  id: string;
  what: string;
  find(taps: Taps): Promise<Point>;
  tapped(page: Page): Promise<boolean>;
}

/** A touch on the scene that ends closer than this after the last touch's end is a double tap to the page's zoom lock (apps/web/src/pwa/register.ts). */
const ZOOM_LOCK_MS = 300;

/** Where the animals stand on the left bank (levels/01-wolf-two-sheep/src/Scene.tsx, SLOTS, mirrored). */
const WOLF: Vec3 = [-4.1, 0, -0.3];
const SHEEP: Vec3 = [-3.9, 0, 1.4];
const row = (page: Page) => page.getByRole('button', { name: /Row across/ });

async function animal(taps: Taps, place: Vec3, what: string) {
  const t = await taps.targetNear(place, { handler: 'onClick', within: 1.2 });
  expect(t, `${what} listens for taps`).toBeTruthy();
  return taps.clearMiddleOf(t!);
}

const FIGURES: Figure[] = [
  {
    // The wolf boards the boat; a second tap makes it step off again.
    id: 'wolf-two-sheep',
    what: 'the wolf',
    find: (taps) => animal(taps, WOLF, 'the wolf'),
    tapped: async (page) => /with wolf/.test((await row(page).textContent()) ?? ''),
  },
  {
    // Pip is picked for the crossing (his name label lights up, #ffd166); a second tap puts him back.
    id: 'bridge-and-torch',
    what: 'Pip',
    find: async (taps) => {
      const t = await taps.targetNear(explorerSlot('pip', 'L'), { handler: 'onClick', within: 0.1 });
      expect(t, 'Pip listens for taps').toBeTruthy();
      // Where no name label lies over him.
      return taps.visibleMiddleOf(t!, 'Pip', 2, true);
    },
    tapped: (page) =>
      page.evaluate(() => [...document.querySelectorAll('div')].some((d) => !d.children.length && d.textContent === 'Pip · 1 min' && /255, 209, 102|ffd166/i.test(d.style.background))),
  },
];

/** The tap shows, or not, and it is still so a while later: no second act came after the first. No move was made. */
async function stays(page: Page, fig: Figure, tapped: boolean) {
  const say = `${fig.what} ${tapped ? 'took the tap' : 'is as before'}`;
  await expect.poll(() => fig.tapped(page), { message: say, timeout: 15_000 }).toBe(tapped);
  await page.waitForTimeout(2500);
  expect(await fig.tapped(page), `${say}, and still a while later`).toBe(tapped);
  expect((await moves(page)).length, 'no move was made').toBe(0);
}

for (const fig of FIGURES) {
  const level = LEVELS.find((l) => l.id === fig.id)!;
  test.describe(`level ${level.number}, ${fig.what}: one touch is one tap`, () => {
    for (const late of [
      { ms: 1500, how: 'busy' },
      { ms: 3000, how: 'busy' },
      { ms: 3000, how: 'idle' },
    ] as Late[]) {
      test(`a real touch, its click handed over ${late.ms} ms late, the page ${late.how === 'busy' ? 'busy' : 'drawing'} meanwhile`, async ({ page, faults }) => {
        const { taps } = await open(page, fig.id);
        const at = await fig.find(taps);
        expect(await fig.tapped(page)).toBe(false);
        await lateClicks(page, late);
        await page.touchscreen.tap(at.x, at.y);
        await expectLate(page, 1, late.ms);
        await stays(page, fig, true);
        expect((await clicksSeen(page)).length, 'one click for the one touch').toBe(1);
        expectClean(faults);
      });
    }

    test('a real touch, the page busy for 3 s right after the lift, and the browser\'s own late click', async ({ page, faults }) => {
      const { taps } = await open(page, fig.id);
      const at = await fig.find(taps);
      await page.evaluate(() => ((window as any).__late.stallMs = 3000));
      await page.touchscreen.tap(at.x, at.y);
      await expect.poll(async () => (await clicksSeen(page)).length, { timeout: 30_000 }).toBe(1);
      const [click] = await clicksSeen(page);
      expect(click.real, "the browser's own click").toBe(true);
      expect(click.cameMs, 'it came 3 s after the lift').toBeGreaterThanOrEqual(2900);
      // Why the other tests hand the click over themselves: Chromium stamps its late click with the lift's time.
      expect(click.stampedMs, "but by its own time stamp it is the lift's").toBeLessThan(1000);
      await stays(page, fig, true);
      expectClean(faults);
    });

    test('a touch by script and a click with no pointer of its own, 3 s later, the page busy meanwhile', async ({ page, faults }) => {
      const { taps } = await open(page, fig.id);
      const at = await fig.find(taps);
      const stampedMs = await touchThenLateClickByScript(page, at, 3000);
      expect(stampedMs, "the click's own time stamp, after the lift").toBeGreaterThanOrEqual(3000);
      await stays(page, fig, true);
      expectClean(faults);
    });

    test('a mouse click', async ({ page, faults }) => {
      const { taps } = await open(page, fig.id);
      const at = await fig.find(taps);
      await page.mouse.click(at.x, at.y);
      await stays(page, fig, true);
      expectClean(faults);
    });
  });
}

/**
 * Level 14's lily pads stand still and every tap on one is a move, so taps can be counted: the same pad
 * twice lights its lanterns and puts them out again, in two moves.
 */
test.describe('level 14, a lily pad: every touch counts, once', () => {
  const level = LEVELS.find((l) => l.id === 'firefly-lanterns')!;
  const cell = (level.moves[0] as { cell: number }).cell;

  async function pad(page: Page) {
    const { taps } = await open(page, level.id);
    const t = await taps.targetNear(padPos(cell), { handler: 'onClick', within: 0.5 });
    expect(t, 'the pad listens for taps').toBeTruthy();
    return taps.middleOf(t!);
  }

  /** Exactly `n` moves, each on the pad, and no more a while later. */
  async function movesMade(page: Page, n: number, settleMs = 3000) {
    await page.waitForFunction((k) => window.__riddle!.getState().moves.length >= k, n, { timeout: 30_000 });
    await page.waitForTimeout(settleMs);
    await waitIdle(page);
    expect(await moves(page), `${n} move(s), each on the pad touched`).toEqual(Array.from({ length: n }, () => ({ cell })));
  }

  test('a real touch, its click handed over 3000 ms late, the page drawing meanwhile: one move', async ({ page, faults }) => {
    const at = await pad(page);
    await lateClicks(page, { ms: 3000, how: 'idle' });
    await page.touchscreen.tap(at.x, at.y);
    // The move is the lift's: it is made before any click has come.
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1, undefined, { timeout: 2500 });
    await expectNoClick(page);
    await expectLate(page, 1, 3000);
    await movesMade(page, 1);
    expectClean(faults);
  });

  test('two quick real touches on one pad: two moves', async ({ page, faults }) => {
    const at = await pad(page);
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
    await movesMade(page, 2);
    expectClean(faults);
  });

  test('two quick real touches, their clicks handed over 6000 ms late, after both: two moves', async ({ page, faults }) => {
    const at = await pad(page);
    await lateClicks(page, { ms: 6000, how: 'idle' });
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
    // Both moves are the lifts': they are made before any click has come.
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 2, undefined, { timeout: 5000 });
    await expectNoClick(page);
    // The first touch's click comes after the second touch's press. (The browser may send none for the second.)
    const [first] = await expectLate(page, 1, 6000);
    expect(first.presses, 'presses before the first click came').toBe(2);
    await movesMade(page, 2, 4500);
    expectClean(faults);
  });

  // The first touch's click is known here only by its pointer's number: two presses have come since its lift,
  // and the wait for "the next click" is long over.
  test('two quick real touches and a third on open sky, their clicks handed over 6000 ms late, after all three: two moves', async ({ page, faults }) => {
    const at = await pad(page);
    const sky = await openSky(page);
    await lateClicks(page, { ms: 6000, how: 'idle' });
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(sky.x, sky.y);
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 2, undefined, { timeout: 5000 });
    await expectNoClick(page);
    await expect.poll(async () => (await clicksSeen(page)).length, { timeout: 26_000 }).toBeGreaterThanOrEqual(1);
    const [first] = await clicksSeen(page);
    expect(first.presses, 'presses before the first click came').toBe(3);
    expect(first.stopped, "the game stopped the first touch's click").toBe(true);
    await movesMade(page, 2, 4500);
    expectClean(faults);
  });

  test('two mouse clicks on one pad: two moves', async ({ page, faults }) => {
    const at = await pad(page);
    await page.mouse.click(at.x, at.y);
    await page.mouse.click(at.x, at.y);
    await movesMade(page, 2);
    expectClean(faults);
  });
});

/**
 * The same pads, with the next touch begun before the first touch's late click comes. Where a click carries the
 * touch's own number it is known by that; where it carries none (iOS before 18.2) or a number that is not the
 * touch's, it is told by the order of things alone (packages/fx/src/pressOnLift.ts). Until this change a second
 * click then got through as a tap: 12 of 46 patterns on the launch version gave a stray move. Real touches; the
 * clicks are the browser's own, those on the page's buttons too, taken off the page and handed over late and in
 * their turn by script, without a number or with 1.
 */
test.describe('level 14, the next touch begun before the late click comes: one move a touch', () => {
  const level = LEVELS.find((l) => l.id === 'firefly-lanterns')!;
  const LATE_MS = 3000;

  async function pads(page: Page) {
    const { taps } = await open(page, level.id);
    const at: Record<number, Point> = {};
    for (const cell of [0, 1]) {
      const t = await taps.targetNear(padPos(cell), { handler: 'onClick', within: 0.5 });
      expect(t, `pad ${cell} listens for taps`).toBeTruthy();
      at[cell] = taps.middleOf(t!);
    }
    return { A: at[0], B: at[1], sky: await openSky(page) };
  }

  /** After every click has been handed over and a while more: exactly these moves, by cell. */
  async function settlesAt(page: Page, cells: number[]) {
    await page.waitForTimeout(LATE_MS + 2500);
    await waitIdle(page);
    expect((await moves(page)).map((m) => (m as { cell: number }).cell), `${cells.length} move(s)`).toEqual(cells);
  }

  for (const ids of ['none', 'one'] as const) {
    const carries = ids === 'none' ? 'no number' : 'the number 1';
    test(`clicks with ${carries}: open sky, then at once a pad, both clicks late: one move`, async ({ page, faults }) => {
      const { A, sky } = await pads(page);
      await lateClicks(page, { ms: LATE_MS, how: 'idle', ids, page: true });
      await page.touchscreen.tap(sky.x, sky.y);
      await page.touchscreen.tap(A.x, A.y);
      await settlesAt(page, [0]);
      expectClean(faults);
    });

    test(`clicks with ${carries}: two quick touches on one pad: two moves`, async ({ page, faults }) => {
      const { A } = await pads(page);
      await lateClicks(page, { ms: LATE_MS, how: 'idle', ids, page: true });
      await page.touchscreen.tap(A.x, A.y);
      await page.touchscreen.tap(A.x, A.y);
      await settlesAt(page, [0, 0]);
      expectClean(faults);
    });

    test(`clicks with ${carries}: a pad, then at once another: two moves`, async ({ page, faults }) => {
      const { A, B } = await pads(page);
      await lateClicks(page, { ms: LATE_MS, how: 'idle', ids, page: true });
      await page.touchscreen.tap(A.x, A.y);
      await page.touchscreen.tap(B.x, B.y);
      await settlesAt(page, [0, 1]);
      expectClean(faults);
    });

    test(`clicks with ${carries}: three quick touches on one pad: three moves`, async ({ page, faults }) => {
      const { A } = await pads(page);
      await lateClicks(page, { ms: LATE_MS, how: 'idle', ids, page: true });
      for (let i = 0; i < 3; i++) await page.touchscreen.tap(A.x, A.y);
      await settlesAt(page, [0, 0, 0]);
      expectClean(faults);
    });

    // The pad's late click comes after a touch on a button of the page: the scene's own event system would hand
    // it to the pad that lay under the last touch on the scene. Undo's own click comes late too, after the pad's,
    // as it would from a system that is late with every click and keeps them in turn.
    test(`clicks with ${carries}: a pad, then at once Undo: the move is undone, and the pad's late click makes none`, async ({ page, faults }) => {
      const { A } = await pads(page);
      const undo = page.getByRole('button', { name: 'Undo' });
      await lateClicks(page, { ms: LATE_MS, how: 'idle', ids, page: true });
      await page.touchscreen.tap(A.x, A.y);
      await expect(undo).toBeEnabled();
      const box = (await undo.boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await settlesAt(page, []);
      expectClean(faults);
    });
  }

  // The 8 December recheck's new pattern: the sky's own click came, and was taken for the pad's.
  test("clicks with their own number: open sky, then at once a pad, both clicks late: one move", async ({ page, faults }) => {
    const { A, sky } = await pads(page);
    await lateClicks(page, { ms: LATE_MS, how: 'idle', page: true });
    await page.touchscreen.tap(sky.x, sky.y);
    await page.touchscreen.tap(A.x, A.y);
    await settlesAt(page, [0]);
    expectClean(faults);
  });
});

test.describe('level 1: what must still get through, long after a touch on the scene', () => {
  const fig = FIGURES[0];

  /** Real touches finger by finger, so that one can be cancelled or slid. */
  async function finger(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at?: Point) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: Math.round(at.x), y: Math.round(at.y), id: 1 }] : [] });
    return { send, done: () => cdp.detach() };
  }

  test('Enter on the Row button, 5 s after a long press on the wolf that brought no click, rows the wolf across', async ({ page, faults }) => {
    const { taps } = await open(page, fig.id);
    const at = await fig.find(taps);
    await pressWithoutClick(page, at, 900);
    await stays(page, fig, true);
    await expectNoClick(page);
    await page.waitForTimeout(2500);
    await row(page).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1, undefined, { timeout: 10_000 });
    expect(await moves(page), 'one crossing, with the wolf').toEqual([{ passenger: 'wolf' }]);
    expectClean(faults);
  });

  test('a click that no pointer made (by script: no press counted, as a key or a screen reader makes it), on the scene itself, long after a long press that brought no click, gets through', async ({ page, faults }) => {
    const { taps } = await open(page, fig.id);
    const at = await fig.find(taps);
    await pressWithoutClick(page, at, 900);
    await stays(page, fig, true);
    // The press's own click is still owed: none came.
    await expectNoClick(page);
    expect(await clickByScript(page, await openSky(page), 0)).toEqual({ on: 'CANVAS', reached: true, stopped: false });
    expectClean(faults);
  });

  test('a real touch that is cancelled owes no click: the next real tap on the wolf counts, once', async ({ page, faults }) => {
    const { taps } = await open(page, fig.id);
    const at = await fig.find(taps);
    const f = await finger(page);
    await f.send('touchStart', at);
    await page.waitForTimeout(80);
    await f.send('touchCancel');
    await f.done();
    await stays(page, fig, false);
    // Nothing is owed: a click that a pointer made, with no press before it (by script), gets through.
    await expectNoClick(page);
    expect(await clickByScript(page, await openSky(page), 1)).toEqual({ on: 'CANVAS', reached: true, stopped: false });
    await page.touchscreen.tap(at.x, at.y);
    await stays(page, fig, true);
    expectClean(faults);
  });

  test('a real touch that slides off the wolf owes no click: the next real tap on the wolf counts, once', async ({ page, faults }) => {
    const { taps } = await open(page, fig.id);
    const from = await fig.find(taps);
    // Up and away from the figures, toward the sky.
    await taps.dragAt(from, { x: from.x, y: Math.max(20, from.y - page.viewportSize()!.height * 0.35) }, 'from the wolf to the sky');
    await waitCameraStill(page);
    await stays(page, fig, false);
    // Nothing is owed: a click that a pointer made, with no press before it (by script), gets through.
    await expectNoClick(page);
    expect(await clickByScript(page, await openSky(page), 1)).toEqual({ on: 'CANVAS', reached: true, stopped: false });
    const at = await fig.find(taps);
    await page.touchscreen.tap(at.x, at.y);
    await stays(page, fig, true);
    expectClean(faults);
  });

  test('a real drag lifted on the wolf brings no click: 3 s later a real tap on the wolf counts once, and Enter on Row rows', async ({ page, faults }) => {
    const { taps } = await open(page, fig.id);
    const from = await fig.find(taps);
    const hit = (p: Point) => page.evaluate(({ x, y }) => window.__taps.firstHit(x, y)?.uuid ?? null, p);
    const pressed = await hit(from);
    const f = await finger(page);
    await f.send('touchStart', from);
    await page.waitForTimeout(80);
    for (const k of [0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0]) {
      await f.send('touchMove', { x: from.x + 24 * k, y: from.y });
      await page.waitForTimeout(40);
    }
    await expect.poll(() => hit(from), { message: 'the wolf is under the finger when it lifts', timeout: 10_000 }).toBe(pressed);
    await f.send('touchEnd');
    await f.done();
    await stays(page, fig, false);
    await expectNoClick(page);
    await page.waitForTimeout(500);
    await waitCameraStill(page);
    const at = await fig.find(taps);
    await page.touchscreen.tap(at.x, at.y);
    await stays(page, fig, true);
    await row(page).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1, undefined, { timeout: 10_000 });
    expect(await moves(page)).toEqual([{ passenger: 'wolf' }]);
    expectClean(faults);
  });

  test("a real tap on a sheep while the wolf's click is still on its way (3000 ms late): the sheep boards, and stays", async ({ page, faults }) => {
    const { taps } = await open(page, fig.id);
    const wolf = await fig.find(taps);
    const sheep = await animal(taps, SHEEP, 'the sheep');
    await lateClicks(page, { ms: 3000, how: 'idle' });
    await page.touchscreen.tap(wolf.x, wolf.y);
    // A short breath between the touches, so that the sheep's is no double tap to the page's zoom lock (lockZoom in
    // apps/web/src/pwa/register.ts): a touch on the scene that ends within 300 ms of the last touch's end, by the
    // page's clock, has its click cancelled. Its tap still counts, on the lift, but then no second click comes to hand
    // over.
    // Tapped at once, 9 runs in 75 failed for want of that click; the 4 of them logged had touches that ended 274 to
    // 290 ms apart, and the sheep's touch's end cancelled by the lock. The sheep's press still comes long before the
    // wolf's late click. A sheep tapped at once after the wolf, with no click waited for, is
    // level-1-quick-second-pick.spec.ts's.
    await page.waitForTimeout(ZOOM_LOCK_MS + 50);
    await page.touchscreen.tap(sheep.x, sheep.y);
    await expect(row(page)).toContainText('with sheep', { timeout: 15_000 });
    // Both clicks come after both touches; neither is a tap, and the game stops both: the wolf's by its
    // pointer's number, as the sheep's press came in between.
    const seen = await expectLate(page, 2, 3000);
    expect(seen.map((c) => c.presses), 'presses before each click came').toEqual([2, 2]);
    await page.waitForTimeout(2500);
    await expect(row(page)).toContainText('with sheep');
    expect((await moves(page)).length, 'no move was made').toBe(0);
    expectClean(faults);
  });
});

/**
 * Level 15: the arrows count on the lift and are gone once the otter slides, so the click of that touch
 * falls on the ice, which listens for clicks and slides the otter toward the place clicked.
 */
test.describe('level 15: an arrow and the ice under it', () => {
  const level = LEVELS.find((l) => l.id === 'slippery-pond')!;
  const [first, second] = level.moves as PondMove[];

  test('a real touch on an arrow, its click handed over 3000 ms late, the page drawing meanwhile: one slide', async ({ page, faults }) => {
    const { taps } = await open(page, level.id);
    const before = (await taps.snapshot()).state as PondState;
    // A slide of two cells or more, so that the otter is gone from beside the arrow when the click comes: a
    // tap on the ice there would slide it back.
    const dir = DIRS.find((d) => {
      const s = POND.slide(before, d);
      return s.steps >= 2 && POND.rules.status(s.to).kind === 'playing';
    });
    expect(dir, 'a first slide of two cells or more').toBeTruthy();
    const move: PondMove = { dir: dir! };
    await lateClicks(page, { ms: 3000, how: 'idle' });
    await PLAYERS[level.id].move(taps, move, before, 0);
    await expectLate(page, 1, 3000);
    await page.waitForTimeout(3000);
    await waitIdle(page);
    expect(await moves(page), 'one slide: the late click is no tap on the ice').toEqual([move]);
    expectClean(faults);
  });

  test('a real tap on the ice, 3 s after an arrow press that brought no click, still slides the otter', async ({ page, faults }) => {
    const { taps } = await open(page, level.id);
    const before = (await taps.snapshot()).state as PondState;
    const [dx, dy] = STEP[first.dir];
    const here = cellPos(before.x, before.y);
    const arrow: Vec3 = [here[0] + dx * 0.76, 0.06, here[2] + dy * 0.76];
    await expect.poll(async () => !!(await taps.targetNear(arrow, { within: 0.2 })), { timeout: 10_000 }).toBe(true);
    await pressWithoutClick(page, await taps.screenOf(arrow), 900);
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1, undefined, { timeout: 15_000 });
    // The arrow's own click is still owed: none came.
    await expectNoClick(page);
    await waitIdle(page);
    await page.waitForTimeout(3000);
    // Where the next slide of the solution ends: on the ice, in line with the otter, and not beside it.
    const after = (await taps.snapshot()).state as PondState;
    const slide = POND.slide(after, second.dir);
    expect(slide.steps, 'the place tapped is the ice, not an arrow beside the otter').toBeGreaterThanOrEqual(2);
    const ice = await taps.screenOf(cellPos(slide.to.x, slide.to.y));
    await page.touchscreen.tap(ice.x, ice.y);
    await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 2, undefined, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await waitIdle(page);
    expect(await moves(page), 'two slides: the arrow press, then the tap on the ice').toEqual([first, second]);
    expectClean(faults);
  });
});
