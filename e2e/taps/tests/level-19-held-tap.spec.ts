import type { CDPSession, Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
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
  await page.evaluate(() => ((window as any).__downs = []));
}

/** The point a person taps on the stone that lies on this cell now. */
async function stoneAt(taps: Taps, cell: number): Promise<Point> {
  const t = await taps.targetNear(cellPos(cell), { handler: 'onClick', within: 0.4 });
  expect(t, `a stone listens on cell ${cell}`).toBeTruthy();
  return taps.clearMiddleOf(t!);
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
  const b = await stoneAt(taps, second.cell);
  for (let tri = 1; ; tri++) {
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
    // Once its slide starts, the stone no longer shows a waiting tap.
    await page.waitForFunction(() => window.__riddle!.getState().moves.length >= 2);
    await expect.poll(async () => (await heldNow(page)).waiting, { timeout: 2_000 }).toBe('');
    // The second tap on it was the same tap: one slide, not a slide in and straight back out.
    await page.waitForTimeout(1500);
    await expectSolutionPrefix(page, 2);
    expect((await heldNow(page)).waiting).toBe('');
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
    await waitIdle(page);
    await page.waitForTimeout(1500);
    await expectSolutionPrefix(page, 1);
    break;
  }
  expectClean(faults);
});
