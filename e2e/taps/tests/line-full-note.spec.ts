import { LEVELS } from '../../levels';
import { SETTINGS_KEY, expect, expectClean, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle, type Point, type Vec3 } from '../harness';
import { HELD_TAPS_MAX } from '../../../packages/fx/src/heldTaps';
import { LINE_FULL_AGAIN_MS, LINE_FULL_SAY } from '../../../packages/props/src/HeldTapNote';

/**
 * A tap turned away because the line of waiting taps is full (packages/fx/src/heldTaps.tsx) shows the usual red
 * refusal note (RefusalMark, by way of HeldTapNote in packages/props), and a tap that goes into the line shows none.
 *
 * Level 4, with the game's sound off, as a player who can't hear the short "no" sound has it. One move is tapped
 * calmly; while it animates (1.2 s), eight more touches come at once, with no wait: the next three moves of the
 * solution (six taps, all kept) and two more (turned away). Real touches on the 3D scene, through the browser's own
 * touch input.
 *
 * The case is reached by the order of events, not by the clock: every one of the eight touches must come down and
 * lift while that one move still animates, so the line, empty when it started, holds the first six and has no room
 * for the last two. The page records each touch with the move count and the busy flag at that moment. On a machine
 * so slow that a touch comes only after the move, the try proves nothing, and the level is restarted and tapped
 * again; a try where the case came up is checked at once.
 *
 * Timed by the order of events, but a slow touch spoils a try: run this file with one worker (E2E_WORKERS=1).
 */

const TRIES = 4;
const PEG_X = [-2.7, 0, 2.7];
const peg = (p: number): Vec3 => [PEG_X[p], 0, 0];
const EXTRA = 2;

/** Records each touch (with the moves made and the busy flag then), and each refusal note as it comes and goes. */
const RECORD = () => {
  const w = window as any;
  w.__touches = [];
  w.__notes = [];
  // Listeners once per page: a try after a miss only starts the lists again.
  if (w.__recording) return;
  w.__recording = true;
  for (const type of ['pointerdown', 'pointerup']) {
    document.addEventListener(
      type,
      () => {
        const s = w.__riddle.getState();
        w.__touches.push({ type, at: performance.now(), busy: s.busy, moves: s.moves.length });
      },
      true,
    );
  }
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        const pill = n instanceof HTMLElement ? n.querySelector<HTMLElement>('[data-refusal]') : null;
        if (!pill) continue;
        const holder = n as HTMLElement;
        const box = (pill.parentElement ?? pill).getBoundingClientRect();
        const region = holder.parentElement;
        const spokenText = (el: Element): string =>
          [...el.childNodes].map((c) => (c.nodeType === 3 ? c.textContent : c instanceof Element && c.getAttribute('aria-hidden') !== 'true' ? spokenText(c) : '')).join('');
        const words = pill.lastElementChild as HTMLElement | null;
        w.__notes.push({
          say: pill.dataset.refusal,
          text: pill.textContent,
          at: performance.now(),
          pointer: getComputedStyle(holder).pointerEvents,
          animation: getComputedStyle(pill).animationName,
          colour: getComputedStyle(pill).color,
          background: getComputedStyle(pill).backgroundColor,
          inView: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && box.width > 0,
          wordsWhole: pill.scrollWidth <= pill.clientWidth + 1 && (!words || words.scrollWidth <= words.clientWidth + 1),
          rect: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) },
          inRegion: !!region && region.hasAttribute('data-refusal-spoken'),
          sameRegion: !!region && region === w.__spokenBefore,
          spoken: region ? spokenText(region).trim() : null,
          crossHidden: pill.firstElementChild?.getAttribute('aria-hidden') ?? null,
          removedAfterMs: null as number | null,
          node: holder,
        });
      }
      for (const n of r.removedNodes) {
        const e = w.__notes.find((x: any) => x.node === n);
        if (e && e.removedAfterMs === null) e.removedAfterMs = Math.round(performance.now() - e.at);
      }
    }
  }).observe(document, { childList: true, subtree: true });
};

