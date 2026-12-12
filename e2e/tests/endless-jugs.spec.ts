import type { Locator, Page } from '@playwright/test';
import { SYSTEM_BODY, setSystemBodySize, textFaults } from '../textFit';
import { PROGRESS_KEY, expect, test } from './fixtures';

/**
 * Endless Jugs (docs/endless-jugs.md): two-jug riddles made in code, one after another, in level 3's scene.
 *
 * These tests play it the way a VoiceOver player does: by the moves list alone (apps/web/src/movesList.ts), every
 * button found by its role and spoken name and pressed with the keyboard, never a tap on the 3D scene, and no
 * `?debug` hook for the play itself. Nothing here is read from the game's generator or solver: each riddle's jugs and
 * goal are read from its rules card, as a player reads them; the test then finds the fewest moves with a search
 * of its own, holds the game's "best" to that number, and plays those moves. So a riddle the game showed that
 * could not be won, or whose par was wrong, fails here.
 *
 * `?seed=N` fixes the run (website only), so the same riddles come every time.
 */

interface Riddle {
  small: number;
  big: number;
  goal: number;
}
type Pos = [number, number];
interface Step {
  /** The moves-list button's name. */
  label: string;
  to: Pos;
}

/** Every move from a position, with the name its button has. */
function steps({ small, big }: Riddle, [x, y]: Pos): Step[] {
  const S = `the ${small} litre jug`;
  const B = `the ${big} litre jug`;
  const sb = Math.min(x, big - y);
  const bs = Math.min(y, small - x);
  const all: Step[] = [
    { label: `Fill ${S}`, to: [small, y] },
    { label: `Empty ${S}`, to: [0, y] },
    { label: `Pour ${S} into ${B}`, to: [x - sb, y + sb] },
    { label: `Fill ${B}`, to: [x, big] },
    { label: `Empty ${B}`, to: [x, 0] },
    { label: `Pour ${B} into ${S}`, to: [x + bs, y - bs] },
  ];
  return all.filter((s) => s.to[0] !== x || s.to[1] !== y);
}

/** The fewest moves from two empty jugs to the goal in one of them: a breadth-first search of the test's own. */
function shortest(r: Riddle): Step[] | null {
  const key = (p: Pos) => p.join(',');
  const from = new Map<string, { prev: string; step: Step } | null>([['0,0', null]]);
  let edge: Pos[] = [[0, 0]];
  while (edge.length) {
    const next: Pos[] = [];
    for (const p of edge) {
      for (const step of steps(r, p)) {
        if (from.has(key(step.to))) continue;
        from.set(key(step.to), { prev: key(p), step });
        if (step.to[0] === r.goal || step.to[1] === r.goal) {
          const path: Step[] = [];
          for (let k = key(step.to); from.get(k); k = from.get(k)!.prev) path.unshift(from.get(k)!.step);
          return path;
        }
        next.push(step.to);
      }
    }
    edge = next;
  }
  return null;
}

/** What the moves list says a position is. Written out here, not taken from the game. */
function line({ small, big }: Riddle, [x, y]: Pos): string {
  const holds = (n: number, cap: number) => (n === 0 ? 'empty' : `${n} ${n === 1 ? 'litre' : 'litres'}${n === cap ? ', full' : ''}`);
  return `${small} litre jug: ${holds(x, small)}. ${big} litre jug: ${holds(y, big)}.`;
}

const moves = (page: Page) => page.getByRole('list', { name: 'Moves you can make' });
const said = (page: Page) => page.getByRole('region', { name: 'Moves' }).getByRole('status');

/** Presses a button as VoiceOver's double tap does: focus on it, then activate it. Waits while the last move plays out. */
async function press(button: Locator) {
  await expect(button).toBeAttached({ timeout: 60_000 });
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
  await button.focus();
  await button.press('Enter');
}

/** Any pointer press on the page is counted, and must stay at none: the riddles are played by the list alone. */
async function countPointers(page: Page) {
  await page.addInitScript(() => {
    (window as any).__pointers = 0;
    for (const type of ['pointerdown', 'touchstart', 'mousedown']) window.addEventListener(type, () => ((window as any).__pointers += 1), { capture: true });
  });
}
const pointers = (page: Page) => page.evaluate(() => (window as any).__pointers as number);

/** Everything the page keeps on the device, as text. */
const stored = (page: Page) => page.evaluate(() => JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort()]));

