import type { Locator, Page } from '@playwright/test';
import { countedMoves } from '../../apps/web/src/spoken';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 23, Frog Parade (level 13's leapfrog on nine pads), level 27, Timber Tangle (level 18's log jam, tighter),
 * and level 30, Moonlit Tower (level 4's tower with a fifth disc), the way a VoiceOver player plays them: with the
 * moves list (apps/web/src/movesList.ts) alone, never a tap on the 3D scene and never the hint. Until now level 23
 * and level 30 were won from the list only in unit tests, and level 27 only by following the hint.
 *
 * Each plan is a shortest win, the same length as the level's best. Every button name and every line the live
 * region says after a move is written out here in full, so a change in the game's words, or a move that does not
 * do what its button says, fails the test. Each button is found by its role and spoken name and pressed with the
 * keyboard (Enter on the focused button: the click VoiceOver's double tap makes). No `?debug` hook.
 */

type Plan = { number: number; noun: string; best: number; start: string; first: string[]; steps: [string, string][] };

const PLANS: Plan[] = [
  {
    number: 23,
    noun: 'hops',
    best: 24,
    start: 'Pads 1 to 9: green, green, green, green, empty, orange, orange, orange, orange.',
    first: [
      'The flowered green frog on pad 4 hops right',
      'The crowned orange frog on pad 6 hops left',
    ],
    steps: [
      ['The flowered green frog on pad 4 hops right', 'Pads 1 to 9: green, green, green, empty, green, orange, orange, orange, orange.'],
      ['The crowned orange frog on pad 6 leaps left over the flowered green frog', 'Pads 1 to 9: green, green, green, orange, green, empty, orange, orange, orange.'],
      ['The crowned orange frog on pad 7 hops left', 'Pads 1 to 9: green, green, green, orange, green, orange, empty, orange, orange.'],
      ['The flowered green frog on pad 5 leaps right over the crowned orange frog', 'Pads 1 to 9: green, green, green, orange, empty, orange, green, orange, orange.'],
      ['The flowered green frog on pad 3 leaps right over the crowned orange frog', 'Pads 1 to 9: green, green, empty, orange, green, orange, green, orange, orange.'],
      ['The flowered green frog on pad 2 hops right', 'Pads 1 to 9: green, empty, green, orange, green, orange, green, orange, orange.'],
      ['The crowned orange frog on pad 4 leaps left over the flowered green frog', 'Pads 1 to 9: green, orange, green, empty, green, orange, green, orange, orange.'],
      ['The crowned orange frog on pad 6 leaps left over the flowered green frog', 'Pads 1 to 9: green, orange, green, orange, green, empty, green, orange, orange.'],
      ['The crowned orange frog on pad 8 leaps left over the flowered green frog', 'Pads 1 to 9: green, orange, green, orange, green, orange, green, empty, orange.'],
      ['The crowned orange frog on pad 9 hops left', 'Pads 1 to 9: green, orange, green, orange, green, orange, green, orange, empty.'],
      ['The flowered green frog on pad 7 leaps right over the crowned orange frog', 'Pads 1 to 9: green, orange, green, orange, green, orange, empty, orange, green.'],
      ['The flowered green frog on pad 5 leaps right over the crowned orange frog', 'Pads 1 to 9: green, orange, green, orange, empty, orange, green, orange, green.'],
      ['The flowered green frog on pad 3 leaps right over the crowned orange frog', 'Pads 1 to 9: green, orange, empty, orange, green, orange, green, orange, green.'],
      ['The flowered green frog on pad 1 leaps right over the crowned orange frog', 'Pads 1 to 9: empty, orange, green, orange, green, orange, green, orange, green.'],
      ['The crowned orange frog on pad 2 hops left', 'Pads 1 to 9: orange, empty, green, orange, green, orange, green, orange, green.'],
      ['The crowned orange frog on pad 4 leaps left over the flowered green frog', 'Pads 1 to 9: orange, orange, green, empty, green, orange, green, orange, green.'],
      ['The crowned orange frog on pad 6 leaps left over the flowered green frog', 'Pads 1 to 9: orange, orange, green, orange, green, empty, green, orange, green.'],
      ['The crowned orange frog on pad 8 leaps left over the flowered green frog', 'Pads 1 to 9: orange, orange, green, orange, green, orange, green, empty, green.'],
      ['The flowered green frog on pad 7 hops right', 'Pads 1 to 9: orange, orange, green, orange, green, orange, empty, green, green.'],
      ['The flowered green frog on pad 5 leaps right over the crowned orange frog', 'Pads 1 to 9: orange, orange, green, orange, empty, orange, green, green, green.'],
      ['The flowered green frog on pad 3 leaps right over the crowned orange frog', 'Pads 1 to 9: orange, orange, empty, orange, green, orange, green, green, green.'],
      ['The crowned orange frog on pad 4 hops left', 'Pads 1 to 9: orange, orange, orange, empty, green, orange, green, green, green.'],
      ['The crowned orange frog on pad 6 leaps left over the flowered green frog', 'Pads 1 to 9: orange, orange, orange, orange, green, empty, green, green, green.'],
      ['The flowered green frog on pad 5 hops right', 'Solved in 24 hops!'],
    ],
  },
  {
    number: 27,
    noun: 'slides',
    best: 30,
    start: 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the log in column 4 and the long log in column 6. 75 slides left.',
    first: [
      'Slide the log in column 4 down 1, to rows 3 and 4',
      'Slide the long log in column 6 down 1, to rows 4 to 6',
      'Slide the long log in column 5 up 1, to rows 3 to 5',
      'Slide the long log in column 1 up 1, to rows 2 to 4',
      'Slide the long log in column 1 up 2, to rows 1 to 3',
    ],
    steps: [
      ['Slide the log in column 4 down 1, to rows 3 and 4', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the log in column 4 and the long log in column 6. 74 slides left.'],
      ['Slide the long log in column 5 up 1, to rows 3 to 5', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the log in column 4, the long log in column 5 and the long log in column 6. 73 slides left.'],
      ['Slide the right log in row 6 right 1, to columns 4 and 5', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the log in column 4, the long log in column 5 and the long log in column 6. 72 slides left.'],
      ['Slide the left log in row 6 right 1, to columns 2 and 3', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the log in column 4, the long log in column 5 and the long log in column 6. 71 slides left.'],
      ['Slide the long log in column 1 down 1, to rows 4 to 6', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the log in column 4, the long log in column 5 and the long log in column 6. 70 slides left.'],
      ['Slide the duck raft left 1, to columns 1 and 2', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 4, the long log in column 5 and the long log in column 6. 69 slides left.'],
      ['Slide the log in column 3 down 2, to rows 3 and 4', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 68 slides left.'],
      ['Slide the log in row 2 left 2, to columns 3 and 4', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 67 slides left.'],
      ['Slide the long log in column 6 up 1, to rows 2 to 4', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 66 slides left.'],
      ['Slide the long log in column 5 up 1, to rows 2 to 4', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 65 slides left.'],
      ['Slide the log in row 5 right 2, to columns 5 and 6', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 64 slides left.'],
      ['Slide the log in column 4 down 1, to rows 4 and 5', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the long log in column 5 and the long log in column 6. 63 slides left.'],
      ['Slide the log in column 3 down 1, to rows 4 and 5', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the long log in column 5 and the long log in column 6. 62 slides left.'],
      ['Slide the duck raft right 2, to columns 3 and 4', 'The raft is on columns 3 and 4 of row 3. Between it and the gap: the long log in column 5 and the long log in column 6. 61 slides left.'],
      ['Slide the log in column 2 up 3, to rows 1 and 2', 'The raft is on columns 3 and 4 of row 3. Between it and the gap: the long log in column 5 and the long log in column 6. 60 slides left.'],
      ['Slide the duck raft left 2, to columns 1 and 2', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the long log in column 5 and the long log in column 6. 59 slides left.'],
      ['Slide the log in column 4 up 1, to rows 3 and 4', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 4, the long log in column 5 and the long log in column 6. 58 slides left.'],
      ['Slide the log in column 3 up 1, to rows 3 and 4', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 57 slides left.'],
      ['Slide the log in row 5 left 3, to columns 2 and 3', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the log in column 4, the long log in column 5 and the long log in column 6. 56 slides left.'],
      ['Slide the log in column 4 down 1, to rows 4 and 5', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3, the long log in column 5 and the long log in column 6. 55 slides left.'],
      ['Slide the long log in column 6 down 2, to rows 4 to 6', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3 and the long log in column 5. 54 slides left.'],
      ['Slide the long log in column 5 down 1, to rows 3 to 5', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3 and the long log in column 5. 53 slides left.'],
      ['Slide the log in row 2 right 1, to columns 4 and 5', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the log in column 3 and the long log in column 5. 52 slides left.'],
      ['Slide the log in column 3 up 2, to rows 1 and 2', 'The raft is on columns 1 and 2 of row 3. Between it and the gap: the long log in column 5. 51 slides left.'],
      ['Slide the duck raft right 1, to columns 2 and 3', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the long log in column 5. 50 slides left.'],
      ['Slide the long log in column 1 up 1, to rows 3 to 5', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the long log in column 5. 49 slides left.'],
      ['Slide the left log in row 6 left 1, to columns 1 and 2', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the long log in column 5. 48 slides left.'],
      ['Slide the right log in row 6 left 1, to columns 3 and 4', 'The raft is on columns 2 and 3 of row 3. Between it and the gap: the long log in column 5. 47 slides left.'],
      ['Slide the long log in column 5 down 1, to rows 4 to 6', 'The raft is on columns 2 and 3 of row 3. Nothing lies between it and the gap. 46 slides left.'],
      ['Slide the duck raft right 3, to columns 5 and 6', 'Solved in 30 slides!'],
    ],
  },
  {
    number: 30,
    noun: 'moves',
    best: 31,
    start: 'Left pillar: 5, 4, 3, 2, 1. Middle pillar: empty. Right pillar: empty.',
    first: [
      'Move the smallest disc to the middle pillar',
      'Move the smallest disc to the right pillar',
    ],
    steps: [
      ['Move the smallest disc to the right pillar', 'Left pillar: 5, 4, 3, 2. Middle pillar: empty. Right pillar: 1.'],
      ['Move disc 2 to the middle pillar', 'Left pillar: 5, 4, 3. Middle pillar: 2. Right pillar: 1.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 5, 4, 3. Middle pillar: 2, 1. Right pillar: empty.'],
      ['Move disc 3 to the right pillar', 'Left pillar: 5, 4. Middle pillar: 2, 1. Right pillar: 3.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 5, 4, 1. Middle pillar: 2. Right pillar: 3.'],
      ['Move disc 2 to the right pillar', 'Left pillar: 5, 4, 1. Middle pillar: empty. Right pillar: 3, 2.'],
      ['Move the smallest disc to the right pillar', 'Left pillar: 5, 4. Middle pillar: empty. Right pillar: 3, 2, 1.'],
      ['Move disc 4 to the middle pillar', 'Left pillar: 5. Middle pillar: 4. Right pillar: 3, 2, 1.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 5. Middle pillar: 4, 1. Right pillar: 3, 2.'],
      ['Move disc 2 to the left pillar', 'Left pillar: 5, 2. Middle pillar: 4, 1. Right pillar: 3.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 5, 2, 1. Middle pillar: 4. Right pillar: 3.'],
      ['Move disc 3 to the middle pillar', 'Left pillar: 5, 2, 1. Middle pillar: 4, 3. Right pillar: empty.'],
      ['Move the smallest disc to the right pillar', 'Left pillar: 5, 2. Middle pillar: 4, 3. Right pillar: 1.'],
      ['Move disc 2 to the middle pillar', 'Left pillar: 5. Middle pillar: 4, 3, 2. Right pillar: 1.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 5. Middle pillar: 4, 3, 2, 1. Right pillar: empty.'],
      ['Move the biggest disc to the right pillar', 'Left pillar: empty. Middle pillar: 4, 3, 2, 1. Right pillar: 5.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 1. Middle pillar: 4, 3, 2. Right pillar: 5.'],
      ['Move disc 2 to the right pillar', 'Left pillar: 1. Middle pillar: 4, 3. Right pillar: 5, 2.'],
      ['Move the smallest disc to the right pillar', 'Left pillar: empty. Middle pillar: 4, 3. Right pillar: 5, 2, 1.'],
      ['Move disc 3 to the left pillar', 'Left pillar: 3. Middle pillar: 4. Right pillar: 5, 2, 1.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 3. Middle pillar: 4, 1. Right pillar: 5, 2.'],
      ['Move disc 2 to the left pillar', 'Left pillar: 3, 2. Middle pillar: 4, 1. Right pillar: 5.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 3, 2, 1. Middle pillar: 4. Right pillar: 5.'],
      ['Move disc 4 to the right pillar', 'Left pillar: 3, 2, 1. Middle pillar: empty. Right pillar: 5, 4.'],
      ['Move the smallest disc to the right pillar', 'Left pillar: 3, 2. Middle pillar: empty. Right pillar: 5, 4, 1.'],
      ['Move disc 2 to the middle pillar', 'Left pillar: 3. Middle pillar: 2. Right pillar: 5, 4, 1.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 3. Middle pillar: 2, 1. Right pillar: 5, 4.'],
      ['Move disc 3 to the right pillar', 'Left pillar: empty. Middle pillar: 2, 1. Right pillar: 5, 4, 3.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 1. Middle pillar: 2. Right pillar: 5, 4, 3.'],
      ['Move disc 2 to the right pillar', 'Left pillar: 1. Middle pillar: empty. Right pillar: 5, 4, 3, 2.'],
      ['Move the smallest disc to the right pillar', 'Solved in 31 moves!'],
    ],
  },
];

/** Level 27's pond in words, as the player can read it before the first slide. */
const MAP_27 = [
  'The pond has 6 rows, from row 1 at the back to row 6 at the front, and 6 columns, from left to right. Up is toward the back.',
  'The gap in the bank is at the right end of row 3, the raft\'s row. Logs across a row slide left and right; logs along a column slide up and down.',
  'Row 1, at the back: columns 1 and 2, open water; column 3, the log in column 3; columns 4 to 6, the long log in row 1.',
  'Row 2: columns 1 and 2, open water; column 3, the log in column 3; column 4, the log in column 4; columns 5 and 6, the log in row 2.',
  'Row 3, the gap at its right end: column 1, the long log in column 1; columns 2 and 3, the duck raft; column 4, the log in column 4; column 5, open water; column 6, the long log in column 6.',
  'Row 4: column 1, the long log in column 1; column 2, the log in column 2; columns 3 and 4, open water; column 5, the long log in column 5; column 6, the long log in column 6.',
  'Row 5: column 1, the long log in column 1; column 2, the log in column 2; columns 3 and 4, the log in row 5; column 5, the long log in column 5; column 6, the long log in column 6.',
  'Row 6, at the front: columns 1 and 2, the left log in row 6; columns 3 and 4, the right log in row 6; column 5, the long log in column 5; column 6, open water.',
  'The duck raft: columns 2 and 3.',
  'The long log in row 1: columns 4 to 6.',
  'The log in column 4: rows 2 and 3.',
  'The long log in column 6: rows 3 to 5.',
  'The long log in column 5: rows 4 to 6.',
  'The long log in column 1: rows 3 to 5.',
  'The log in column 3: rows 1 and 2.',
  'The right log in row 6: columns 3 and 4.',
  'The log in row 2: columns 5 and 6.',
  'The left log in row 6: columns 1 and 2.',
  'The log in column 2: rows 4 and 5.',
  'The log in row 5: columns 3 and 4.',
];

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');
const map = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('list', { name: 'Map' });
const level = (n: number) => LEVELS.find((l) => l.number === n)!;

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list, a map included, takes room on the screen while nothing in it has the focus. */
async function expectUnseen(page: Page) {
  const big = await page.getByTestId('moves-list').evaluate((panel) =>
    [panel, ...panel.querySelectorAll('p, button, li')]
      .map((e) => ({ what: e.tagName + ' ' + (e.textContent ?? '').slice(0, 30), r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 || r.height > 1)
      .map(({ what, r }) => `${what}: ${Math.round(r.width)} by ${Math.round(r.height)}`),
  );
  expect(big, 'parts of the moves list that take room on the screen').toEqual([]);
}

/** No tap reaches the scene in these tests: any pointer press on the page is counted, and must stay at none. */
async function countPointers(page: Page) {
  await page.evaluate(() => {
    (window as any).__pointers = 0;
    for (const type of ['pointerdown', 'touchstart', 'mousedown'])
      window.addEventListener(type, () => ((window as any).__pointers += 1), { capture: true });
  });
}
const pointers = (page: Page) => page.evaluate(() => (window as any).__pointers as number);

/** Counts presses of the Hint button, which these tests never make. */
async function countHints(page: Page) {
  await page.evaluate(() => {
    (window as any).__hints = 0;
    window.addEventListener(
      'click',
      (e) => {
        const b = (e.target as Element | null)?.closest?.('button');
        if (b && (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === 'Hint') (window as any).__hints += 1;
      },
      { capture: true },
    );
  });
}
const hints = (page: Page) => page.evaluate(() => (window as any).__hints as number);

for (const plan of PLANS) {
  test(`level ${plan.number} won with the moves list alone, no hint, and the state said after every move is true`, async ({ page }) => {
    test.slow();
    const l = level(plan.number);
    expect(plan.steps, 'the plan is a shortest win').toHaveLength(plan.best);
    await page.goto(`?quality=low#/level/${l.id}`);
    await expect(page.getByRole('dialog', { name: `Rules: level ${l.number}, ${l.title}` })).toBeVisible();
    await expect(moves(page)).toHaveCount(0);
    await passRulesCard(page, l.title);
    await expectUnseen(page);
    await countPointers(page);
    await countHints(page);

    await expect(said(page)).toHaveText(plan.start);
    await expect(moves(page).getByRole('button')).toHaveText(plan.first);
    if (plan.number === 27) await expect(map(page).getByRole('listitem')).toHaveText(MAP_27);

    for (const [i, [name, after]] of plan.steps.entries()) {
      await press(moves(page).getByRole('button', { name, exact: true }));
      await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
      if (i < plan.best - 1) {
        await expect(page.getByRole('img', { name: new RegExp(`^${countedMoves(i + 1, plan.noun)}, best ${plan.best}$`) }), 'the move counter').toHaveCount(1);
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
      }
    }

    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
    expect((await savedStars(page))[l.id]).toBe(3);
    await expect(moves(page)).toHaveCount(0);
    await expect(page.getByTestId('hint-toast')).toHaveCount(0);
    expect(await pointers(page), 'pointer presses on the page').toBe(0);
    expect(await hints(page), 'presses of the Hint button').toBe(0);
    await expectUnseen(page);
  });
}
