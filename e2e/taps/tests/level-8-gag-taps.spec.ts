import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, snapshot, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { BURP_MS, EMPTY_MS } from '../../../levels/08-three-jugs/src/gagTimes';
import type { Flask } from '../../../levels/08-three-jugs/src/rules';

/**
 * Level 8: a silly tap plays a gag. A pour into a full flask makes that flask burp (0.9 s); a tap on an empty
 * flask makes it flip over and shake (1.35 s). While the flask moves, the scene takes no tap.
 *
 * With the device's Reduce Motion on, the flask stays still through a gag, so nothing holds the next tap:
 * a player who taps the next flask right away picks it at once, and can pour. Before, such a tap was dropped
 * without a sign for the gag's whole length, though nothing on screen moved. With Reduce Motion off, the
 * lock stays while the flask burps or flips.
 *
 * Real touches on the 3D scene. The setup move (8 L into 5 L, for the burp) is played through the debug hook;
 * it is not what is tested. The touch after the gag is made straight after the gag's touch, never waiting
 * for the scene. On a slow test machine it can come only after the gag is over: such a try proves nothing,
 * and is made again, at most TRIES times.
 */

const TRIES = 3;
/** Where each flask stands: on its pedestal (as in e2e/taps/players/08-three-jugs.ts). */
const X: Record<Flask, number> = { 0: -1.95, 1: 0, 2: 1.95 };
const place = (f: Flask): Vec3 => [X[f], 0.36, 0];
const POUR_INTO = 'Pour into…';

async function open(page: Page, reduce: boolean) {
  const level = LEVELS.find((l) => l.id === 'three-jugs')!;
  await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), 'Reduce Motion as asked').toBe(reduce);
  // The time of every finger lift on the page, in the page's own clock: a tap is acted on when the finger lifts.
  await page.evaluate(() => {
    const w = window as any;
    w.__lifts = [] as number[];
    document.addEventListener('pointerup', (e) => w.__lifts.push(e.timeStamp), true);
  });
  return { level, taps: new Taps(page, level, page.viewportSize()!) };
}

/** The screen point of each flask, read now (they stand still between moves). */
async function flaskPoints(taps: Taps): Promise<Record<Flask, Point>> {
  const out = {} as Record<Flask, Point>;
  for (const f of [0, 1, 2] as Flask[]) {
    const t = await taps.targetNear(place(f), { handler: 'onClick', within: 0.5 });
    expect(t, `flask ${f} listens on its pedestal`).toBeTruthy();
    out[f] = taps.middleOf(t!);
  }
  return out;
}

/** Touches these points one straight after the other, never waiting for the scene. Returns the lift times. */
async function tapRun(page: Page, points: Point[]): Promise<number[]> {
  const before = await page.evaluate(() => (window as any).__lifts.length as number);
  for (const p of points) await page.touchscreen.tap(p.x, p.y);
  await page.waitForFunction((n) => (window as any).__lifts.length >= n, before + points.length);
  return page.evaluate((n) => ((window as any).__lifts as number[]).slice(n), before);
}

interface Gag {
  name: string;
  /** How long the flask moves with Reduce Motion off. */
  ms: number;
  /** What the alchemist says: the sign that the gag played. */
  quip: string;
  /** Debug-hook moves that set the board up. */
  setup: { from: Flask; to: Flask }[];
  /** The touches that make the gag. */
  gag: Flask[];
  /** The pour tapped right after it. */
  next: { from: Flask; to: Flask };
}

const GAGS: Gag[] = [
  // A tap on the empty 3 L flask: it tips over and shakes. Then 8 L into 5 L.
  { name: 'a tap on an empty flask (it tips over)', ms: EMPTY_MS, quip: 'Nothing in it!', setup: [], gag: [2], next: { from: 0, to: 1 } },
  // After 8 L into 5 L: the 8 L flask picked, then the full 5 L tapped: it burps. Then 8 L into 3 L.
  { name: 'a pour into a full flask (it burps)', ms: BURP_MS, quip: "It's full!", setup: [{ from: 0, to: 1 }], gag: [0, 1], next: { from: 0, to: 2 } },
];

/** Back to the level's start through the game's own Restart button, and the setup moves played again. */
async function reset(page: Page, setup: Gag['setup']) {
  await page.evaluate(() => (document.querySelector('button[aria-label="Restart"]') as HTMLButtonElement).click());
  await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
  await waitIdle(page);
  for (const [i, m] of setup.entries()) await playMove(page, m, i + 1);
}

