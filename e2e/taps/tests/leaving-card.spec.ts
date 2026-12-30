import type { Page } from '@playwright/test';
import { cellPos as iceCell } from '../../../levels/15-slippery-pond/src/layout';
import { DIRS, POND, SIZE as POND_SIZE, type Dir, type Move as PondMove, type State as PondState } from '../../../levels/15-slippery-pond/src/rules';
import { SOLVED, START as TILES_START, SIZE as TILES_SIZE, canSlide } from '../../../levels/19-picture-tiles/src/rules';
import { LEVELS } from '../../levels';
import { expect, expectClean, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { DOUBLE_TAP, PRESS_MARGIN } from '../../../apps/web/src/cardLeave';
import { ALLOW_FAKE_POINTER, READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

/**
 * A card that is leaving lets a tap through to the scene (apps/web/src/cardLeave.ts).
 *
 * The rules card after "Let's go!", the win card after "Play again" and the loss card after Undo or Restart stay
 * in the page until their leaving animation has ended, about a second, most of it unseen. The card's dim cover
 * took every touch for that time: the first tap of a level or of a new try was lost, with nothing on the screen
 * to say wait (a newcomer's play, 5 December 2026; "35 of 60 taps taken" in level 19 before it).
 *
 * How the tests meet the leaving card: the page's clock is held still just before the card's button is touched
 * (Playwright's clock: timers and animation frames wait, real touches do not). The card then begins to leave and
 * stays so, and the next real touch comes down on a card that is leaving, every time, on any machine. Each case
 * is still judged by what the page itself saw: the second finger came down after the button's click and while the
 * card was in the page. Then the clock runs again, and the card goes.
 *
 * The other half: the second touch of a double tap on the card's button must not fall through onto the scene.
 * It lands on the place the button had, which the leaving card keeps.
 */

/** Goes on the page before the game: every press and click the page gets, with what it landed on. */
const NOTE_TOUCHES = () => {
  const w = window as any;
  w.__card = [];
  for (const type of ['pointerdown', 'click'])
    window.addEventListener(
      type,
      (e) => {
        const on = e.target as Element;
        w.__card.push({
          type,
          on: on.tagName,
          button: on.closest?.('button')?.textContent?.trim() || on.closest?.('button')?.getAttribute('aria-label') || null,
          card: !!document.querySelector('[role="dialog"]'),
          made: e.timeStamp,
          reached: false,
        });
      },
      true,
    );
  // The page's own listeners come after this one: a touch that the place kept never gets here (cardLeave.ts listens on
  // the window, after this note, and stops what it keeps).
  for (const type of ['pointerdown', 'click'])
    document.addEventListener(
      type,
      () => {
        const last = w.__card[w.__card.length - 1];
        if (last?.type === type) last.reached = true;
      },
      true,
    );
};
interface Seen {
  type: 'pointerdown' | 'click';
  on: string;
  button: string | null;
  card: boolean;
  /** When the finger came down, on the page's clock. */
  made: number;
  /** Whether it went on into the page past the window, to the scene or a button: not kept by the pressed place. */
  reached: boolean;
}
const seen = (page: Page) => page.evaluate(() => (window as any).__card as Seen[]);
const forget = (page: Page) => page.evaluate(() => ((window as any).__card = []));
const written = (ev: Seen[]) =>
  ev.map((e) => `${e.type} on ${e.button ? `"${e.button}"` : e.on}${e.card ? ' (card in the page)' : ''}${e.reached ? '' : ', kept from the page'}`).join(', ');

const moves = (page: Page) => page.evaluate(() => window.__riddle!.getState().moves as unknown[]);

// Level 19: the stone of a cell. From levels/19-picture-tiles/src/Scene.tsx, as e2e/taps/players/19-picture-tiles.ts.
const stonePos = (cell: number): Vec3 => [((cell % TILES_SIZE) - 1) * 1.06, 0.72, (Math.floor(cell / TILES_SIZE) - 1) * 1.06];

/** Level 15: the shortest way into a hole: its moves, and the place the otter stood before the last one. */
function pondLoss(): { moves: PondMove[]; before: PondState } {
  let rows: { at: PondState; moves: PondMove[] }[] = [{ at: POND.start, moves: [] }];
  for (let depth = 0; depth < 6; depth++) {
    const next: typeof rows = [];
    for (const r of rows)
      for (const dir of DIRS) {
        const s = POND.slide(r.at, dir);
        if (s.steps === 0) continue;
        const kind = POND.rules.status(s.to).kind;
        if (kind === 'lost') return { moves: [...r.moves, { dir }], before: r.at };
        if (kind === 'playing') next.push({ at: s.to, moves: [...r.moves, { dir }] });
      }
    rows = next;
  }
  throw new Error('no way to lose found');
}

/** A touch on the scene, and the move it asks for. */
interface Ask {
  at: Vec3;
  move: unknown;
}
interface LevelPlay {
  id: string;
  /** Touches that each make a move from the level's start. */
  first: Ask[];
  /** The same just after "Play again", while the scene is still drawn as the win left it. */
  afterWin: Ask[];
}
/** Level 15: the places on the ice in line with the otter, two cells away or more, that ask for a slide which goes on with the game. */
function pondAsks(from: PondState): Ask[] {
  const asks: Ask[] = [];
  for (let y = 0; y < POND_SIZE; y++)
    for (let x = 0; x < POND_SIZE; x++) {
      if ((x === from.x) === (y === from.y) || Math.abs(x - from.x) + Math.abs(y - from.y) < 2 || POND.cellAt(x, y) !== '.') continue;
      const dir: Dir = x === from.x ? (y < from.y ? 'up' : 'down') : x < from.x ? 'left' : 'right';
      const s = POND.slide(from, dir);
      if (s.steps > 0 && POND.rules.status(s.to).kind === 'playing') asks.push({ at: iceCell(x, y), move: { dir } });
    }
  return asks;
}
const START_TILES = { tiles: TILES_START, slides: 0 };
const canGo = [...TILES_START.keys()].filter((c) => canSlide(START_TILES, c));
const PLAYS: LevelPlay[] = [
  {
    id: 'picture-tiles',
    first: canGo.map((cell) => ({ at: stonePos(cell), move: { cell } })),
    // The stones have not yet gone back: each still lies on its cell of the finished picture. A stone that belongs
    // next to the start's gap is touched where the picture has it, and slides from where the start has it.
    afterWin: canGo.map((cell) => ({ at: stonePos(SOLVED.indexOf(TILES_START[cell])), move: { cell } })),
  },
  { id: 'slippery-pond', first: pondAsks(POND.start), afterWin: pondAsks(POND.start) },
];

/**
 * Of the touches offered, one that is on the screen now, clear of the corners' buttons, and clear of the card's
 * button about to be pressed: that button's place is kept by the leaving card, so a touch there is not for the scene.
 */
async function pick(page: Page, taps: Taps, asks: Ask[], button: { box: { x: number; y: number; width: number; height: number } }): Promise<{ at: Point; move: unknown }> {
  const size = page.viewportSize()!;
  // The bars' buttons and panels come back as the card leaves: their boxes are there already, unseen, under the card.
  const taken = await page.evaluate(() =>
    [...document.querySelectorAll('button, [data-hud-panel]')]
      .filter((el) => !el.closest('[role="dialog"]'))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })),
  );
  const within = (at: Point, r: { x: number; y: number; width: number; height: number }, pad: number) => at.x > r.x - pad && at.x < r.x + r.width + pad && at.y > r.y - pad && at.y < r.y + r.height + pad;
  for (const ask of asks) {
    const at = await taps.screenOf(ask.at);
    const inView = at.x > 16 && at.y > 16 && at.x < size.width - 16 && at.y < size.height - 16;
    if (inView && !within(at, button.box, 30) && !taken.some((r) => within(at, r, 10))) return { at, move: ask.move };
  }
  throw new Error('none of the touches offered is in view and clear of the button');
}

