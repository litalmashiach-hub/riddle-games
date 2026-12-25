import { KNOWN_FAULTS } from '../known-faults';
import { LEVELS } from '../levels';
import { expect, passRulesCard, PROGRESS_KEY, test, waitForSession } from './fixtures';
import type { Page } from '@playwright/test';

/**
 * Level 1's first-play guide, by taps alone. On the very first play it rings the wolf, then the boat; with a
 * sheep in the boat it rings that sheep and says how to take it out. It steps aside while the boat is away, and
 * comes back at the start after an early loss and Undo, until the wolf has crossed first. That crossing, a tap
 * on Skip, or leaving the level ends it, and it never shows again on that device. No other level has one.
 * The `?debug` hook is only read, for the camera and the state, never used to play.
 *
 * Where things stand on the near bank, from levels/01-wolf-two-sheep/src/Scene.tsx.
 */
const WOLF: [number, number, number] = [-4.1, 0.75, -0.3];
const SHEEP_A: [number, number, number] = [-3.9, 0.75, 1.4];
const BOAT: [number, number, number] = [-1.55, 0.35, 0];
/** A sheep put in the boat sits at its near end (`seat('L', 'L')` there). */
const SHEEP_IN_BOAT: [number, number, number] = [-2.27, 0.6, 0];

const guide = (page: Page) => page.getByTestId('first-play-guide');
const say = (page: Page) => page.getByTestId('first-play-guide-say');
const row = (page: Page) => page.getByRole('button', { name: /Row across|Row back/ });

/** The spot on the screen where a point of the 3D scene is drawn. */
async function screenPoint(page: Page, world: [number, number, number]) {
  return page.evaluate((w) => {
    const { camera } = window.__camera!;
    camera.updateMatrixWorld();
    const v = camera.position.clone().set(w[0], w[1], w[2]).project(camera);
    const r = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, world);
}

/** The guide's ring: its centre and radius on the screen, once it has stopped moving. */
async function ring(page: Page) {
  const el = page.locator('.guide-ring');
  await expect(el).toBeVisible();
  let last = '';
  for (let i = 0; i < 20; i++) {
    const now = `${await el.getAttribute('data-x')},${await el.getAttribute('data-y')},${await el.getAttribute('data-r')}`;
    if (now === last) break;
    last = now;
    await page.waitForTimeout(150);
  }
  const [x, y, r] = last.split(',').map(Number);
  return { x, y, r };
}

/** Taps a spot as a finger would. Fails unless the scene itself is on top there: the guide must take no taps. */
async function tapScene(page: Page, at: { x: number; y: number }, what: string) {
  const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? 'nothing', at);
  expect(top, `what is on top at ${what} (${Math.round(at.x)}, ${Math.round(at.y)})`).toBe('CANVAS');
  await page.touchscreen.tap(at.x, at.y);
}

/** The guide's words and Skip keep clear of every button and the move counter, and stay on the screen. */
async function expectPillClear(page: Page, when: string) {
  const faults = await page.evaluate(() => {
    const pill = document.querySelector('[data-testid="first-play-guide-say"]')!.parentElement!.getBoundingClientRect();
    const out: string[] = [];
    if (pill.left < 0 || pill.top < 0 || pill.right > innerWidth || pill.bottom > innerHeight) out.push('the guide is partly off the screen');
    const others: [string, Element][] = [...document.querySelectorAll('#root button')]
      .filter((b) => b.getAttribute('aria-label') !== 'Skip the guide')
      .map((b) => [`button "${(b.getAttribute('aria-label') || b.textContent || '').trim()}"`, b]);
    const counter = document.querySelector('#root .tabular-nums')?.parentElement;
    if (counter) others.push(['move counter', counter]);
    for (const [name, e] of others) {
      let hidden = false;
      for (let p: Element | null = e; p; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) hidden = true;
      }
      const r = e.getBoundingClientRect();
      if (hidden || r.width < 2) continue;
      const w = Math.min(r.right, pill.right) - Math.max(r.left, pill.left);
      const h = Math.min(r.bottom, pill.bottom) - Math.max(r.top, pill.top);
      if (w > 1 && h > 1) out.push(`the guide and ${name} overlap by ${Math.round(w)} by ${Math.round(h)}`);
    }
    return out;
  });
  expect(faults, when).toEqual([]);
}

