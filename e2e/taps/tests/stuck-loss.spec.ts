import { LEVELS } from '../../levels';
import { NO_WIN_EVEN_BACK } from '../../../apps/web/src/hint';
import { expect, passRulesCard, seedProgress, test, waitForSession } from '../../tests/fixtures';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../harness';
import { PLAYERS } from '../players';

/**
 * A loss that one Undo can't save leads with Restart, and Hint says Restart where one step back has no win
 * either. Level 14 (Firefly Lanterns) as a first-time player met it: tapping the same pad again and again, the
 * fireflies doze off after 12 taps. The gold Undo used to give back one tap with 8 of 9 lanterns lit and no win
 * left, so the next tap lost again. Every tap here is a touch on the 3D scene or on a page button.
 */
const level = LEVELS.find((l) => l.id === 'firefly-lanterns')!;
const CENTRE = { cell: 4 };

test('level 14: out of taps, the loss card leads with Restart, and Hint says Restart one tap before', async ({ page }) => {
  const size = page.viewportSize()!;
  await page.addInitScript(READ_SCENE);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await page.waitForFunction(() => window.__taps.ready());
  await waitCameraStill(page);
  await waitIdle(page);
  const taps = new Taps(page, level, size);
  const player = PLAYERS[level.id];
  await player.setup?.(taps);
  const tapCentre = async (i: number) => {
    const s = await taps.snapshot();
    await player.move(taps, CENTRE, s.state, i);
    await page.waitForFunction((n) => window.__riddle!.getState().moves.length >= n, i + 1);
    await waitIdle(page);
  };

  // 11 taps on the centre pad: 8 of 9 lit, one tap left, and no win from here nor from one tap back.
  for (let i = 0; i < 11; i++) await tapCentre(i);
  const hint = page.getByRole('button', { name: 'Hint' }).filter({ visible: true });
  await hint.tap();
  await expect(page.getByTestId('hint-toast').getByText(NO_WIN_EVEN_BACK)).toBeVisible();
  await expect(page.getByTestId('hint-toast')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.__riddle!.getState().hintsUsed), 'the line costs no hint').toBe(0);

  // The 12th tap: the fireflies doze off. Restart is the gold button, first in the card; Undo is still there.
  await tapCentre(11);
  const card = page.getByRole('dialog', { name: 'Oh no!' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  const buttons = card.getByRole('button');
  await expect(buttons).toHaveText([/Restart/, /Undo/]);
  for (const name of ['Restart', 'Undo']) await expect(card.getByRole('button', { name })).toBeInViewport({ ratio: 1 });

  // The gold button starts the level afresh, with every tap back.
  await card.getByRole('button', { name: 'Restart' }).tap();
  await expect(card).toBeHidden();
  await page.waitForFunction(() => {
    const s = window.__riddle!.getState();
    return s.moves.length === 0 && s.status.kind === 'playing';
  });
  await expect(page.getByText('Awake for 12 more taps')).toBeVisible();
});