/** Opens a level and leaves its rules card up, with the scene drawn and the camera landed behind it. */
async function openAtCard(page: Page, id: string, clock = true) {
  const level = LEVELS.find((l) => l.id === id)!;
  // The page's own clock, to hold it still; left out where a test needs the page's real time.
  if (clock) await page.clock.install();
  await page.addInitScript(NOTE_TOUCHES);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
  await expect(page.getByTestId('rules-loading')).toBeHidden({ timeout: 180_000 });
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  return { level, taps: new Taps(page, level, page.viewportSize()!) };
}

/** The box and the middle of a button of the card that is up, once the card has settled. */
async function cardButton(page: Page, name: string): Promise<{ box: { x: number; y: number; width: number; height: number }; mid: Point }> {
  const button = page.getByRole('dialog').getByRole('button', { name, exact: true });
  await expect(button).toBeVisible({ timeout: 60_000 });
  // Let the card settle: it comes in on a spring.
  await page.waitForTimeout(1500);
  const box = (await button.boundingBox())!;
  return { box, mid: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
}

interface Tried {
  ev: Seen[];
  second: Seen;
}
/**
 * With the page's clock held still: a real touch on the card's button at `button`, then a real touch at `second`.
 * Checks that the second finger came down after the
 * button's click and while the card was still in the page, leaving. Then the clock runs again and the card goes.
 */
async function touchWhileLeaving(page: Page, name: string, button: Point, second: Point): Promise<Tried> {
  await forget(page);
  // The clock is held at a time a little ahead: on a slow machine "now" has passed before the call arrives.
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 3000));
  await page.touchscreen.tap(button.x, button.y);
  // As long as a slow double tap, by the wall clock: the page's own clock stands still.
  await new Promise((r) => setTimeout(r, 350));
  await page.touchscreen.tap(second.x, second.y);
  const ev = await seen(page);
  await page.clock.resume();
  const click = ev.findIndex((e) => e.type === 'click' && e.button === name);
  const downs = ev.filter((e) => e.type === 'pointerdown');
  expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
  expect(click, `the first touch pressed "${name}": ${written(ev)}`).toBeGreaterThan(-1);
  expect(ev.indexOf(downs[1]), `the second finger came down after "${name}" was pressed: ${written(ev)}`).toBeGreaterThan(click);
  expect(downs[1].card, `the card was still in the page, leaving, when the second finger came down: ${written(ev)}`).toBe(true);
  await expect(page.getByRole('dialog'), 'the card goes once the clock runs again').toHaveCount(0);
  return { ev, second: downs[1] };
}

