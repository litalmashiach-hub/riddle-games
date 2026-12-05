import { NO_WIN_LEFT } from '../../apps/web/src/hint';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, savedStars, seedProgress, test, waitForSession } from './fixtures';
import type { Page } from '@playwright/test';

/** Hint, where it has no move to give, and what a hint costs. Tapped as a player taps it. */

/** The largest iPhone held sideways. The two projects' own sizes are the current and the small one. */
const LARGEST = { width: 956, height: 440 };

const session = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    return { kind: s.status.kind as string, moves: s.moves.length as number, hint: s.hint, hintsUsed: s.hintsUsed as number };
  });

/** The Hint button a finger can reach: the shell has two, one for each layout, and shows one. */
const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

/** The hint's line is whole on the screen and shares no pixel with a button. */
async function expectClearOfButtons(page: Page, line: string) {
  const text = page.getByText(line);
  await expect(text).toBeVisible();
  // The line slides in: measure it once it stands still for a few frames.
  const box = await text.evaluate(
    (el) =>
      new Promise<{ x: number; y: number; width: number; height: number }>((done) => {
        let last = el.getBoundingClientRect();
        let same = 0;
        const frame = () => {
          const now = el.getBoundingClientRect();
          same = now.x === last.x && now.y === last.y ? same + 1 : 0;
          last = now;
          if (same >= 3) done({ x: now.x, y: now.y, width: now.width, height: now.height });
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  const view = page.viewportSize()!;
  const size = `${view.width} by ${view.height}`;
  expect(box.x, `the line starts on the screen at ${size}`).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `the line ends on the screen at ${size}`).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  const buttons = page.getByRole('button').filter({ visible: true });
  expect(await buttons.count(), 'the buttons are up').toBeGreaterThanOrEqual(4);
  for (const button of await buttons.all()) {
    const b = (await button.boundingBox())!;
    const apart = b.x >= box.x + box.width || b.x + b.width <= box.x || b.y >= box.y + box.height || b.y + b.height <= box.y;
    expect(apart, `the line is clear of the "${await button.getAttribute('aria-label') ?? await button.innerText()}" button at ${size}`).toBe(true);
  }
}

/** The hint leaves by itself after this long. */
const HINT_STAYS_MS = 5000;

/**
 * Lets a test take the hint's own timer away: while `window.__keepHints` is set, a timer of that length
 * is never started. A hint that leaves then has left for another reason, however slow the machine is.
 * Call it before the page loads.
 */
async function letTestsKeepHints(page: Page, from: 'the start' | 'when asked') {
  await page.addInitScript(
    ([ms, on]) => {
      const w = window as unknown as { __keepHints: boolean; setTimeout: (...args: unknown[]) => unknown };
      w.__keepHints = on;
      const start = w.setTimeout.bind(window);
      w.setTimeout = (...args) => (w.__keepHints && args[1] === ms ? 0 : start(...args));
    },
    [HINT_STAYS_MS, from === 'the start'] as const,
  );
}

test('level 20: Hint says so where no win is left, and that costs no star', async ({ page }) => {
  const level = LEVELS.find((l) => l.id === 'berry-bridges')!;
  await letTestsKeepHints(page, 'when asked');
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);

  // Starting on the shell islet, which has two bridges, can never collect every berry.
  await playMove(page, { to: 7 }, 1);
  expect((await session(page)).kind, 'the level is still being played').toBe('playing');

  await hintButton(page).tap();
  await expectClearOfButtons(page, NO_WIN_LEFT);
  expect(NO_WIN_LEFT).toMatch(/undo/i);
  expect(NO_WIN_LEFT).toMatch(/restart/i);
  expect(await session(page), 'no hint was given, and none is counted').toMatchObject({ hint: null, hintsUsed: 0 });

  // The line leaves by itself, and comes back at the next tap. On the largest iPhone it is clear too.
  await expect(page.getByText(NO_WIN_LEFT)).toBeHidden();
  await page.setViewportSize(LARGEST);
  await hintButton(page).tap();
  await expectClearOfButtons(page, NO_WIN_LEFT);
  expect((await session(page)).hintsUsed).toBe(0);
  await expect(page.getByText(NO_WIN_LEFT)).toBeHidden();

  // The line speaks of this position only: with its timer taken away, it still leaves at Undo.
  await page.evaluate(() => ((window as unknown as { __keepHints: boolean }).__keepHints = true));
  await hintButton(page).tap();
  await expect(page.getByText(NO_WIN_LEFT)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).tap();
  expect(await session(page)).toMatchObject({ kind: 'playing', moves: 0 });
  await expect(page.getByText(NO_WIN_LEFT)).toHaveCount(0);

  // One step back there is a win again: Hint names a move, as before.
  await hintButton(page).tap();
  // In the hint's own words: the moves list's hidden buttons start with the same words.
  await expect(page.getByTestId('hint-toast').getByText(/Start on the (lantern|reed) islet/)).toBeVisible();
  await expect(page.getByText(NO_WIN_LEFT)).toHaveCount(0);
  expect((await session(page)).hintsUsed).toBe(1);
});

test('level 1: a restart forgets the hints, so the fresh run earns three stars', async ({ page }) => {
  const one = LEVELS[0];
  await letTestsKeepHints(page, 'the start');
  await page.goto(`?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);

  await playMove(page, one.moves[0], 1);
  // An ordinary hint leaves with its position too: here it has no timer, and Restart takes it away.
  await hintButton(page).tap();
  await expect(page.getByText(/^💡 Row /)).toBeVisible();
  expect((await session(page)).hintsUsed).toBe(1);
  await page.getByRole('button', { name: 'Restart' }).tap();
  await expect(page.getByText(/^💡 Row /)).toHaveCount(0);
  expect(await session(page)).toMatchObject({ moves: 0, hintsUsed: 0 });

  for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  await expect(page.getByText(/hint/)).toHaveCount(0);
  expect((await savedStars(page))[one.id]).toBe(3);
});

test('level 31: after a slip played on, Hint says how far back a win is, and the loss card leads with Restart', async ({ page }) => {
  const level = LEVELS.find((l) => l.id === 'last-acorn')!;
  await letTestsKeepHints(page, 'the start');
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);

  // A newcomer's first turn: the whole bottom row. Nutkin's answer leaves no win, however the game goes on.
  await playMove(page, { row: 2, take: 5 }, 1);
  await hintButton(page).tap();
  await expectClearOfButtons(page, NO_WIN_LEFT);
  await playMove(page, { row: 0, take: 1 }, 2);
  const back = 'No way to win since your first move. Restart, and try another way!';
  await hintButton(page).tap();
  await expectClearOfButtons(page, back);
  expect((await session(page)).hintsUsed, 'no hint was counted').toBe(0);

  // Played on to the loss: one Undo can't save it, so Restart leads.
  await playMove(page, { row: 0, take: 1 }, 3);
  await playMove(page, { row: 1, take: 1 }, 4);
  const lost = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(lost).toBeVisible({ timeout: 30_000 });
  await expect(lost.getByRole('button').first()).toHaveText(/Restart/);
  await lost.getByRole('button', { name: 'Restart' }).tap();
  expect(await session(page)).toMatchObject({ kind: 'playing', moves: 0 });
  await hintButton(page).tap();
  await expect(page.getByTestId('hint-toast').getByText('Take 2 acorns from the top row')).toBeVisible();
});
