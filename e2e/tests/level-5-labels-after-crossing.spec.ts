import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { crossingMinutes, EXPLORERS, MINUTES, NAMES, type Explorer, type Move } from '../../levels/05-bridge-and-torch/src/rules';
import { expect, expectClean, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 5 (Bridge and Torch): a name label takes a tap as soon as its explorer's crossing is over.
 *
 * Up to the first update after launch, the game stayed locked for 3.4 s after every crossing, as long as Grandpa
 * Mo's walk, and the labels let every touch through to the scene for as long. After Pip's 1-minute walk the labels
 * stood still for 1.5 s before they took taps again, and a tap on one reached the scene behind it and picked nobody
 * (2 of 24 label taps at the small iPhone size, in a recheck of the launch version).
 *
 * Here each crossing is played through the debug hook, and the label of an explorer on the torch's side is touched
 * the moment the walkers are off the bridge and the labels have stood still for two drawn frames: no waiting until
 * the game says the labels are on, as the newcomer test does (level-5-newcomer.spec.ts). The touch must reach that
 * label, and pick that explorer. A second touch, once everything is at rest, puts them back.
 * The touches are sent raw (Chromium's own touch events), as Playwright's tap here can take over a second.
 */

const level = LEVELS.find((l) => l.id === 'bridge-and-torch')!;
const spoken = (e: Explorer) => `${NAMES[e]}, ${MINUTES[e]} ${MINUTES[e] === 1 ? 'minute' : 'minutes'}`;
const label = (page: Page, e: Explorer) => page.getByRole('button', { name: spoken(e), exact: true });
/** How long the scene draws a crossing (Scene.tsx): a step to the bridge, the walk at the slower one's pace, a step off. */
const crossingMs = (m: Move) => 450 + 800 + crossingMinutes(m) * 170 + 450;
/** Grandpa Mo's crossing, the longest: how long the game used to lock after every crossing. */
const MO_MS = crossingMs({ walkers: ['mo'] });

async function open(page: Page) {
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 4).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  for (const e of EXPLORERS) await expect(label(page, e)).toBeVisible();
  // What each touch reached first, and what the game did then.
  await page.evaluate(() => {
    const w = window as any;
    w.__touched = [];
    window.addEventListener(
      'pointerdown',
      (ev) => {
        const t = ev.target as Element;
        w.__touched.push({ label: t.closest?.('button[aria-label]')?.getAttribute('aria-label') ?? null, tag: t.tagName, busy: window.__riddle!.getState().busy, at: performance.now() });
      },
      { capture: true },
    );
  });
}

const picked = (page: Page) =>
  Promise.all(EXPLORERS.map(async (e) => ((await label(page, e).getAttribute('aria-pressed')) === 'true' ? e : null))).then((l) => l.filter(Boolean));

/** Plays `move` through the debug hook, and returns the page's time when it was played. */
async function play(page: Page, move: Move): Promise<number> {
  await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { timeout: 30_000 });
  return page.evaluate((m) => {
    const w = window as any;
    const at = performance.now();
    // When the game takes taps again after this crossing.
    w.__freeAt = null;
    const stop = (window.__riddle as any).subscribe((now: { busy: boolean }) => {
      if (!now.busy) {
        w.__freeAt = performance.now();
        stop();
      }
    });
    window.__riddle!.getState().play(m);
    return at;
  }, move);
}

