import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, passRulesCard, savedStars, test } from './fixtures';

/**
 * Level 25, Firefly Rainbow (level 16's jars, with seven jars and a fifth kind), the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts)
 * alone, never a tap on the 3D scene. The first line says every jar from the top down and the moves left; after
 * each move, only the two jars that changed and the moves left; the "Map" list, every jar. Every line is checked
 * here against jars written out by hand, not read from the game. Each button is found
 * by its role and spoken name and pressed with the keyboard (Enter on the focused button: the click VoiceOver's
 * double tap makes). No `?debug` hook.
 */

const level = LEVELS.find((l) => l.number === 25)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** The kinds by a letter, for jars written by hand: Gold star, Pink heart, green Diamond, Blue bubble, purple Triangle. */
const NAME: Record<string, string> = { G: 'gold star', P: 'pink heart', D: 'green diamond', B: 'blue bubble', T: 'purple triangle' };

/** The line for seven jars written top first ("BPDP" is a blue bubble on a pink heart on …), and the moves left. */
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

const START = ['PGTB', 'BPDT', 'TDGD', 'DPBT', 'BGPG', '', ''];
const START_BUTTONS = [
  'Move the pink heart from jar 1 to empty jar 6',
  'Move the blue bubble from jar 2 to empty jar 6',
  'Move the purple triangle from jar 3 to empty jar 6',
  'Move the green diamond from jar 4 to empty jar 6',
  'Move the blue bubble from jar 5 to empty jar 6',
];

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${level.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 25, ${level.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, level.title);
  await expectUnseen(page);
  await countPointers(page);
}

