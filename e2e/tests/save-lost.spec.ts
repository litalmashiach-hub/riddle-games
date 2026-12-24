import { LEVELS } from '../levels';
import { expect, passRulesCard, playMove, PROGRESS_KEY, savedStars, seedProgress, test, waitForSession } from './fixtures';

const [one, two] = LEVELS;

/**
 * The website, when WebKit's storage process ends before a win reached the disk: the stored progress goes back to what
 * it was before the win. Chromium keeps it, so the test puts it back by hand. The logic tests cover the other orders
 * (packages/engine/src/saveAgain.test.ts).
 */
for (const [name, slept, heard] of [
  ['a win that the browser lost right after its save is saved again', 0, 0],
  // As when the player leaves Safari at once. The page can't run, so its look comes only when it wakes.
  ['also when the page slept from then on', 3000, 0],
  // As when the player only glances away. WebKit's page can still read its own save for a moment after it wakes.
  ['also when the page slept for a moment, and hears of it only after it woke', 1200, 200],
] as const) {
  test(name, async ({ page }) => {
    test.skip(test.info().project.name !== 'iphone-landscape', 'run once: what is saved is the same at every size');
    await seedProgress(page, { [two.id]: 2 });
    await page.goto(`?debug&quality=low#/level/${one.id}`);
    await waitForSession(page, one.id);
    await passRulesCard(page, one.title);
    // From here on, the first save that holds level 1's stars is lost: 100 ms after it was made, as the page falls
    // asleep, or `heard` ms after it woke.
    await page.evaluate(
      ([key, id, slept, heard]) => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          const before = this.getItem(key);
          set.call(this, k, v);
          if (k !== key || !JSON.parse(v).stars[id]) return;
          Storage.prototype.setItem = set;
          const lose = () => {
            set.call(this, key, before!);
            document.documentElement.dataset.saveLost = 'yes';
          };
          setTimeout(() => {
            if (!heard) lose();
            const wake = Date.now() + slept;
            while (Date.now() < wake); // asleep: nothing on the page runs
            if (heard) setTimeout(lose, heard);
          }, 100);
        };
      },
      [PROGRESS_KEY, one.id, slept, heard] as const,
    );
    for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
    await expect(page.locator('html'), 'the save was made, and lost').toHaveAttribute('data-save-lost', 'yes');
    await expect.poll(() => savedStars(page), 'saved again').toEqual({ [one.id]: 3, [two.id]: 2 });
  });
}