/** `e`'s drawn label once the crossing played at `since` is over and every label has stood still for two drawn frames. */
async function stillPill(page: Page, e: Explorer, since: number, walk: number) {
  const name = spoken(e);
  const names = EXPLORERS.map(spoken);
  const found = await page.waitForFunction(
    ({ name, names, since, walk }) => {
      const w = window as unknown as { __still?: { key: string; frames: number } };
      if (performance.now() < since + walk) return false;
      const boxes = names.map((n) => document.querySelector(`button[aria-label="${n}"] > div`)?.getBoundingClientRect());
      if (boxes.some((r) => !r || r.width === 0)) return false;
      const key = JSON.stringify(boxes.map((r) => [Math.round(r!.x), Math.round(r!.y)]));
      if (w.__still?.key !== key) {
        w.__still = { key, frames: 1 };
        return false;
      }
      if (++w.__still.frames < 2) return false;
      const r = document.querySelector(`button[aria-label="${name}"] > div`)!.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    { name, names, since, walk },
    { polling: 'raf', timeout: 30_000 },
  );
  return (await found.jsonValue()) as { x: number; y: number };
}

/** `e`'s drawn label once `from` ms have passed since `since` and that label has stood still for two drawn frames. */
async function stillOne(page: Page, e: Explorer, since: number, from: number) {
  const found = await page.waitForFunction(
    ({ name, since, from }) => {
      const w = window as unknown as { __one?: { key: string; frames: number } };
      if (performance.now() < since + from) return false;
      const r = document.querySelector(`button[aria-label="${name}"] > div`)?.getBoundingClientRect();
      if (!r || r.width === 0) return false;
      const key = `${Math.round(r.x)},${Math.round(r.y)}`;
      if (w.__one?.key !== key) {
        w.__one = { key, frames: 1 };
        return false;
      }
      if (++w.__one.frames < 2) return false;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    { name: spoken(e), since, from },
    { polling: 'raf', timeout: 30_000 },
  );
  return (await found.jsonValue()) as { x: number; y: number };
}

async function touch(page: Page, x: number, y: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test.describe('level 5: a label takes a tap as soon as its crossing is over', () => {
  test('after each crossing of a win, a touch on a waiting explorer\'s label picks them', async ({ page, faults }, testInfo) => {
    await open(page);
    // Each crossing, then whose label is touched: an explorer on the torch's side once it is over.
    const steps: [Move, Explorer][] = [
      [{ walkers: ['pip', 'juno'] }, 'pip'],
      [{ walkers: ['pip'] }, 'pip'],
      [{ walkers: ['bram', 'mo'] }, 'mo'],
      [{ walkers: ['juno'] }, 'juno'],
    ];
    for (const [i, [move, who]] of steps.entries()) {
      const where = `after crossing ${i + 1} (${move.walkers.map((w) => NAMES[w]).join(' and ')}, ${crossingMs(move)} ms)`;
      const since = await play(page, move);
      const at = await stillPill(page, who, since, crossingMs(move));
      const before = await page.evaluate(() => (window as any).__touched.length as number);
      await touch(page, at.x, at.y);
      await expect.poll(() => page.evaluate(() => (window as any).__touched.length as number)).toBeGreaterThan(before);
      const seen = await page.evaluate((n) => (window as any).__touched[n] as { label: string | null; tag: string; busy: boolean; at: number }, before);
      let got: string[] = [];
      try {
        await expect.poll(async () => (got = (await picked(page)) as string[]), { timeout: 10_000 }).toEqual([who]);
      } catch {
        /* reported below */
      }
      const ms = Math.round(seen.at - since);
      const freeAt = await page.evaluate(() => (window as any).__freeAt as number | null);
      const free = freeAt == null ? null : Math.round(freeAt - since);
      testInfo.annotations.push({ type: 'label tap', description: JSON.stringify({ size: testInfo.project.name, crossing: i + 1, who, ms, free, lockedAtTouch: seen.busy, reached: seen.label ?? seen.tag, picked: got }) });
      // The game takes taps again once the walkers are off the bridge, not after Grandpa Mo's 3.4 s walk. A timer on a
      // slow page can fire late, but by far less than the 1.4 s or more that the shorter crossings save here.
      if (crossingMs(move) < MO_MS) {
        expect.soft(free, `${where}: the game took taps again ${free} ms after the crossing began, before Grandpa Mo's walk would have ended`).toBeLessThan(MO_MS);
      }
      expect.soft(seen.label, `${where}: the touch on ${NAMES[who]}'s label ${ms} ms after the crossing began reached that label`).toBe(spoken(who));
      expect.soft(got, `${where}: the touch on ${NAMES[who]}'s label picked them`).toEqual([who]);
      // Put back whoever was picked, at rest, so that the next crossing is the one planned.
      if (got.length) await page.waitForTimeout(600);
      for (const e of got as Explorer[]) {
        await label(page, e).focus();
        await label(page, e).press('Enter');
        await page.waitForTimeout(500);
      }
      await expect.poll(() => picked(page)).toEqual([]);
    }
    expectClean(faults);
  });

  test('a touch on a label that stands still while the game is still busy with a crossing picks them when it is over', async ({ page, faults }, testInfo) => {
    await open(page);
    // Each crossing; whose label is touched; from when on (ms after the crossing began), once that label stands still.
    // Pip's label the moment his walk is over; Bram's while Pip walks back to him; Juno's while Bram and Grandpa Mo
    // walk over to her. The last two are touched in the lock: the tap is held, and picks once the walk is over.
    const steps: [Move, Explorer, number][] = [
      [{ walkers: ['pip', 'juno'] }, 'pip', crossingMs({ walkers: ['pip', 'juno'] })],
      [{ walkers: ['pip'] }, 'bram', 600],
      [{ walkers: ['bram', 'mo'] }, 'juno', 600],
    ];
    for (const [i, [move, who, from]] of steps.entries()) {
      const where = `crossing ${i + 1} (${move.walkers.map((w) => NAMES[w]).join(' and ')}, ${crossingMs(move)} ms)`;
      const since = await play(page, move);
      const at = await stillOne(page, who, since, from);
      const before = await page.evaluate(() => (window as any).__touched.length as number);
      await touch(page, at.x, at.y);
      await expect.poll(() => page.evaluate(() => (window as any).__touched.length as number)).toBeGreaterThan(before);
      const seen = await page.evaluate((n) => (window as any).__touched[n] as { label: string | null; tag: string; busy: boolean; at: number }, before);
      let got: string[] = [];
      try {
        await expect.poll(async () => (got = (await picked(page)) as string[]), { timeout: 10_000 }).toEqual([who]);
      } catch {
        /* reported below */
      }
      const ms = Math.round(seen.at - since);
      testInfo.annotations.push({ type: 'label tap in lock', description: JSON.stringify({ size: testInfo.project.name, crossing: i + 1, who, ms, lockedAtTouch: seen.busy, reached: seen.label ?? seen.tag, picked: got }) });
      expect.soft(seen.label, `${where}: the touch on ${NAMES[who]}'s still label ${ms} ms after the crossing began reached that label`).toBe(spoken(who));
      expect.soft(got, `${where}: the touch on ${NAMES[who]}'s still label picked them`).toEqual([who]);
      await page.waitForFunction(() => !window.__riddle!.getState().busy, undefined, { timeout: 30_000 });
      if (got.length) await page.waitForTimeout(600);
      for (const e of got as Explorer[]) {
        await label(page, e).focus();
        await label(page, e).press('Enter');
        await page.waitForTimeout(500);
      }
      await expect.poll(() => picked(page)).toEqual([]);
    }
    expectClean(faults);
  });
});
