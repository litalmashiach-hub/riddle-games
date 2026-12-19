import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, seedProgress, test } from './fixtures';

/**
 * Level 18, Log Jam, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts) alone,
 * never a tap on the 3D scene. The line after each slide says where the raft is, which logs lie between it and the
 * gap, and the slides left: every line is checked here against words written out in this file, not read from the
 * game. Each button is found by its role and spoken name and pressed with the keyboard (Enter on the focused
 * button: the click VoiceOver's double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 18)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');
const map = (page: Page) => page.getByRole('list', { name: 'Map' });

const C3 = 'the long log in column 3';
const C5 = 'the long log in column 5';
const C6 = 'the back log in column 6';

/** The line for the raft's first column (from 1), the logs in its way, and the slides left. */
function line(raft: number, inWay: string[], left: number): string {
  const way = inWay.length === 0 ? ' Nothing lies between it and the gap.' : ` Between it and the gap: ${inWay.length === 1 ? inWay[0] : `${inWay.slice(0, -1).join(', ')} and ${inWay.at(-1)}`}.`;
  return `The raft is on columns ${raft} and ${raft + 1} of row 3.${way}${left > 0 ? ` ${left} ${left === 1 ? 'slide' : 'slides'} left.` : ''}`;
}

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last slide plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus. */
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

