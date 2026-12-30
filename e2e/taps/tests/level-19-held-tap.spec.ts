import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { ALLOW_FAKE_POINTER, FAKE_POINTER, READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Target, type Vec3 } from '../harness';
import type { Move, State } from '../../../levels/19-picture-tiles/src/rules';

/**
 * Level 19: a tap on a stone made while another stone still slides is kept, and played once the slide is over
 * (packages/fx/src/heldTaps.tsx). Up to the first update nothing showed it, and the stones' glow is off during a
 * slide, so a player who thought it lost tapped again: the stone then slid in and straight back out. Now the
 * stone shows it waits (levels/19-picture-tiles/src/heldStones.ts), VoiceOver hears it, the mark goes as the
 * tap is played, and a second tap on the same stone, or on the stone that is sliding, makes no stray slide.
 *
 * A Playwright touch takes about a second here, longer than a slide, so the touches are sent as raw touch
 * events, back to back. A try where the second touch still came after the slide proves nothing: the level is
 * restarted and tapped again. A try where it came during the slide is checked, and fails at once.
 *
 * What a stone shows is read in the page's own frames (`watchStone`), not against the clock: drawn in software
 * here, the frame after a slide starts can take over a second, and the spoken line follows the drawn mark a frame
 * later. The promise is about frames anyway: from the first frame that draws a stone sliding, it shows no mark.
 */

const SIZE = 3;
const PITCH = 1.06;
const TILE_Y = 0.6;
const cellPos = (cell: number): Vec3 => [((cell % SIZE) - 1) * PITCH, TILE_Y, (Math.floor(cell / SIZE) - 1) * PITCH];
const TRIES = 5;
const level = LEVELS.find((l) => l.id === 'picture-tiles')!;

async function open(page: Page) {
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  // Whether each touch came down while a slide played, in order.
  await page.evaluate(() => {
    const w = window as any;
    w.__downs = [];
    document.addEventListener('pointerdown', () => w.__downs.push(w.__riddle.getState().busy), true);
  });
}

async function restart(page: Page) {
  await page.evaluate(() => (document.querySelector('button[aria-label="Restart"]') as HTMLButtonElement).click());
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
  await waitIdle(page);
  // The stones slide home: let that end before the next try's frames are watched.
  await settled(page);
  await page.evaluate(() => ((window as any).__downs = []));
}

/** The stone that lies on this cell now, as the scene has it. */
async function stoneOn(taps: Taps, cell: number): Promise<Target> {
  const t = await taps.targetNear(cellPos(cell), { handler: 'onClick', within: 0.4 });
  expect(t, `a stone listens on cell ${cell}`).toBeTruthy();
  return t!;
}

/** The point a person taps on the stone that lies on this cell now. */
async function stoneAt(taps: Taps, cell: number): Promise<Point> {
  return taps.clearMiddleOf(await stoneOn(taps, cell));
}

/** One frame of a stone, as the page drew it: where it lay (a slide is level: x and z), and whether it showed its waiting mark. */
interface StoneFrame {
  x: number;
  z: number;
  marked: boolean;
}

/**
 * From now on, records each frame the page draws of this stone (the object that takes its taps). A new watch ends the
 * last. Read in requestAnimationFrame: the scene changes between frames, never inside one, so each record is what a
 * frame drew.
 */
