import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, seedProgress, test, waitForSession } from './fixtures';
import type { Page } from '@playwright/test';

/**
 * Level 20's note after a start that can't win ("From this islet Bramble can never cross every bridge…").
 *
 * - It stands clear of every button of the shell: in the gap between the corners on a phone held sideways, and
 *   above the bar of buttons on a taller screen. Held upright, it once lay under that bar and could not be read.
 * - While the hint's words are up it steps out: at such a start the hint says the same thing, and the two were
 *   drawn one over the other.
 */
const level = LEVELS.find((l) => l.id === 'berry-bridges')!;
/** The shell islet: two bridges, so no win starts there. */
const BAD_START = { to: 7 };

const note = (page: Page) => page.getByTestId('bad-start-note');
const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' }).filter({ visible: true });

async function badStart(page: Page) {
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3])));
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  await passRulesCard(page, level.title);
  await playMove(page, BAD_START, 1);
  await expect(note(page)).toBeVisible();
}

/** The note's box shares no point with a button in view. */
async function expectNoteClear(page: Page) {
  const hits = await note(page).evaluate((n) => {
    const r = n.getBoundingClientRect();
    const out: string[] = [];
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) out.push('the note runs off the screen');
    for (const b of document.querySelectorAll<HTMLButtonElement>('#root button')) {
      const q = b.getBoundingClientRect();
      if (q.width < 2 || getComputedStyle(b).visibility === 'hidden') continue;
      if (Math.min(r.right, q.right) > Math.max(r.left, q.left) && Math.min(r.bottom, q.bottom) > Math.max(r.top, q.top))
        out.push(`the note lies over the button "${b.getAttribute('aria-label') || b.textContent?.trim()}"`);
    }
    return out;
  });
  expect(hits).toEqual([]);
}

test("level 20: the bad-start note stands clear of the buttons, and steps out while the hint's words are up", async ({ page }) => {
  await badStart(page);
  await expectNoteClear(page);
  await hintButton(page).tap();
  await expect(page.getByTestId('hint-toast')).toBeVisible();
  await expect(note(page)).toBeHidden();
  // The hint's words go after a while, and the note comes back.
  await expect(page.getByTestId('hint-toast')).toBeHidden({ timeout: 10_000 });
  await expect(note(page)).toBeVisible();
});

test.describe('on a phone held upright (393 by 852)', () => {
  test.use({ viewport: { width: 393, height: 852 } });
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'iphone-landscape', 'the size is set here, so one project is enough');
  });
  test('level 20: the bad-start note stands above the bar of buttons', async ({ page }) => {
    await badStart(page);
    await expectNoteClear(page);
  });
});