function onScene(t: Tried, what: string) {
  expect(t.second.on, `the touch on ${what} landed on the scene, not on the leaving card. The page got: ${written(t.ev)}`).toBe('CANVAS');
  expect(t.second.reached, `the touch on ${what} went on to the scene. The page got: ${written(t.ev)}`).toBe(true);
}
/** The second touch of a double tap stayed off the scene, and the card's button was pressed once. */
function kept(t: Tried, name: string) {
  expect(t.second.reached, `the second touch was kept on the place "${name}" had, off the scene: ${written(t.ev)}`).toBe(false);
  expect(t.ev.filter((e) => e.type === 'click' && e.button && e.reached).length, `"${name}" was pressed once: ${written(t.ev)}`).toBe(1);
}
/** Near a button's upper left corner: the leaving card shrinks and sinks, and its button leaves that spot. */
const corner = (b: { box: { x: number; y: number } }): Point => ({ x: b.box.x + 4, y: b.box.y + 4 });

async function winByMoves(page: Page, level: { moves: unknown[] }) {
  await page.evaluate(() => window.__riddle!.getState().restart());
  await waitIdle(page);
  for (const [i, move] of level.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
}

async function passCard(page: Page) {
  const go = await cardButton(page, "Let's go!");
  await page.touchscreen.tap(go.mid.x, go.mid.y);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function moveMade(page: Page, want: unknown[], what: string) {
  await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, want.length, { timeout: 10_000 });
  await waitIdle(page);
  expect(await moves(page), what).toEqual(want);
}

for (const play of PLAYS) {
  test.describe(`${play.id}: a touch while a card leaves`, () => {
    test('on the scene after "Let\'s go!", and after "Play again": each makes its move', async ({ page, faults }) => {
      const { level, taps } = await openAtCard(page, play.id);
      const go = await cardButton(page, "Let's go!");
      const first = await pick(page, taps, play.first, go);
      onScene(await touchWhileLeaving(page, "Let's go!", go.mid, first.at), 'the scene');
      await moveMade(page, [first.move], 'the move that the touch after "Let\'s go!" asked for');

      await winByMoves(page, level);
      const again = await cardButton(page, 'Play again');
      const next = await pick(page, taps, play.afterWin, again);
      onScene(await touchWhileLeaving(page, 'Play again', again.mid, next.at), 'the scene');
      await moveMade(page, [next.move], 'the move that the touch after "Play again" asked for');
      expectClean(faults);
    });

    test('a double tap on "Let\'s go!", and one on "Play again", makes no move: the second touch lands on the place the button had', async ({ page, faults }) => {
      const { level } = await openAtCard(page, play.id);
      const go = corner(await cardButton(page, "Let's go!"));
      kept(await touchWhileLeaving(page, "Let's go!", go, go), "Let's go!");
      await page.waitForTimeout(800);
      expect(await moves(page), 'no move after the double tap on "Let\'s go!"').toEqual([]);

      await winByMoves(page, level);
      const again = (await cardButton(page, 'Play again')).mid;
      kept(await touchWhileLeaving(page, 'Play again', again, again), 'Play again');
      await page.waitForTimeout(800);
      expect(await moves(page), 'no move after the double tap on "Play again"').toEqual([]);
      expectClean(faults);
    });
  });
}

test.describe('slippery-pond: the loss card', () => {
  const loss = pondLoss();

  async function lose(page: Page) {
    await page.evaluate(() => window.__riddle!.getState().restart());
    await waitIdle(page);
    for (const [i, move] of loss.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
  }
  test('a touch on the ice after Undo, and after Restart: each makes its slide', async ({ page, faults }) => {
    const { taps } = await openAtCard(page, 'slippery-pond');
    await passCard(page);
    await lose(page);
    // The view is close on the otter while the loss card is up, and stays so while the clock stands still.
    const undo = await cardButton(page, 'Undo');
    const back = await pick(page, taps, pondAsks(loss.before), undo);
    onScene(await touchWhileLeaving(page, 'Undo', undo.mid, back.at), 'the ice');
    await moveMade(page, [...loss.moves.slice(0, -1), back.move], 'the losing slide undone, and the slide that the touch asked for made');

    await lose(page);
    const restart = await cardButton(page, 'Restart');
    const first = await pick(page, taps, pondAsks(POND.start), restart);
    onScene(await touchWhileLeaving(page, 'Restart', restart.mid, first.at), 'the ice');
    await moveMade(page, [first.move], 'the slide that the touch asked for, from the start');
    expectClean(faults);
  });

  test('a double tap on Undo undoes once and makes no slide; a double tap on Restart makes none', async ({ page, faults }) => {
    await openAtCard(page, 'slippery-pond');
    await passCard(page);
    await lose(page);
    const undo = corner(await cardButton(page, 'Undo'));
    kept(await touchWhileLeaving(page, 'Undo', undo, undo), 'Undo');
    await page.waitForTimeout(800);
    await waitIdle(page);
    expect(await moves(page), 'one slide undone, none made').toEqual(loss.moves.slice(0, -1));

    await lose(page);
    const restart = (await cardButton(page, 'Restart')).mid;
    kept(await touchWhileLeaving(page, 'Restart', restart, restart), 'Restart');
    await page.waitForTimeout(800);
    expect(await moves(page), 'no slide after the double tap on Restart').toEqual([]);
    expectClean(faults);
  });
});

test.describe('with Reduce Motion on', () => {
  test.use({ reducedMotion: 'reduce' });

  test('picture-tiles: a touch after "Let\'s go!" makes its move, and a double tap on "Play again" makes none', async ({ page, faults }) => {
    const play = PLAYS[0];
    const { level, taps } = await openAtCard(page, play.id);
    const go = await cardButton(page, "Let's go!");
    const first = await pick(page, taps, play.first, go);
    onScene(await touchWhileLeaving(page, "Let's go!", go.mid, first.at), 'the scene');
    await moveMade(page, [first.move], 'the move that the touch asked for');

    await winByMoves(page, level);
    const again = corner(await cardButton(page, 'Play again'));
    kept(await touchWhileLeaving(page, 'Play again', again, again), 'Play again');
    await page.waitForTimeout(800);
    expect(await moves(page), 'no move after the double tap').toEqual([]);
    expectClean(faults);
  });
});

/**
 * The page stalls as the card goes (QA's look at #203: a busy page, a double tap on "Play again" or Restart).
 *
 * The finger comes down a second time while the page is busy; the card ends its leave and is taken from the
 * page in that same stall, and only then does the page get the second touch. The card, and the place it kept,
 * are gone by then, though the screen has not yet drawn a frame without them. The test makes that order on any
 * machine: the page's clock is held still, the button is touched, the page draws one frame (the card starts to
 * leave: its fade runs on the page's frames), the clock jumps on once (one long frame, in which the leave ends: the
 * card is gone from the page), and then the second touch comes, before the page draws another frame. A touch made
 * then was aimed at the card, whatever the page saw last, though long past a double tap's time: the frames keep it.
 */
async function touchAcrossStall(page: Page, name: string, button: Point, second: Point): Promise<Tried> {
  await forget(page);
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 3000));
  await page.touchscreen.tap(button.x, button.y);
  // The leave starts on the next frame.
  await page.clock.runFor(20);
  // One stall as long as the whole leave: the page's frames have waited, and the frame that was due comes once.
  await page.clock.fastForward(2000);
  await expect(page.getByRole('dialog'), `the card has left the page in the stall after "${name}"`).toHaveCount(0);
  await page.touchscreen.tap(second.x, second.y);
  const ev = await seen(page);
  await page.clock.resume();
  const click = ev.findIndex((e) => e.type === 'click' && e.button === name);
  const downs = ev.filter((e) => e.type === 'pointerdown');
  expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
  expect(click, `the first touch pressed "${name}": ${written(ev)}`).toBeGreaterThan(-1);
  expect(ev.indexOf(downs[1]), `the second finger came down after "${name}" was pressed: ${written(ev)}`).toBeGreaterThan(click);
  expect(downs[1].card, `the card had gone from the page when the second finger came down: ${written(ev)}`).toBe(false);
  return { ev, second: downs[1] };
}