async function watchStone(page: Page, stone: Target) {
  await page.evaluate((uuid) => {
    const w = window as any;
    const frames: unknown[] = [];
    w.__stoneFrames = frames;
    const look = () => {
      if (w.__stoneFrames !== frames) return;
      const s = window.__taps.beside(uuid);
      if (s) frames.push({ x: s.world[0], z: s.world[2], marked: s.names.includes('held-mark') });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, stone.uuid);
}

/**
 * The stone's frames since `watchStone`: it showed its waiting mark before its slide, it was drawn sliding, and from
 * the first frame that drew it away from where it lay, no frame showed the mark (nor after the slide: it stays where
 * it slid to).
 */
async function expectMarkGoesAsItSlides(page: Page, what: string) {
  const frames = (await page.evaluate(() => (window as any).__stoneFrames)) as StoneFrame[];
  const [x0, z0] = [frames[0].x, frames[0].z];
  const away = (f: StoneFrame) => Math.hypot(f.x - x0, f.z - z0) > 0.02;
  const first = frames.findIndex(away);
  const marked = (from: number, to: number) => frames.slice(from, to).filter((f) => f.marked).length;
  const tally = `${frames.length} frames, slide first drawn in frame ${first}`;
  expect(marked(0, first < 0 ? frames.length : first), `${what}: frames that showed the waiting mark before the slide (${tally})`).toBeGreaterThan(0);
  expect(first, `${what}: a frame drew the stone sliding (${tally})`).toBeGreaterThan(0);
  expect(marked(first, frames.length), `${what}: frames that drew the stone sliding, or slid, with its waiting mark (${tally})`).toBe(0);
}

/**
 * Waits until the game has been idle, with the same moves, for `frames` drawn frames, and at least `ms` in all. A tap
 * still kept is played a frame or two after the end of a slide is drawn, so one would have shown by then, whether a
 * frame takes 16 ms or, drawn in software, a second.
 */
async function settled(page: Page, frames = 12, ms = 1500) {
  await page.evaluate(
    ([n, least]) =>
      new Promise<void>((done) => {
        const t0 = performance.now();
        let calm = 0;
        let moves = -1;
        const look = () => {
          const s = window.__riddle!.getState();
          if (s.busy || s.moves.length !== moves) {
            calm = 0;
            moves = s.moves.length;
          } else calm++;
          if (calm >= n && performance.now() - t0 >= least) done();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
    [frames, ms] as const,
  );
}

/**
 * Touches, each down and up at once, as raw touch events, all sent before the first is answered: one by one, each
 * waits for the page to draw, and the next comes after the slide.
 */
async function touch(cdp: CDPSession, ...points: Point[]) {
  const sent: Promise<unknown>[] = [];
  for (const p of points) {
    sent.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] }));
    sent.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
  }
  await Promise.all(sent);
}

/** What the level shows of waiting taps: the stones it marks, and the words VoiceOver was given. */
const heldNow = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('[data-held-stones]') as HTMLElement | null;
    const s = window.__riddle!.getState();
    return { region: !!r, waiting: r?.dataset.waiting ?? null, words: r?.textContent ?? null, moves: s.moves.length, busy: s.busy };
  });

/** The touches of the last try, as whether each came down during a slide. */
const downs = (page: Page) => page.evaluate(() => (window as any).__downs as boolean[]);

/** The session's moves are exactly the solution's first `n`. */
async function expectSolutionPrefix(page: Page, n: number) {
  await waitIdle(page);
  const got = await page.evaluate(
    ([want, k]) => {
      const s = window.__riddle!.getState();
      const r = s.level.rules;
      let st = r.initialState;
      for (const m of (want as unknown[]).slice(0, k as number)) st = r.apply(st, m);
      return { count: s.moves.length, same: r.key(s.history[s.history.length - 1]) === r.key(st) };
    },
    [level.moves, n] as const,
  );
  expect(got.count, 'one slide for each stone meant').toBe(n);
  expect(got.same, 'the slides made are the ones tapped').toBe(true);
}

