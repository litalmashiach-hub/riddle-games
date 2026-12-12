import { LabelInName } from '../../labelInName';
import { LEVELS } from '../../levels';
import { closeHint, expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { PLAYERS } from '../players';

/**
 * Voice Control on every level: each control that shows words has a spoken name that starts with them, as one
 * unbroken run (WCAG 2.5.3, Label in Name; the rule and its two listed exceptions are in e2e/labelInName.ts). Every level is won by taps, as levels-by-taps.spec.ts wins
 * it, and the screen is checked at each step a player meets: the rules card, the play screen, the hint with its
 * Close, before every touch (so a scene's button is seen with a traveller picked, a pan loaded, a jug chosen),
 * after every move, and on the win card. The screens around the levels are in e2e/tests/label-in-name.spec.ts.
 *
 * At the size of an iPhone held sideways only: the words and names are the same at the other sizes.
 */
for (const level of LEVELS) {
  const nn = String(level.number).padStart(2, '0');
  test(`level ${nn} ${level.id}: every control's spoken name starts with the words it shows`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-landscape', 'one size is enough: the names do not change with it');
    const player = PLAYERS[level.id];
    expect(player, `a real-tap player for ${level.id} (e2e/taps/players/index.ts)`).toBeTruthy();
    const lin = new LabelInName(page);
    const taps = new Taps(page, level, page.viewportSize()!);

    // Before every touch, the screen as the player sees it just then.
    const at = (what: unknown) => `level ${nn}, move ${taps.step}, before a touch on ${String(what)}`;
    const tapAt = taps.tapAt.bind(taps);
    taps.tapAt = async (p, what) => (await lin.check(at(what)), tapAt(p, what));
    const dragAt = taps.dragAt.bind(taps);
    taps.dragAt = async (from, to, what, opts) => (await lin.check(at(what)), dragAt(from, to, what, opts));
    const tapButton = taps.tapButton.bind(taps);
    taps.tapButton = async (button, what, timeout) => {
      await button.waitFor({ state: 'visible', timeout: timeout ?? 15_000 }).catch(() => {});
      await lin.check(at(what));
      return tapButton(button, what, timeout);
    };

    await page.addInitScript(READ_SCENE);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await expect(page.getByRole('dialog', { name: `Rules: level ${level.number}, ${level.title}` })).toBeVisible();
    await page.waitForTimeout(400);
    await lin.check(`level ${nn}, rules card`);
    await passRulesCard(page, level.title);
    await page.waitForFunction(() => window.__taps.ready());
    await waitCameraStill(page);
    await waitIdle(page);
    const skip = page.getByRole('button', { name: 'Skip the guide' });
    if (await skip.isVisible()) {
      await lin.check(`level ${nn}, play screen with the first-play guide`);
      await skip.tap();
      await expect(page.getByTestId('first-play-guide')).toBeHidden();
    }
    await lin.check(`level ${nn}, play screen`);

    // The hint, with its words and Close, then gone again before play.
    await page.getByRole('button', { name: 'Hint', exact: true }).first().tap();
    await expect(page.getByTestId('hint-toast')).toBeVisible();
    await page.waitForTimeout(400);
    await lin.check(`level ${nn}, with a hint`);
    await closeHint(page);
    await waitIdle(page);

    await player.setup?.(taps);
    for (const [i, move] of level.moves.entries()) {
      taps.step = i + 1;
      const before = await taps.snapshot();
      await player.move(taps, move, before.state, i);
      await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, i + 1, { timeout: 12_000 });
      await waitIdle(page);
      if (i < level.moves.length - 1) await lin.check(`level ${nn}, after move ${i + 1}`);
    }
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(400);
    await lin.check(`level ${nn}, win card`);

    await lin.report(testInfo);
    expect(lin.checked, 'some controls with words were checked').toBeGreaterThan(0);
    expect(lin.gapLines(), 'controls whose spoken name does not start with the words they show').toEqual([]);
  });
}
