import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 16, Firefly Jars, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts)
 * alone, never a tap on the 3D scene. The first line says every jar from the top down and the moves left; after
 * each move, only the two jars that changed and the moves left; the "Map" list, every jar. Every line is checked
 * here against jars written out by hand, not read from the game. Each button is found
 * by its role and spoken name and pressed with the keyboard (Enter on the focused button: the click VoiceOver's
 * double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 16)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** The kinds by a letter, for jars written by hand: Gold star, Pink heart, green Diamond, Blue bubble. */
const NAME: Record<string, string> = { G: 'gold star', P: 'pink heart', D: 'green diamond', B: 'blue bubble' };

/** The line for six jars written top first ("BPDP" is a blue bubble on a pink heart on …), and the moves left. */
function line(jars: string[], left: number): string {
  return `Top first. ${jars.map(jarLine).join(' ')}${leftWords(left)}`;
}

/** The line after a move or an undo: the jars that differ from the ones heard before, and the moves left. */
function change(before: string[], after: string[], left: number): string {
  return `Top first. ${after.flatMap((j, i) => (j === before[i] ? [] : [jarLine(j, i)])).join(' ')}${leftWords(left)}`;
}

/** The map: every jar, top first. */
const mapRows = (jars: string[]) => ['Every jar, top first.', ...jars.map(jarLine)];

function jarLine(j: string, i: number): string {
  if (!j) return `Jar ${i + 1}: empty.`;
  const runs = j.match(/(.)\1*/g)!.map((run) => (run.length === 1 ? `a ${NAME[run[0]]}` : `${run.length} ${NAME[run[0]]}s`));
  return `Jar ${i + 1}: ${runs.join(', ')}.`;
}
const leftWords = (left: number) => (left > 0 ? ` ${left} ${left === 1 ? 'move' : 'moves'} left.` : '');

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached();
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await button.focus();
  await button.press('Enter');
}

/** No part of the list takes room on the screen while nothing in it has the focus. */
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

