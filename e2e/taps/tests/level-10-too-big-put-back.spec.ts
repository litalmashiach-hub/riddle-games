import type { Page } from '@playwright/test';
import { LEVELS } from '../../levels';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Vec3 } from '../harness';

/**
 * Level 10: the "too big" gag, and what comes after it. Real touches on the 3D scene (docs/real-tap-tests.md); the one
 * setup move (the smallest cog to the second pillar) is played through the debug hook, and is not what is tested.
 *
 * A lifted cog tapped onto a smaller one plays a gag: it glides over, squashes the small cog, boings and flies back to
 * hover, still lifted, over its own pillar. The gag was kept on after it ended, until the next move or restart, and
 * the cog's path played it whenever anything about the cog changed. So:
 * - a tap on the cog's own pillar, to put it back, played the whole gag again (the cog flew to the small cog and back)
 *   and then left it hovering at lift height, though it was no longer lifted;
 * - the next real move's cog did not lift, glide and drop: the gag's path was swapped, a frame later, for the short
 *   low hop of an undo, so the cog skimmed across at half height.
 * Now the gag ends when its time is up, or at once when the cog is put back or moved.
 *
 * Judged by where the cog is, read in the page's own frames, never by how long anything took.
 */

const level = LEVELS.find((l) => l.id === 'four-pillar-tower')!;

// From levels/10-four-pillar-tower/src/Scene.tsx: pillar places (PX), the lowest cog (BASE), one cog's height (T) and
// where a lifted cog hovers (LIFT).
const PX = [-3.75, -1.25, 1.25, 3.75];
const BASE = 0.46;
const T = 0.24;
const LIFT = BASE + 6 * T + 0.62;
const NAME = ['the first pillar', 'the second pillar', 'the third pillar', 'the fourth pillar'];
/** The gag's length in the level (BONK_MS): glide, drop, bounce and fly back. */
const GAG_MS = 300 + 170 + 420 + 340;

/** The setup move: the smallest cog onto the second pillar. The next cog of the first pillar is then too big for it. */
const SETUP = { from: 0, to: 1 };
/** Where the cog tried on the smallest one (the second smallest, on top of the first pillar after the setup) rests: four cogs under it. */
const HOME: Vec3 = [PX[0], BASE + 4 * T, 0];

/** As in level-10-long-frame.spec.ts: three.js lays the scene out each frame, but draws nothing, so frames come fast. */
const NO_DRAWING = () => {
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext] as any[]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
      if (typeof C.prototype[name] === 'function') C.prototype[name] = function () {};
    }
  }
};

async function open(page: Page) {
  await page.addInitScript(NO_DRAWING);
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new Taps(page, level, page.viewportSize()!);
  await page.evaluate((m) => window.__riddle!.getState().play(m), SETUP);
  await waitIdle(page);
  const cog = await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 });
  expect(cog, 'the second smallest cog rests on top of the first pillar').toBeTruthy();
  return { taps, cog: cog!.uuid };
}

/** One real tap on the middle of a pillar as drawn (pillars stand still). */
async function tapPillar(taps: Taps, p: number) {
  const pillar = await taps.targetNear([PX[p], 0, 0], { handler: 'onClick', within: 0.3 });
  expect(pillar, `${NAME[p]} listens`).toBeTruthy();
  await taps.tapTarget(pillar!, NAME[p]);
}