for (const g of GAGS) {
  test(`level 8, Reduce Motion on: after ${g.name}, the next tap is taken at once`, async ({ page, faults }) => {
    const { taps } = await open(page, true);
    for (const [i, m] of g.setup.entries()) await playMove(page, m, i + 1);
    const before = (await snapshot(page)).moves.length;
    const at = await flaskPoints(taps);
    const misses: number[] = [];
    // Every gag word on the page while a pour animates (after its first 0.2 s, while the scene redraws).
    await page.evaluate((words) => {
      const w = window as any;
      w.__wordsInPour = [] as string[];
      let since = -1;
      const look = () => {
        const busy = w.__riddle.getState().busy;
        since = busy ? (since < 0 ? performance.now() : since) : -1;
        if (busy && performance.now() - since > 200) {
          const text = document.body.innerText;
          for (const word of words) if (text.includes(word) && !w.__wordsInPour.includes(word)) w.__wordsInPour.push(word);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, ['plip…', 'BURP!', g.quip]);
    for (let tri = 1; ; tri++) {
      // The gag, then the next flask picked straight away.
      const lifts = await tapRun(page, [...g.gag.map((f) => at[f]), at[g.next.from]]);
      await expect(page.getByText(g.quip), 'the gag played').toBeVisible();
      const gap = lifts[lifts.length - 1] - lifts[lifts.length - 2];
      await expect(page.getByText(POUR_INTO), `the tap ${Math.round(gap)} ms after the gag picked the flask`).toBeVisible({ timeout: 5_000 });
      if (gap < g.ms) {
        // The case came up: the pick was taken while the gag, with Reduce Motion off, would still hold taps.
        await tapRun(page, [at[g.next.to]]);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, before + 1, { timeout: 10_000 });
        const s = await snapshot(page);
        expect(s.moves[s.moves.length - 1], 'the pour tapped right after the gag was made').toEqual(g.next);
        // The gag's words, the "plip…" still to come included, gave way to the pour.
        await waitIdle(page);
        expect(await page.evaluate(() => (window as any).__wordsInPour), 'words of the gag shown while the pour animated').toEqual([]);
        break;
      }
      misses.push(Math.round(gap));
      if (tri === TRIES) expect(misses, `the tap after the gag came within ${g.ms} ms of it, in ${TRIES} tries`).toEqual([]);
      await page.waitForTimeout(g.ms + 1500);
      await reset(page, g.setup);
    }
    if (misses.length) test.info().annotations.push({ type: 'tries that came too late', description: misses.join(' ms; ') + ' ms' });
    expectClean(faults);
  });

  test(`level 8, Reduce Motion off: while ${g.name} moves the flask, a tap is not taken`, async ({ page, faults }) => {
    const { taps } = await open(page, false);
    for (const [i, m] of g.setup.entries()) await playMove(page, m, i + 1);
    const before = (await snapshot(page)).moves.length;
    const at = await flaskPoints(taps);
    const misses: number[] = [];
    for (let tri = 1; ; tri++) {
      const lifts = await tapRun(page, [...g.gag.map((f) => at[f]), at[g.next.from]]);
      await expect(page.getByText(g.quip), 'the gag played').toBeVisible();
      const gap = lifts[lifts.length - 1] - lifts[lifts.length - 2];
      // Past the gag's end, and a little more.
      await page.waitForTimeout(Math.max(0, g.ms - gap) + 400);
      if (gap < g.ms) {
        // The tap came while the flask still moved: it was not taken, and nothing waits to be taken.
        await expect(page.getByText(POUR_INTO)).toHaveCount(0);
        expect((await snapshot(page)).moves.length, 'no move').toBe(before);
        // Once the gag is over, the same tap is taken as usual.
        await tapRun(page, [at[g.next.from]]);
        await expect(page.getByText(POUR_INTO)).toBeVisible({ timeout: 5_000 });
        await tapRun(page, [at[g.next.to]]);
        await page.waitForFunction((n) => window.__riddle!.getState().moves.length === n, before + 1, { timeout: 10_000 });
        const s = await snapshot(page);
        expect(s.moves[s.moves.length - 1]).toEqual(g.next);
        break;
      }
      misses.push(Math.round(gap));
      if (tri === TRIES) expect(misses, `the tap after the gag came within ${g.ms} ms of it, in ${TRIES} tries`).toEqual([]);
      await page.waitForTimeout(1500);
      await reset(page, g.setup);
    }
    if (misses.length) test.info().annotations.push({ type: 'tries that came too late', description: misses.join(' ms; ') + ' ms' });
    expectClean(faults);
  });
}
