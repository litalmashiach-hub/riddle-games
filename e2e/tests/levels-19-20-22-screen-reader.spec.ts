import type { Locator, Page } from '@playwright/test';
import { countedMoves } from '../../apps/web/src/spoken';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Levels 19, 20 and 22 the way a VoiceOver player plays them: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-1-screen-reader.spec.ts does for level 1. Every button is found by its role
 * and spoken name and pressed with the keyboard (Enter on the focused button: the click VoiceOver's double tap
 * makes). After each move the live region must say what is written out here, worked out by hand from the
 * riddle, not read from the game. No `?debug` hook.
 */

type Plan = { number: number; noun: string; start: string; first: string[]; steps: [string, string][] };

const tiles = (back: string, middle: string, front: string, patience: number) => `Back row: ${back}. Middle row: ${middle}. Front row: ${front}. Shelly's patience: ${patience}.`;
const PLANS: Plan[] = [
  {
    number: 19,
    noun: 'slides',
    start: tiles('7, 5, 2', '8, gap, 3', '1, 4, 6', 60),
    first: ['Slide tile 5 towards you', 'Slide tile 4 away from you', 'Slide tile 8 right', 'Slide tile 3 left'],
    steps: [
      ['Slide tile 4 away from you', tiles('7, 5, 2', '8, 4, 3', '1, gap, 6', 59)],
      ['Slide tile 1 right', tiles('7, 5, 2', '8, 4, 3', 'gap, 1, 6', 58)],
      ['Slide tile 8 towards you', tiles('7, 5, 2', 'gap, 4, 3', '8, 1, 6', 57)],
      ['Slide tile 7 towards you', tiles('gap, 5, 2', '7, 4, 3', '8, 1, 6', 56)],
      ['Slide tile 5 left', tiles('5, gap, 2', '7, 4, 3', '8, 1, 6', 55)],
      ['Slide tile 4 away from you', tiles('5, 4, 2', '7, gap, 3', '8, 1, 6', 54)],
      ['Slide tile 1 away from you', tiles('5, 4, 2', '7, 1, 3', '8, gap, 6', 53)],
      ['Slide tile 8 right', tiles('5, 4, 2', '7, 1, 3', 'gap, 8, 6', 52)],
      ['Slide tile 7 towards you', tiles('5, 4, 2', 'gap, 1, 3', '7, 8, 6', 51)],
      ['Slide tile 5 towards you', tiles('gap, 4, 2', '5, 1, 3', '7, 8, 6', 50)],
      ['Slide tile 4 left', tiles('4, gap, 2', '5, 1, 3', '7, 8, 6', 49)],
      ['Slide tile 1 away from you', tiles('4, 1, 2', '5, gap, 3', '7, 8, 6', 48)],
      ['Slide tile 5 right', tiles('4, 1, 2', 'gap, 5, 3', '7, 8, 6', 47)],
      ['Slide tile 4 towards you', tiles('gap, 1, 2', '4, 5, 3', '7, 8, 6', 46)],
      ['Slide tile 1 left', tiles('1, gap, 2', '4, 5, 3', '7, 8, 6', 45)],
      ['Slide tile 2 left', tiles('1, 2, gap', '4, 5, 3', '7, 8, 6', 44)],
      ['Slide tile 3 away from you', tiles('1, 2, 3', '4, 5, gap', '7, 8, 6', 43)],
      ['Slide tile 6 away from you', 'Solved in 18 slides!'],
    ],
  },
  {
    number: 20,
    noun: 'moves',
    start: 'Bramble waits on his raft. 12 berries left.',
    first: [
      'Start on the lantern islet, with 3 bridges', 'Start on the mushroom islet, with 4 bridges', 'Start on the willow islet, with 4 bridges',
      'Start on the boulder islet, with 2 bridges', 'Start on the stump islet, with 2 bridges', 'Start on the lotus islet, with 4 bridges',
      'Start on the reed islet, with 3 bridges', 'Start on the shell islet, with 2 bridges',
    ],
    // From the lantern islet, one of the two with an odd number of bridges, to the reed islet, the other.
    steps: [
      ['Start on the lantern islet, with 3 bridges', 'Bramble is on the lantern islet. 12 berries left.'],
      ['Cross to the mushroom islet, 3 bridges on from there', 'Bramble is on the mushroom islet. 11 berries left.'],
      ['Cross to the willow islet, 3 bridges on from there', 'Bramble is on the willow islet. 10 berries left.'],
      ['Cross to the boulder islet, 1 bridge on from there', 'Bramble is on the boulder islet. 9 berries left.'],
      ['Cross to the shell islet, 1 bridge on from there', 'Bramble is on the shell islet. 8 berries left.'],
      ['Cross to the willow islet, 1 bridge on from there', 'Bramble is on the willow islet. 7 berries left.'],
      ['Cross to the reed islet, 2 bridges on from there', 'Bramble is on the reed islet. 6 berries left.'],
      ['Cross to the lotus islet, 3 bridges on from there', 'Bramble is on the lotus islet. 5 berries left.'],
      ['Cross to the stump islet, 1 bridge on from there', 'Bramble is on the stump islet. 4 berries left.'],
      ['Cross to the lantern islet, 1 bridge on from there', 'Bramble is on the lantern islet. 3 berries left.'],
      ['Cross to the lotus islet, 1 bridge on from there', 'Bramble is on the lotus islet. 2 berries left.'],
      ['Cross to the mushroom islet, 1 bridge on from there', 'Bramble is on the mushroom islet. 1 berry left.'],
      ['Cross to the reed islet for the last berry', 'Solved in 13 moves!'],
    ],
  },
  {
    number: 22,
    noun: 'flips',
    start: 'Sizes from the top: 5, 3, 6, 1, 4, 2. 12 flips left.',
    first: ['Flip the top 2 pancakes', 'Flip the top 3 pancakes', 'Flip the top 4 pancakes', 'Flip the top 5 pancakes', 'Flip the whole stack'],
    steps: [
      ['Flip the top 2 pancakes', 'Sizes from the top: 3, 5, 6, 1, 4, 2. 11 flips left.'],
      ['Flip the top 3 pancakes', 'Sizes from the top: 6, 5, 3, 1, 4, 2. 10 flips left.'],
      ['Flip the whole stack', 'Sizes from the top: 2, 4, 1, 3, 5, 6. 9 flips left.'],
      ['Flip the top 2 pancakes', 'Sizes from the top: 4, 2, 1, 3, 5, 6. 8 flips left.'],
      ['Flip the top 4 pancakes', 'Sizes from the top: 3, 1, 2, 4, 5, 6. 7 flips left.'],
      ['Flip the top 3 pancakes', 'Sizes from the top: 2, 1, 3, 4, 5, 6. 6 flips left.'],
      ['Flip the top 2 pancakes', 'Solved in 7 flips!'],
    ],
  },
];

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');
const level = (n: number) => LEVELS.find((l) => l.number === n)!;
/** A loss line, as said with or without the loss card's own "Oh no!" in front (pull request 133 drops it). */
const loss = (line: string) => new RegExp(`^(Oh no! )?${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus (see level 1's test). */
async function expectUnseen(page: Page) {
  const big = await page.getByTestId('moves-list').evaluate((panel) =>
    [panel, ...panel.querySelectorAll('p, button')]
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

async function open(page: Page, n: number) {
  const l = level(n);
  await page.goto(`?quality=low#/level/${l.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level ${l.number}, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
}