async function guidesSeen(page: Page): Promise<string[] | undefined> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').guidesSeen, PROGRESS_KEY);
}

/** Opens a level, taps "Let's go!" and waits until its scene is drawn and the camera has landed. */
async function openLevel(page: Page, url: string, id: string, title: string) {
  await page.goto(url);
  await waitForSession(page, id);
  await passRulesCard(page, title);
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 60_000 });
  await page.waitForTimeout(3000);
}

const one = LEVELS[0];

test('level 1 on a fresh start: the guide rings the wolf, then the boat, and goes after the wolf\'s crossing, for good', async ({ page }) => {
  // A fresh start, from the level map, by taps.
  await page.goto('?debug');
  await page.getByRole('button', { name: /^Level 1:/ }).tap();
  await passRulesCard(page, one.title);
  await waitForSession(page, one.id);
  await page.waitForTimeout(3000);

  await expect(guide(page)).toBeVisible();
  await expect(say(page)).toHaveText('Tap the wolf');
  await expectPillClear(page, 'first step');
  expect(await guidesSeen(page), 'shown once is seen: saved with the stars').toEqual([one.id]);

  // The ring is over the wolf. A tap in its middle reaches the wolf, through the guide.
  let r = await ring(page);
  const wolf = await screenPoint(page, WOLF);
  expect(Math.hypot(r.x - wolf.x, r.y - wolf.y), 'ring centre to the wolf, in pixels').toBeLessThan(r.r);
  await tapScene(page, r, 'the ring over the wolf');
  await expect(row(page), 'the tap put the wolf in the boat').toContainText('with wolf');

  // Now the boat.
  await expect(say(page)).toHaveText('Tap the boat');
  await expectPillClear(page, 'second step');
  r = await ring(page);
  const boat = await screenPoint(page, BOAT);
  expect(Math.hypot(r.x - boat.x, r.y - boat.y), 'ring centre to the boat, in pixels').toBeLessThan(r.r);
  await tapScene(page, r, 'the ring over the boat');
  await expect(page.locator('.tabular-nums'), 'the move counter').toHaveText('1');
  await expect(guide(page), 'gone after the first crossing').toHaveCount(0);
  expect(await page.evaluate(() => window.__riddle!.getState().moves), 'the wolf crossed').toEqual([{ passenger: 'wolf' }]);

  // An undo back to the start does not bring it back: the good crossing was made.
  await expect(row(page)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Undo' }).tap();
  await expect(page.locator('.tabular-nums')).toHaveText('0');
  await page.waitForTimeout(1500);
  await expect(guide(page)).toHaveCount(0);

  // A fresh start of the app: never again.
  await page.goto('about:blank');
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(row(page)).toBeVisible();
  await expect(guide(page), 'absent after a restart').toHaveCount(0);
});

test('level 1: a sheep in the boat is rung where it sits, with how to take it out; after a loss and Undo the guide comes back', async ({ page }) => {
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(say(page)).toHaveText('Tap the wolf');

  // A sheep first: the guide no longer says "Tap the wolf", but rings the sheep in the boat and says how to take it out.
  await tapScene(page, await screenPoint(page, SHEEP_A), 'a sheep');
  await expect(row(page)).toContainText('with sheep');
  await expect(say(page), 'a sheep in the boat').toHaveText('Take it out');
  await expectPillClear(page, 'with a sheep in the boat');
  let r = await ring(page);
  const seat = await screenPoint(page, SHEEP_IN_BOAT);
  expect(Math.hypot(r.x - seat.x, r.y - seat.y), 'ring centre to the sheep in the boat, in pixels').toBeLessThan(r.r);
  const wolf = await screenPoint(page, WOLF);
  expect(Math.hypot(r.x - wolf.x, r.y - wolf.y), 'the ring is not on the wolf').toBeGreaterThan(r.r);

  // A tap in the ring takes the sheep out, and the guide is back on the wolf.
  await tapScene(page, r, 'the ring over the sheep in the boat');
  await expect(row(page), 'the tap took the sheep out').toContainText('alone');
  await expect(say(page)).toHaveText('Tap the wolf');
  r = await ring(page);
  expect(Math.hypot(r.x - wolf.x, r.y - wolf.y), 'ring centre to the wolf, in pixels').toBeLessThan(r.r);

  // The sheep again, and across: the early loss. The guide is away while the boat is out and the card is up.
  await tapScene(page, await screenPoint(page, SHEEP_A), 'a sheep');
  await expect(say(page)).toHaveText('Take it out');
  await row(page).tap();
  await expect(page.locator('.tabular-nums'), 'the move counter').toHaveText('1');
  await expect(guide(page), 'away while the boat crosses').toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
  await expect(guide(page), 'away under the loss card').toHaveCount(0);

  // Undo, from the card: back at the start, and the guide is back on its first step.
  await page.getByRole('dialog', { name: 'Oh no!' }).getByRole('button', { name: 'Undo' }).tap();
  await expect(page.getByRole('heading', { name: 'Oh no!' })).toBeHidden();
  await expect(page.locator('.tabular-nums')).toHaveText('0');
  await expect(guide(page), 'back after the early loss and Undo').toBeVisible();
  await expect(say(page)).toHaveText('Tap the wolf');
  await expectPillClear(page, 'back after Undo');
  r = await ring(page);
  expect(Math.hypot(r.x - wolf.x, r.y - wolf.y), 'ring centre to the wolf, in pixels').toBeLessThan(r.r);

  // A crossing alone is no good crossing either: the guide steps aside, and is back when the boat is home.
  await expect(row(page)).toContainText('alone');
  await row(page).tap();
  await expect(page.locator('.tabular-nums')).toHaveText('1');
  await expect(guide(page)).toHaveCount(0);
  await expect(row(page)).toContainText('Row back', { timeout: 30_000 });
  await page.waitForTimeout(600);
  await expect(guide(page), 'away with the boat on the far bank').toHaveCount(0);
  await row(page).tap();
  await expect(page.locator('.tabular-nums')).toHaveText('2');
  await expect(say(page), 'back with the boat home').toHaveText('Tap the wolf', { timeout: 30_000 });

  // Now the wolf, as the guide says, and the boat: the guide is done, and an Undo does not bring it back.
  await tapScene(page, await ring(page), 'the ring over the wolf');
  await expect(say(page)).toHaveText('Tap the boat');
  await tapScene(page, await ring(page), 'the ring over the boat');
  await expect(page.locator('.tabular-nums')).toHaveText('3');
  await expect(row(page)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Undo' }).tap();
  await expect(page.locator('.tabular-nums')).toHaveText('2');
  await page.waitForTimeout(1500);
  await expect(guide(page), 'gone for good after the wolf crossed').toHaveCount(0);
});

test('level 1: leaving the level ends the guide for good, even before a good crossing', async ({ page }) => {
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(say(page)).toHaveText('Tap the wolf');
  await tapScene(page, await screenPoint(page, SHEEP_A), 'a sheep');
  await expect(say(page)).toHaveText('Take it out');

  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await expect(page.getByRole('heading', { name: 'Riddle Games' })).toBeVisible();
  await page.getByRole('button', { name: /^Level 1:/ }).tap();
  await passRulesCard(page, one.title);
  await page.waitForTimeout(3000);
  await expect(row(page)).toBeVisible();
  await expect(guide(page), 'absent after leaving and coming back').toHaveCount(0);
});

test('level 1: the guide stays quiet for a screen reader as its words change', async ({ page }) => {
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(guide(page)).toBeVisible();
  const quiet = async () =>
    page.evaluate(() => {
      const g = document.querySelector('[data-testid="first-play-guide"]')!;
      const live: string[] = [];
      for (let e: Element | null = g; e; e = e.parentElement) {
        const l = e.getAttribute('aria-live'), r = e.getAttribute('role');
        if ((l && l !== 'off') || r === 'status' || r === 'alert' || r === 'log') live.push(e.tagName + (r ? `[role=${r}]` : '') + (l ? `[aria-live=${l}]` : ''));
      }
      for (const e of g.querySelectorAll('[aria-live],[role=status],[role=alert],[role=log]')) live.push(e.tagName);
      return { role: g.getAttribute('role'), name: g.getAttribute('aria-label'), live };
    });
  expect(await quiet(), 'on the wolf').toEqual({ role: 'note', name: 'First move', live: [] });
  await tapScene(page, await screenPoint(page, SHEEP_A), 'a sheep');
  await expect(say(page)).toHaveText('Take it out');
  expect(await quiet(), 'with a sheep in the boat').toEqual({ role: 'note', name: 'First move', live: [] });
});

test('level 1: Skip takes the guide away, and it stays away after a restart', async ({ page }) => {
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(guide(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip the guide' }).tap();
  await expect(guide(page)).toHaveCount(0);
  expect(await guidesSeen(page)).toEqual([one.id]);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'Skip is not a move').toBe(0);

  await page.goto('about:blank');
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(row(page)).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
});

test('Reset progress brings the guide back: level 1 shows it again, as on a fresh start', async ({ page }) => {
  // The guide is seen: shown on the first play, and sent away with Skip.
  await openLevel(page, `?debug#/level/${one.id}`, one.id, one.title);
  await expect(guide(page)).toBeVisible();
  await page.getByRole('button', { name: 'Skip the guide' }).tap();
  await expect(guide(page)).toHaveCount(0);
  expect(await guidesSeen(page)).toEqual([one.id]);

  // Reset progress is only offered once there are stars. Three are written beside the seen flag here, as a win
  // would save them (level-1-by-taps.spec.ts wins the level by taps); the app then starts again and reads them.
  await page.evaluate(
    ({ key, id }) => localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), stars: { [id]: 3 } })),
    { key: PROGRESS_KEY, id: one.id },
  );
  await page.goto('about:blank');
  await page.goto('?debug');
  expect(await guidesSeen(page), 'still seen before the reset').toEqual([one.id]);

  // Reset, by taps, from the map.
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await page.getByRole('button', { name: 'Reset progress' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase stars' }).tap();
  await expect(page.getByTestId('progress-line')).toHaveText('Progress reset. Every star is gone.');
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), PROGRESS_KEY),
    'the saved entry after the reset: no stars and no seen flag',
  ).toEqual({ stars: {}, resets: 1 });

  // Level 1, opened from the map without a restart: the guide is back, on its first step, over the wolf.
  await page.getByRole('button', { name: 'Levels, back to the map' }).tap();
  await page.getByRole('button', { name: /^Level 1:/ }).tap();
  await passRulesCard(page, one.title);
  await waitForSession(page, one.id);
  await page.waitForTimeout(3000);
  await expect(guide(page), 'shown again after the reset').toBeVisible();
  await expect(say(page)).toHaveText('Tap the wolf');
  const r = await ring(page);
  const wolf = await screenPoint(page, WOLF);
  expect(Math.hypot(r.x - wolf.x, r.y - wolf.y), 'ring centre to the wolf, in pixels').toBeLessThan(r.r);
  expect(await guidesSeen(page), 'and shown once is seen again').toEqual([one.id]);

  // It works as on a fresh start: a tap in the ring puts the wolf in the boat, and the guide moves on.
  await tapScene(page, r, 'the ring over the wolf');
  await expect(row(page)).toContainText('with wolf');
  await expect(say(page)).toHaveText('Tap the boat');
});

test('no other level shows a guide, on a fresh start', async ({ page, faults }) => {
  test.setTimeout(LEVELS.length * 40_000);
  for (const level of LEVELS.slice(1)) {
    const errorsBefore = faults.pageErrors.length;
    await openLevel(page, `?all&debug&quality=low#/level/${level.id}`, level.id, level.title);
    await expect(guide(page), `level ${level.number} (${level.title})`).toHaveCount(0);
    expect(await guidesSeen(page), `level ${level.number} saved no guide`).toBeUndefined();
    await page.goto('about:blank');
    // A level with a fault listed in e2e/known-faults.ts may throw its one known page error on opening or
    // leaving; levels.spec.ts tracks those. Set that one aside here; any other error still fails the test.
    const known = KNOWN_FAULTS[level.id];
    if (known) {
      const i = faults.pageErrors.findIndex((e, k) => k >= errorsBefore && known.pageError.test(e));
      if (i >= 0) faults.known.push(...faults.pageErrors.splice(i, 1));
    }
  }
});
