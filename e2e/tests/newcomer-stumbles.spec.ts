import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { READ_SCENE } from '../taps/harness';
import { expect, expectClean, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * The small stumbles a first-time player's walk of the launch version found on 7 December 2026, each held here as a
 * player meets it:
 *
 *  - level 3 and Endless Jugs: holding a jug, a touch on the river a few pixels under the jug's buttons empties it (the
 *    browser used to move that touch onto the nearest button, a greyed "Fill at pump", which put the jug down), and so
 *    does a touch on the water's far edge;
 *  - the hint stays up until a move or its own close button, and asking again for the same hint shows it again
 *    without counting a second one (hint.spec.ts holds the rest of Hint);
 *  - level 26: the "turns until moonset" pill stands clear of the back row's crystals, at iPhone and iPad sizes;
 *  - level 5: the explorers' words in the dark are hidden once the "Oh no!" card is up.
 *
 * Every tap is a touch on the screen. Sizes are set in the test, on the `iphone-landscape` project only, as
 * level-5-words-apart.spec.ts does; the `iphone-small-landscape` project runs the size it has.
 */

const level = (id: string) => LEVELS.find((l) => l.id === id)!;
const sizeOf = (page: Page) => `${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
const idle = (page: Page) => page.waitForFunction(() => !window.__riddle!.getState().busy, null, { timeout: 30_000 });

/** The sizes of the walk and of the brief: iPhone SE, the largest iPhone, iPad mini and the largest iPad, held sideways. */
const SIZES = [
  { width: 667, height: 375, name: 'iPhone SE' },
  { width: 956, height: 440, name: 'iPhone Pro Max' },
  { width: 1133, height: 744, name: 'iPad mini' },
  { width: 1376, height: 1032, name: 'iPad Pro 13-inch' },
];
const sizesHere = () => (test.info().project.name === 'iphone-landscape' ? SIZES : [null]);

async function openLevel(page: Page, id: string) {
  const l = level(id);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((x) => x.number < l.number).map((x) => [x.id, 3])));
  // A fresh page at each size: the same address again would only be a jump within the page, with no rules card. The
  // run left at the last size is forgotten, or the level would pick up where it stood (the stars are seeded again).
  await page.evaluate(() => localStorage.clear()).catch(() => {});
  await page.goto(`?debug&quality=low&w=${page.viewportSize()!.width}#/level/${id}`);
  await waitForSession(page, id);
  await passRulesCard(page, l.title);
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  // The camera lands.
  await page.waitForTimeout(3000);
}

// ---- Level 3 and Endless Jugs: the river under the jug's buttons, and its far edge ----

/** Where the small jug stands (levels/03-two-jugs/src/layout.ts). */
const SMALL_JUG: [number, number, number] = [4.15, 0.9, 0.7];

/**
 * Points on the water for a finger, with the scene on top there: up to four just under the held jug's buttons (4 to
 * 12 pixels below one, within its width), and up to three on the water's far edge (2.95 from the river's middle,
 * where RiverValley's water still shows), clear of the buttons by a finger's width. None on anything drawn that
 * takes a tap.
 */
const riverPoints = (page: Page) =>
  page.evaluate(() => {
    const drawn = new Set(window.__taps.targets().filter((t) => t.drawn).map((t) => t.uuid));
    const buttons = [...document.querySelectorAll('button.jugs-act')].map((b) => b.getBoundingClientRect());
    const free = (at: { x: number; y: number }) => {
      if (at.x < 10 || at.y < 10 || at.x > innerWidth - 10 || at.y > innerHeight - 10) return false;
      if (document.elementFromPoint(at.x, at.y)?.tagName !== 'CANVAS') return false;
      const hit = window.__taps.firstHit(at.x, at.y);
      return !(hit && drawn.has(hit.uuid));
    };
    const under: { x: number; y: number }[] = [];
    const edge: { x: number; y: number }[] = [];
    for (let z = -30; z <= 8; z += 0.25)
      for (let x = -2.9; x <= 2.9; x += 0.1) {
        const p = window.__taps.project([x, 0, z]);
        if (!p || p.behind || !free(p)) continue;
        const below = buttons.find((b) => p.x > b.left + 6 && p.x < b.right - 6 && p.y > b.bottom + 4 && p.y < b.bottom + 12);
        if (below && !under.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 40)) under.push({ x: Math.round(p.x), y: Math.round(p.y) });
      }
    for (let z = -30; z <= 8; z += 0.5)
      for (const x of [-2.95, 2.95]) {
        const p = window.__taps.project([x, 0, z]);
        if (!p || p.behind || !free(p)) continue;
        if (buttons.some((b) => p.x > b.left - 20 && p.x < b.right + 20 && p.y > b.top - 20 && p.y < b.bottom + 20)) continue;
        if (!edge.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 60)) edge.push({ x: Math.round(p.x), y: Math.round(p.y) });
      }
    return { under: under.slice(0, 4), edge: edge.slice(0, 3) };
  });

