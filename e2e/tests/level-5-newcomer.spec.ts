import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY, textFaults } from '../textFit';
import { EXPLORERS, MINUTES, NAMES, type Explorer, type Move } from '../../levels/05-bridge-and-torch/src/rules';
import { closeHint, expect, expectClean, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 5 (Bridge and Torch) as a newcomer meets it (reports of the newcomer play-test):
 *  - a tap on an explorer's name label picks that explorer, on both banks, as a tap on the body does. From the
 *    phone's camera Bram stands behind Juno and the tent, so the label is what a player can aim at;
 *  - the refusal note and the hint cover no label, the hint also at the largest text size after every crossing,
 *    where it rests a few pixels apart from the labels and the "Pick" button;
 *  - the rules card points at the torch, not the crossings, and the loss card says how long the walk took,
 *    and both fit, at the standard text size and at the largest, at each iPhone size.
 * Every tap here is a touch on the screen, not a click made by script.
 */

const level = LEVELS.find((l) => l.id === 'bridge-and-torch')!;

/** The least room the hint keeps from a scene button above or below it, in CSS pixels (apps/web/src/hintPlace.ts, BUTTON_ROOM). */
const BUTTON_ROOM = 3;
const spoken = (e: Explorer) => `${NAMES[e]}, ${MINUTES[e]} ${MINUTES[e] === 1 ? 'minute' : 'minutes'}`;
const label = (page: Page, e: Explorer) => page.getByRole('button', { name: spoken(e), exact: true });

async function open(page: Page) {
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 4).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  for (const e of EXPLORERS) await expect(label(page, e)).toBeVisible();
}

type Box = { x: number; y: number; width: number; height: number };

/**
 * Each drawn label (the pill inside the button) on the screen, once every label takes taps and none has moved for
 * a while. Two things are waited on, both read from the page on its own drawn frames (not on a timer):
 *  - every label's button is switched on. Up to the first update after launch the game switched the labels off
 *    while someone walked, and back on when the walk was over; each label is its own little page root, redrawn in
 *    its own turn, so on a slow page a label could sit still, looking ready, while its button still let a touch
 *    through to the scene behind it. Now they stay on while the level is played (level-5-labels-after-crossing.spec.ts);
 *  - no label has moved for 4 drawn frames and 300 ms. Two readings 250 ms apart are not enough: on a page that
 *    draws under 4 frames a second they can be two readings of one frame while someone still walks back.
 * The same wait as level 9 and 11's (level-9-11-newcomer.spec.ts).
 */
async function settledPills(page: Page): Promise<Record<Explorer, Box>> {
  const names = Object.fromEntries(EXPLORERS.map((e) => [e, spoken(e)]));
  const token = `${Date.now()}-${Math.random()}`;
  const found = await page
    .waitForFunction(
      ({ names, token }) => {
        const w = window as unknown as { __pillsAtRest?: { token: string; key: string; since: number; frames: number } };
        const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
        for (const [e, name] of Object.entries(names)) {
          const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
          const pill = button?.querySelector(':scope > div');
          if (!button || !pill || button.disabled || getComputedStyle(button).pointerEvents === 'none') return false;
          const r = pill.getBoundingClientRect();
          if (r.width === 0) return false;
          out[e] = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
        }
        const key = JSON.stringify(out);
        const now = performance.now();
        const seen = w.__pillsAtRest;
        if (!seen || seen.token !== token || seen.key !== key) {
          w.__pillsAtRest = { token, key, since: now, frames: 1 };
          return false;
        }
        seen.frames += 1;
        return seen.frames >= 4 && now - seen.since >= 300 ? out : false;
      },
      { names, token },
      { polling: 'raf', timeout: 30_000 },
    )
    .catch(async (err: Error) => {
      // Say which labels kept the test waiting, not only that the time ran out.
      const off = await page.evaluate(
        (names) =>
          Object.values(names).filter((name) => {
            const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
            return !button || button.disabled || getComputedStyle(button).pointerEvents === 'none';
          }),
        names,
      );
      throw new Error(off.length ? `these name labels take no taps after 30 s: ${off.join('; ')}` : `the name labels did not come to rest in 30 s (${err.message})`);
    });
  return (await found.jsonValue()) as Record<Explorer, Box>;
}

const picked = (page: Page) =>
  Promise.all(EXPLORERS.map(async (e) => ((await label(page, e).getAttribute('aria-pressed')) === 'true' ? e : null))).then((l) => l.filter(Boolean));