/** Starts reading where the cog is in every frame the page draws. */
async function track(page: Page, uuid: string) {
  await page.evaluate((u) => {
    const w = window as any;
    w.__track = [] as Vec3[];
    w.__tracking = true;
    const where = () => (w.__taps.beside ? w.__taps.beside(u)?.world : w.__taps.targets().find((t: any) => t.uuid === u)?.world);
    const tick = () => {
      if (!w.__tracking) return;
      const p = where();
      if (p) w.__track.push(p);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, uuid);
}

/** Waits until the cog has stood still for a second, stops reading, and gives every place it was seen in. */
async function untilStill(page: Page): Promise<{ path: Vec3[]; rest: Vec3 }> {
  const end = Date.now() + 20_000;
  let seen = 0;
  let since = Date.now();
  let last: Vec3 | null = null;
  while (Date.now() < end) {
    await page.waitForTimeout(100);
    const { n, p } = await page.evaluate(() => {
      const t = (window as any).__track as Vec3[];
      return { n: t.length, p: t[t.length - 1] ?? null };
    });
    const moved = !last || !p || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 0.002;
    if (moved || n === seen) {
      last = p;
      since = Date.now();
    }
    seen = n;
    if (Date.now() - since >= 1000 && !(await page.evaluate(() => window.__riddle!.getState().busy))) break;
  }
  const path = await page.evaluate(() => {
    const w = window as any;
    w.__tracking = false;
    return w.__track as Vec3[];
  });
  expect(path.length, 'the cog was seen in the page frames').toBeGreaterThan(0);
  return { path, rest: path[path.length - 1] };
}

const near = (a: Vec3, b: Vec3, within = 0.03) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < within;
const r2 = (p: Vec3) => JSON.stringify(p.map((n) => Math.round(n * 100) / 100));

/** Lifts the cog by a tap on the first pillar, then taps the second, where the smallest cog sits: the gag. */
async function tooBig(taps: Taps, uuid: string) {
  const page = taps.page;
  await track(page, uuid);
  await tapPillar(taps, 0);
  const lift = await untilStill(page);
  expect(near(lift.rest, [PX[0], LIFT, 0]), `a tap on ${NAME[0]} lifts its top cog (at ${r2(lift.rest)})`).toBe(true);

  await track(page, uuid);
  await tapPillar(taps, 1);
  const gag = await untilStill(page);
  const farthest = Math.max(...gag.path.map((p) => p[0]));
  expect(farthest, `the gag played: the cog flew over to ${NAME[1]}`).toBeGreaterThan(PX[1] - 0.05);
  expect(near(gag.rest, [PX[0], LIFT, 0]), `after the gag the cog hovers, still lifted, over ${NAME[0]} (at ${r2(gag.rest)})`).toBe(true);
  // Taps are not taken while the gag plays (a little longer than it moves): make sure that time is over.
  await page.waitForTimeout(GAG_MS);
}

test('level 10: after the "too big" gag, a tap on the cog\'s own pillar sets it down there, with no second gag', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the cog path, not the layout');
  const { taps, cog } = await open(page);
  await tooBig(taps, cog);

  await track(page, cog);
  await tapPillar(taps, 0);
  const back = await untilStill(page);
  const farthest = Math.max(...back.path.map((p) => Math.abs(p[0] - PX[0])));
  testInfo.annotations.push({ type: 'put back', description: `farthest from ${NAME[0]}: ${farthest.toFixed(2)}; came to rest at ${r2(back.rest)}` });
  expect(farthest, `put back, the cog stays over ${NAME[0]}: it does not fly to ${NAME[1]} again`).toBeLessThan(0.05);
  expect(near(back.rest, HOME), `put back, the cog rests on ${NAME[0]} at ${r2(HOME)}, not hovering (it is at ${r2(back.rest)})`).toBe(true);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'no move was made').toBe(1);
});

test('level 10: after the "too big" gag, the next move\'s cog glides over at lift height and drops onto its pillar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the cog path, not the layout');
  const { taps, cog } = await open(page);
  await tooBig(taps, cog);

  // Still lifted after the gag: a tap on the empty third pillar moves it there.
  await track(page, cog);
  await tapPillar(taps, 2);
  const move = await untilStill(page);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), `the cog was moved to ${NAME[2]}`).toBe(2);
  // Halfway across (over the second pillar, where the smallest cog sits), a glide is at lift height or above; the
  // undo's low hop that took its place was more than half a metre lower.
  const mid = (PX[0] + PX[2]) / 2;
  const crossing = move.path.filter((p) => Math.abs(p[0] - mid) < 0.6);
  expect(crossing.length, 'the cog was seen halfway across').toBeGreaterThan(0);
  const lowest = Math.min(...crossing.map((p) => p[1]));
  testInfo.annotations.push({ type: 'next move', description: `lowest halfway across: ${lowest.toFixed(2)} (lift height ${LIFT.toFixed(2)}); came to rest at ${r2(move.rest)}` });
  expect(lowest, `halfway across, the cog flies at lift height (${LIFT.toFixed(2)}) or above`).toBeGreaterThan(LIFT - 0.05);
  expect(near(move.rest, [PX[2], BASE, 0]), `the cog rests on the floor of ${NAME[2]} (it is at ${r2(move.rest)})`).toBe(true);
});

