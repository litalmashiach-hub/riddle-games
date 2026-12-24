import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, PROGRESS_KEY, savedStars, seedProgress, test, waitForSession } from './fixtures';

const [one, two] = LEVELS;

/**
 * The website, when WebKit's storage process ends before a win reached the disk: the stored progress goes back to what
 * it was before the win. Chromium keeps it, so the test puts it back by hand. The logic tests cover the other orders
 * (packages/engine/src/saveAgain.test.ts).
 */
for (const [name, slept] of [
  ['a win that the browser lost right after its save is saved again', 0],
  // As when the player leaves Safari at once. The page can't run, so its look comes only when it wakes.
  ['also when the page slept from then on', 3000],
] as const) {
  test(name, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: what is saved is the same at every size');
    await seedProgress(page, { [two.id]: 2 });
    await page.goto(`?debug&quality=low#/level/${one.id}`);
    await waitForSession(page, one.id);
    await passRulesCard(page, one.title);
    // From here on, the first save that holds level 1's stars is lost 100 ms after it was made.
    await page.evaluate(
      ([key, id, slept]) => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          const before = this.getItem(key);
          set.call(this, k, v);
          if (k !== key || !JSON.parse(v).stars[id]) return;
          Storage.prototype.setItem = set;
          setTimeout(() => {
            set.call(this, key, before!);
            const wake = Date.now() + slept;
            while (Date.now() < wake); // asleep: nothing on the page runs
            document.documentElement.dataset.saveLost = 'yes';
          }, 100);
        };
      },
      [PROGRESS_KEY, one.id, slept] as const,
    );
    for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.locator('html'), 'the save was made, and lost').toHaveAttribute('data-save-lost', 'yes');
    await expect.poll(() => savedStars(page), 'saved again').toEqual({ [one.id]: 3, [two.id]: 2 });
  });
}