/** Taps the middle of `e`'s drawn label, then expects `want` picked, exactly. */
async function tapLabel(page: Page, e: Explorer, want: Explorer[], where: string) {
  const pill = (await settledPills(page))[e];
  await page.touchscreen.tap(pill.x + pill.width / 2, pill.y + pill.height / 2);
  await expect.poll(() => picked(page), { message: `${where}: a tap on ${NAMES[e]}'s label leaves [${want.join(', ')}] picked` }).toEqual(want);
  // Past the scene's guard against a double tap (450 ms), so the next tap on the same label counts.
  await page.waitForTimeout(500);
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe('level 5: the name labels', () => {
  test('a tap on each label picks that explorer on the start bank, and a second tap puts them back', async ({ page, faults }) => {
    await open(page);
    for (const e of EXPLORERS) {
      await tapLabel(page, e, [e], 'start bank');
      await tapLabel(page, e, [], 'start bank');
    }
    // Two at once, and the bridge's limit still holds: a third label tap is refused.
    await tapLabel(page, 'bram', ['bram'], 'start bank');
    await tapLabel(page, 'juno', ['juno', 'bram'], 'start bank');
    await tapLabel(page, 'mo', ['juno', 'bram'], 'start bank');
    await expect(page.getByText('Only two fit on the bridge')).toBeVisible();
    // The labels picked Bram and Juno; the Cross button sends them.
    await page.getByRole('button', { name: /^Cross, 5 minutes/ }).tap();
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1 && !window.__riddle!.getState().busy, null, { timeout: 30_000 });
    expectClean(faults);
  });

  test('a tap on each label picks that explorer on the far bank', async ({ page, faults }) => {
    await open(page);
    // Pip and Juno over: both wait on the far bank with the torch.
    await playMove(page, { walkers: ['pip', 'juno'] } satisfies Move, 1);
    for (const e of ['pip', 'juno'] as const) {
      await tapLabel(page, e, [e], 'far bank');
      await tapLabel(page, e, [], 'far bank');
    }
    // Pip back, then Bram and Grandpa Mo over: Juno now stands in front of Bram, as the newcomer saw it.
    await playMove(page, { walkers: ['pip'] } satisfies Move, 2);
    await playMove(page, { walkers: ['bram', 'mo'] } satisfies Move, 3);
    for (const e of ['juno', 'bram', 'mo'] as const) {
      await tapLabel(page, e, [e], 'far bank');
      await tapLabel(page, e, [], 'far bank');
    }
    expectClean(faults);
  });

  test('the Cross button says when a crossing would take longer than the torch has left', async ({ page, faults }) => {
    await open(page);
    // A crossing the torch has time for carries no warning.
    await tapLabel(page, 'pip', ['pip'], 'start bank');
    const fine = page.getByRole('button', { name: 'Cross, 1 minute', exact: true });
    await expect(fine).toBeVisible();
    await expect(fine).not.toContainText('too long');
    await tapLabel(page, 'pip', [], 'start bank');
    // Pip walks Juno and Bram over: 9 minutes gone, and Grandpa Mo (10 minutes) still waits. 19 is more than 17.
    const plan: Move[] = [{ walkers: ['pip', 'juno'] }, { walkers: ['pip'] }, { walkers: ['pip', 'bram'] }, { walkers: ['pip'] }];
    for (const [i, m] of plan.entries()) await playMove(page, m, i + 1);
    await tapLabel(page, 'mo', ['mo'], 'start bank, 9 minutes gone');
    await tapLabel(page, 'pip', ['pip', 'mo'], 'start bank, 9 minutes gone');
    const cross = page.getByRole('button', { name: 'Cross, 10 minutes, too long: more than the torch has left', exact: true });
    await expect(cross).toBeVisible();
    await expect(cross).toContainText('10 min ⚠ too long');
    await expect(cross).toBeInViewport({ ratio: 1 });
    // The longer words stay on one line, and cover no name label and not the torch clock.
    const button = (await cross.boundingBox())!;
    expect(button.height, 'the button keeps to one line').toBeLessThan(60);
    const pills = await settledPills(page);
    for (const e of EXPLORERS) expect(overlaps(button, pills[e]), `the Cross button covers ${NAMES[e]}'s label`).toBe(false);
    const clock = (await page.getByTestId('torch-clock').boundingBox())!;
    expect(overlaps(button, clock), 'the Cross button covers the torch clock').toBe(false);
    // Pip alone still has time (10 of 17), and the warning goes with the pick.
    await tapLabel(page, 'mo', ['pip'], 'start bank, 9 minutes gone');
    await expect(page.getByRole('button', { name: 'Cross, 1 minute', exact: true })).toBeVisible();
    expectClean(faults);
  });

  test('Enter or Space on each focused label picks that explorer, and again puts them back', async ({ page, faults }) => {
    // A keyboard press (an iPad keyboard, Full Keyboard Access, Switch Control) clicks the label with no finger
    // position behind it: it must pick that label's own explorer, never the one nearest the screen's corner.
    await open(page);
    for (const key of ['Enter', 'Space'] as const) {
      for (const e of EXPLORERS) {
        await settledPills(page);
        await label(page, e).focus();
        await page.keyboard.press(key);
        await expect.poll(() => picked(page), { message: `${key} on ${NAMES[e]}'s label picks ${NAMES[e]} alone` }).toEqual([e]);
        await page.waitForTimeout(500);
        await label(page, e).focus();
        await page.keyboard.press(key);
        await expect.poll(() => picked(page), { message: `${key} again on ${NAMES[e]}'s label puts them back` }).toEqual([]);
        await page.waitForTimeout(500);
      }
    }
    // A click on the label's middle with no pointer events before it, as an assistive tool may send one.
    for (const e of EXPLORERS) {
      await label(page, e).evaluate((b) => {
        const r = b.getBoundingClientRect();
        b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      });
      await expect.poll(() => picked(page), { message: `a bare click on ${NAMES[e]}'s label picks ${NAMES[e]} alone` }).toEqual([e]);
      await page.waitForTimeout(500);
      await tapLabel(page, e, [], 'start bank, after a bare click');
    }
    expectClean(faults);
  });

  test('the refusal note and the hint cover no label', async ({ page, faults }) => {
    await open(page);
    await playMove(page, { walkers: ['pip', 'juno'] } satisfies Move, 1);
    // Bram's label, on the bank without the torch: refused, with a note above him.
    const before = await settledPills(page);
    // On a busy machine the note (up for 1.4 s) can come and go between two of the test's reads, so the page
    // measures it itself, on each frame from before the tap.
    await page.evaluate(() => {
      const w = window as unknown as { __noteBox?: { x: number; y: number; width: number; height: number } };
      const look = () => {
        const el = document.querySelector('[data-refusal="The torch is on the other side"]');
        if (el && getComputedStyle(el).visibility !== 'hidden') {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            w.__noteBox = { x: r.x, y: r.y, width: r.width, height: r.height };
            return;
          }
        }
        requestAnimationFrame(look);
      };
      look();
    });
    const pill = before.bram;
    await page.touchscreen.tap(pill.x + pill.width / 2, pill.y + pill.height / 2);
    const box = (await (await page.waitForFunction(() => (window as unknown as { __noteBox?: unknown }).__noteBox, null, { timeout: 15_000 })).jsonValue()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(await picked(page)).toEqual([]);
    for (const e of EXPLORERS) expect(overlaps(box, before[e]), `the refusal note covers ${NAMES[e]}'s label`).toBe(false);

    // The hint toast too can come and go between two reads on a busy machine: the page measures it, as above.
    const now = await settledPills(page);
    await page.evaluate(() => {
      const w = window as unknown as { __hintBox?: { x: number; y: number; width: number; height: number } };
      const look = () => {
        const el = document.querySelector('[data-testid="hint-toast"]');
        if (el && getComputedStyle(el).visibility !== 'hidden') {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            w.__hintBox = { x: r.x, y: r.y, width: r.width, height: r.height };
            return;
          }
        }
        requestAnimationFrame(look);
      };
      look();
    });
    await page.keyboard.press('h');
    const hb = (await (await page.waitForFunction(() => (window as unknown as { __hintBox?: unknown }).__hintBox, null, { timeout: 15_000 })).jsonValue()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    for (const e of EXPLORERS) expect(overlaps(hb, now[e]), `the hint covers ${NAMES[e]}'s label`).toBe(false);
    expectClean(faults);
  });

  test('at the largest text size, after each crossing, the hint covers no label and no button, and rests a little apart from them', async ({ page, faults }) => {
    // On a phone held sideways the grown toast fits nowhere between the labels on both banks and the "Pick" button:
    // its words shrink until it does (hintPlace.ts, fitClear).
    await setSystemBodySize(page, SYSTEM_BODY.ax5);
    await open(page);
    const path: Move[] = [{ walkers: ['pip', 'juno'] }, { walkers: ['pip'] }, { walkers: ['bram', 'mo'] }, { walkers: ['juno'] }];
    for (const [i, move] of path.entries()) {
      await playMove(page, move, i + 1);
      // The last hint leaves with the move it spoke of.
      const toast = page.getByTestId('hint-toast');
      await expect(toast).toHaveCount(0, { timeout: 10_000 });
      const pills = await settledPills(page);
      // Measured in one look in the page, once it has sprung in and taken its place (a second on). The words stay
      // until closed; if they went before that look all the same, they are asked again, at most three times.
      type Look = { covered: string[]; near: string[]; size: number; hb: { x: number; y: number; width: number; height: number } };
      let look: Look | null = null;
      for (let ask = 0; ask < 3 && !look; ask++) {
        if (await toast.count()) await closeHint(page);
        await page.keyboard.press('h');
        await expect(toast).toBeVisible();
        look = await toast.evaluate(
          (el, room) =>
            new Promise<Look | null>((done) =>
              setTimeout(() => {
                if (!el.isConnected) return done(null);
                const r = el.getBoundingClientRect();
                const covered = [...document.querySelectorAll('button')]
                  .filter((b) => {
                    // The hint's own ✕ ("Close") is part of it, not a button it lies over.
                    if (el.contains(b)) return false;
                    const q = b.getBoundingClientRect();
                    return q.width > 1 && Math.min(q.right, r.right) > Math.max(q.left, r.left) && Math.min(q.bottom, r.bottom) > Math.max(q.top, r.top);
                  })
                  .map((b) => b.getAttribute('aria-label') || (b.textContent ?? '').trim());
                // The scene's buttons straight above or below it ("Pick", the labels), and how far apart: each must be
                // at least `room` away. Half a pixel is left for the lift, which is set in whole pixels.
                const scene = document.querySelector('canvas')?.parentElement?.parentElement;
                const near = [...(scene?.querySelectorAll('button') ?? [])]
                  .filter((b) => !el.contains(b))
                  .flatMap((b) => {
                    const q = b.getBoundingClientRect();
                    if (q.width <= 1 || Math.min(q.right, r.right) <= Math.max(q.left, r.left)) return [];
                    const apart = q.bottom <= r.top ? r.top - q.bottom : q.top >= r.bottom ? q.top - r.bottom : -1;
                    return apart >= 0 && apart < room - 0.5 ? [`${b.getAttribute('aria-label') || (b.textContent ?? '').trim()}, ${apart.toFixed(2)} px apart`] : [];
                  });
                done({ covered, near, size: parseFloat(getComputedStyle(el).fontSize), hb: { x: r.left, y: r.top, width: r.width, height: r.height } });
              }, 1000),
            ),
          BUTTON_ROOM,
        );
      }
      expect(look, `after crossing ${i + 1}, the hint stays up long enough to be measured`).not.toBeNull();
      const { covered, near, size, hb } = look!;
      expect(covered, `after crossing ${i + 1}, the hint covers no button`).toEqual([]);
      // Nor does it rest flush against one: after the second crossing it once came to rest with its top on the
      // "Pick" button's bottom edge, 0 pixels apart.
      expect(near, `after crossing ${i + 1}, the hint keeps ${BUTTON_ROOM} pixels from the scene's buttons above and below it`).toEqual([]);
      for (const e of EXPLORERS) expect(overlaps(hb, pills[e]), `after crossing ${i + 1}, the hint covers ${NAMES[e]}'s label`).toBe(false);
      // It never shrinks below the standard size.
      expect(size, `after crossing ${i + 1}, the hint's words keep the standard size or more`).toBeGreaterThanOrEqual(16);
    }
    expectClean(faults);
  });
});