const jugs = (page: Page) =>
  page.evaluate(() => {
    const s = window.__riddle!.getState();
    const now = s.history[s.history.length - 1];
    return { moves: s.moves.length as number, small: now.small as number };
  });

for (const place of [
  { name: 'level 3', url: '?all&debug&quality=low#/level/two-jugs' },
  { name: 'Endless Jugs', url: '?seed=3&debug&quality=low#/endless' },
]) {
  test(`${place.name}: holding a full jug, a touch on the river just under its buttons, or on the water's far edge, empties it`, async ({ page, faults }) => {
    await page.addInitScript(READ_SCENE);
    await page.goto(place.url);
    const go = page.getByRole('button', { name: "Let's go!" });
    await expect(go).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
    await go.tap();
    await expect(go).toBeHidden();
    await page.waitForTimeout(3000);
    await page.waitForFunction(() => window.__taps.ready());
    const where = `${place.name} at ${sizeOf(page)}`;
    const fill = page.getByRole('button', { name: 'Fill at pump', exact: true });
    const onJug = async () => {
      const at = (await page.evaluate((p) => window.__taps.project(p), SMALL_JUG))!;
      await page.touchscreen.tap(at.x, at.y);
    };
    // A full small jug, filled by touch: then "Fill at pump" is greyed, the button the touch used to go to.
    await idle(page);
    await onJug();
    await expect(fill, `${where}: a tap on the small jug picks it up`).toBeVisible();
    await fill.tap();
    await expect.poll(async () => (await jugs(page)).moves).toBe(1);
    await idle(page);
    await page.waitForTimeout(900);
    const full = (await jugs(page)).small;
    expect(full, `${where}: the small jug is full`).toBeGreaterThan(0);
    const hold = async () => {
      await idle(page);
      await page.waitForTimeout(600);
      await onJug();
      await expect(fill, `${where}: the full jug is held again`).toBeVisible();
      await expect(fill).toHaveAttribute('aria-disabled', 'true');
      // The held jug has floated up, and its buttons stand still.
      await page.waitForTimeout(900);
    };
    await hold();
    const { under, edge } = await riverPoints(page);
    expect(under.length, `${where}: points on the river just under the jug's buttons`).toBeGreaterThanOrEqual(1);
    expect(edge.length, `${where}: points on the water's far edge`).toBeGreaterThanOrEqual(1);
    await onJug();
    await expect(fill).toBeHidden();

    for (const [kind, p] of [...under.map((p) => ['just under the buttons', p] as const), ...edge.map((p) => ["on the water's edge", p] as const)]) {
      await hold();
      const before = await jugs(page);
      await page.touchscreen.tap(p.x, p.y);
      await expect.poll(async () => (await jugs(page)).moves, { message: `${where}: a touch ${kind} at (${p.x}, ${p.y}) empties the held jug` }).toBe(before.moves + 1);
      expect((await jugs(page)).small).toBe(0);
      await expect(page.getByText("It's already full!")).toHaveCount(0);
      await idle(page);
      await page.evaluate(() => window.__riddle!.getState().undo());
      await expect.poll(async () => (await jugs(page)).small).toBe(full);
    }
    expectClean(faults);
  });
}

// ---- Hint: stays up, and a hint shown again is not counted again ----

