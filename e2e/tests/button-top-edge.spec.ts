import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * A slow press at the top edge of a button counts. A pressed button sinks 3 pixels (`.btn-3d` in index.css), and the
 * browser aims the click at what is under the finger as it lifts: the button used to be gone from there. Now an unseen
 * pad keeps its old place, until the button is back in it.
 *
 * Every button that sinks is tried on each screen, just under its top edge and in its rounded corner:
 * - a slow press, whose click has to reach that button;
 * - the way back up, held at twenty moments: WebKit aims a tap's click only once the press is over, and
 *   the tests run in Chromium, where it is still on;
 * - at rest again, when a point just above the button may not reach it, and its pad has to be gone.
 *
 * The press is a mouse's: a scripted touch makes no button sink in Chromium.
 */

/** How long the way back up takes in the test (ms). */
const SLOW = 20_000;
/** How far under the top edge it is, in CSS pixels. */
const UNDER = 1.5;
/** How far from the side the point in the corner is. */
const FROM_SIDE = 7;

const one = LEVELS.find((l) => l.number === 1)!;

interface Tried {
  name: string;
  /** What was pressed: the middle of the top edge, or its corner. */
  where: string;
  /** Whether the click reached the button. */
  clicked: boolean;
  /** Whether its pad goes with the same timing as the button. */
  padAsLong: boolean;
  /** Whether it comes back up gently, not at once. */
  comesUp: boolean;
  /** The moments of its way back up (in hundredths of it) at which a touch at that point missed it. */
  missedAt: number[];
  /** Whether a point just above the button reaches it, once it is at rest. */
  above: boolean;
  /** How high its pad still is then. */
  padLeft: string;
}

const WHOLE = { padAsLong: true, comesUp: true, clicked: true, missedAt: [], above: false, padLeft: '0px' };

/** Waits until no button moves or fades any more. */
async function settled(page: Page) {
  const places = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#root .btn-3d')]
        .map((b) => {
          let opacity = 1;
          for (let p: Element | null = b; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
          return `${Object.values(b.getBoundingClientRect().toJSON())} ${opacity}`;
        })
        .join('|'),
    );
  let last = '';
  await expect
    .poll(async () => {
      const was = last;
      last = await places();
      return last !== '' && last === was;
    }, { message: 'the screen comes to rest', intervals: [400] })
    .toBe(true);
}

/** Presses every button of the screen that sinks and can be pressed now, and gives what came of it. No click goes through. */
async function pressEach(page: Page): Promise<Tried[]> {
  await settled(page);
  const spots = await page.evaluate(
    ({ under, fromSide }) => {
      const w = window as any;
      w.__clicked = [];
      w.__swallow = (e: Event) => {
        w.__clicked.push((e.target as Element).closest('.btn-3d'));
        e.stopImmediatePropagation();
        e.preventDefault();
      };
      window.addEventListener('click', w.__swallow, true);
      const hits = (b: Element, x: number, y: number) => document.elementFromPoint(x, y)?.closest('button, a') === b;
      // A switch's gold pill sinks inside its button, which stays where it is: only what is pressed itself is tried.
      w.__buttons = [...document.querySelectorAll<HTMLButtonElement>('button.btn-3d, a.btn-3d')].filter((b) => {
        const r = b.getBoundingClientRect();
        return !b.disabled && r.width > 0 && hits(b, r.x + r.width / 2, r.y + r.height / 2);
      });
      return (w.__buttons as HTMLElement[]).flatMap((b, index) => {
        const r = b.getBoundingClientRect();
        const name = b.getAttribute('aria-label') ?? b.textContent!.trim();
        return ([['middle', r.x + r.width / 2], ['corner', r.x + fromSide]] as const).map(([where, x]) => {
          // Down from above to the first point that reaches the button: its touch pad, its edge or its round corner.
          let y = r.y - 12;
          while (y < r.y + r.height / 2 && !hits(b, x, y)) y += 0.25;
          return { index, name, where, x, y: y + under, above: y - 1 };
        });
      });
    },
    { under: UNDER, fromSide: FROM_SIDE },
  );
  const tried: Tried[] = [];
  for (const { index, name, where, x, y, above } of spots) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    // Held until the button is all the way down: at once on a phone, later on a busy test machine.
    await page.waitForFunction((index) => new DOMMatrix(getComputedStyle((window as any).__buttons[index]).transform).f === 3, index, { timeout: 10_000 });
    const pressed = await page.evaluate((index) => {
      const w = window as any;
      const b: HTMLElement = w.__buttons[index];
      const lasts = (part?: string) => new Set(getComputedStyle(b, part).transitionDuration.split(', '));
      const own = lasts();
      w.__clicked = [];
      return { padAsLong: own.size === 1 && lasts('::after').size === 1 && lasts('::after').has([...own][0]) };
    }, index);
    // The way back up is made slow, so that a busy page can't miss it, and is then held at each moment.
    const slow = await page.addStyleTag({ content: `.btn-3d, .btn-3d::before, .btn-3d::after { transition-duration: ${SLOW}ms !important; }` });
    await page.mouse.up();
    const after = await page.evaluate(
      ({ index, x, y, above, SLOW }) => {
        const w = window as any;
        const b: HTMLElement = w.__buttons[index];
        const reaches = (y: number) => document.elementFromPoint(x, y)?.closest('button, a') === b;
        const moves = b.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition);
        const comesUp = moves.some((a) => (a as CSSTransition).transitionProperty === 'transform');
        for (const a of moves) a.pause();
        const missedAt: number[] = [];
        for (let part = 0; part < 100; part += 5) {
          for (const a of moves) a.currentTime = (SLOW * part) / 100;
          if (!reaches(y)) missedAt.push(part);
        }
        for (const a of moves) a.finish();
        return { comesUp, missedAt, clicked: w.__clicked.length === 1 && w.__clicked[0] === b, above: reaches(above), padLeft: getComputedStyle(b, '::after').height };
      },
      { index, x, y, above, SLOW },
    );
    await slow.evaluate((s) => (s as Element).remove());
    tried.push({ name, where, ...pressed, ...after });
  }
  await page.evaluate(() => window.removeEventListener('click', (window as any).__swallow, true));
  await page.mouse.move(0, 0);
  return tried;
}