/**
 * What the hint toast lies over, frame by frame, for its first `ms` on screen: its spring in included. Each drawn
 * frame compares its box with the torch clock and with every visible button on the page (the scene's own and the
 * game's bars). Gives the names it covered, the frames looked at, and the smallest size of its words.
 */
async function hintCoversOverTime(page: Page, ms: number) {
  await expect(page.getByTestId('hint-toast')).toHaveCount(0, { timeout: 10_000 });
  const look = page.evaluate(
    (ms) =>
      new Promise<{ covered: string[]; frames: number; size: number; clock: boolean }>((done) => {
        const covered = new Set<string>();
        let frames = 0;
        let size = Infinity;
        let clock = false;
        let start = 0;
        const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
        const tick = () => {
          const el = document.querySelector('[data-testid="hint-toast"]');
          const r = el?.getBoundingClientRect();
          if (el && r && r.width > 0 && r.height > 0 && Number(getComputedStyle(el.parentElement!).opacity) > 0.05) {
            start ||= performance.now();
            frames++;
            size = Math.min(size, parseFloat(getComputedStyle(el).fontSize));
            const torch = document.querySelector('[data-testid="torch-clock"]');
            if (torch) {
              clock = true;
              if (hit(r, torch.getBoundingClientRect())) covered.add('the torch clock');
            }
            for (const b of document.querySelectorAll('button')) {
              if (b.closest('[data-testid="hint-toast"]')) continue;
              const q = b.getBoundingClientRect();
              if (q.width > 1 && q.height > 1 && getComputedStyle(b).visibility !== 'hidden' && hit(r, q)) covered.add(b.getAttribute('aria-label') || (b.textContent ?? '').trim());
            }
          }
          if (start && performance.now() - start > ms) return done({ covered: [...covered], frames, size, clock });
          requestAnimationFrame(tick);
        };
        tick();
      }),
    ms,
  );
  await page.keyboard.press('h');
  return look;
}