const START = ['BPDP', 'PBGD', 'GBDG', 'GPBD', '', ''];
const START_BUTTONS = [
  'Move the blue bubble from jar 1 to empty jar 5',
  'Move the pink heart from jar 2 to empty jar 5',
  'Move the gold star from jar 3 to empty jar 5',
  'Move the gold star from jar 4 to empty jar 5',
];

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 16, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 16 won from the moves list alone, every line true after every move', async ({ page }) => {
  await open(page);
  await expect(said(page)).toHaveText(line(START, 30));
  await expect(moves(page).getByRole('button')).toHaveText(START_BUTTONS);
  await expect(page.getByRole('list', { name: 'Map' }).getByRole('listitem')).toHaveText(mapRows(START));

  // The plan, from the jars as heard: open up jar 1 into the two empty jars, gather each kind on its own jar as
  // its fireflies come to the top, and empty jar 4 last.
  const steps: [string, string[]][] = [
    ['Move the blue bubble from jar 1 to empty jar 5', ['PDP', 'PBGD', 'GBDG', 'GPBD', 'B', '']],
    ['Move the pink heart from jar 1 to empty jar 6', ['DP', 'PBGD', 'GBDG', 'GPBD', 'B', 'P']],
    ['Move the pink heart from jar 2 onto jar 6', ['DP', 'BGD', 'GBDG', 'GPBD', 'B', 'PP']],
    ['Move the blue bubble from jar 2 onto jar 5', ['DP', 'GD', 'GBDG', 'GPBD', 'BB', 'PP']],
    ['Move the gold star from jar 3 onto jar 2', ['DP', 'GGD', 'BDG', 'GPBD', 'BB', 'PP']],
    ['Move the blue bubble from jar 3 onto jar 5', ['DP', 'GGD', 'DG', 'GPBD', 'BBB', 'PP']],
    ['Move the green diamond from jar 3 onto jar 1', ['DDP', 'GGD', 'G', 'GPBD', 'BBB', 'PP']],
    ['Move the gold star from jar 2 onto jar 3', ['DDP', 'GD', 'GG', 'GPBD', 'BBB', 'PP']],
    ['Move the gold star from jar 2 onto jar 3', ['DDP', 'D', 'GGG', 'GPBD', 'BBB', 'PP']],
    ['Move the green diamond from jar 1 onto jar 2', ['DP', 'DD', 'GGG', 'GPBD', 'BBB', 'PP']],
    ['Move the green diamond from jar 1 onto jar 2', ['P', 'DDD', 'GGG', 'GPBD', 'BBB', 'PP']],
    ['Move the pink heart from jar 1 onto jar 6', ['', 'DDD', 'GGG', 'GPBD', 'BBB', 'PPP']],
    ['Move the gold star from jar 4 onto jar 3', ['', 'DDD', 'GGGG', 'PBD', 'BBB', 'PPP']],
    ['Move the pink heart from jar 4 onto jar 6', ['', 'DDD', 'GGGG', 'BD', 'BBB', 'PPPP']],
    ['Move the blue bubble from jar 4 onto jar 5', ['', 'DDD', 'GGGG', 'D', 'BBBB', 'PPPP']],
  ];
  let before = START;
  for (const [i, [name, jars]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(change(before, jars, 30 - i - 1));
    await expect(page.getByRole('list', { name: 'Map' }).getByRole('listitem'), `the map after move ${i + 1}`).toHaveText(mapRows(jars));
    before = jars;
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} moves?, best 16$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // Each move a tap can make is a button: the top firefly of each jar into the empty jar 1, and a green diamond
  // either way between jars 2 and 4. The lone diamond into the empty jar would change nothing, and has none.
  await expect(moves(page).getByRole('button')).toHaveText([
    'Move the green diamond from jar 2 to empty jar 1',
    'Move the green diamond from jar 2 onto jar 4',
    'Move the gold star from jar 3 to empty jar 1',
    'Move the green diamond from jar 4 onto jar 2',
    'Move the blue bubble from jar 5 to empty jar 1',
    'Move the pink heart from jar 6 to empty jar 1',
  ]);
  await press(moves(page).getByRole('button', { name: 'Move the green diamond from jar 4 onto jar 2', exact: true }));
  await expect(said(page)).toHaveText('Solved in 16 moves!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 16: running out of moves is said as the loss, and Undo brings the list back', async ({ page }) => {
  test.slow();
  await open(page);
  // Two gold stars into the empty jar 5, then one star at a time between jars 5 and 6, until the fireflies'
  // patience runs out. With a star in each, either way leads to the same sort: one button, from jar 5.
  const split = 'Move the gold star from jar 5 to empty jar 6';
  const onto = 'Move the gold star from jar 5 onto jar 6';
  const back = 'Move the gold star from jar 6 to empty jar 5';
  // A star back into the empty jar 5, with one move left: the two jars that changed. Undo after the loss says the same.
  const LEFT_1 = change(['BPDP', 'PBGD', 'BDG', 'PBD', '', 'GG'], ['BPDP', 'PBGD', 'BDG', 'PBD', 'G', 'G'], 1);
  await press(moves(page).getByRole('button', { name: 'Move the gold star from jar 3 to empty jar 5', exact: true }));
  await press(moves(page).getByRole('button', { name: 'Move the gold star from jar 4 onto jar 5', exact: true }));
  await expect(said(page)).toHaveText(change(['BPDP', 'PBGD', 'BDG', 'GPBD', 'G', ''], ['BPDP', 'PBGD', 'BDG', 'PBD', 'GG', ''], 28));
  await press(moves(page).getByRole('button', { name: split, exact: true }));
  await expect(moves(page).getByRole('button', { name: 'Move the gold star from jar 6 onto jar 5', exact: true })).toHaveCount(0);
  for (let i = 0; i < 26; i++) await press(moves(page).getByRole('button', { name: i % 2 ? back : onto, exact: true }));
  await expect(said(page)).toHaveText(LEFT_1);
  await press(moves(page).getByRole('button', { name: onto, exact: true }));
  // Where the fireflies were left, with no count; the buzzing off is the loss card's own words.
  await expect(said(page)).toHaveText(line(['BPDP', 'PBGD', 'BDG', 'PBD', '', 'GG'], 0));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(LEFT_1);
  await expect(moves(page).getByRole('button', { name: onto, exact: true })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});

test('level 16: a restart after one move says every jar again, as at the start', async ({ page }) => {
  await open(page);
  const first = 'Move the blue bubble from jar 1 to empty jar 5';
  const AFTER = ['PDP', 'PBGD', 'GBDG', 'GPBD', 'B', ''];
  await press(moves(page).getByRole('button', { name: first, exact: true }));
  await expect(said(page)).toHaveText(change(START, AFTER, 29));
  const restart = page.getByRole('button', { name: 'Restart', exact: true }).filter({ visible: true }).first();
  await expect(restart).toBeEnabled({ timeout: 30_000 });
  await restart.focus();
  await restart.press('Enter');
  // A fresh start: the whole line, not only the two jars that changed back.
  await expect(said(page)).toHaveText(line(START, 30));
  await expect(moves(page).getByRole('button')).toHaveText(START_BUTTONS);
  // The next move is short again.
  await press(moves(page).getByRole('button', { name: first, exact: true }));
  await expect(said(page)).toHaveText(change(START, AFTER, 29));
  expect(await pointers(page)).toBe(0);
});
