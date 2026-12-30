import type { Page } from '@playwright/test';
import { LEVELS, type LevelCase } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * The website's "Turn your phone sideways" tip and the hint, on a phone held upright.
 *
 * The first level of a visit shows the tip for 4.5 seconds under the top bar (or below what a level pins there,
 * rotate-tip-clear.spec.ts). The hint's words come up from above the bottom bar. At the largest text on a small
 * phone both are tall, and a Hint pressed in those seconds drew the hint over the tip's first line (level 12 at
 * 375 by 667: hint 194-298, tip 239-401). A Hint press now ends the tip at once, and the hint shows as it always
 * did (PlayScreen.tsx, showHint). A hint asked before the tip would come (H on a keyboard, with the rules card
 * still up) keeps the tip from coming over it. (Level 12 at the largest text now shows no tip at all upright: its grown
 * columns leave it no clear place, rotate-tip-clear.spec.ts.)
 *
 * Every frame, from the tip's coming until it would have gone by itself, the page reads the two boxes as drawn and
 * how visible each is: they must never both show where they meet. The hint must show, at once, and stay.
 * Run in the `iphone-landscape` project only: each test sets its window.
 *
 * Times are taken in the page, by its own clock (`tipClock`): when the tip came into the page (its 4.5 seconds start
 * there), when Hint was pressed and whether the tip showed at that moment, and when the tip left. Drawn in software
 * under load, each step of the test tool waits on the page for a frame or more, and its own clock counted those waits:
 * a tap whose press reached the page about 2 seconds after the tool saw the tip read as 3.5 to 4.5, counted after the
 * tap's return and the hint's check; and the card's going, the tip's check and the tap's own checks stood between the
 * tip and the press. And a
 * watch of so many seconds read fewer frames on a slow machine: the watch now runs for those seconds and for at least
 * as many frames as it asks for.
 */

const ROTATE_TIP = 'Turn your phone sideways for a bigger view';
const SIZES = [
  { width: 390, height: 844, name: 'iPhone held upright' },
  { width: 375, height: 667, name: 'iPhone SE held upright' },
];
const TEXT = [
  { name: 'standard', body: SYSTEM_BODY.standard },
  { name: 'largest', body: SYSTEM_BODY.ax5 },
];
const CASES = ['wolf-two-sheep', 'bridge-and-torch', 'twelve-coins'].map((id) => LEVELS.find((l) => l.id === id)!);
/**
 * Level 12 at the largest text on an upright phone shows no tip: its grown columns leave the tip no clear place, and
 * it gives way (rotate-tip-clear.spec.ts, which reads every frame there for it). With no tip, a hint can't meet it.
 */
const NO_TIP = (level: LevelCase, text: (typeof TEXT)[number]) => level.id === 'twelve-coins' && text.name === 'largest';


async function open(page: Page, level: LevelCase, size: (typeof SIZES)[number], body: number) {
  await tipClock(page);
  await page.setViewportSize({ width: size.width, height: size.height });
  await setSystemBodySize(page, body);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
}

/**
 * How soon, by the page's clock, the tip must come into the page after "Let's go!" closes the rules card. The game
 * tries it as the card starts to close (PlayScreen.tsx, tipTried), two renders later: drawn in software it came in
 * 0.9 to 1.4 seconds with the processor slowed four times. A tip 2 seconds late fails. (The test before the page's
 * clock gave it 5 seconds from the card's going, which came later still.)
 */
const TIP_AFTER_CARD = 2000;

/**
 * How long, by the page's clock, the rules-reopen case waits after the rules' last closing before it counts the tip's
 * comings. Longer than `TIP_AFTER_CARD`: that bounds the first tip, but a tip taken away by the rules and brought back
 * on a delay came later: one brought back 1.5 seconds after the closing showed 1.66 to 2.42 seconds after "Let's go!".
 */
const TIP_BACK_AFTER_CARD = 4000;