for (const plan of PLANS) {
  test(`level ${plan.number} won with the moves list alone, and the state said after every move is true`, async ({ page }) => {
    const l = level(plan.number);
    await open(page, plan.number);
    await expect(said(page)).toHaveText(plan.start);
    await expect(moves(page).getByRole('button')).toHaveText(plan.first);
    const best = plan.steps.length;

    for (const [i, [name, after]] of plan.steps.entries()) {
      await press(moves(page).getByRole('button', { name, exact: true }));
      await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
      if (i < plan.steps.length - 1) {
        await expect(page.getByRole('img', { name: new RegExp(`^${countedMoves(i + 1, plan.noun)}, best ${best}$`) }), 'the move counter').toHaveCount(1);
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
      }
    }

    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
    expect((await savedStars(page))[l.id]).toBe(3);
    await expect(moves(page)).toHaveCount(0);
    expect(await pointers(page), 'pointer presses on the page').toBe(0);
    await expectUnseen(page);
  });
}

test('level 20: a start that can\'t win is noted by the scene, a stranding is said, and Undo brings the list back', async ({ page }) => {
  await open(page, 20);
  await press(moves(page).getByRole('button', { name: 'Start on the boulder islet, with 2 bridges', exact: true }));
  await expect(said(page)).toHaveText('Bramble is on the boulder islet. 12 berries left.');
  // The scene's own note says the start can't win, as a status of its own: the line doesn't say it twice.
  await expect(page.getByTestId('bad-start-note')).toHaveText(/never cross every bridge/);
  await press(moves(page).getByRole('button', { name: 'Cross to the shell islet, 1 bridge on from there', exact: true }));
  await press(moves(page).getByRole('button', { name: 'Cross to the willow islet, 3 bridges on from there', exact: true }));
  await press(moves(page).getByRole('button', { name: 'Cross to the boulder islet, no bridge on from there', exact: true }));
  // Where he was left; the berries out of reach are the loss card's own words.
  await expect(said(page)).toHaveText(loss('Bramble is on the boulder islet.'));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText('9 berries still out of reach');
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Bramble is on the willow islet. 10 berries left.');
  await expect(moves(page).getByRole('button')).toHaveText(['Cross to the mushroom islet, 3 bridges on from there', 'Cross to the boulder islet, no bridge on from there', 'Cross to the reed islet, 2 bridges on from there']);
  expect(await pointers(page)).toBe(0);
});

test('level 22: the twelfth flip is said as a loss, with no count, and Undo gives back the last flip', async ({ page }) => {
  await open(page, 22);
  // The whole stack twelve times: each pair of flips puts the stack back, so the twelfth leaves it as at the start.
  const turned = 'Sizes from the top: 2, 4, 1, 6, 3, 5.';
  const start = 'Sizes from the top: 5, 3, 6, 1, 4, 2.';
  for (let f = 1; f <= 12; f++) {
    await press(moves(page).getByRole('button', { name: 'Flip the whole stack', exact: true }));
    const left = 12 - f;
    const stack = f % 2 ? turned : start;
    if (left > 0) await expect(said(page), `after flip ${f}`).toHaveText(`${stack} ${left === 1 ? '1 flip' : `${left} flips`} left.`);
    else await expect(said(page), 'after the last flip').toHaveText(loss(stack));
  }
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(`${turned} 1 flip left.`);
  await expect(moves(page).getByRole('button')).toHaveCount(5);
  expect(await pointers(page)).toBe(0);
});