/**
 * The gag's comic word ("BONK!", "BOING!", "SQUISH!" or "OOF!", BonkFx.tsx) pops at the impact and goes a second
 * later, 1.47 s after the tap that tried the cog. Taps are taken again from 1.29 s. A put-back or a move in that gap
 * ended the gag before the word's time was up, and ending it took the word's "go away" timer with it: the word stayed,
 * dropped to the bottom of the screen, until the next gag. Taps during the gag are dropped without a sound, so a player
 * who keeps tapping lands right in that gap.
 *
 * Judged by the page's own frames: when the word shows and goes, where it is drawn, and in which frame the tap was
 * taken (the cog leaves its hover over its own pillar, or a move is counted). A tap taken after the word's time was
 * up tests nothing, so the gag is tried again, after a tap on Restart, up to four times.
 */
const WORDS = ['BONK!', 'BOING!', 'SQUISH!', 'OOF!'];
/** The word's time on screen (BonkFx.tsx), and slack for a slow frame. */
const WORD_MS = 1000;
const SLACK_MS = 250;
/** Just short of the time taps open again after the gag (1.29 s), from the gag's tap. */
const TAPS_SOON_MS = 1200;

/** Starts watching, in every frame: the comic word (shown or not, and where its middle is), and when the tap was taken. */
async function watchWord(page: Page, uuid: string, how: 'put back' | 'move') {
  await page.evaluate(
    ({ u, words, homeX, lift, how }) => {
      const w = window as any;
      const moves0 = w.__riddle.getState().moves.length;
      const since = performance.now();
      const seen: { t: number; on: boolean; x: number; y: number }[] = [];
      w.__word = { seen, taken: 0 };
      let last: { on: boolean; x: number; y: number } = { on: false, x: 0, y: 0 };
      let hovered = false;
      const tick = () => {
        if (!w.__word || w.__word.seen !== seen) return;
        const now = performance.now();
        const el = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && words.includes((d.textContent ?? '').trim()));
        const r = el?.getBoundingClientRect();
        const on = !!r && r.width > 0 && getComputedStyle(el!).visibility !== 'hidden';
        const x = on ? r!.left + r!.width / 2 : 0;
        const y = on ? r!.top + r!.height / 2 : 0;
        if (on !== last.on || Math.hypot(x - last.x, y - last.y) > 2) seen.push({ t: now, on, x, y });
        last = { on, x, y };
        if (!w.__word.taken) {
          if (how === 'move') {
            if (w.__riddle.getState().moves.length > moves0) w.__word.taken = now;
          } else {
            // The gag flies the cog back to hover at lift height over its own pillar; put back, it leaves that spot
            // (rising a little first, then sinking).
            const p = w.__taps.targets().find((t: any) => t.uuid === u)?.world;
            const home = !!p && Math.abs(p[0] - homeX) < 0.01;
            if (home && now - since > 900 && Math.abs(p[1] - lift) < 0.005) hovered = true;
            else if (hovered && p && Math.abs(p[1] - lift) > 0.02) w.__word.taken = now;
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { u: uuid, words: WORDS, homeX: PX[0], lift: LIFT, how },
  );
}

interface WordRun {
  /** Times from the tap that tried the cog, in ms. */
  tookAt: number;
  wordOn: number | null;
  /** When it went for good, or null if it is still on screen. */
  wordOff: number | null;
  /** How far the word's middle strayed from where it popped, in px, while it showed. */
  strayed: number;
  /** Whether a word is on screen at the end, a few seconds after the gag. */
  stillOn: boolean;
}

/**
 * Lifts the cog, tries it on the smallest one, then keeps tapping (its own pillar to put it back, or the empty third
 * one to move it) until a tap is taken, and watches the word for three more seconds.
 */
async function gagThenTap(taps: Taps, uuid: string, how: 'put back' | 'move'): Promise<WordRun> {
  const page = taps.page;
  await track(page, uuid);
  await tapPillar(taps, 0);
  const lift = await untilStill(page);
  expect(near(lift.rest, [PX[0], LIFT, 0]), `a tap on ${NAME[0]} lifts its top cog (at ${r2(lift.rest)})`).toBe(true);

  const target = how === 'move' ? 2 : 0;
  const pillar = (p: number) => taps.targetNear([PX[p], 0, 0], { handler: 'onClick', within: 0.3 });
  const gagAt = taps.middleOf((await pillar(1))!);
  const tapAt = taps.middleOf((await pillar(target))!);

  await watchWord(page, uuid, how);
  const t0 = await page.evaluate(() => performance.now());
  await page.touchscreen.tap(gagAt.x, gagAt.y);
  // Taps open again 1.29 s after the gag's tap: start just before, and keep on until one is taken.
  await page.waitForFunction(({ t, ms }) => performance.now() - t > ms, { t: t0, ms: TAPS_SOON_MS }, { polling: 'raf' });
  // One tap at a time, and a look two frames later: a second tap on the cog's own pillar would lift it again.
  for (let i = 0; i < 60; i++) {
    await page.touchscreen.tap(tapAt.x, tapAt.y);
    await page.waitForTimeout(40);
    if (await page.evaluate(() => (window as any).__word.taken)) break;
  }
  await page.waitForTimeout(3000);
  const run = await page.evaluate((t) => {
    const w = (window as any).__word as { seen: { t: number; on: boolean; x: number; y: number }[]; taken: number };
    (window as any).__word = null;
    const on = w.seen.find((s) => s.on);
    const last = w.seen[w.seen.length - 1];
    // Gone for good: the last change, if it hid the word (a word that is moved can blink off for a frame).
    const off = on && last && !last.on ? last : undefined;
    const shown = on ? w.seen.filter((s) => s.t >= on.t && s.on) : [];
    const strayed = on ? Math.max(0, ...shown.map((s) => Math.hypot(s.x - on.x, s.y - on.y))) : 0;
    return {
      tookAt: w.taken ? w.taken - t : -1,
      wordOn: on ? on.t - t : null,
      wordOff: off ? off.t - t : null,
      strayed,
      stillOn: !!last?.on,
    };
  }, t0);
  return run;
}

for (const how of ['put back', 'move'] as const) {
  test(`level 10: a ${how === 'move' ? 'move' : 'put-back'} right as taps reopen after the "too big" gag lets the comic word go on time`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one screen size is enough: the fault is in the gag timing, not the layout');
    const { taps, cog } = await open(page);
    const restart = page.getByRole('button', { name: 'Restart', exact: true }).filter({ visible: true });
    let run: WordRun | null = null;
    const tries: string[] = [];
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (attempt > 1) {
        // Back to the start, then the same setup move, so the same gag can be tried again.
        await restart.tap();
        await waitIdle(page);
        await page.evaluate((m) => window.__riddle!.getState().play(m), SETUP);
        await waitIdle(page);
        expect(await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 }), 'the second smallest cog rests on top of the first pillar again').toBeTruthy();
      }
      const r = await gagThenTap(taps, cog, how);
      tries.push(`try ${attempt}: tap taken at ${Math.round(r.tookAt)} ms, word on ${r.wordOn === null ? '-' : `${Math.round(r.wordOn)} ms`}, off ${r.wordOff === null ? 'never' : `${Math.round(r.wordOff)} ms`}, strayed ${Math.round(r.strayed)} px`);
      expect(r.tookAt, `the ${how === 'move' ? 'move' : 'put-back'} tap was taken`).toBeGreaterThan(0);
      expect(r.wordOn, 'the gag showed its comic word').not.toBeNull();
      // In the gap: taken before the word's own time was up.
      if (r.tookAt < r.wordOn! + WORD_MS) {
        run = r;
        break;
      }
    }
    testInfo.annotations.push({ type: 'word', description: tries.join('; ') });
    expect(run, `a tap was taken before the word's time was up (${tries.join('; ')})`).not.toBeNull();
    const r = run!;
    expect(r.wordOff, `the word goes, though the gag was ended early by the ${how} (${tries.join('; ')})`).not.toBeNull();
    expect(r.wordOff! - r.wordOn!, 'the word shows for its own second, no longer').toBeLessThan(WORD_MS + SLACK_MS);
    expect(r.strayed, 'the word stays where it popped, by the squashed cog, while it shows').toBeLessThan(12);
    expect(r.stillOn, 'no word is left on screen').toBe(false);
    if (how === 'move') expect(await page.evaluate(() => window.__riddle!.getState().moves.length), `the cog was moved to ${NAME[2]}`).toBe(2);
    else expect(await taps.targetNear(HOME, { handler: 'onClick', within: 0.05 }), `put back, the cog rests on ${NAME[0]}`).toBeTruthy();
  });
}
