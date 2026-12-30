import type { Page } from '@playwright/test';
import { LabelInName } from '../labelInName';
import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';

/**
 * Voice Control: every control that shows words has a spoken name that starts with them, as one unbroken run
 * (WCAG 2.5.3, Label in Name), so that "Tap Undo" finds Undo. This file walks the screens around the levels: the title and level map, every
 * page of About and settings, a locked level's note, and level 1's rules card, first-play guide, play screen,
 * hint, lose card and win card. Every level's own scene, its buttons in every state a player meets, and its win
 * card are walked by e2e/taps/tests/label-in-name.spec.ts. The rule itself is in e2e/labelInName.ts.
 *
 * Runs against both builds: the `app-iphone-*` projects open the app build, whose About screen differs, and
 * which has no `?debug` hook, so the lose and win cards are reached in the website build only.
 */

const appBuild = () => test.info().project.name.startsWith('app-');

test.beforeEach(async ({ page }) => {
  await seedProgress(page, { [LEVELS[0].id]: 2 });
});

/** Waits for cards and notes to finish coming in, then checks the screen. */
async function check(lin: LabelInName, page: Page, screen: string) {
  await page.waitForTimeout(400);
  await lin.check(screen);
}

async function finish(lin: LabelInName) {
  await lin.report(test.info());
  expect(lin.checked, 'some controls with words were checked').toBeGreaterThan(0);
  expect(lin.gapLines(), 'controls whose spoken name does not start with the words they show').toEqual([]);
}

test('the title and level map, a locked level\'s note, and every page of About and settings', async ({ page }) => {
  const lin = new LabelInName(page);
  await page.goto(appBuild() ? '' : '?quality=low');
  // The app build may show another name than the website's: the title is the page's one h1, whatever it says.
  await expect(page.locator('h1')).toBeVisible();
  await check(lin, page, 'level map');

  // Every card of the map, each brought into view as a finger scrolls to it.
  for (const card of await page.locator('[data-map-card]').all()) {
    await card.scrollIntoViewIfNeeded();
    await lin.check(`level map, at ${await card.getAttribute('data-map-card')}`);
  }

  // A locked level answers with a note.
  await page.getByRole('button', { name: /^Level 3:/ }).tap();
  await expect(page.getByTestId('locked-note')).toBeVisible();
  await check(lin, page, "level map, a locked level's note");
  await expect(page.getByTestId('locked-note')).toHaveCount(0, { timeout: 8000 });

  await page.getByRole('button', { name: 'About and settings' }).tap();
  const tabs = page.getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  for (const tab of (await tabs.allInnerTexts()).map((t) => t.trim())) {
    await page.getByRole('tab', { name: tab }).tap();
    await check(lin, page, `About: ${tab}`);
    // A long page is checked as it scrolls, so that what lies below the fold is seen too.
    const panel = page.getByRole('tabpanel');
    const scrolls = await panel.evaluate((el) => {
      let s: HTMLElement | null = el as HTMLElement;
      while (s && s.scrollHeight <= s.clientHeight + 1) s = s.parentElement;
      return !!s && s !== document.documentElement && s !== document.body;
    });
    if (scrolls) {
      for (const button of await panel.locator('button, a[href], [role="switch"]').all()) {
        await button.scrollIntoViewIfNeeded();
        await lin.check(`About: ${tab}, scrolled`);
      }
    }
  }
  // A licence opened, and the reset question.
  const read = page.getByRole('button', { name: /\bRead$/ }).first();
  if (await read.count()) {
    await read.tap();
    await check(lin, page, 'About: a licence opened');
  }
  await page.getByRole('tab', { name: 'Settings' }).tap();
  await page.getByRole('button', { name: 'Reset progress' }).tap();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await check(lin, page, 'About: the reset question');

  await finish(lin);
});