/** Reads riddle number `n`'s rules card: its jugs and its goal, as the card says them. */
async function readRules(page: Page, n: number): Promise<Riddle> {
  const card = page.getByRole('dialog', { name: `Rules: riddle ${n}, Endless Jugs` });
  await expect(card).toBeVisible({ timeout: 60_000 });
  const text = await card.innerText();
  const goal = Number(text.match(/Get exactly (\d+) litres? of water into one jug\./)?.[1]);
  const jugs = text.match(/You have an? (\d+) litre jug and an? (\d+) litre jug/);
  expect(goal, `riddle ${n}: the goal on the rules card: ${text}`).toBeGreaterThan(0);
  expect(jugs, `riddle ${n}: the jugs on the rules card: ${text}`).not.toBeNull();
  return { small: Number(jugs![1]), big: Number(jugs![2]), goal };
}

/**
 * Wins riddle number `n` by the moves list, in the fewest moves, and checks every line said on the way.
 * Leaves the win card up. Returns the riddle and its par.
 */
async function winByList(page: Page, n: number): Promise<Riddle & { par: number }> {
  const riddle = await readRules(page, n);
  const where = `riddle ${n} (${riddle.small} and ${riddle.big} litres, measure ${riddle.goal})`;
  const path = shortest(riddle);
  expect(path, `${where} can be won`).not.toBeNull();
  const par = path!.length;
  expect(par, `${where} is no trivial riddle`).toBeGreaterThanOrEqual(3);
  expect(par, `${where} is not too long`).toBeLessThanOrEqual(10);
  // The card's own promise, held to the test's search.
  await expect(page.getByText(`Solve it in ${par} moves, with no hint, for three stars.`), `${where}: the par on the rules card`).toBeVisible();

  await press(page.getByRole('button', { name: "Let's go!" }));
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  await expect(page.getByRole('img', { name: `Riddle ${n}: Endless Jugs, the riddle's scene` })).toBeVisible();
  await expect(said(page), `${where}: the first line`).toHaveText(line(riddle, [0, 0]));
  await expect(moves(page).getByRole('button'), `${where}: the first buttons`).toHaveText(steps(riddle, [0, 0]).map((s) => s.label));

  for (const [i, step] of path!.entries()) {
    await press(moves(page).getByRole('button', { name: step.label, exact: true }));
    const last = i === par - 1;
    await expect(said(page), `${where}: after move ${i + 1}, ${step.label}`).toHaveText(last ? `Solved in ${par} moves!` : line(riddle, step.to));
    // The counter says the moves made. After the winning move the win card can come at once, and the shell then
    // hides the top bar under it (still on the page, but out of sight): so the last count is read hidden or not.
    // Before that the counter must be in view.
    await expect(page.getByRole('img', { name: new RegExp(`^${i + 1} moves?, best ${par}$`), includeHidden: last }), `${where}: the move counter`).toHaveCount(1);
    if (!last) await expect(moves(page).getByRole('button'), `${where}: the buttons after move ${i + 1}`).toHaveText(steps(riddle, step.to).map((s) => s.label));
  }

  const won = page.getByRole('dialog', { name: 'Solved!' });
  await expect(won).toBeVisible({ timeout: 60_000 });
  await expect(won.getByLabel('3 of 3 stars'), `${where}: three stars for the fewest moves`).toBeVisible();
  await expect(won.getByText(`${par} moves. Perfect, that is the shortest solution!`)).toBeVisible();
  await expect(won.getByText(`${n} ${n === 1 ? 'riddle' : 'riddles'} solved this visit, ${3 * n} stars.`), `${where}: the run so far`).toBeVisible();
  return { ...riddle, par };
}

/** Ten riddles of one run, won one after another by the list. */
async function winTen(page: Page, seed: number) {
  await countPointers(page);
  await page.goto(`?seed=${seed}&quality=low#/endless`);
  const before = await stored(page);
  const seen: string[] = [];
  const pars: number[] = [];
  for (let n = 1; n <= 10; n++) {
    const r = await winByList(page, n);
    seen.push(`${r.small}-${r.big}-${r.goal}`);
    pars.push(r.par);
    if (n < 10) await press(page.getByRole('button', { name: 'Next riddle' }));
  }
  expect(new Set(seen).size, `ten different riddles: ${seen.join(', ')}`).toBe(10);
  // Short ones first, then longer: the first three are won in 4 or fewer, and from the seventh on in 6 or more.
  expect(Math.max(...pars.slice(0, 3)), `pars ${pars.join(', ')}`).toBeLessThanOrEqual(4);
  expect(Math.min(...pars.slice(6)), `pars ${pars.join(', ')}`).toBeGreaterThanOrEqual(6);
  expect(await pointers(page), 'pointer presses on the page').toBe(0);
  // Thirty stars won, and nothing new kept on the device: no stars, no run, no seed.
  expect(await stored(page), 'what the page keeps on the device').toBe(before);
  expect(await page.evaluate((key) => localStorage.getItem(key), PROGRESS_KEY), 'saved progress').toBeNull();
  test.info().annotations.push({ type: 'riddles', description: seen.map((k, i) => `${k} (par ${pars[i]})`).join(', ') });
}

