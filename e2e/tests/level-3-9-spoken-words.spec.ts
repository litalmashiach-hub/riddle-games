import type { Locator, Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectClean, passRulesCard, test } from './fixtures';

/**
 * The last words VoiceOver read wrong in the first update, after the VoiceOver read of all 35 levels:
 *
 *  - level 3 (and Endless Jugs, in the same scene): a refused tap's note ended in an emoji, which VoiceOver read by
 *    its name ("It's already empty! desert"). The emoji is still drawn, but only for the eye;
 *  - level 9: the Cross button, dimmed while nobody is picked, showed "Tap 1 or 2 travellers", words that were not
 *    in its spoken name, so a player who says what they see to Voice Control found no button. It now shows "Pick 1
 *    or 2 travellers", as level 5's does, and its spoken name starts with them ("Pick 1 or 2 travellers first, then
 *    cross"), as Voice Control on iOS needs (e2e/labelInName.ts).
 *
 * What VoiceOver reads is taken from the browser's own accessibility tree (Playwright's aria snapshot and
 * accessible name), not from the game's code.
 */

/** Any emoji or pictograph: VoiceOver reads each by its name. */
const EMOJI = /\p{Extended_Pictographic}/u;

/** Where the jugs stand. From levels/03-two-jugs/src/layout.ts (HOME). */
const JUGS = { small: [4.15, 0.6, 0.7], big: [5.45, 0.6, 0.7] } as const;

/** A tap on the scene where a jug is drawn, by the camera that `?debug` shows (as level-3-jug-buttons.spec.ts). */
async function tapJug(page: Page, jug: keyof typeof JUGS) {
  const at = await page.evaluate((w) => {
    const { camera } = window.__camera!;
    camera.updateMatrixWorld();
    const v = camera.position.clone().set(w[0], w[1] + 0.3, w[2]).project(camera);
    const r = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, JUGS[jug]);
  await page.touchscreen.tap(at.x, at.y);
}

/** The note drawn for a refused tap: its words for VoiceOver, with no emoji, and its emoji still on the screen. */
async function expectNote(note: Locator, words: string, where: string) {
  await expect(note, where).toBeVisible();
  const said = await note.ariaSnapshot();
  expect(said, `${where}: what VoiceOver reads`).toContain(words);
  expect(said, `${where}: what VoiceOver reads`).not.toMatch(EMOJI);
  expect(await note.textContent(), `${where}: what the eye sees`).toMatch(EMOJI);
}

test('level 3: a refused tap\'s note is read without its emoji', async ({ page, faults }) => {
  await page.goto('?all&debug&quality=low#/level/two-jugs');
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 180_000 });
  await passRulesCard(page, LEVELS.find((l) => l.number === 3)!.title);
  // The camera lands.
  await page.waitForTimeout(3000);
  const where = `level 3 at ${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;

  // The small jug held, empty: Empty and Pour are greyed, and a tap on one says why.
  await tapJug(page, 'small');
  const empty = page.getByRole('button', { name: 'Empty in river', exact: true });
  await expect(empty, `${where}: the small jug is held`).toBeVisible();
  await expect(empty).toHaveAttribute('aria-disabled', 'true');
  await empty.tap({ force: true });
  await expectNote(page.getByText("It's already empty!"), "It's already empty!", `${where}, Empty on an empty jug`);

  await tapJug(page, 'small');
  const pour = page.getByRole('button', { name: 'Pour into 5 L, the 5 litre jug', exact: true });
  await expect(pour, `${where}: the small jug is held again`).toBeVisible();
  await pour.tap({ force: true });
  await expectNote(page.getByText('Nothing to pour!'), 'Nothing to pour!', `${where}, Pour from an empty jug`);
  expectClean(faults);
});

test('level 9: the dimmed Cross button\'s spoken name starts with the words it shows', async ({ page, faults }) => {
  const l = LEVELS.find((x) => x.number === 9)!;
  await page.goto(`?quality=low#/level/${l.id}`);
  await passRulesCard(page, l.title);
  const where = `level 9 at ${page.viewportSize()!.width} by ${page.viewportSize()!.height}`;
  const cross = page.getByRole('button', { name: 'Pick 1 or 2 travellers first, then cross', exact: true });
  await expect(cross, `${where}: the Cross button with nobody picked`).toBeVisible();
  await expect(cross).toHaveAttribute('aria-disabled', 'true');
  const shown = (await cross.innerText()).trim();
  expect(shown, `${where}: the words on the button`).toBe('Pick 1 or 2 travellers');
  // Label in name: what VoiceOver says starts with the words on the screen, so Voice Control finds the button by them.
  const name = await cross.evaluate((b) => b.getAttribute('aria-label') ?? '');
  expect(name.toLowerCase().startsWith(shown.toLowerCase()), `${where}: the spoken name "${name}" starts with the shown words`).toBe(true);
  await expect(page.getByRole('button', { name: shown }), `${where}: found by the words it shows`).toHaveCount(1);
  expectClean(faults);
});