test('level 2: the hint stays until a move or its close button, and asking again shows it without counting another', async ({ page, faults }) => {
  const two = level('wolf-goat-cabbage');
  await page.goto(`?debug&quality=low#/level/${two.id}`);
  await waitForSession(page, two.id);
  await passRulesCard(page, two.title);
  const hintButton = page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
  const toast = page.getByTestId('hint-toast');
  const used = () => page.evaluate(() => window.__riddle!.getState().hintsUsed as number);

  await hintButton.tap();
  await expect(toast).toBeVisible();
  const words = (await toast.textContent())!;
  expect(words).toMatch(/^💡 \S/);
  // A slow reader: still up after the six seconds it used to last.
  await page.waitForTimeout(7000);
  await expect(toast, 'the hint stays for a slow reader').toBeVisible();
  // Asking again, with it up and after closing it, shows the same words, and the win card will count one hint.
  await hintButton.tap();
  await expect(toast).toHaveText(words);
  expect(await used()).toBe(1);
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(toast).toHaveCount(0);
  await hintButton.tap();
  await expect(toast).toHaveText(words);
  expect(await used()).toBe(1);

  // The move goes, and the hint with it.
  for (const [i, move] of two.moves.entries()) {
    await playMove(page, move, i + 1);
    if (i === 0) await expect(toast).toHaveCount(0);
  }
  const won = page.getByRole('dialog', { name: 'Solved!' });
  await expect(won).toBeVisible({ timeout: 30_000 });
  await expect(won.getByText(/· 1 hint\./)).toBeVisible();
  await expect(won.getByLabel('2 of 3 stars')).toBeVisible();
  expectClean(faults);
});

// ---- Level 26: the moonset pill and the back row ----

test('level 26: the "turns until moonset" pill stands clear of the back row\'s crystals', async ({ page, faults }) => {
  await page.addInitScript(READ_SCENE);
  for (const size of sizesHere()) {
    if (size) await page.setViewportSize(size);
    await openLevel(page, 'moonbeam-maze');
    await page.waitForFunction(() => window.__taps.ready());
    const pill = page.getByTestId('moonset-badge');
    await expect(pill).toBeVisible();
    const r = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="moonset-badge"]')!.getBoundingClientRect();
      const crystals = window.__taps.targets().filter((t) => t.drawn);
      const under = crystals.filter((t) => t.drawn!.x0 < b.right && t.drawn!.x1 > b.left).map((t) => t.drawn!.y0);
      return { bottom: b.bottom, top: b.top, highest: Math.min(...under) };
    });
    expect(r.top, `at ${sizeOf(page)}: the pill is whole on the screen`).toBeGreaterThanOrEqual(0);
    expect(r.bottom, `at ${sizeOf(page)}: the pill ends above the highest crystal under it`).toBeLessThanOrEqual(r.highest - 2);
  }
  expectClean(faults);
});

// ---- Level 5: the words in the dark and the loss card ----

test('level 5: the explorers\' words in the dark are hidden once the "Oh no!" card is up', async ({ page, faults }) => {
  for (const size of sizesHere()) {
    if (size) await page.setViewportSize(size);
    await openLevel(page, 'bridge-and-torch');
    const plan = [{ walkers: ['pip', 'mo'] }, { walkers: ['pip'] }, { walkers: ['pip', 'bram'] }, { walkers: ['pip'] }];
    for (const [i, m] of plan.entries()) await playMove(page, m, i + 1);
    await page.evaluate(() => window.__riddle!.getState().play({ walkers: ['pip', 'juno'] }));
    // The words come in the dark, as before.
    await expect(page.locator('[data-speech]'), `at ${sizeOf(page)}: the explorers speak in the dark`).toHaveCount(4, { timeout: 15_000 });
    const lost = page.getByRole('dialog', { name: 'Oh no!' });
    await expect(lost).toBeVisible({ timeout: 30_000 });
    // Hidden the moment the card is up (a slow page draws them late; they still never stand round the card).
    await expect(page.locator('[data-speech]').filter({ visible: true }), `at ${sizeOf(page)}: none of their words is left round the card`).toHaveCount(0, { timeout: 1000 });
    await expect(page.getByText('Who blew it out?!').filter({ visible: true })).toHaveCount(0);
    // Undo brings the level back, with no words left over.
    await lost.getByRole('button', { name: 'Undo' }).tap();
    await expect(lost).toBeHidden();
    await expect(page.locator('[data-speech]')).toHaveCount(0);
  }
  expectClean(faults);
});