test("level 1: the rules card, the first-play guide, the play screen, the hint, and the lose and win cards", async ({ page }) => {
  const lin = new LabelInName(page);
  const one = LEVELS[0];
  await page.goto(`${appBuild() ? '' : '?debug&quality=low'}#/level/${one.id}`);
  const rules = page.getByRole('dialog', { name: `Rules: level ${one.number}, ${one.title}` });
  await expect(rules).toBeVisible();
  await check(lin, page, 'rules card');
  await passRulesCard(page, one.title);

  // The first-play guide, then the play screen without it.
  const skip = page.getByRole('button', { name: 'Skip the guide' });
  await expect(skip).toBeVisible();
  await check(lin, page, 'play screen, with the first-play guide');
  await skip.tap();
  await expect(page.getByTestId('first-play-guide')).toBeHidden();
  await check(lin, page, 'play screen');

  // The hint's words, with their Close.
  await page.getByRole('button', { name: 'Hint', exact: true }).first().tap();
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  await check(lin, page, 'play screen, with a hint');
  await page.getByTestId('hint-toast').getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(page.getByTestId('hint-toast')).toHaveCount(0, { timeout: 10_000 });

  // The rules card opened again from the top bar.
  await page.getByRole('button', { name: 'Rules', exact: true }).tap();
  await expect(rules).toBeVisible();
  await check(lin, page, 'rules card, opened from the top bar');
  await rules.getByRole('button', { name: "Let's go!" }).tap();
  await expect(rules).toBeHidden();

  if (!appBuild()) {
    await waitForSession(page, one.id);
    // A first move, so that Undo and Restart are on, and the scene's own button after a crossing.
    await playMove(page, one.moves[0], 1);
    await check(lin, page, 'play screen, after a move');
    // Undo it, so that Redo is on too.
    await page.getByRole('button', { name: 'Undo', exact: true }).tap();
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0 && !window.__riddle!.getState().busy);
    await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
    await check(lin, page, 'play screen, with Redo on');

    // The lose card.
    await page.evaluate(() => window.__riddle!.getState().restart());
    await page.waitForFunction(() => window.__riddle!.getState().moves.length === 0 && !window.__riddle!.getState().busy);
    const losing = await page.evaluate(() => {
      const s = window.__riddle!.getState();
      const r = s.level.rules;
      const st = s.history[s.history.length - 1];
      return r.legalMoves(st).find((m: unknown) => r.status(r.apply(st, m)).kind === 'lost');
    });
    expect(losing, 'level 1 has a move that loses').toBeTruthy();
    await playMove(page, losing, 1);
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
    await check(lin, page, 'lose card');
    await page.getByRole('dialog', { name: 'Oh no!' }).getByRole('button', { name: 'Undo' }).tap();
    await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeHidden();

    // The win card.
    for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
    await check(lin, page, 'win card');
  }

  await finish(lin);
});

test("the card for a scene that can't be shown", async ({ page, faults }) => {
  const lin = new LabelInName(page);
  const one = LEVELS[0];
  // The device gives no 3D context until the test allows it (as in scene-loading.spec.ts).
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: any[]) {
      if (/webgl/.test(type) && !(window as any).__allow3d) return null;
      return (getContext as any).call(this, type, ...rest);
    } as any;
  });
  await page.goto(`${appBuild() ? '' : '?quality=low'}#/level/${one.id}`);
  const card = page.getByRole('alertdialog', { name: "This level can't be shown" });
  await expect(card).toBeVisible();
  await check(lin, page, "the level can't be shown");
  await page.evaluate(() => ((window as any).__allow3d = true));
  await card.getByRole('button', { name: 'Try again' }).tap();
  await expect(card).toHaveCount(0);

  const PLANTED = /WebGL|context|reading 'alpha'|3D scene could not be drawn/i;
  faults.consoleErrors = faults.consoleErrors.filter((t) => !PLANTED.test(t));
  faults.pageErrors = faults.pageErrors.filter((t) => !PLANTED.test(t));
  await finish(lin);
});