/** Tries every button of the screen, and expects those of `names` among them. */
async function expectEdges(page: Page, names: string[], screen: string) {
  const tried = await pressEach(page);
  expect.soft([...new Set(tried.map((t) => t.name))], `${screen}: the buttons tried`).toEqual(expect.arrayContaining(names));
  for (const { name, where, ...came } of tried) expect.soft(came, `${screen}: ${name}, at the ${where} of its top edge`).toEqual(WHOLE);
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

for (const [what, size] of [
  ['phone', null],
  ['iPad', { width: 1024, height: 768 }],
] as const) {
  test.describe(what, () => {
    test.beforeEach(async ({ page }, info) => {
      test.skip(!!size && info.project.name !== 'iphone-landscape', 'the iPad runs once');
      if (size) await page.setViewportSize(size);
    });

    test('a slow press at the top edge of a button counts: the map and About', async ({ page }) => {
      await seedProgress(page, { [one.id]: 3 });
      await page.goto('?quality=low');
      await expect(page.locator(`[data-map-card="${one.id}"]`)).toBeVisible();
      await expectEdges(page, ['About and settings', 'Sound'], 'the map');
      await page.goto('?quality=low#/about');
      await button(page, 'Reset progress').scrollIntoViewIfNeeded();
      await expectEdges(page, ['Levels, back to the map', 'Settings', 'Credits', 'Reset progress'], 'About');
      await button(page, 'Reset progress').tap();
      await expectEdges(page, ['Keep my stars', 'Erase stars'], 'the question before a reset');
    });

    test('a slow press at the top edge of a button counts: a level and its cards', async ({ page }) => {
      await page.goto(`?debug&quality=low#/level/${one.id}`);
      await expect(button(page, "Let's go!")).toBeVisible();
      await expectEdges(page, ["Let's go!"], 'the rules card');
      await passRulesCard(page, one.title);
      await waitForSession(page, one.id);
      await playMove(page, one.moves[0], 1);
      await playMove(page, one.moves[1], 2);
      await button(page, 'Undo').tap();
      await page.waitForFunction(() => !window.__riddle!.getState().busy);
      await expectEdges(page, ['Back to levels', 'HD graphics', 'Sound', 'Rules', 'Undo', 'Redo', 'Restart', 'Hint'], 'the play screen');
      for (const [i, move] of one.moves.slice(1).entries()) await playMove(page, move, i + 2);
      await expect(button(page, 'Play again')).toBeVisible({ timeout: 60_000 });
      const next = await page.getByRole('button', { name: /^Next/ }).textContent();
      await expectEdges(page, [next!.trim(), 'Play again', 'All levels'], 'the win card');
      await button(page, 'Play again').tap();
      await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0 && !window.__riddle!.getState().busy);
      await page.evaluate(() => {
        const s = window.__riddle!.getState();
        const now = s.history[s.history.length - 1];
        s.play(s.level.rules.legalMoves(now).find((m: unknown) => s.level.rules.status(s.level.rules.apply(now, m)).kind === 'lost'));
      });
      await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 60_000 });
      await expectEdges(page, ['Undo', 'Restart'], 'the "Oh no!" card');
    });
  });
}
