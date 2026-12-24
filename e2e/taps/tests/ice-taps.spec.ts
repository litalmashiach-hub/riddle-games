import type { Page } from '@playwright/test';
import { cellPos } from '../../../levels/15-slippery-pond/src/layout';
import { DIRS, POND, SIZE, type Move as PondMove, type PondPuzzle, type State as PondState } from '../../../levels/15-slippery-pond/src/rules';
import { pond as FROSTY } from '../../../levels/24-frosty-maze/src/rules';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, Taps, pressWithoutClick, waitCameraStill, waitIdle, type Point } from '../harness';

/**
 * Levels 15 and 24 (the slippery pond scene): a tap on the ice itself, not on an arrow, counts when the finger
 * lifts, by the rule of everything else in the scenes (packages/fx/src/pressOnLift.ts).
 *
 * It counted on the browser's click, the one thing left that way. So a tap on the ice did nothing where no click
 * came (iOS sends none for a press held a little long, nor for the second of two quick taps), and where the click
 * came after the next finger was down: the 3D layer measures a click's way from the latest press, so that click
 * was measured from the other finger's press and dropped. In a browser, of two brisk taps on the ice during a
 * slide, the first was lost, 3 times of 3 (the final app play, 5 December 2026).
 *
 * How each case is made is said in its name. "No click follows": pointer events alone, made in the page, as iOS
 * leaves a press held a little long. "Real touches sent on a clock": the browser's own touch input, each sent at
 * its time without waiting for the one before, so that a click can still be on its way when the next finger comes
 * down. Judged by the order in which the page got each press, lift and click, never by the clock.
 *
 * Timed by the wall clock: run this file with one worker (E2E_WORKERS=1).
 */

const PONDS: { id: string; pond: PondPuzzle }[] = [
  { id: 'slippery-pond', pond: POND },
  { id: 'frosty-maze', pond: FROSTY },
];

/** Goes on the page before the game: every press, lift and click the page gets, in order, with its pointer's number. */
const NOTE_EVENTS = () => {
  const w = window as any;
  w.__ice = [] as { type: string; id: number; moving: boolean }[];
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click'])
    window.addEventListener(type, (e) => w.__ice.push({ type: type.replace('pointer', ''), id: (e as PointerEvent).pointerId, moving: !!w.__riddle?.getState?.().busy }), true);
};
type Seen = { type: string; id: number; moving: boolean };
const seen = (page: Page) => page.evaluate(() => (window as any).__ice as Seen[]);
const written = (ev: Seen[]) => ev.map((e) => `${e.type}${e.id}${e.moving ? '(sliding)' : ''}`).join(' ');

async function open(page: Page, id: string) {
  const level = LEVELS.find((l) => l.id === id)!;
  await page.addInitScript(NOTE_EVENTS);
  await page.addInitScript(READ_SCENE);
  await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  // What the page got so far was for the rules card.
  await page.evaluate(() => ((window as any).__ice = []));
  return { level, taps: new Taps(page, level, page.viewportSize()!) };
}

const state = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    return { moves: s.moves as PondMove[], at: s.history[s.history.length - 1] as PondState };
  });

/** Back to the start, through the game's own Restart button. */
async function restart(page: Page) {
  await page.evaluate(() => (document.querySelector('button[aria-label="Restart"]') as HTMLButtonElement).click());
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
  await waitIdle(page);
  await waitCameraStill(page);
  await page.evaluate(() => ((window as any).__ice = []));
}

/**
 * From the rules: a first slide of two cells or more that ends on plain ice (`p1`), a second from there (`p2`), and
 * a plain cell in line with the first stop but not with the second (`off`).
 */
function pondCase(pond: PondPuzzle) {
  const plain = (s: { x: number; y: number }) => pond.cellAt(s.x, s.y) === '.';
  const playing = (s: { x: number; y: number }) => pond.rules.status(s).kind === 'playing';
  let best: { d1: PondMove['dir']; d2: PondMove['dir']; p1: PondState; p2: PondState; off: { x: number; y: number }; steps: number } | null = null;
  for (const d1 of DIRS) {
    const a = pond.slide(pond.start, d1);
    if (a.steps < 2 || !plain(a.to) || !playing(a.to)) continue;
    for (const d2 of DIRS) {
      const b = pond.slide(a.to, d2);
      if (b.steps === 0 || !plain(b.to) || !playing(b.to)) continue;
      for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++) {
          const inLineWithP1 = (x === a.to.x) !== (y === a.to.y);
          if (!inLineWithP1 || x === b.to.x || y === b.to.y || !plain({ x, y })) continue;
          if (!best || a.steps > best.steps) best = { d1, d2, p1: a.to, p2: b.to, off: { x, y }, steps: a.steps };
        }
    }
  }
  if (!best) throw new Error('no such case on this pond');
  return best;
}

/** One finger down at `from`, moved through `via`, and lifted at the last point: a real drag on the touch screen. */
async function touchDrag(page: Page, from: Point, via: Point[]) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }] : [] });
  try {
    await touch('touchStart', from);
    await page.waitForTimeout(100);
    let last = from;
    for (const to of via) {
      for (let i = 1; i <= 6; i++) {
        await touch('touchMove', { x: last.x + ((to.x - last.x) * i) / 6, y: last.y + ((to.y - last.y) * i) / 6 });
        await page.waitForTimeout(30);
      }
      last = to;
    }
    await page.waitForTimeout(100);
    await touch('touchEnd');
  } finally {
    await cdp.detach();
  }
}