interface TipClock {
  /** When the tip first came into the page, by the page's clock (ms). */
  came: number | null;
  /** When it last left the page. */
  gone: number | null;
  /** Every coming and every leaving of the tip, in order: a tip taken away and brought back comes twice. */
  comings: number[];
  goings: number[];
  /** Every press of "Let's go!", which closes the rules card. */
  cardClosed: number[];
  /** When Rules was first pressed, and whether the tip showed (above 5%) at that moment. */
  rulesPress: number | null;
  tipAtRules: boolean | null;
  /** When Hint was first pressed, and whether the tip and the Hint button showed (above 5%) at that moment. */
  press: number | null;
  tipAtPress: boolean | null;
  hintShownAtPress: boolean | null;
}

/**
 * Keeps, from the page's first moment, its own times for the tip: each time it came into the page and left it (a
 * watch on the page's elements, which counts a new tip element as a new coming), each press of "Let's go!", and when
 * Hint was first pressed, with whether the tip showed then (listeners ahead of the game's own). Read with
 * `readTipClock`.
 */
async function tipClock(page: Page) {
  await page.addInitScript((tip) => {
    const clock = { came: null, gone: null, comings: [], goings: [], cardClosed: [], rulesPress: null, tipAtRules: null, press: null, tipAtPress: null, hintShownAtPress: null } as TipClock;
    (window as any).__tipClock = clock;
    const pill = () => [...document.querySelectorAll<HTMLElement>('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
    const shown = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
      return o;
    };
    let current: Element | null = null;
    new MutationObserver(() => {
      const now = performance.now();
      const p = pill() ?? null;
      if (p === current) return;
      if (current) clock.goings.push(now);
      if (p) clock.comings.push(now);
      current = p;
      clock.came = clock.comings[0] ?? null;
      clock.gone = clock.goings.at(-1) ?? null;
    }).observe(document, { childList: true, subtree: true });
    window.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element | null)?.closest?.('button')?.textContent?.trim() === "Let's go!") clock.cardClosed.push(performance.now());
        if (clock.rulesPress == null && (e.target as Element | null)?.closest?.('button[aria-label="Rules"]')) {
          clock.rulesPress = performance.now();
          const p = pill();
          clock.tipAtRules = !!p && shown(p) > 0.05;
        }
        const button = (e.target as Element | null)?.closest?.('button[aria-label="Hint"]');
        if (clock.press != null || !button) return;
        clock.press = performance.now();
        const p = pill();
        clock.tipAtPress = !!p && shown(p) > 0.05;
        clock.hintShownAtPress = shown(button) > 0.05 && getComputedStyle(button).visibility !== 'hidden';
      },
      { capture: true },
    );
  }, ROTATE_TIP);
}
const readTipClock = (page: Page) => page.evaluate(() => ({ ...(window as any).__tipClock, now: performance.now() }) as TipClock & { now: number });

/** Waits until the tip has come, or until the page's clock is past the time it had to come by after "Let's go!". */
async function waitTipOrLate(page: Page) {
  await page.waitForFunction(
    (bound) => {
      const c = (window as any).__tipClock as TipClock;
      const closed = c.cardClosed[0];
      return closed != null && (c.came != null || performance.now() - closed > bound);
    },
    TIP_AFTER_CARD,
    { timeout: 60_000 },
  );
}

/** Asks that the tip came, within `TIP_AFTER_CARD` of "Let's go!" closing the rules card. */
function expectTipAfterCard(clock: TipClock) {
  expect(clock.came, 'the website shows the tip on an upright phone').not.toBeNull();
  expect(clock.came! - clock.cardClosed[0], 'the tip came as the rules card closed (ms after "Let\'s go!")').toBeLessThan(TIP_AFTER_CARD);
}