test('level 25 won from the moves list alone, every line true after every move', async ({ page }) => {
  test.slow();
  await open(page);
  await expect(said(page)).toHaveText(line(START, 36));
  await expect(moves(page).getByRole('button')).toHaveText(START_BUTTONS);
  await expect(page.getByRole('list', { name: 'Map' }).getByRole('listitem')).toHaveText(mapRows(START));

  // The plan, from the jars as heard: a pink heart and a blue bubble into the two empty jars, then each kind
  // gathered on a jar of its own as its fireflies come to the top: the triangles on jar 4, the diamonds on jar 2
  // and then jar 3, the stars on jar 5.
  const steps: [string, string[]][] = [
    ['Move the pink heart from jar 1 to empty jar 6', ['GTB', 'BPDT', 'TDGD', 'DPBT', 'BGPG', 'P', '']],
    ['Move the blue bubble from jar 2 to empty jar 7', ['GTB', 'PDT', 'TDGD', 'DPBT', 'BGPG', 'P', 'B']],
    ['Move the pink heart from jar 2 onto jar 6', ['GTB', 'DT', 'TDGD', 'DPBT', 'BGPG', 'PP', 'B']],
    ['Move the green diamond from jar 4 onto jar 2', ['GTB', 'DDT', 'TDGD', 'PBT', 'BGPG', 'PP', 'B']],
    ['Move the pink heart from jar 4 onto jar 6', ['GTB', 'DDT', 'TDGD', 'BT', 'BGPG', 'PPP', 'B']],
    ['Move the blue bubble from jar 4 onto jar 7', ['GTB', 'DDT', 'TDGD', 'T', 'BGPG', 'PPP', 'BB']],
    ['Move the purple triangle from jar 3 onto jar 4', ['GTB', 'DDT', 'DGD', 'TT', 'BGPG', 'PPP', 'BB']],
    ['Move the green diamond from jar 3 onto jar 2', ['GTB', 'DDDT', 'GD', 'TT', 'BGPG', 'PPP', 'BB']],
    ['Move the blue bubble from jar 5 onto jar 7', ['GTB', 'DDDT', 'GD', 'TT', 'GPG', 'PPP', 'BBB']],
    ['Move the gold star from jar 5 onto jar 1', ['GGTB', 'DDDT', 'GD', 'TT', 'PG', 'PPP', 'BBB']],
    ['Move the pink heart from jar 5 onto jar 6', ['GGTB', 'DDDT', 'GD', 'TT', 'G', 'PPPP', 'BBB']],
    ['Move the gold star from jar 1 onto jar 5', ['GTB', 'DDDT', 'GD', 'TT', 'GG', 'PPPP', 'BBB']],
    ['Move the gold star from jar 1 onto jar 5', ['TB', 'DDDT', 'GD', 'TT', 'GGG', 'PPPP', 'BBB']],
    ['Move the purple triangle from jar 1 onto jar 4', ['B', 'DDDT', 'GD', 'TTT', 'GGG', 'PPPP', 'BBB']],
    ['Move the blue bubble from jar 1 onto jar 7', ['', 'DDDT', 'GD', 'TTT', 'GGG', 'PPPP', 'BBBB']],
    ['Move the gold star from jar 3 onto jar 5', ['', 'DDDT', 'D', 'TTT', 'GGGG', 'PPPP', 'BBBB']],
    ['Move the green diamond from jar 2 onto jar 3', ['', 'DDT', 'DD', 'TTT', 'GGGG', 'PPPP', 'BBBB']],
    ['Move the green diamond from jar 2 onto jar 3', ['', 'DT', 'DDD', 'TTT', 'GGGG', 'PPPP', 'BBBB']],
    ['Move the green diamond from jar 2 onto jar 3', ['', 'T', 'DDDD', 'TTT', 'GGGG', 'PPPP', 'BBBB']],
  ];
  let before = START;
  for (const [i, [name, jars]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(change(before, jars, 36 - i - 1));
    await expect(page.getByRole('list', { name: 'Map' }).getByRole('listitem'), `the map after move ${i + 1}`).toHaveText(mapRows(jars));
    before = jars;
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} moves?, best 20$`) }), 'the move counter').toHaveCount(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
  }
  // Each move a tap can make is a button: the last triangle either way between jars 2 and 4, and the top
  // firefly of each full jar into the empty jar 1. The lone triangle into the empty jar would change nothing,
  // and has none.
  await expect(moves(page).getByRole('button')).toHaveText([
    'Move the purple triangle from jar 2 onto jar 4',
    'Move the green diamond from jar 3 to empty jar 1',
    'Move the purple triangle from jar 4 to empty jar 1',
    'Move the purple triangle from jar 4 onto jar 2',
    'Move the gold star from jar 5 to empty jar 1',
    'Move the pink heart from jar 6 to empty jar 1',
    'Move the blue bubble from jar 7 to empty jar 1',
  ]);
  await press(moves(page).getByRole('button', { name: 'Move the purple triangle from jar 2 onto jar 4', exact: true }));
  await expect(said(page)).toHaveText('Solved in 20 moves!');

  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[level.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 25: running out of moves is said as the loss, and Undo brings the list back', async ({ page }) => {
  test.slow();
  await open(page);
  // Two blue bubbles into the empty jar 6, then one bubble at a time between jars 6 and 7, until the fireflies'
  // patience runs out. With a bubble in each, either way leads to the same sort: one button, from jar 6.
  const split = 'Move the blue bubble from jar 6 to empty jar 7';
  const onto = 'Move the blue bubble from jar 6 onto jar 7';
  const back = 'Move the blue bubble from jar 7 to empty jar 6';
  // A bubble back into the empty jar 6, with one move left: the two jars that changed. Undo after the loss says the same.
  const LEFT_1 = change(['PGTB', 'PDT', 'TDGD', 'DPBT', 'GPG', '', 'BB'], ['PGTB', 'PDT', 'TDGD', 'DPBT', 'GPG', 'B', 'B'], 1);
  await press(moves(page).getByRole('button', { name: 'Move the blue bubble from jar 2 to empty jar 6', exact: true }));
  await press(moves(page).getByRole('button', { name: 'Move the blue bubble from jar 5 onto jar 6', exact: true }));
  await expect(said(page)).toHaveText(change(['PGTB', 'PDT', 'TDGD', 'DPBT', 'BGPG', 'B', ''], ['PGTB', 'PDT', 'TDGD', 'DPBT', 'GPG', 'BB', ''], 34));
  await press(moves(page).getByRole('button', { name: split, exact: true }));
  await expect(moves(page).getByRole('button', { name: 'Move the blue bubble from jar 7 onto jar 6', exact: true })).toHaveCount(0);
  for (let i = 0; i < 32; i++) await press(moves(page).getByRole('button', { name: i % 2 ? back : onto, exact: true }));
  await expect(said(page)).toHaveText(LEFT_1);
  await press(moves(page).getByRole('button', { name: onto, exact: true }));
  // Where the fireflies were left, with no count; the buzzing off is the loss card's own words.
  await expect(said(page)).toHaveText(line(['PGTB', 'PDT', 'TDGD', 'DPBT', 'GPG', '', 'BB'], 0));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText(LEFT_1);
  await expect(moves(page).getByRole('button', { name: onto, exact: true })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});