for (const { id, pond } of PONDS) {
  test.describe(`${id}: a tap on the ice counts when the finger lifts`, () => {
    for (const holdMs of [60, 900]) {
      test(`a press on the ice held ${holdMs} ms, which no click follows, makes its slide, once`, async ({ page, faults }) => {
        const { taps } = await open(page, id);
        const { d1, p1 } = pondCase(pond);
        await pressWithoutClick(page, await taps.screenOf(cellPos(p1.x, p1.y)), holdMs);
        await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 1, undefined, { timeout: 15_000 });
        await page.waitForTimeout(2500);
        await waitIdle(page);
        const ev = await seen(page);
        expect(ev.filter((e) => e.type === 'click'), `no click came: ${written(ev)}`).toEqual([]);
        const now = await state(page);
        expect(now.moves, 'one slide, towards the place pressed').toEqual([{ dir: d1 }]);
        expect(now.at, 'the otter is where that slide ends').toEqual(p1);
        expectClean(faults);
      });
    }

    test('a real tap on the ice makes one slide, and its own click makes no second', async ({ page, faults }) => {
      const { taps } = await open(page, id);
      const { d1, p1 } = pondCase(pond);
      const at = await taps.screenOf(cellPos(p1.x, p1.y));
      await page.touchscreen.tap(at.x, at.y);
      await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 1, undefined, { timeout: 15_000 });
      await page.waitForTimeout(2500);
      await waitIdle(page);
      expect((await state(page)).moves, 'one slide').toEqual([{ dir: d1 }]);
      expectClean(faults);
    });

    test('two brisk real touches on the ice during a slide, sent on a clock, the second down before the first one\'s click: each is taken', async ({ page, faults }) => {
      const { taps } = await open(page, id);
      const { d1, d2, p1, p2, off } = pondCase(pond);
      const [first, second, third] = [await taps.screenOf(cellPos(p1.x, p1.y)), await taps.screenOf(cellPos(p2.x, p2.y)), await taps.screenOf(cellPos(off.x, off.y))];
      const cdp = await page.context().newCDPSession(page);
      const TRIES = 4;
      const misses: string[] = [];
      for (let tri = 1; ; tri++) {
        // The first tap starts a slide. During it, a tap in line with where the slide stops, and at once a second
        // finger elsewhere, in line with that stop only: neither waits for the other's click.
        await page.touchscreen.tap(first.x, first.y);
        await page.waitForFunction(() => window.__riddle!.getState().busy, undefined, { timeout: 20_000 });
        await page.evaluate(() => ((window as any).__ice = []));
        const touch = (type: 'touchStart' | 'touchEnd', p: Point | null, n: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y), id: n }] : [] }).catch(() => {});
        await Promise.all([touch('touchStart', second, 1), touch('touchEnd', null, 1), touch('touchStart', third, 2), touch('touchEnd', null, 2)]);
        // Long enough for the second slide, and for a third, had one been made.
        await page.waitForTimeout(1500);
        await waitIdle(page);
        await page.waitForTimeout(3000);
        await waitIdle(page);
        const ev = await seen(page);
        const downs = ev.filter((e) => e.type === 'down');
        const now = await state(page);
        // The case this test is about: both presses came while the first slide ran, and the first of them had no
        // click of its own before the second press (it came later, or never).
        const twoDuringSlide = downs.length === 2 && downs.every((d) => d.moving);
        const secondDownAt = downs.length === 2 ? ev.indexOf(downs[1]) : -1;
        const clickBefore = secondDownAt >= 0 && ev.slice(0, secondDownAt).some((e) => e.type === 'click' && e.id === downs[0].id);
        // Whatever the order, the two slides are due. The try counts for this test only in the order above.
        expect(now.moves, `two slides, to (${p1.x},${p1.y}) then (${p2.x},${p2.y}); the last touch, on (${off.x},${off.y}), is not in line. The page got: ${written(ev)}`).toEqual([{ dir: d1 }, { dir: d2 }]);
        expect(now.at, 'the otter is where the second tap sent it').toEqual(p2);
        if (twoDuringSlide && !clickBefore) break;
        misses.push(`try ${tri}: ${written(ev)}`);
        expect(tri, `the case came up in none of ${TRIES} tries:\n${misses.join('\n')}`).toBeLessThan(TRIES);
        await restart(page);
      }
      await cdp.detach();
      if (misses.length) test.info().annotations.push({ type: 'tries that missed the case', description: misses.join('; ') });
      expectClean(faults);
    });

    test('a drag across the ice makes no slide, nor does one that comes back to where it began', async ({ page, faults }) => {
      const { taps } = await open(page, id);
      const { p1 } = pondCase(pond);
      const from = await taps.screenOf(cellPos(p1.x, p1.y));
      // Across the ice, and lifted there.
      await touchDrag(page, from, [{ x: from.x - 60, y: from.y - 10 }]);
      await page.waitForTimeout(1500);
      expect((await state(page)).moves, 'no slide after a drag across the ice').toEqual([]);
      await waitCameraStill(page);
      // 40 points out and back: lifted where it went down, in line with the otter.
      const again = await taps.screenOf(cellPos(p1.x, p1.y));
      await touchDrag(page, again, [{ x: again.x + 40, y: again.y }, again]);
      await page.waitForTimeout(1500);
      expect((await state(page)).moves, 'no slide after a drag that came back').toEqual([]);
      expectClean(faults);
    });
  });
}