const START_BUTTONS = [
  'Slide the log in column 2 up 1, to rows 4 and 5',
  'Slide the back log in column 6 up 1, to rows 1 and 2',
  'Slide the front log in column 6 down 1, to rows 5 and 6',
  'Slide the log in column 1 down 1, to rows 5 and 6',
  'Slide the long log in column 5 down 1, to rows 3 to 5',
  'Slide the long log in column 5 down 2, to rows 4 to 6',
  'Slide the log in row 5 right 1, to columns 4 and 5',
  'Slide the right log in row 1 right 1, to columns 5 and 6',
  'Slide the left log in row 1 left 1, to columns 1 and 2',
  'Slide the log in row 6 right 1, to columns 4 and 5',
  'Slide the log in row 6 right 2, to columns 5 and 6',
];

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 18, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 18 won from the moves list alone, every line true after every slide', async ({ page }) => {
  test.slow();
  await open(page);
  await expect(said(page)).toHaveText(line(1, [C3, C5, C6], 50));
  await expect(moves(page).getByRole('button')).toHaveText(START_BUTTONS);
  // The pond in words, read when the player wishes: its row with the raft, and where each log lies.
  await expect(map(page).getByRole('listitem')).toContainText([
    'Row 3, the gap at its right end: columns 1 and 2, the duck raft; column 3, the long log in column 3; column 4, open water; column 5, the long log in column 5; column 6, the back log in column 6.',
    'The long log in column 3: rows 2 to 4.',
  ]);

  // The plan, from the pond as heard: clear room below the long log in column 3 so it can drop out of the raft's
  // row, step the raft along to let the logs in columns 1 and 2 climb out of the way, then drop the long logs in
  // columns 3 and 5 and lift the back log in column 6.
  const steps: [string, number, string[]][] = [
    ['Slide the log in column 2 up 1, to rows 4 and 5', 1, [C3, C5, C6]],
    ['Slide the log in row 5 right 1, to columns 4 and 5', 1, [C3, C5, C6]],
    ['Slide the right log in row 1 right 1, to columns 5 and 6', 1, [C3, C5, C6]],
    ['Slide the left log in row 1 right 1, to columns 3 and 4', 1, [C3, C5, C6]],
    ['Slide the log in row 6 left 2, to columns 1 and 2', 1, [C3, C5, C6]],
    ['Slide the long log in column 3 down 2, to rows 4 to 6', 1, [C5, C6]],
    ['Slide the duck raft right 2, to columns 3 and 4', 3, [C5, C6]],
    ['Slide the log in column 2 up 3, to rows 1 and 2', 3, [C5, C6]],
    ['Slide the log in column 1 up 3, to rows 1 and 2', 3, [C5, C6]],
    ['Slide the duck raft left 2, to columns 1 and 2', 1, [C5, C6]],
    ['Slide the long log in column 3 up 2, to rows 2 to 4', 1, [C3, C5, C6]],
    ['Slide the log in row 5 left 3, to columns 1 and 2', 1, [C3, C5, C6]],
    ['Slide the long log in column 5 down 2, to rows 4 to 6', 1, [C3, C6]],
    ['Slide the long log in column 3 down 2, to rows 4 to 6', 1, [C6]],
    ['Slide the duck raft right 2, to columns 3 and 4', 3, [C6]],
    ['Slide the log in column 2 down 1, to rows 2 and 3', 3, [C6]],
    ['Slide the left log in row 1 left 1, to columns 2 and 3', 3, [C6]],
    ['Slide the right log in row 1 left 1, to columns 4 and 5', 3, [C6]],
    ['Slide the back log in column 6 up 1, to rows 1 and 2', 3, []],
  ];
  for (const [i, [name, raft, inWay]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after slide ${i + 1}, ${name}`).toHaveText(line(raft, inWay, 50 - i - 1));
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} slides?, best 20$`) }), 'the slide counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  await press(moves(page).getByRole('button', { name: 'Slide the duck raft right 2, to columns 5 and 6', exact: true }));
  await expect(said(page)).toHaveText('Solved in 20 slides!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 18: running out of slides is said as the loss, and Undo brings the list back', async ({ page }) => {
  test.slow();
  await open(page);
  // One log up and down until Dottie's patience runs out after 50 slides.
  const up = 'Slide the log in column 2 up 1, to rows 4 and 5';
  const down = 'Slide the log in column 2 down 1, to rows 5 and 6';
  for (let i = 0; i < 49; i++) await press(moves(page).getByRole('button', { name: i % 2 ? down : up, exact: true }));
  await expect(said(page)).toHaveText(line(1, [C3, C5, C6], 1));
  await press(moves(page).getByRole('button', { name: down, exact: true }));
  // Where the raft was left, with no count; the splash is the loss card's own words.
  await expect(said(page)).toHaveText(line(1, [C3, C5, C6], 0));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(line(1, [C3, C5, C6], 1));
  await expect(moves(page).getByRole('button', { name: down, exact: true })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});

// The hint, asked for with the keyboard as VoiceOver would, is the name of one button of the moves list, so it names
// its log as the list does: where two logs share a line (column 6 and row 1 on level 18, row 6 on level 27), the
// hint says which one. Each hint is followed by pressing the button of that name, all the way to the win.
for (const number of [18, 27]) {
  test(`level ${number}: every hint on the way to the win names its log as the moves list does`, async ({ page }) => {
    test.slow();
    const lv = LEVELS.find((l) => l.number === number)!;
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 3])));
    await page.goto(`?quality=low#/level/${lv.id}`);
    await passRulesCard(page, lv.title);
    await countPointers(page);
    const hint = page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
    const names = new Set<string>();
    for (let i = 0; i < lv.moves.length; i++) {
      await expect(hint).toBeEnabled({ timeout: 30_000 });
      await hint.focus();
      await hint.press('Enter');
      const toast = page.getByTestId('hint-toast');
      // The toast leads with a bulb, a picture only: the words after it are the hint.
      await expect(toast).toHaveText(/^\W*Slide .+ (?:left|right|up|down) \d+, to (?:rows|columns) \d+ (?:and|to) \d+$/);
      // Read the toast once: it hides itself 5 seconds after it shows, and a second read after that waits forever.
      const text = (await toast.innerText()).trim().replace(/^\W*/, '');
      const [, name] = /^Slide (.+) (?:left|right|up|down) \d+, to /.exec(text)!;
      names.add(name);
      const button = moves(page).getByRole('button', { name: text, exact: true });
      await expect(button, `the button for hint ${i + 1}, ${text}`).toHaveCount(1);
      await press(button);
      await expect(toast, 'the hint leaves once its slide is made').toHaveCount(0);
    }
    await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    // The way to the win moves a log on a shared line, so the hint has had to say which one.
    expect([...names].some((n) => /^the (?:back|front|left|right) /.test(n)), [...names].join('; ')).toBe(true);
    expect(await pointers(page), 'pointer presses on the page').toBe(0);
  });
}