/**
 * Waits until the page's clock is `ms` past the tip's coming and the frame watch has read more than `frames` frames,
 * and more than `tipFrames` that showed the tip: on a slow machine the watch goes on until it has read them. It
 * gives up at once if the tip is late (`TIP_AFTER_CARD` after "Let's go!" and not come): the test then says so.
 */
async function watchOn(page: Page, ms: number, frames: number, tipFrames = 0) {
  await page.waitForFunction(
    ([ms, frames, tipFrames, bound]) => {
      const { came, cardClosed } = (window as any).__tipClock as TipClock;
      if (came == null) return cardClosed[0] != null && performance.now() - cardClosed[0] > bound;
      const seen = (window as any).__tipHintSeen;
      return performance.now() - came >= ms && seen.frames > frames && seen.tipFrames > tipFrames;
    },
    [ms, frames, tipFrames, TIP_AFTER_CARD] as const,
    { timeout: 60_000 },
  );
}

/**
 * Starts reading, on every frame, the tip and the hint as drawn: their boxes, and how visible each is (its own
 * opacity times its parents'). A frame where both show (above 5%) and their boxes meet is kept as a fault.
 * `stop()` ends it and gives what was seen.
 */
async function watchFrames(page: Page) {
  await page.evaluate((tip) => {
    const seen = { frames: 0, tipFrames: 0, hintFrames: 0, both: 0, faults: [] as string[] };
    const shown = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
      return o;
    };
    let on = true;
    const tick = () => {
      if (!on) return;
      seen.frames++;
      const pill = [...document.querySelectorAll<HTMLElement>('[data-hud-panel]')].find((e) => e.textContent?.includes(tip));
      const hint = document.querySelector<HTMLElement>('[data-testid="hint-toast"]');
      const t = pill && shown(pill) > 0.05 ? pill.getBoundingClientRect() : null;
      const h = hint && shown(hint) > 0.05 ? hint.getBoundingClientRect() : null;
      if (t) seen.tipFrames++;
      if (h) seen.hintFrames++;
      if (t && h) {
        seen.both++;
        const across = Math.min(t.right, h.right) - Math.max(t.left, h.left);
        const down = Math.min(t.bottom, h.bottom) - Math.max(t.top, h.top);
        if (across > 0 && down > 0 && seen.faults.length < 5)
          seen.faults.push(`the hint (${Math.round(h.top)}-${Math.round(h.bottom)}, ${shown(hint!).toFixed(2)} shown) and the tip (${Math.round(t.top)}-${Math.round(t.bottom)}, ${shown(pill!).toFixed(2)} shown) overlap by ${Math.round(down)} px`);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as any).__tipHintSeen = seen;
    (window as any).__tipHintStop = () => {
      on = false;
      return seen;
    };
  }, ROTATE_TIP);
  return () => page.evaluate(() => (window as any).__tipHintStop() as { frames: number; tipFrames: number; hintFrames: number; both: number; faults: string[] });
}