test('picture-tiles: a tap during a slide shows on its stone, and a second tap on it makes no stray slide', async ({ page, faults }) => {
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  const [first, second] = level.moves as Move[];
  const start = (await page.evaluate(() => window.__riddle!.getState().history[0])) as State;
  const waits = String(start.tiles[second.cell]);
  const a = await stoneAt(taps, first.cell);
  const bStone = await stoneOn(taps, second.cell);
  const b = await taps.clearMiddleOf(bStone);
  for (let tri = 1; ; tri++) {
    await watchStone(page, bStone);
    await touch(cdp, a, b, b);
    const shown = await heldNow(page);
    const d = await downs(page);
    if (!d[1] || !d[2]) {
      // A touch came after the slide: no tap was held, so nothing here is checked. Again, from the start.
      expect(tri, `touches during a slide in ${TRIES} tries (each try's touches: ${JSON.stringify(d)})`).toBeLessThan(TRIES);
      await waitIdle(page);
      await restart(page);
      continue;
    }
    // Seen at once, while the first stone still slides.
    expect(shown.region, 'the level has its spoken line for waiting taps').toBe(true);
    expect(shown.moves, 'the first slide is under way').toBe(1);
    expect(shown.waiting, 'the stone tapped during the slide shows that its tap waits').toBe(waits);
    expect(shown.words).toBe(`Tap on tile ${waits} kept until this slide is over.`);
    // Once its slide starts, the stone no longer shows a waiting tap: not in the first frame that draws it sliding,
    // nor in any after. Its spoken line is emptied with it.
    await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 2);
    await settled(page);
    await expectMarkGoesAsItSlides(page, 'the stone tapped during the slide');
    expect((await heldNow(page)).waiting).toBe('');
    // The second tap on it was the same tap: one slide, not a slide in and straight back out.
    await expectSolutionPrefix(page, 2);
    break;
  }
  // The rest at a calm pace, by taps, so the level is won.
  for (let i = 2; i < level.moves.length; i++) {
    const m = level.moves[i] as Move;
    await touch(cdp, await stoneAt(taps, m.cell));
    await page.waitForFunction((k) => window.__riddle!.getState().moves.length >= k, i + 1, { timeout: 20_000 });
    await expectSolutionPrefix(page, i + 1);
  }
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expectClean(faults);
});

test('picture-tiles: a second tap on the stone that is sliding does not slide it back', async ({ page, faults }) => {
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  const [first] = level.moves as Move[];
  const a = await stoneAt(taps, first.cell);
  for (let tri = 1; ; tri++) {
    await touch(cdp, a, a);
    const shown = await heldNow(page);
    const d = await downs(page);
    if (!d[1]) {
      expect(tri, `a second touch during the slide in ${TRIES} tries (${JSON.stringify(d)})`).toBeLessThan(TRIES);
      await waitIdle(page);
      await restart(page);
      continue;
    }
    expect(shown.waiting ?? '', 'no waiting tap is shown: the slide itself answers the tap').toBe('');
    await settled(page);
    await expectSolutionPrefix(page, 1);
    break;
  }
  expectClean(faults);
});

/*
 * The moment a kept tap is played, its stone starts to slide in the game, but the scene is drawn with that slide only
 * a frame later (heldTaps.tsx plays kept taps between two draws). A tap on that stone in between is a tap on the stone
 * that slides now: it is not kept, as the test above has it. Up to the fix, the scene read it by its last drawing, in
 * which no stone slid: it kept the tap, showed the mark again, and slid the stone straight back once it arrived.
 *
 * No finger can be timed to land inside one frame, so this finger is the page's own: pointer events sent in the very
 * task that played the kept tap, just after it (`queueMicrotask`), through the same touch handling as a finger's. A try
 * in which the scene was drawn first proves nothing, and is tapped again from the start.
 */
test('picture-tiles: a tap on a stone in the frame its kept tap is played makes no stray slide', async ({ page, faults }) => {
  await page.addInitScript(ALLOW_FAKE_POINTER, FAKE_POINTER);
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  const [first, second] = level.moves as Move[];
  const a = await stoneAt(taps, first.cell);
  const bStone = await stoneOn(taps, second.cell);
  const b = await taps.clearMiddleOf(bStone);
  for (let tri = 1; ; tri++) {
    await watchStone(page, bStone);
    await page.evaluate(
      ([x, y, id, uuid]) => {
        const w = window as any;
        w.__lateTouch = null;
        w.__lateStop?.();
        const stop = (w.__lateStop = w.__riddle.subscribe((now: { moves: unknown[] }, before: { moves: unknown[] }) => {
          if (now.moves.length !== 2 || before.moves.length !== 1) return;
          stop();
          queueMicrotask(() => {
            // Still drawn with its mark: the scene has not been drawn since its tap was played.
            w.__lateTouch = { undrawn: !!window.__taps.beside(uuid)?.names.includes('held-mark') };
            const el = document.elementFromPoint(x, y) ?? document.body;
            const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 };
            el.dispatchEvent(new PointerEvent('pointerdown', init));
            el.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
          });
        }));
      },
      [b.x, b.y, FAKE_POINTER, bStone.uuid] as const,
    );
    await touch(cdp, a, b);
    const d = await downs(page);
    const late = d[1] ? await page.waitForFunction(() => (window as any).__lateTouch, undefined, { timeout: 20_000 }).then((h) => h.jsonValue() as Promise<{ undrawn: boolean }>) : null;
    if (!late?.undrawn) {
      // The second touch came after the slide, or the scene was drawn before the late tap: again, from the start.
      expect(tri, `a late tap before the scene was drawn in ${TRIES} tries (touches: ${JSON.stringify(d)}, late tap: ${JSON.stringify(late)})`).toBeLessThan(TRIES);
      await waitIdle(page);
      await settled(page);
      await restart(page);
      continue;
    }
    await settled(page);
    // Not kept: no mark on the stone while it slides, and nothing waits once it has.
    await expectMarkGoesAsItSlides(page, 'the stone tapped again as its kept tap was played');
    expect((await heldNow(page)).waiting).toBe('');
    // One slide for its kept tap, not a slide there and straight back.
    await expectSolutionPrefix(page, 2);
    break;
  }
  expectClean(faults);
});