for (const size of [
  { name: 'the standard text size', body: SYSTEM_BODY.standard, words: 16 },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5, words: 16 },
]) {
  test(`level 5 at ${size.name}: the hint covers neither the torch clock nor a button, before the first crossing and after each`, async ({ page, faults }) => {
    // At the largest text on a small phone held sideways, the toast once lifted and stepped aside to clear the
    // labels and the "Pick" button, and landed on the torch clock (hintPlace.ts, readouts).
    test.skip(test.info().project.name.startsWith('app-'), 'website build');
    await setSystemBodySize(page, size.body);
    await open(page);
    const path: Move[] = [{ walkers: ['pip', 'juno'] }, { walkers: ['pip'] }, { walkers: ['bram', 'mo'] }, { walkers: ['juno'] }];
    for (let i = 0; i <= path.length; i++) {
      if (i > 0) await playMove(page, path[i - 1], i);
      if (i === path.length) break;
      await settledPills(page);
      const where = i === 0 ? 'before the first crossing' : `after crossing ${i}`;
      const { covered, frames, size: words, clock } = await hintCoversOverTime(page, 1500);
      expect(clock, `${where}, the torch clock is on screen`).toBe(true);
      expect(frames, `${where}, the hint was seen`).toBeGreaterThan(0);
      expect(covered, `${where}, the hint covers nothing`).toEqual([]);
      expect(words, `${where}, the hint's words keep the standard size or more`).toBeGreaterThanOrEqual(size.words);
    }
    expectClean(faults);
  });
}