interface Touch {
  type: 'pointerdown' | 'pointerup';
  at: number;
  busy: boolean;
  moves: number;
}
interface Note {
  say: string;
  text: string;
  at: number;
  pointer: string;
  animation: string;
  colour: string;
  background: string;
  inView: boolean;
  wordsWhole: boolean;
  rect: { x: number; y: number; width: number; height: number };
  inRegion: boolean;
  sameRegion: boolean;
  spoken: string | null;
  crossHidden: string | null;
  removedAfterMs: number | null;
}

const read = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const w = window as any;
    return { touches: w.__touches as Touch[], notes: (w.__notes as (Note & { node: unknown })[]).map(({ node: _node, ...n }) => n) as Note[] };
  });

/** The screen point of the pillar at each of these places, read now (the pillars stand still). */
async function pillarPoints(taps: Taps): Promise<Point[]> {
  const out: Point[] = [];
  for (const p of [0, 1, 2]) {
    const t = await taps.targetNear(peg(p), { handler: 'onClick', within: 0.5 });
    expect(t, `pillar ${p + 1} listens`).toBeTruthy();
    out.push(taps.middleOf(t!));
  }
  return out;
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`tower-of-hanoi: a tap turned away by a full line shows "${LINE_FULL_SAY}", a kept one shows nothing (Reduce Motion ${motion === 'reduce' ? 'on' : 'off'})`, async ({ page, faults }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const level = LEVELS.find((l) => l.id === 'tower-of-hanoi')!;
    const taps = new Taps(page, level, page.viewportSize()!);
    await page.addInitScript(READ_SCENE);
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ quality: 'low', sound: false })), SETTINGS_KEY);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);

    const spoken = page.locator('[data-refusal-spoken]');
    await expect(spoken, 'one lasting live region for every note, the scene\'s own and the full line\'s').toHaveCount(1);
    await spoken.evaluate((el) => ((window as any).__spokenBefore = el));

    const moves = level.moves as { from: number; to: number }[];
    const [first, ...next] = moves;
    const held = next.slice(0, HELD_TAPS_MAX / 2);
    const points = await pillarPoints(taps);
    const at = (p: number) => points[p];
    // The two touches past the limit: any pillar will do, as they are turned away. The left one, away from the
    // middle of the screen, where a note with no known place would go.
    const extraAt = at(0);
    const burst = [...held.flatMap((m) => [at(m.from), at(m.to)]), ...Array.from({ length: EXTRA }, () => extraAt)];
    expect(burst).toHaveLength(HELD_TAPS_MAX + EXTRA);

    const cdp = await page.context().newCDPSession(page);
    let tries = 0;
    let came: { touches: Touch[]; notes: Note[] } | null = null;
    const misses: string[] = [];
    while (!came) {
      tries++;
      await page.evaluate(RECORD);
      // The first move, calmly: lift, then drop once the lift is drawn.
      await page.touchscreen.tap(at(first.from).x, at(first.from).y);
      await page.waitForTimeout(600);
      await page.touchscreen.tap(at(first.to).x, at(first.to).y);
      await page.waitForFunction(() => window.__riddle!.getState().moves.length === 1);
      // While it animates, eight touches at once: sent to the browser's touch input all together, each a finger
      // down and up, without waiting for the page to answer each one (as Playwright's own tap does, which here,
      // with the scene drawn in software, takes longer than the move).
      await Promise.all(
        burst.flatMap((p, i) => [
          cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 100 + i }] }),
          cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
        ]),
      );
      // The note as it shows, for a person to look at (checked below, from what the page recorded).
      const shown = await page.locator('[data-refusal]').first().waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
      if (shown)
        await page.screenshot({ path: test.info().outputPath(`line-full-${motion}-try-${tries}.png`) });
      await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, 1 + held.length, { timeout: 60_000 });
      await waitIdle(page);
      await page.waitForTimeout(400);
      const seen = await read(page);
      const during = seen.touches.slice(-2 * burst.length);
      const inside = during.length === 2 * burst.length && during.every((t) => t.busy && t.moves === 1);
      if (inside) {
        came = seen;
        break;
      }
      misses.push(`try ${tries}: ${during.filter((t) => !(t.busy && t.moves === 1)).length} of ${during.length} touch events came after the move`);
      expect(tries, `every touch of the burst came while the first move animated, in ${TRIES} tries (${misses.join('; ')})`).toBeLessThan(TRIES);
      await page.evaluate(() => (document.querySelector('button[aria-label="Restart"]') as HTMLButtonElement).click());
      await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0);
      await waitIdle(page);
      await page.waitForTimeout(1600);
    }
    if (misses.length) test.info().annotations.push({ type: 'retried', description: misses.join('; ') });

    // The six kept taps made the next three moves of the solution, and the two turned away made nothing.
    const after = await page.evaluate(() => {
      const s = window.__riddle!.getState();
      return { moves: s.moves as { from: number; to: number }[] };
    });
    expect(after.moves, 'the six kept taps made the three moves tapped, and no more').toEqual([first, ...held]);

    const { touches, notes } = came!;
    const lifts = touches.filter((t) => t.type === 'pointerup').slice(-burst.length);
    const full = notes.filter((n) => n.say === LINE_FULL_SAY);
    // Taps turned away in a quick run share one note (LINE_FULL_AGAIN_MS): one for the two, or one each if they came apart.
    const apart = lifts[HELD_TAPS_MAX + 1].at - lifts[HELD_TAPS_MAX].at >= LINE_FULL_AGAIN_MS;
    expect(notes.map((n) => n.say), `only notes for the taps turned away came up (lifts ${apart ? '' : 'not '}apart)`).toEqual(Array(apart ? EXTRA : 1).fill(LINE_FULL_SAY));
    // None before the seventh touch of the burst lifted: no note for a tap that went into the line.
    expect(full[0].at, 'the note comes only with the first tap past the limit').toBeGreaterThanOrEqual(lifts[HELD_TAPS_MAX].at);
    if (apart) expect(full[1].at, 'the second note comes with the second tap past the limit').toBeGreaterThanOrEqual(lifts[HELD_TAPS_MAX + 1].at);
    // Where the tap was made: over the left pillar, not at the middle of the screen.
    const size = page.viewportSize()!;
    for (const look of full) {
      const mid = look.rect.x + look.rect.width / 2;
      expect(Math.abs(mid - extraAt.x), `the note stands over the pillar tapped (note at ${mid}, pillar at ${Math.round(extraAt.x)})`).toBeLessThan(Math.abs(mid - size.width / 2));
    }

    for (const look of full) {
      expect(look.text).toBe(`\u2715${LINE_FULL_SAY}`);
      expect(look.inRegion, 'the note lies inside the lasting live region').toBe(true);
      expect(look.sameRegion, 'the very region that was in the page before the tap').toBe(true);
      expect(look.spoken, 'VoiceOver hears the words, not the cross').toBe(LINE_FULL_SAY);
      expect(look.crossHidden).toBe('true');
      expect(look.pointer, 'the note takes no touch').toBe('none');
      expect(look.inView, `the note lies in the screen (${JSON.stringify(look.rect)})`).toBe(true);
      expect(look.wordsWhole, `the words show whole (${JSON.stringify(look.rect)})`).toBe(true);
      expect(look.colour).toBe('rgb(255, 255, 255)');
      expect(look.background).toBe('rgb(200, 36, 63)');
      if (motion === 'reduce') expect(look.animation, 'with Reduce Motion on the note does not move').toBe('none');
      else expect(look.animation, 'with Reduce Motion off the note gives its short shake').toBe('riddle-refuse');
    }

    await expect(page.locator('[data-refusal]'), 'the note clears by itself').toHaveCount(0, { timeout: 5_000 });
    const gone = (await read(page)).notes;
    expect(gone[gone.length - 1].removedAfterMs, 'the last note stays up long enough to read').toBeGreaterThan(1000);
    await expect(spoken, 'the live region stays, empty, for the next note').toHaveText('');

    expectClean(faults);
  });
}