/*
 * Back to levels leaves the level at once; its screen fades out for 0.4 s or more after that (App.tsx), and in that
 * time it takes no tap, held or new (heldTaps.tsx, `closed`). A stone tapped then was dropped by the game, but the
 * level still marked the stone as waiting and told VoiceOver the tap was "kept until this slide is over".
 *
 * The finger goes down on a stone, Back is pressed, and the finger lifts (a stone takes its tap at the lift) while the
 * screen fades. What the level showed is read from every change of its spoken line and of the stones it marks, as
 * they happen, until the screen is gone: none may come. A try whose lift came after the screen had gone proves
 * nothing, and is tried again.
 */
test('picture-tiles: a stone tapped as the level fades out after Back shows no waiting mark and says nothing kept', async ({ page, faults }) => {
  const IS_MAP = `(() => (location.hash === '' || location.hash === '#' || location.hash === '#/') && !!document.querySelector('button[aria-label^="Level 1:"]'))()`;
  const cdp = await page.context().newCDPSession(page);
  let checked = false;
  for (let tri = 1; tri <= TRIES && !checked; tri++) {
    await open(page);
    const taps = new Taps(page, level, page.viewportSize()!);
    const [first, second] = level.moves as Move[];
    const b = await stoneAt(taps, second.cell);
    await page.evaluate(() => {
      const w = window as any;
      w.__shown = [];
      w.__lifts = [];
      const r = document.querySelector('[data-held-stones]') as HTMLElement;
      new MutationObserver(() => {
        if (r.dataset.waiting || r.textContent) w.__shown.push({ waiting: r.dataset.waiting, words: r.textContent });
      }).observe(r, { attributes: true, childList: true, characterData: true, subtree: true });
      // Once per page: a try opens the level again by its address, and that loads no new page.
      if (w.__liftsWatched) return;
      w.__liftsWatched = true;
      window.addEventListener('pointerup', () => w.__lifts.push({ leaving: !!document.querySelector('[inert] canvas'), moves: w.__riddle.getState().moves.length }), true);
    });
    // A slide is under way as the finger lifts, as when a player taps the next stone and then thinks better of it.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(b.x), y: Math.round(b.y), id: 1 }] });
    await page.evaluate((m) => {
      window.__riddle!.getState().play(m);
      (document.querySelector('button[aria-label="Back to levels"]') as HTMLButtonElement).click();
    }, first);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const lifts = (await page.evaluate(() => (window as any).__lifts)) as { leaving: boolean; moves: number }[];
    await page.waitForFunction(IS_MAP, null, { timeout: 30_000 });
    if (!lifts.at(-1)?.leaving) continue;
    checked = true;
    const shown = (await page.evaluate(() => (window as any).__shown)) as unknown[];
    expect(shown, 'what the leaving level showed of a waiting tap, after a stone tapped in its fade').toEqual([]);
    expect(lifts.at(-1)!.moves, 'the tap was not played').toBe(1);
  }
  expect(checked, `a lift in the fade in ${TRIES} tries`).toBe(true);
  expectClean(faults);
});