for (const level of CASES) {
  for (const size of SIZES) {
    for (const text of TEXT) {
      if (NO_TIP(level, text)) continue;
      test(`Hint pressed while the turn-your-phone tip shows: they never cover each other (level ${level.number}, ${size.width} by ${size.height}, ${text.name} text)`, async ({ page }) => {
        test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
        await open(page, level, size, text.body);
        await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
        await expect(page.locator('canvas')).toBeVisible();
        // Where a finger presses Hint. The bottom bar is laid out under the rules card, unseen, and only fades in as
        // the card goes: it doesn't move.
        const hint = await page.evaluate(() => {
          const b = [...document.querySelectorAll('button[aria-label="Hint"]')].find((e) => e.getClientRects().length > 0)!;
          const r = b.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        // The watch starts before the tip comes, so it reads every frame of it. The tip comes as the rules card goes.
        const stop = await watchFrames(page);
        const go = page.getByRole('button', { name: "Let's go!" });
        await go.tap();
        // Let the tip settle where it rests (below a pinned panel that comes a moment later, too): 0.7 seconds from its
        // coming by the page's clock, and more than 5 frames that showed it (asked of the watch below). Then ask for a
        // hint as a player does, well inside its 4.5 seconds: a finger's tap on the middle of Hint. Nothing else stands
        // between the tip's coming and the press; the page itself keeps that the tip showed then, and that the tap
        // reached Hint, shown, and when the tip came (below). Through the test tool, the card's going, the tip's check
        // and the tap's own checks each waited on the page for frames, which, drawn in software under load, took seconds.
        await watchOn(page, 700, 0, 5);
        await page.touchscreen.tap(hint.x, hint.y);
        const toast = page.getByTestId('hint-toast');
        await expect(toast, 'the hint shows at once').toBeVisible({ timeout: 1000 });
        await expect(go, 'the rules card has gone').toBeHidden();
        const clock = await readTipClock(page);
        expectTipAfterCard(clock);
        expect(clock.press, 'the tap reached Hint').not.toBeNull();
        expect(clock.hintShownAtPress, 'Hint showed as it was pressed').toBe(true);
        expect(clock.tipAtPress, 'the website showed the tip on an upright phone as Hint was pressed').toBe(true);
        expect(clock.press! - clock.came!, 'the hint was asked while the tip showed (ms into its 4.5 seconds)').toBeLessThan(3500);
        // Watch on until the tip would have gone by itself, and a little after, and for more than 30 frames.
        await watchOn(page, 5000, 30);
        const seen = await stop();
        expect(seen.frames, 'frames were read').toBeGreaterThan(30);
        expect(seen.tipFrames, 'the tip was read before Hint').toBeGreaterThan(5);
        expect(seen.hintFrames, 'the hint was read').toBeGreaterThan(5);
        expect(seen.faults, 'the hint and the tip, frame by frame').toEqual([]);
        await expect(toast, 'the hint stays up').toBeVisible();
        await expect(page.getByText(ROTATE_TIP), 'the tip has gone').toHaveCount(0);
        expect((await readTipClock(page)).comings.length, 'times the tip came into the page').toBe(1);
      });
    }
  }
}

// Level 5, where the tip has room at this size: on level 12 at the largest text it never comes anyway (NO_TIP), so the
// case there could no longer tell whether the hint kept it away.
test('a hint asked before the tip would come keeps the tip from coming over it (level 5, 375 by 667, largest text)', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = CASES[1];
  await open(page, level, SIZES[1], SYSTEM_BODY.ax5);
  await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  // H on a keyboard asks for a hint even with the rules card up.
  await page.keyboard.press('h');
  const toast = page.getByTestId('hint-toast');
  await expect(toast).toBeVisible();
  const stop = await watchFrames(page);
  await passRulesCard(page, level.title);
  await page.waitForTimeout(5000);
  const seen = await stop();
  expect(seen.hintFrames, 'the hint was read').toBeGreaterThan(5);
  expect(seen.faults, 'the hint and the tip, frame by frame').toEqual([]);
  await expect(toast, 'the hint stays up').toBeVisible();
  // It is kept for the next level (PlayScreen.tsx): on this one it never comes, not even for a frame.
  expect((await readTipClock(page)).comings, 'times the tip came into the page').toEqual([]);
});

/**
 * The tip is tried once a level, as its rules card first closes (PlayScreen.tsx, tipTried). With a keyboard, H with
 * the card up kept it away, but the hint closed, then the rules opened and closed again, brought it in the middle of
 * the level. Now it doesn't come back on that level; it comes on the next one, as before.
 */
test('after H with the rules card up, closing the hint and the rules again brings no tip mid-level (level 12, 375 by 667, keyboard)', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = CASES[2];
  await open(page, level, SIZES[1], SYSTEM_BODY.standard);
  await expect(page.getByRole('heading', { name: level.title, exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await page.keyboard.press('h');
  const toast = page.getByTestId('hint-toast');
  await expect(toast).toBeVisible();
  const go = page.getByRole('button', { name: "Let's go!" });
  await go.press('Enter');
  await expect(go).toBeHidden();
  await toast.getByRole('button', { name: 'Close', exact: true }).press('Enter');
  await expect(toast).toHaveCount(0, { timeout: 10_000 });
  const stop = await watchFrames(page);
  await page.getByRole('button', { name: 'Rules', exact: true }).filter({ visible: true }).press('Enter');
  await expect(go).toBeVisible();
  await go.press('Enter');
  await expect(go).toBeHidden();
  // Two seconds, and more than 10 frames: on a slow machine the watch goes on until it has read them.
  const from = Date.now();
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => (window as any).__tipHintSeen.frames > 10, null, { timeout: 60_000 });
  const seen = await stop();
  expect(Date.now() - from, 'watched for at least two seconds').toBeGreaterThanOrEqual(2000);
  expect(seen.frames, 'frames were read').toBeGreaterThan(10);
  expect(seen.tipFrames, 'frames that showed the tip').toBe(0);
  await expect(page.getByText(ROTATE_TIP)).toHaveCount(0);
  expect((await readTipClock(page)).comings, 'times the tip came into the page').toEqual([]);
});

test('the tip still goes by itself when the rules are opened and closed while it shows (level 1, 375 by 667)', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
  const level = CASES[0];
  await open(page, level, SIZES[1], SYSTEM_BODY.standard);
  await passRulesCard(page, level.title);
  await waitTipOrLate(page);
  expectTipAfterCard(await readTipClock(page));
  const tip = page.getByText(ROTATE_TIP);
  await expect(tip).toBeVisible();
  await page.getByRole('button', { name: 'Rules', exact: true }).filter({ visible: true }).tap();
  // The case tests something only if the rules opened while the tip showed. Under load the tap can reach Rules after
  // the tip went by itself: then nothing was tested, and the case says so rather than pass.
  {
    const c = await readTipClock(page);
    expect(c.rulesPress, 'the tap reached Rules').not.toBeNull();
    expect(c.tipAtRules, 'the tip still showed as Rules was pressed (else this case tested nothing)').toBe(true);
  }
  await passRulesCard(page, level.title);
  // It came for 4.5 seconds: it is gone soon after, not held up for good by the rules' second closing, and not taken
  // away and brought back. Timed by the page's clock, from its first coming into the page to its last leaving.
  await expect(tip).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(async () => (await readTipClock(page)).gone, { message: 'the tip has left the page' }).not.toBeNull();
  // A while more, by the page's clock, for a tip that would come back. Not counted from its last leaving alone: the
  // rules can take it away while their card is up, so that leaving is already past as the card closes, and a tip
  // brought back by the closing came after the read about one run in ten. So the read waits until all of these are
  // past: 8 seconds from the tip's first coming (its 4.5 seconds, its going, and room beyond the 7 seconds asked
  // below), `TIP_BACK_AFTER_CARD` from the rules' last closing, and 1 second from its last leaving.
  await page.waitForFunction(
    ([fromCame, fromCard, fromGone]) => {
      const c = (window as any).__tipClock as TipClock;
      const now = performance.now();
      const closed = c.cardClosed.at(-1);
      return c.came != null && c.gone != null && closed != null && now - c.came > fromCame && now - closed > fromCard && now - c.gone > fromGone;
    },
    [8000, TIP_BACK_AFTER_CARD, 1000] as const,
    { timeout: 60_000 },
  );
  const clock = await readTipClock(page);
  expect(clock.comings.length, 'times the tip came into the page').toBe(1);
  expect(clock.goings.length, 'times the tip left the page: none is in it at the read').toBe(1);
  expect(clock.gone! - clock.came!, 'how long the tip stayed in the page (ms)').toBeLessThan(7000);
});
