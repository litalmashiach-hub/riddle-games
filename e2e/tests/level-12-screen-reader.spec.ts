import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, savedStars, test, waitForSession } from './fixtures';

/**
 * Level 12, The Twelve Coins, the way a VoiceOver player plays it: with the moves list (apps/web/src/movesList.ts),
 * never a tap on the 3D scene, as level-11-screen-reader.spec.ts does for level 11. Levels open in order, so without
 * this a blind player stops here. Every button is found by its role and spoken name and pressed with the keyboard
 * (Enter on the focused button: the click VoiceOver's double tap makes). After each move the live region must say
 * what is written out here, worked out by hand from the riddle, not read from the game. No `?debug` hook.
 */

const l = LEVELS.find((x) => x.number === 12)!;
const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const map = (page: Page) => page.getByRole('list', { name: 'Map' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

const START = 'Could be heavier or lighter: coins 1 to 12. 3 weighings left.';
const NAMES = Array.from({ length: 12 }, (_, i) => [`Coin ${i + 1} is the fake, heavier`, `Coin ${i + 1} is the fake, lighter`]).flat();
const FIRST = [
  'Coin 1 against 2',
  'Coins 1 and 2 against 3 and 4',
  'Coins 1 to 3 against 4 to 6',
  'Coins 1 to 4 against 5 to 8',
  'Coins 1 to 5 against 6 to 10',
  'Coins 1 to 6 against 7 to 12',
  ...NAMES,
];

/** Presses a moves-list button as VoiceOver would: focus on it, then activate it. Waits while the last weighing plays out. */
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

async function open(page: Page) {
  await page.goto(`?quality=low#/level/${l.id}`);
  await expect(page.getByRole('dialog', { name: `Rules: level 12, ${l.title}` })).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await passRulesCard(page, l.title);
  await expectUnseen(page);
  await countPointers(page);
  await expect(said(page)).toHaveText(START);
  await expect(map(page).getByRole('listitem')).toHaveText(['No weighings yet. The balance may be used 3 times.']);
  await expect(moves(page).getByRole('button')).toHaveText(FIRST);
}

test('level 12 won with the moves list alone, in 4 moves, and the state said after every move is true', async ({ page }) => {
  await open(page);
  // The scene keeps its own controls for a sighted player.
  await expect(page.getByRole('button', { name: /^Weigh/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Name the fake', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Clues on', exact: true })).toHaveCount(1);

  // Worked out by hand: four against four; then three proven genuine coins against three of the doubtful four;
  // then two of the three that may be light. The vault picks its answers; the words follow from them by the rules.
  const steps: [string, string][] = [
    ['Coins 1 to 4 against 5 to 8', 'Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.'],
    ['Coins 1 to 3 against 9 to 11', 'Coins 1 to 3 against 9 to 11: the left side is heavier. Could only be lighter: coins 9 to 11. Genuine: coins 1 to 8 and 12. 1 weighing left.'],
    ['Coin 9 against 10', 'Coin 9 against 10: the right side is heavier. Could only be lighter: coin 9. Genuine: coins 1 to 8 and 10 to 12. No weighings left.'],
    ['Coin 9 is the fake, lighter', 'Solved in 4 moves!'],
  ];
  for (const [i, [name, after]] of steps.entries()) {
    await press(moves(page).getByRole('button', { name, exact: true }));
    await expect(said(page), `after move ${i + 1}, ${name}`).toHaveText(after);
    if (i < steps.length - 1) {
      await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} moves?, best 4$`) }), 'the move counter').toHaveCount(1);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="moves-list"]'))).toBe(true);
    }
    if (i === 1)
      await expect(map(page).getByRole('listitem')).toHaveText([
        'Weighing 1, coins 1 to 4 against 5 to 8: perfect balance.',
        'Weighing 2, coins 1 to 3 against 9 to 11: the left side is heavier.',
      ]);
    if (i === 2) await expect(moves(page).getByRole('button')).toHaveText(NAMES);
  }
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('3 of 3 stars')).toBeVisible();
  expect((await savedStars(page))[l.id]).toBe(3);
  await expect(moves(page)).toHaveCount(0);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  await expectUnseen(page);
});

test('level 12: a guess is said as a loss, the card gives the reason, and Undo brings the list back', async ({ page }) => {
  await open(page);
  await press(moves(page).getByRole('button', { name: 'Coins 1 to 4 against 5 to 8', exact: true }));
  await expect(said(page)).toHaveText('Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.');
  // Naming a coin that might be the fake, before it is proven: a guess.
  await press(moves(page).getByRole('button', { name: 'Coin 9 is the fake, heavier', exact: true }));
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  // The card says that it was a guess, and names another answer that still fits: never "Right coin".
  await expect(card).toContainText('A guess is not a proof! Your weighings still fit 8 answers. It could just as well be coin 9, lighter.');
  await expect(card).not.toContainText('Right coin');
  await expect(said(page)).toHaveText(/^(Oh no! )?Coins 1 to 4 against 5 to 8: perfect balance\. Could be heavier or lighter: coins 9 to 12\. Genuine: coins 1 to 8\. 2 weighings left\.$/);
  await expect(moves(page)).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).press('Enter');
  await expect(said(page)).toHaveText('Coins 1 to 4 against 5 to 8: perfect balance. Could be heavier or lighter: coins 9 to 12. Genuine: coins 1 to 8. 2 weighings left.');
  await expect(moves(page).getByRole('button', { name: 'Coin 9 is the fake, heavier', exact: true })).toHaveCount(1);
  expect(await pointers(page)).toBe(0);
});

/**
 * A screen reader reads the scene's buttons in the page's order, and a sighted helper beside a VoiceOver player
 * sees them in the panel's order: the two must be one. On a phone held sideways with grown words, "Clear" moves
 * down beside "Clues" (Scene.tsx, CONTROLS_CSS), third in the column; it was moved on screen alone, and VoiceOver
 * still read it first, before "Weigh" and "Name the fake" above it. Here, at every layout the panel takes (a phone
 * held sideways at the three iPhone sizes, a phone held upright) and at standard and grown words, the buttons that
 * are read, in the order of the accessibility tree, must be the buttons in view, row by row from the top and left to
 * right in a row. Each button in view is read once. The scene's own taps (coins) go through the `?debug` camera.
 * The order on screen is taken from the panel as it is drawn, so the check holds whatever layout the panel takes.
 */

const SCREENS = [
  { width: 852, height: 393, name: 'iPhone held sideways' },
  { width: 667, height: 375, name: 'small iPhone held sideways' },
  { width: 956, height: 440, name: 'largest iPhone held sideways' },
  { width: 390, height: 844, name: 'iPhone held upright' },
];

/** Where coin i lies on the table. From traySlot() in levels/12-twelve-coins/src/Scene.tsx (as touch-layout.spec.ts). */
const coinSlot = (i: number) => [((i % 6) - 2.5) * 0.8, 0.95, 1.15 + Math.floor(i / 6) * 0.72] as const;

/** A tap on the scene where a point of the 3D world is drawn, by the camera that `?debug` shows. */
async function tapWorld(page: Page, world: readonly [number, number, number]) {
  const at = await page.evaluate((w) => {
    const { camera } = window.__camera!;
    camera.updateMatrixWorld();
    const v = camera.position.clone().set(w[0], w[1], w[2]).project(camera);
    const r = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, world);
  await page.touchscreen.tap(at.x, at.y);
}

/** The panel's buttons in view, row by row from the top, and left to right in each row; by their spoken names. */
function shownOrder(page: Page) {
  return page.locator('.tc-buttons').evaluate((row) => {
    const spoken = (b: Element) => {
      const c = b.cloneNode(true) as Element;
      c.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove());
      return (c.textContent ?? '').trim().replace(/\s+/g, ' ');
    };
    const boxes = [...row.querySelectorAll(':scope > button')]
      .map((b) => ({ name: spoken(b), r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 && r.height > 1);
    // One row: boxes whose middles lie within the other's height.
    boxes.sort((a, b) => {
      const sameRow = Math.abs(a.r.top + a.r.height / 2 - (b.r.top + b.r.height / 2)) < Math.min(a.r.height, b.r.height) / 2;
      return sameRow ? a.r.left - b.r.left : a.r.top - b.r.top;
    });
    return boxes.map((b) => b.name);
  });
}

/** The panel's buttons as a screen reader goes through them: the accessibility tree, in its order. */
async function readOrder(page: Page) {
  const tree = await page.locator('.tc-buttons').ariaSnapshot();
  return [...tree.matchAll(/- button "([^"]*)"/g)].map((m) => m[1]);
}

/**
 * The buttons read are the buttons in view, in the same order, each once. `want` are the buttons that must be in
 * view (in any order): the panel's buttons change with the state, and it is read once they are all there.
 */
async function expectReadAsShown(page: Page, where: string, want: string[]) {
  await expect
    .poll(async () => {
      const shown = await shownOrder(page);
      return want.filter((name) => !shown.includes(name));
    }, { message: `${where}: buttons not yet in view` })
    .toEqual([]);
  const shown = await shownOrder(page);
  expect(new Set(shown).size, `${where}: each button in view once (${shown.join(', ')})`).toBe(shown.length);
  expect(await readOrder(page), `${where}: the order a screen reader reads them in`).toEqual(shown);
}

for (const [text, body] of [['standard', SYSTEM_BODY.standard], ['largest plain', SYSTEM_BODY.xxxLarge], ['largest', SYSTEM_BODY.ax5]] as const) {
  test(`level 12's own buttons are read in the order they are shown, at every layout (${text} text)`, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: the screen is set here');
    await setSystemBodySize(page, body);
    for (const screen of SCREENS) {
      const where = `${screen.name}, ${screen.width} by ${screen.height}, ${text} text`;
      await page.setViewportSize({ width: screen.width, height: screen.height });
      // A fresh load at each size (the same address again would only move within the page).
      await page.goto('about:blank');
      await page.goto(`?all&debug&quality=low#/level/${l.id}`);
      await waitForSession(page, l.id);
      await passRulesCard(page, l.title);
      const grown = await page.evaluate(() => document.documentElement.dataset.textGrow ?? '1');
      expect(grown !== '1', `${where}: the words have grown`).toBe(body !== SYSTEM_BODY.standard);
      await expectReadAsShown(page, `${where}, at the start`, ['Weigh (3 left)', 'Name the fake']);
      // A coin on a pan brings Clear: first, or third beside "Clues" where the words have grown on a phone held sideways
      // (the order is the panel's own; it is read as it shows).
      await tapWorld(page, coinSlot(0));
      await expect(page.getByRole('button', { name: 'Clear', exact: true }), `${where}: Clear, once and read once`).toHaveCount(1);
      await expectReadAsShown(page, `${where}, with a coin on a pan`, ['Clear', 'Weigh (3 left)', 'Name the fake']);
      // Clues off: the same buttons, the last one renamed.
      await page.getByRole('button', { name: 'Clues on', exact: true }).tap();
      await expectReadAsShown(page, `${where}, with Clues off`, ['Clear', 'Weigh (3 left)', 'Name the fake']);
      await expect(page.getByRole('button', { name: 'Clues off', exact: true })).toHaveCount(1);
      // Naming the fake: Heavier, Lighter and Back once a coin is picked.
      await page.getByRole('button', { name: 'Name the fake', exact: true }).tap();
      await tapWorld(page, coinSlot(7));
      await expectReadAsShown(page, `${where}, saying heavier or lighter`, ['Heavier', 'Lighter', 'Back']);
    }
  });
}
