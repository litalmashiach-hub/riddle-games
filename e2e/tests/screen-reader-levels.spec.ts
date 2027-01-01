import type { Locator, Page } from '@playwright/test';
import { countedMoves } from '../../apps/web/src/spoken';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Levels 2, 3, 4 and 6 the way a VoiceOver player plays them: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-1-screen-reader.spec.ts does for level 1. Every button is found by its
 * role and its spoken name, and pressed with the keyboard (Enter on the focused button: the click that
 * VoiceOver's double tap makes). After each move the list's live region must say the truth, as written out here
 * by hand, not read from the game.
 *
 * No `?debug` hook: the game is not reached into at all.
 */

interface Plan {
  number: number;
  noun: string;
  best: number;
  /** What the live region says once the rules card is gone. */
  start: string;
  /** The buttons at the start, in order. */
  first: string[];
  /** The winning moves, as the buttons name them, and what the live region must say after each one. */
  moves: [string, string][];
  /** A move that loses at once, and what is said then. Only levels that can be lost. */
  loss?: [string, string];
}

const PLANS: Plan[] = [
  {
    number: 2,
    noun: 'crossings',
    best: 7,
    start: 'Near bank: the boat, the wolf, the goat and the cabbage. Far bank: nobody.',
    first: ['Cross alone', 'Take the wolf across', 'Take the goat across', 'Take the cabbage across'],
    moves: [
      ['Take the goat across', 'Near bank: the wolf and the cabbage. Far bank: the boat and the goat.'],
      ['Cross back alone', 'Near bank: the boat, the wolf and the cabbage. Far bank: the goat.'],
      ['Take the wolf across', 'Near bank: the cabbage. Far bank: the boat, the wolf and the goat.'],
      ['Bring the goat back', 'Near bank: the boat, the goat and the cabbage. Far bank: the wolf.'],
      ['Take the cabbage across', 'Near bank: the goat. Far bank: the boat, the wolf and the cabbage.'],
      ['Cross back alone', 'Near bank: the boat and the goat. Far bank: the wolf and the cabbage.'],
      ['Take the goat across', 'Solved in 7 crossings!'],
    ],
    loss: ['Take the wolf across', 'Near bank: the goat and the cabbage. Far bank: the boat and the wolf.'],
  },
  {
    number: 3,
    noun: 'moves',
    best: 6,
    start: '3 litre jug: empty. 5 litre jug: empty.',
    first: ['Fill the 3 litre jug', 'Fill the 5 litre jug'],
    moves: [
      ['Fill the 5 litre jug', '3 litre jug: empty. 5 litre jug: 5 litres, full.'],
      ['Pour the 5 litre jug into the 3 litre jug', '3 litre jug: 3 litres, full. 5 litre jug: 2 litres.'],
      ['Empty the 3 litre jug', '3 litre jug: empty. 5 litre jug: 2 litres.'],
      ['Pour the 5 litre jug into the 3 litre jug', '3 litre jug: 2 litres. 5 litre jug: empty.'],
      ['Fill the 5 litre jug', '3 litre jug: 2 litres. 5 litre jug: 5 litres, full.'],
      ['Pour the 5 litre jug into the 3 litre jug', 'Solved in 6 moves!'],
    ],
  },
  {
    number: 4,
    noun: 'moves',
    best: 15,
    start: 'Left pillar: 4, 3, 2, 1. Middle pillar: empty. Right pillar: empty.',
    first: ['Move the smallest disc to the middle pillar', 'Move the smallest disc to the right pillar'],
    moves: [
      ['Move the smallest disc to the middle pillar', 'Left pillar: 4, 3, 2. Middle pillar: 1. Right pillar: empty.'],
      ['Move disc 2 to the right pillar', 'Left pillar: 4, 3. Middle pillar: 1. Right pillar: 2.'],
      ['Move the smallest disc to the right pillar', 'Left pillar: 4, 3. Middle pillar: empty. Right pillar: 2, 1.'],
      ['Move disc 3 to the middle pillar', 'Left pillar: 4. Middle pillar: 3. Right pillar: 2, 1.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 4, 1. Middle pillar: 3. Right pillar: 2.'],
      ['Move disc 2 to the middle pillar', 'Left pillar: 4, 1. Middle pillar: 3, 2. Right pillar: empty.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 4. Middle pillar: 3, 2, 1. Right pillar: empty.'],
      ['Move the biggest disc to the right pillar', 'Left pillar: empty. Middle pillar: 3, 2, 1. Right pillar: 4.'],
      ['Move the smallest disc to the right pillar', 'Left pillar: empty. Middle pillar: 3, 2. Right pillar: 4, 1.'],
      ['Move disc 2 to the left pillar', 'Left pillar: 2. Middle pillar: 3. Right pillar: 4, 1.'],
      ['Move the smallest disc to the left pillar', 'Left pillar: 2, 1. Middle pillar: 3. Right pillar: 4.'],
      ['Move disc 3 to the right pillar', 'Left pillar: 2, 1. Middle pillar: empty. Right pillar: 4, 3.'],
      ['Move the smallest disc to the middle pillar', 'Left pillar: 2. Middle pillar: 1. Right pillar: 4, 3.'],
      ['Move disc 2 to the right pillar', 'Left pillar: empty. Middle pillar: 1. Right pillar: 4, 3, 2.'],
      ['Move the smallest disc to the right pillar', 'Solved in 15 moves!'],
    ],
  },
  {
    number: 6,
    noun: 'crossings',
    best: 11,
    start: 'Near bank: the barge, three explorers and three guardians. Far bank: nobody.',
    first: ['Take two explorers across', 'Take an explorer and a guardian across', 'Take two guardians across', 'Take one explorer across', 'Take one guardian across'],
    moves: [
      ['Take two guardians across', 'Near bank: three explorers and one guardian. Far bank: the barge and two guardians.'],
      ['Bring one guardian back', 'Near bank: the barge, three explorers and two guardians. Far bank: one guardian.'],
      ['Take two guardians across', 'Near bank: three explorers. Far bank: the barge and three guardians.'],
      ['Bring one guardian back', 'Near bank: the barge, three explorers and one guardian. Far bank: two guardians.'],
      ['Take two explorers across', 'Near bank: one explorer and one guardian. Far bank: the barge, two explorers and two guardians.'],
      ['Bring an explorer and a guardian back', 'Near bank: the barge, two explorers and two guardians. Far bank: one explorer and one guardian.'],
      ['Take two explorers across', 'Near bank: two guardians. Far bank: the barge, three explorers and one guardian.'],
      ['Bring one guardian back', 'Near bank: the barge and three guardians. Far bank: three explorers.'],
      ['Take two guardians across', 'Near bank: one guardian. Far bank: the barge, three explorers and two guardians.'],
      ['Bring one guardian back', 'Near bank: the barge and two guardians. Far bank: three explorers and one guardian.'],
      ['Take two guardians across', 'Solved in 11 crossings!'],
    ],
    loss: ['Take two explorers across', 'Near bank: one explorer and three guardians. Far bank: the barge and two explorers.'],
  },
];

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus: no button of it lies under a finger. */
async function expectUnseen(page: Page) {
  const big = await page.getByTestId('moves-list').evaluate((panel) =>
    [panel, ...panel.querySelectorAll('p, button')]
      .map((e) => ({ what: e.tagName + ' ' + (e.textContent ?? '').slice(0, 30), r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 || r.height > 1)
      .map(({ what, r }) => `${what}: ${Math.round(r.width)} by ${Math.round(r.height)}`),
  );
  expect(big, 'parts of the moves list that take room on the screen').toEqual([]);
}

async function open(page: Page, plan: Plan) {
  const level = LEVELS.find((l) => l.number === plan.number)!;
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level ${level.number}, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await expect(said(page)).toHaveText(plan.start);
  await expect(moves(page).getByRole('button')).toHaveText(plan.first);
  return level;
}

for (const plan of PLANS) {
  test(`level ${plan.number} won with the moves list alone, and the state said after every move is true`, async ({ page }) => {
    const level = await open(page, plan);
    for (const [i, [name, after]] of plan.moves.entries()) {
      await press(moves(page).getByRole('button', { name, exact: true }));
      await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
      if (i < plan.moves.length - 1) {
        await expect(page.getByRole('img', { name: new RegExp(`^${countedMoves(i + 1, plan.noun)}, best ${plan.best}$`) }), 'the move counter').toHaveCount(1);
        // The focus stays in the list, so VoiceOver goes on from there and not from the top of the page.
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
      }
    }
    // The last move's count is on the win card: the top bar, with the counter, hides behind the card, which may
    // come up before a check of the counter could see it.
    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toContainText(`${plan.moves.length} ${plan.noun}.`);
    await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
    expect((await savedStars(page))[level.id]).toBe(3);
    await expect(moves(page)).toHaveCount(0);
    await expectUnseen(page);
  });

  if (plan.loss) {
    const [name, after] = plan.loss;
    test(`level ${plan.number}: a losing move is said, and Undo brings the list back`, async ({ page }) => {
      await open(page, plan);
      await press(moves(page).getByRole('button', { name, exact: true }));
      await expect(said(page)).toHaveText(after);
      await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
      await page.getByRole('dialog', { name: 'Oh no!' }).getByRole('button', { name: 'Undo' }).press('Enter');
      await expect(said(page)).toHaveText(plan.start);
      await expect(moves(page).getByRole('button')).toHaveText(plan.first);
    });
  }
}
