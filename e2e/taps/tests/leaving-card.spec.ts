import type { Page } from '@playwright/test';
import { cellPos as iceCell } from '../../../levels/15-slippery-pond/src/layout';
import { DIRS, POND, SIZE as POND_SIZE, type Dir, type Move as PondMove, type State as PondState } from '../../../levels/15-slippery-pond/src/rules';
import { SOLVED, START as TILES_START, SIZE as TILES_SIZE, canSlide } from '../../../levels/19-picture-tiles/src/rules';
import { LEVELS } from '../../levels';
import { expect, expectClean, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';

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
          kept: !!on.closest?.('[data-testid="card-pressed-place"]'),
          button: on.closest?.('button')?.textContent?.trim() || on.closest?.('button')?.getAttribute('aria-label') || null,
          card: !!document.querySelector('[role="dialog"]'),
        });
      },
      true,
    );
};
interface Seen {
  type: 'pointerdown' | 'click';
  on: string;
  kept: boolean;
  button: string | null;
  card: boolean;
}
const seen = (page: Page) => page.evaluate(() => (window as any).__card as Seen[]);
const forget = (page: Page) => page.evaluate(() => ((window as any).__card = []));
const written = (ev: Seen[]) => ev.map((e) => `${e.type} on ${e.kept ? "the pressed button's place" : e.button ? `"${e.button}"` : e.on}${e.card ? ' (card in the page)' : ''}`).join(', ');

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
async function openAtCard(page: Page, id: string) {
  const level = LEVELS.find((l) => l.id === id)!;
  await page.clock.install();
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

const onScene = (t: Tried, what: string) => expect(t.second.on, `the touch on ${what} landed on the scene, not on the leaving card. The page got: ${written(t.ev)}`).toBe('CANVAS');
/** The second touch of a double tap stayed off the scene, and the card's button was pressed once. */
function kept(t: Tried, name: string) {
  expect(t.second.kept, `the second touch landed on the place "${name}" had, not on the scene: ${written(t.ev)}`).toBe(true);
  expect(t.ev.filter((e) => e.type === 'click' && e.button).length, `"${name}" was pressed once: ${written(t.ev)}`).toBe(1);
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
