import { contrastLines, measureContrast } from '../contrast';
import { LEVELS } from '../levels';
import { setSystemBodySize, SYSTEM_BODY } from '../textFit';
import { expect, passRulesCard, seedProgress, test, waitForSession } from './fixtures';

/**
 * Level 12 (Twelve Coins): grown with the player's text size, the Clues switch heads the left column, where it stands
 * on the scene's light wall rather than on the dark panel of the buttons. Drawn there in the plain button style (a
 * faint white wash), its pale words read at about 1.5 to 1 against the wall. They must read at WCAG's 4.5 to 1 or
 * more, as measured from a picture of the real page (e2e/contrast.ts), at the first accessibility size and the largest,
 * with the clues on and off.
 */

const level = LEVELS.find((l) => l.id === 'twelve-coins')!;

for (const [name, body] of [['the first accessibility', SYSTEM_BODY.ax1], ['the largest', SYSTEM_BODY.ax5]] as const) {
  test(`level 12 at ${name} text size: the Clues switch reads at 4.5 to 1 or more`, async ({ page }) => {
    test.skip(test.info().project.name.startsWith('app-'), 'website build with ?debug');
    await setSystemBodySize(page, body);
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
    const clues = page.locator('.tc-clues');
    await expect(clues, 'grown, the Clues switch heads the left column').toBeVisible();
    // It starts on; each way is read, then it is switched.
    for (const turn of [0, 1]) {
      const state = (await clues.innerText()).trim();
      await page.waitForTimeout(800);
      const readings = (await measureContrast(page)).filter((r) => r.text.startsWith('Clues'));
      expect(readings.length, `the words "${state}" were read`).toBeGreaterThan(0);
      const low = readings.filter((r) => r.p5 < 4.5);
      expect(low.map((r) => contrastLines(`level 12 ${state}`, [r])[0]), `"${state}" below 4.5 to 1`).toEqual([]);
      if (turn === 0) {
        await clues.click();
        await expect(clues).not.toHaveText(state);
      }
    }
  });
}
