import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, mapButton, passRulesCard, playMove, savedStars, seedProgress, test, waitForSession } from './fixtures';

/**
 * The website in a browser that refuses to save. The stars come first: the unfinished level's moves make room for them.
 * Where even that fails, the win card says so, once a visit. In the app the second copy keeps the stars, and nothing is
 * said (save-write-fails.spec.ts).
 */
const [one, two] = LEVELS;
const LINE = "This browser can't save new stars. They last only while this page is open.";

/** Fills the browser's own storage to the last character. */
const fill = (page: Page) =>
  page.evaluate(() => {
    let n = 0;
    for (let step = 1 << 22; step >= 1; step >>= 1) {
      try {
        for (;;) {
          localStorage.setItem('filler', 'x'.repeat(n + step));
          n += step;
        }
      } catch {
        // Too much: a smaller step.
      }
    }
    return n;
  });

/** Every use of localStorage throws, as with cookies and site data blocked in the browser's settings. */
const block = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.", 'SecurityError');
      },
    });
  });

async function openLevel(page: Page, level: (typeof LEVELS)[number]) {
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
}
async function win(page: Page, level: (typeof LEVELS)[number], beforeLast?: () => Promise<unknown>) {
  for (const [i, move] of level.moves.entries()) {
    if (i === level.moves.length - 1) await beforeLast?.();
    await playMove(page, move, i + 1);
  }
  const card = page.getByRole('dialog', { name: 'Solved!' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  return card;
}

test('a win in a full storage is saved in place of the moves that led to it, and the card says nothing', async ({ page }) => {
  await openLevel(page, one);
  const card = await win(page, one, async () => expect(await fill(page), 'the storage was filled').toBeGreaterThan(1_000_000));
  expect(await savedStars(page)).toEqual({ [one.id]: 3 });
  await expect(card.getByText(LINE)).toHaveCount(0);
  // Closed and opened again.
  await page.goto('about:blank');
  await page.goto('?quality=low');
  await expect(page.getByRole('img', { name: `3 of ${LEVELS.length * 3} stars` })).toBeVisible();
});

test('with storage blocked, the first win card says that new stars are not saved, and no later one does', async ({ page }) => {
  await block(page);
  await openLevel(page, one);
  let card = await win(page, one);
  await expect(card.getByText(LINE)).toBeVisible();
  // VoiceOver reads it as the card opens.
  await expect(card).toHaveAccessibleDescription(LINE);

  await card.getByRole('button', { name: 'Next level' }).tap();
  await waitForSession(page, two.id);
  await passRulesCard(page, two.title);
  card = await win(page, two);
  await expect(card.getByText(LINE)).toHaveCount(0);
  await expect(card).not.toHaveAttribute('aria-describedby');

  // The stars show for the visit, and the settings don't call them saved.
  await card.getByRole('button', { name: 'All levels' }).tap();
  await expect(mapButton(page, one.number, one.title)).toHaveAccessibleName(/3 of 3 stars/);
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await expect(page.getByTestId('progress-line')).toHaveText("6 stars on 2 riddles. This browser can't save new stars: they last only while this page is open.");
});

for (const [name, body] of [
  ['the standard text size', SYSTEM_BODY.standard],
  ['the largest text size', SYSTEM_BODY.ax5],
] as const) {
  test(`at ${name}, the line can be read whole, and every button of the card is in view`, async ({ page }) => {
    await setSystemBodySize(page, body);
    await block(page);
    await openLevel(page, one);
    const card = await win(page, one);
    const line = card.getByText(LINE);
    await line.scrollIntoViewIfNeeded();
    await expect(line).toBeInViewport({ ratio: 0.99 });
    const cut = await line.evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    expect(cut, 'no word is cut off').toBe(false);
    for (const button of ['Next level', 'Play again', 'All levels']) await expect(card.getByRole('button', { name: button })).toBeInViewport({ ratio: 0.99 });
  });
}

test('the last level says both that the game is finished and that its stars are not saved, with every button in view', async ({ page }) => {
  const last = LEVELS[LEVELS.length - 1];
  await seedProgress(page, Object.fromEntries(LEVELS.slice(0, -1).map((l) => [l.id, 3])));
  await openLevel(page, last);
  const card = await win(page, last, () =>
    page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    }),
  );
  await expect(card).toHaveAccessibleDescription(new RegExp(`35\\. .*${LINE}$`));
  for (const button of ['Play Endless Jugs', 'Play again', 'All levels']) await expect(card.getByRole('button', { name: button })).toBeInViewport({ ratio: 0.99 });
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/finale-${page.viewportSize()!.width}.png` });
});