for (const size of [
  { name: 'the standard text size', body: SYSTEM_BODY.standard },
  { name: 'the largest text size', body: SYSTEM_BODY.ax5 },
]) {
  test(`level 5 at ${size.name}: the rules card points at the torch, the loss card gives the time, and both fit`, async ({ page, faults }) => {
    await setSystemBodySize(page, size.body);
    await seedProgress(page, Object.fromEntries(LEVELS.slice(0, 4).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    const rules = page.getByRole('dialog', { name: `Rules: level ${level.number}, ${level.title}` });
    await expect(rules).toBeVisible();
    await expect(rules.getByText('Who carries the torch back matters most.')).toBeVisible();
    await expect(rules.getByText('Get everyone over before the torch burns out, with no hint, for three stars.')).toBeAttached();
    await expect(rules.getByText(/Solve it in/)).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await textFaults(page), 'rules card').toEqual([]);
    await expect(page.getByRole('button', { name: "Let's go!" })).toBeInViewport({ ratio: 1 });

    await waitForSession(page, level.id);
    await page.getByRole('button', { name: "Let's go!" }).tap();
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
    // The newcomer's plan: Pip walks everyone over. It takes 19 minutes.
    const plan: Move[] = [{ walkers: ['pip', 'mo'] }, { walkers: ['pip'] }, { walkers: ['pip', 'bram'] }, { walkers: ['pip'] }, { walkers: ['pip', 'juno'] }];
    for (const [i, m] of plan.entries()) await playMove(page, m, i + 1);
    const lost = page.getByRole('dialog', { name: 'Oh no!' });
    await expect(lost).toBeVisible({ timeout: 30_000 });
    await expect(lost.getByText('That took 19 minutes, but the torch only lasts 17. Try sending the two slowest together, but not on the first trip.')).toBeVisible();
    await page.waitForTimeout(600);
    // The explorers' speech bubbles in the dark are the scene's, not the card's (at 667 by 375 Bram's can reach past
    // the right edge, behind the card, as it did before this change): only the card's words are judged here.
    const bubbles = ['Eek!', 'Who blew it out?!', 'My glasses! Oh wait…', 'Is it bedtime?', 'Pfft… uh-oh!'];
    expect((await textFaults(page)).filter((f) => !bubbles.includes(f.text)), 'loss card').toEqual([]);
    for (const name of ['Undo', 'Restart']) await expect(lost.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    expectClean(faults);
  });
}