test('ten riddles of run 7 are won from the moves list alone, each in its par', async ({ page }) => {
  test.setTimeout(1_500_000);
  await winTen(page, 7);
});

test('ten riddles of run 2026 are won from the moves list alone, each in its par', async ({ page }) => {
  test.setTimeout(1_500_000);
  await winTen(page, 2026);
});

test('the map has one card for it, after the last world, and All levels comes back to the map', async ({ page }) => {
  await page.goto('?seed=7&quality=low#/');
  const card = page.getByRole('button', { name: 'Endless Jugs: A new measuring riddle every time.' });
  await expect(card).toHaveCount(1);
  // The last thing on the map: no level's card comes after it.
  const order = await page.evaluate(() => [...document.querySelectorAll('button[aria-label]')].map((b) => b.getAttribute('aria-label')!).filter((n) => /^(Level \d+|Endless Jugs):/.test(n)));
  expect(order.at(-1)).toBe('Endless Jugs: A new measuring riddle every time.');
  expect(order.length).toBeGreaterThan(30);
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeInViewport({ ratio: 1 });
  const box = (await card.boundingBox())!;
  expect(Math.min(box.width, box.height), 'a touch area of 44 points or more').toBeGreaterThanOrEqual(44);
  await card.tap();
  await expect(page).toHaveURL(/#\/endless$/);
  const before = await stored(page);
  const first = await readRules(page, 1);
  // A riddle left in the middle, one move in: nothing of it is written, then or on leaving.
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await press(moves(page).getByRole('button', { name: `Fill the ${first.small} litre jug`, exact: true }));
  await expect(said(page)).toHaveText(line(first, [first.small, 0]));
  expect(await stored(page), 'what the page keeps on the device, one move into a riddle').toBe(before);
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await expect(card).toBeVisible();
  expect(await stored(page), 'what the page keeps on the device, back on the map').toBe(before);
  // The same seed, the same riddle, from its start: a second visit to run 7 begins as the first did.
  await card.tap();
  expect(await readRules(page, 1)).toEqual(first);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(said(page)).toHaveText(line(first, [0, 0]));
  expect(await page.evaluate((key) => localStorage.getItem(key), PROGRESS_KEY)).toBeNull();
});

test('without a seed, visits start different runs', async ({ page }) => {
  const firsts = new Set<string>();
  for (let i = 0; i < 6; i++) {
    await page.goto('about:blank');
    await page.goto('?quality=low#/endless');
    const r = await readRules(page, 1);
    firsts.add(`${r.small}-${r.big}-${r.goal}`);
  }
  expect(firsts.size, `first riddles of six visits: ${[...firsts].join(', ')}`).toBeGreaterThan(1);
});

test.describe('with Reduce Motion on', () => {
  test.use({ reducedMotion: 'reduce' });
  test('a riddle is still won by the list, and its sound and music switches are the levels\' own', async ({ page }) => {
    await page.goto('?seed=11&quality=low#/endless');
    await winByList(page, 1);
    await press(page.getByRole('button', { name: 'Next riddle' }));
    await readRules(page, 2);
    await page.getByRole('button', { name: "Let's go!" }).tap();
    const sound = page.getByRole('button', { name: 'Sound' });
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    await sound.tap();
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
  });
});

for (const size of [
  { name: 'the first accessibility size', body: SYSTEM_BODY.ax1, grow: '1.647' },
  { name: 'the largest size', body: SYSTEM_BODY.ax5, grow: '2' },
]) {
  test(`at ${size.name} of text, its rules card and win card show every word whole`, async ({ page }) => {
    await setSystemBodySize(page, size.body);
    // `?debug`: the one way the website follows the text size, as the app does.
    await page.goto('?seed=7&debug&quality=low#/endless');
    await expect(page.locator('html')).toHaveAttribute('data-text-grow', size.grow);
    const riddle = await readRules(page, 1);
    await page.waitForTimeout(600);
    expect(await textFaults(page), 'the rules card').toEqual([]);
    await expect(page.getByRole('button', { name: "Let's go!" })).toBeInViewport({ ratio: 1 });
    await press(page.getByRole('button', { name: "Let's go!" }));
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
    await page.waitForTimeout(600);
    expect(await textFaults(page), 'the riddle being played').toEqual([]);
    for (const step of shortest(riddle)!) await press(moves(page).getByRole('button', { name: step.label, exact: true }));
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(600);
    expect(await textFaults(page), 'the win card').toEqual([]);
    await expect(page.getByRole('button', { name: 'Next riddle' })).toBeInViewport({ ratio: 1 });
  });
}