test.describe('slippery-pond: a double tap on a card button while the page stalls', () => {
  const loss = pondLoss();
  const level = LEVELS.find((l) => l.id === 'slippery-pond')!;

  async function lose(page: Page) {
    await page.evaluate(() => window.__riddle!.getState().restart());
    await waitIdle(page);
    for (const [i, move] of loss.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
  }

  /** A double tap on the card's button across the stall: then what the game holds, and where the second touch went. */
  async function doubleTap(page: Page, name: string, at: Point, want: unknown[], what: string) {
    const tried = await touchAcrossStall(page, name, at, at);
    await page.waitForTimeout(800);
    await waitIdle(page);
    expect(await moves(page), what).toEqual(want);
    kept(tried, name);
  }

  test('"Let\'s go!": the second touch is kept off the ice, and no slide is made', async ({ page, faults }) => {
    await openAtCard(page, 'slippery-pond');
    await doubleTap(page, "Let's go!", (await cardButton(page, "Let's go!")).mid, [], 'no slide after the double tap on "Let\'s go!"');
    expectClean(faults);
  });

  test('"Play again": the second touch is kept off the ice, and no slide is made', async ({ page, faults }) => {
    await openAtCard(page, 'slippery-pond');
    await passCard(page);
    await winByMoves(page, level);
    await doubleTap(page, 'Play again', (await cardButton(page, 'Play again')).mid, [], 'no slide after the double tap on "Play again"');
    expectClean(faults);
  });

  test('the loss card\'s Undo: one slide undone, and none made', async ({ page, faults }) => {
    await openAtCard(page, 'slippery-pond');
    await passCard(page);
    await lose(page);
    await doubleTap(page, 'Undo', (await cardButton(page, 'Undo')).mid, loss.moves.slice(0, -1), 'one slide undone, none made');
    expectClean(faults);
  });

  test('the loss card\'s Restart: the second touch is kept off the ice, and no slide is made', async ({ page, faults }) => {
    await openAtCard(page, 'slippery-pond');
    await passCard(page);
    await lose(page);
    await doubleTap(page, 'Restart', (await cardButton(page, 'Restart')).mid, [], 'no slide after the double tap on Restart');
    expectClean(faults);
  });

  test('a touch on the ice away from the button, in the same stall, makes its slide', async ({ page, faults }) => {
    const { taps } = await openAtCard(page, 'slippery-pond');
    const go = await cardButton(page, "Let's go!");
    const first = await pick(page, taps, pondAsks(POND.start), go);
    onScene(await touchAcrossStall(page, "Let's go!", go.mid, first.at), 'the ice');
    await moveMade(page, [first.move], 'the slide that the touch after "Let\'s go!" asked for');
    expectClean(faults);
  });
});

test.describe('with Reduce Motion on, while the page stalls', () => {
  test.use({ reducedMotion: 'reduce' });

  test('slippery-pond: a double tap on the loss card\'s Restart makes no slide', async ({ page, faults }) => {
    const loss = pondLoss();
    await openAtCard(page, 'slippery-pond');
    await passCard(page);
    await page.evaluate(() => window.__riddle!.getState().restart());
    await waitIdle(page);
    for (const [i, move] of loss.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
    const restart = corner(await cardButton(page, 'Restart'));
    const tried = await touchAcrossStall(page, 'Restart', restart, restart);
    await page.waitForTimeout(800);
    expect(await moves(page), 'no slide after the double tap on Restart').toEqual([]);
    kept(tried, 'Restart');
    expectClean(faults);
  });
});

/**
 * A real stall, with the page's clock left alone (QA's look at #205). The page stalls, in a long task, at the very
 * moment the card goes out of sight, and the second finger comes down during that stall. When the stall ends the
 * browser may draw two or three frames before it hands the waiting touch over: a place kept for a few frames is
 * gone by then. The touch is the card's all the same: it was made before the screen showed anything without it.
 *
 * Out of sight, not out of the page: the place is let go two frames after the card has faded (its opacity, as drawn,
 * 0.05 or less), though the card stays in the page until its spring settles (cardLeave.ts). The stall begins as the
 * page draws the card faded, and the second finger comes down well past a double tap's time from the press
 * (`DOUBLE_TAP`), so the frames alone keep it.
 */
const STALL = () => {
  const w = window as any;
  w.__stall = { armed: 0, at: [] as number[][] };
  const watch = () =>
    new MutationObserver((recs) => {
      const faded = recs.some((r) => r.target instanceof HTMLElement && r.target.matches('[role="dialog"]') && r.target.style.opacity !== '' && parseFloat(r.target.style.opacity) <= 0.05);
      if (!w.__stall.armed || !faded) return;
      const len = w.__stall.armed;
      w.__stall.armed = 0;
      const t = performance.now();
      // Told to the test at once, over the browser's own line: the page itself won't answer until the stall ends.
      console.debug('stall begins');
      while (performance.now() - t < len) {
        /* the stall */
      }
      w.__stall.at.push([t, performance.now()]);
    }).observe(document, { attributes: true, attributeFilter: ['style'], subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
};
const STALL_MS = 2500;


/** A real double tap (or a tap at `second`) across a real stall that begins as the card goes out of sight. */
async function touchInStall(page: Page, name: string, button: Point, second: Point = button): Promise<Tried> {
  await forget(page);
  await page.evaluate((n) => ((window as any).__stall.armed = n), STALL_MS);
  const began = page.waitForEvent('console', { predicate: (m) => m.text() === 'stall begins', timeout: 30_000 });
  await page.touchscreen.tap(button.x, button.y);
  await began;
  // Well inside the stall, and past a double tap's time from the press: only the frames can keep it.
  await new Promise((r) => setTimeout(r, DOUBLE_TAP + 100));
  await page.touchscreen.tap(second.x, second.y);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const ev = await seen(page);
  const [stall] = await page.evaluate(() => (window as any).__stall.at as number[][]);
  const click = ev.findIndex((e) => e.type === 'click' && e.button === name);
  const downs = ev.filter((e) => e.type === 'pointerdown');
  expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
  expect(click, `the first touch pressed "${name}": ${written(ev)}`).toBeGreaterThan(-1);
  expect(stall, 'the page stalled as the card went out of sight').toBeTruthy();
  expect(downs[1].made, `the second finger came down during the stall, after the card had faded (made at ${Math.round(downs[1].made)}, stall ${stall.map(Math.round).join(' to ')})`).toBeGreaterThanOrEqual(stall[0]);
  expect(downs[1].made).toBeLessThanOrEqual(stall[1]);
  expect(downs[1].made - ev[click].made, `the second finger came down past a double tap's time from the press: ${written(ev)}`).toBeGreaterThan(DOUBLE_TAP);
  return { ev, second: downs[1] };
}

test.describe('slippery-pond: a double tap on a card button in a real stall as the card goes', () => {
  const loss = pondLoss();
  const level = LEVELS.find((l) => l.id === 'slippery-pond')!;

  async function open(page: Page) {
    await page.addInitScript(STALL);
    return openAtCard(page, 'slippery-pond', false);
  }
  async function lose(page: Page) {
    await page.evaluate(() => window.__riddle!.getState().restart());
    await waitIdle(page);
    for (const [i, move] of loss.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
  }
  async function doubleTap(page: Page, name: string, at: Point, want: unknown[], what: string) {
    const tried = await touchInStall(page, name, at);
    await page.waitForTimeout(1200);
    await waitIdle(page);
    expect(await moves(page), what).toEqual(want);
    kept(tried, name);
  }

  test('"Let\'s go!": the second touch is kept off the ice', async ({ page, faults }) => {
    await open(page);
    await doubleTap(page, "Let's go!", (await cardButton(page, "Let's go!")).mid, [], 'no slide after the double tap on "Let\'s go!"');
    expectClean(faults);
  });

  test('"Play again": the second touch is kept off the ice, and no slide is made', async ({ page, faults }) => {
    await open(page);
    await passCard(page);
    await winByMoves(page, level);
    await doubleTap(page, 'Play again', (await cardButton(page, 'Play again')).mid, [], 'no slide after the double tap on "Play again"');
    expectClean(faults);
  });

  test('the loss card\'s Undo: one slide undone, and the second touch kept off the ice', async ({ page, faults }) => {
    await open(page);
    await passCard(page);
    await lose(page);
    await doubleTap(page, 'Undo', (await cardButton(page, 'Undo')).mid, loss.moves.slice(0, -1), 'one slide undone, none made');
    expectClean(faults);
  });

  test('the loss card\'s Restart: the second touch is kept off the ice, and no slide is made', async ({ page, faults }) => {
    await open(page);
    await passCard(page);
    await lose(page);
    await doubleTap(page, 'Restart', corner(await cardButton(page, 'Restart')), [], 'no slide after the double tap on Restart');
    expectClean(faults);
  });

  test('a touch on the ice away from the button, made in the stall, makes its slide', async ({ page, faults }) => {
    const { taps } = await open(page);
    const go = await cardButton(page, "Let's go!");
    const first = await pick(page, taps, pondAsks(POND.start), go);
    onScene(await touchInStall(page, "Let's go!", go.mid, first.at), 'the ice');
    await moveMade(page, [first.move], 'the slide that the touch made in the stall asked for');
    expectClean(faults);
  });

  test('a touch on the button\'s place once the game shows again is the player\'s own, and slides', async ({ page, faults }) => {
    await open(page);
    await passCard(page);
    await winByMoves(page, level);
    const again = (await cardButton(page, 'Play again')).mid;
    await page.touchscreen.tap(again.x, again.y);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await waitIdle(page);
    await page.waitForTimeout(500);
    await forget(page);
    await page.touchscreen.tap(again.x, again.y);
    await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 1, undefined, { timeout: 10_000 });
    const [down] = (await seen(page)).filter((e) => e.type === 'pointerdown');
    expect(down.reached, 'the touch went on to the scene').toBe(true);
    expectClean(faults);
  });
});

/**
 * An iPhone's touch, as WebKit hands it to the page (task PXyhH's simulator logs): its number is below zero
 * (-1904263070 and on, one run), and iOS can move its click onto something near the finger ("touch adjustment"),
 * off the place the card kept. The click carries the touch's own number. The place must know the click by that
 * number: a guard that took a number below zero for "no pointer" judged it by where it landed, let it through
 * to whatever lay there, and kept waiting for a click that had already come.
 *
 * Chromium numbers its touches above zero, so this touch is sent as pointer events, with the number iOS gave.
 */
const IOS_TOUCH = -1904263070;
/** Goes on the page before the game: each click that went on into the page past the window. */
const NOTE_CLICKS_REACHED = () => {
  const w = window as any;
  w.__clicksReached = [];
  document.addEventListener('click', (e) => w.__clicksReached.push((e as PointerEvent).pointerId ?? null), true);
};

test.describe('slippery-pond: an iPhone touch numbered below zero, as the card goes in a stall', () => {
  test('the second touch of a double tap on "Let\'s go!" is kept, and so is its click, though iOS moves it off the place', async ({ page, faults }) => {
    await page.addInitScript(ALLOW_FAKE_POINTER, IOS_TOUCH);
    await page.addInitScript(NOTE_CLICKS_REACHED);
    await openAtCard(page, 'slippery-pond');
    const go = await cardButton(page, "Let's go!");
    // Just beside the kept place (the button with a 12 px margin), where touch adjustment may send it: to the right,
    // or where the screen has no room there (the button sits near the edge on a small iPhone), to the left or above.
    const size = page.viewportSize()!;
    const away = 12 + 24;
    const moved = [
      { x: go.box.x + go.box.width + away, y: go.mid.y },
      { x: go.box.x - away, y: go.mid.y },
      { x: go.mid.x, y: go.box.y - away },
    ].find((p) => p.x > 4 && p.y > 4 && p.x < size.width - 4 && p.y < size.height - 4);
    if (!moved) throw new Error('no room on the screen beside the button');

    await forget(page);
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 3000));
    await page.touchscreen.tap(go.mid.x, go.mid.y);
    // One frame, and one stall as long as the whole leave (see touchAcrossStall): the card is gone from the page.
    await page.clock.runFor(20);
    await page.clock.fastForward(2000);
    await expect(page.getByRole('dialog'), 'the card has left the page in the stall').toHaveCount(0);
    await page.evaluate(() => ((window as any).__clicksReached = []));
    const sent = await page.evaluate(
      ([id, at, to]) => {
        const send = (type: string, p: { x: number; y: number }, extra: object = {}) => {
          const el = document.elementFromPoint(p.x, p.y) ?? document.body;
          const init = { bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y, pointerId: id, pointerType: 'touch', isPrimary: true, ...extra };
          el.dispatchEvent(new PointerEvent(type, init));
          return el.tagName;
        };
        send('pointerdown', at, { button: 0, buttons: 1 });
        send('pointerup', at, { button: 0, buttons: 0 });
        return send('click', to, { button: 0, buttons: 0, detail: 1 });
      },
      [IOS_TOUCH, go.mid, moved] as const,
    );
    const ev = await seen(page);
    const reached = await page.evaluate(() => (window as any).__clicksReached as (number | null)[]);
    await page.clock.resume();
    await page.waitForTimeout(800);
    await waitIdle(page);

    const downs = ev.filter((e) => e.type === 'pointerdown');
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(downs[1].card, `the card had gone when the second finger came down: ${written(ev)}`).toBe(false);
    expect(downs[1].reached, `the second touch was kept off the scene: ${written(ev)}`).toBe(false);
    expect(reached, `the second touch's click, moved onto the ${sent}, was kept: clicks that went on into the page: ${JSON.stringify(reached)}`).toEqual([]);
    expect(await moves(page), 'no slide after the double tap on "Let\'s go!"').toEqual([]);
    expectClean(faults);
  });
});

/**
 * What lies under the kept place: Hint, held upright on a small phone. At 375 by 667, "Let's go!" sits just above
 * the bottom bar on 20 of the 35 levels, and on level 5 the place it keeps (the button and its 12 px margin) covers
 * the top half of Hint. Kept until the card left the page, about 0.7 s, that half took no tap, though Hint showed:
 * a tap on it did nothing (the rotate-tip test's Hint, 19 December 2026). Both sides, by the page's clock held still
 * and moved on by hand, so that each touch is made exactly when the case needs it: Playwright's clock stamps the
 * touches too (`timeStamp`).
 * - A double tap on "Let's go!" whose second touch lands on Hint, after the card has faded but within a double tap's
 *   time (`DOUBLE_TAP`): kept, no hint. A hint costs the level's third star.
 * - A tap on Hint once that time has passed and the card has faded, while the card is still in the page: the
 *   player's own, and the hint shows.
 */
test.describe('bridge-and-torch, upright on a small phone: Hint under the place "Let\'s go!" keeps', () => {
  test.use({ viewport: { width: 375, height: 667 } });
  test.beforeEach(() => test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here'));

  /** The middle of Hint's part under the kept place: on Hint, and inside the place. */
  async function hintUnderPlace(page: Page, go: { box: { x: number; y: number; width: number; height: number } }): Promise<Point> {
    const hint = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button[aria-label="Hint"]')].find((e) => e.getClientRects().length > 0)!;
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const placeBottom = go.box.y + go.box.height + PRESS_MARGIN;
    expect(hint.y, `Hint (${Math.round(hint.y)} down) lies under the place "Let's go!" keeps (to ${Math.round(placeBottom)})`).toBeLessThan(placeBottom - 4);
    return { x: hint.x + hint.width / 2, y: (hint.y + placeBottom) / 2 };
  }

  /** Presses "Let's go!" with the page's clock held still, then moves the clock on by `ms`: the card leaves that far. */
  async function pressAndRun(page: Page, go: Point, ms: number) {
    await forget(page);
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 3000));
    await page.touchscreen.tap(go.x, go.y);
    await page.clock.runFor(ms);
    return page.evaluate(() => {
      const d = document.querySelector<HTMLElement>('[role="dialog"]');
      return { inPage: !!d, opacity: d ? parseFloat(getComputedStyle(d).opacity) : 0 };
    });
  }

  const hintsUsed = (page: Page) => page.evaluate(() => window.__riddle!.getState().hintsUsed as number);

  test('a double tap on "Let\'s go!" whose second touch lands on Hint, after the card faded, asks for no hint', async ({ page, faults }) => {
    await openAtCard(page, 'bridge-and-torch');
    const go = await cardButton(page, "Let's go!");
    const at = await hintUnderPlace(page, go);
    const card = await pressAndRun(page, go.mid, DOUBLE_TAP - 150);
    expect(card.opacity, 'the card has faded: the frames alone would let the touch through').toBeLessThanOrEqual(0.05);
    await page.touchscreen.tap(at.x, at.y);
    const ev = await seen(page);
    await page.clock.resume();
    const click = ev.find((e) => e.type === 'click' && e.button === "Let's go!");
    const downs = ev.filter((e) => e.type === 'pointerdown');
    expect(click, `the first touch pressed "Let's go!": ${written(ev)}`).toBeTruthy();
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(downs[1].made - click!.made, `the second finger came down within a double tap's time: ${written(ev)}`).toBeLessThanOrEqual(DOUBLE_TAP);
    expect(downs[1].button, `the second touch landed on Hint: ${written(ev)}`).toBe('Hint');
    kept({ ev, second: downs[1] }, "Let's go!");
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(page.getByTestId('hint-toast'), 'no hint').toHaveCount(0);
    expect(await hintsUsed(page), 'no hint counted').toBe(0);
    expectClean(faults);
  });

  test('a tap on Hint once a double tap\'s time has passed and the card has faded asks for the hint, the card still leaving', async ({ page, faults }) => {
    await openAtCard(page, 'bridge-and-torch');
    const go = await cardButton(page, "Let's go!");
    const at = await hintUnderPlace(page, go);
    const card = await pressAndRun(page, go.mid, DOUBLE_TAP + 60);
    expect(card.opacity, 'the card has faded').toBeLessThanOrEqual(0.05);
    expect(card.inPage, 'the card is still in the page, leaving: before, its place kept Hint until it left').toBe(true);
    await page.touchscreen.tap(at.x, at.y);
    const ev = await seen(page);
    const click = ev.find((e) => e.type === 'click' && e.button === "Let's go!");
    const downs = ev.filter((e) => e.type === 'pointerdown');
    expect(downs.length, `two touches reached the page: ${written(ev)}`).toBe(2);
    expect(downs[1].made - click!.made, `the finger came down past a double tap's time: ${written(ev)}`).toBeGreaterThan(DOUBLE_TAP);
    expect(downs[1].card, `the card was still in the page: ${written(ev)}`).toBe(true);
    expect(downs[1].button, `the touch landed on Hint: ${written(ev)}`).toBe('Hint');
    expect(downs[1].reached, `the touch went on to Hint: ${written(ev)}`).toBe(true);
    expect(ev.some((e) => e.type === 'click' && e.button === 'Hint' && e.reached), `Hint was pressed: ${written(ev)}`).toBe(true);
    await page.clock.resume();
    await expect(page.getByTestId('hint-toast'), 'the hint shows').toBeVisible({ timeout: 10_000 });
    expect(await hintsUsed(page), 'one hint counted').toBe(1);
    expectClean(faults);
  });
});

/**
 * A card brought back before it has gone: Rules pressed just after "Let's go!", as the rules card fades. The card
 * comes back, and the place its "Let's go!" kept as it left is let go (PlayScreen.tsx, Modal): its own buttons are
 * there again. Kept on, it took every touch on "Let's go!" for as long as the card stayed up.
 */
test.describe('slippery-pond: the rules card brought back as it fades', () => {
  test('Rules just after "Let\'s go!": the card comes back, and its "Let\'s go!" works', async ({ page, faults }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once');
    await openAtCard(page, 'slippery-pond');
    const go = await cardButton(page, "Let's go!");
    await forget(page);
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 3000));
    await page.touchscreen.tap(go.mid.x, go.mid.y);
    // The card fades on the page's frames: a tenth of a second on, it is leaving, and the top bar's Rules is back.
    await page.clock.runFor(100);
    const rules = (await page.getByRole('button', { name: 'Rules', exact: true }).filter({ visible: true }).boundingBox())!;
    await page.touchscreen.tap(rules.x + rules.width / 2, rules.y + rules.height / 2);
    await page.clock.runFor(1500);
    await page.clock.resume();
    await expect(page.getByRole('dialog'), 'the rules card is back').toHaveCount(1);
    const again = await cardButton(page, "Let's go!");
    await forget(page);
    await page.touchscreen.tap(again.mid.x, again.mid.y);
    const ev = await seen(page);
    expect(ev.some((e) => e.type === 'click' && e.button === "Let's go!" && e.reached), `"Let's go!" was pressed: ${written(ev)}`).toBe(true);
    await expect(page.getByRole('dialog'), 'the rules card goes').toHaveCount(0, { timeout: 10_000 });
    expectClean(faults);
  });
});
