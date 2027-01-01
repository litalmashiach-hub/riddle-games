import type { Page } from '@playwright/test';
import { PATIENCE as PATIENCE_18 } from '../../levels/18-log-jam/src/rules';
import { PATIENCE as PATIENCE_27 } from '../../levels/27-timber-tangle/src/rules';
import { LEVELS } from '../levels';
import { READ_SCENE, Taps, waitCameraStill, waitIdle } from '../taps/harness';
import { traySlot } from '../taps/players/12-twelve-coins';
import { translatePage, untranslated, type Translator } from '../translator';
import { expect, playMove, test, waitForSession } from './fixtures';

/**
 * The website while the browser translates it (e2e/translator.ts imitates how Chrome and Safari do that). The words
 * that change during play keep step with the game, and nothing disappears.
 *
 * Before, a changing word that stood loose beside other words stayed as it was first translated ("1 min" on Cross with
 * the 5-minute explorer picked, Shelly's patience at 60 all through the level), and where such a piece had to go, React
 * could not take it out: level 12's panel was gone until the next tap, and a hint could blank the page. Each now is the
 * only thing in its element (docs/adding-a-level.md, part 3). A page error fails any of these tests (fixtures.ts).
 */
const WAYS: Translator[] = ['chrome', 'safari'];

async function open(page: Page, number: number, way: Translator) {
  const level = LEVELS.find((l) => l.number === number)!;
  await translatePage(page, way);
  await page.goto(`?debug&quality=low#/level/${level.id}`);
  await waitForSession(page, level.id);
  // Its words are the translator's too: found by how it starts.
  const go = page.getByRole('button', { name: /^Let's go!/ });
  await go.tap();
  await expect(go).toBeHidden();
  await expect(page.getByRole('status', { name: 'Loading level' })).toHaveCount(0, { timeout: 120_000 });
  return level;
}

/** Waits until the first element that `selector` finds says `words`, with the translator's own words in it. */
async function says(page: Page, selector: string, words: string | RegExp, when: string) {
  const read = () => page.evaluate((s) => document.querySelector(s)?.textContent ?? '(not there)', selector);
  const see = expect.poll(async () => untranslated(await read()), { message: when, timeout: 8_000 });
  await (typeof words === 'string' ? see.toBe(words) : see.toMatch(words));
  await expect.poll(read, { message: `${when}: translated`, timeout: 8_000 }).toContain('~');
}

const press = (page: Page, name: 'Undo' | 'Redo') => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().tap();
/** Marks the button over the scene that makes the move ("Row across ➜"), for `says`. */
const GO = '[data-go]';
async function findGo(page: Page) {
  await page.evaluate(() => {
    setInterval(() => {
      for (const b of document.querySelectorAll('button')) b.toggleAttribute('data-go', /➜|⬅|Pick 1 or 2/.test(b.textContent ?? '') && !b.closest('[role="dialog"]'));
    }, 50);
  });
}

/** Puts the level in a state that takes long to play to, one step after its start. */
const setLast = (page: Page, change: Record<string, unknown>) =>
  page.evaluate((c) => {
    const store = window.__riddle as any;
    const { level } = store.getState();
    const first = level.rules.initialState;
    const last = { ...first, ...c };
    store.setState({ history: [first, last], moves: [level.rules.legalMoves(first)[0]], future: [], status: level.rules.status(last), hint: null });
  }, change);

for (const way of WAYS) {
  test.describe(`translated ${way}'s way`, () => {
    for (const [number, there, back] of [
      [1, 'Row across ➜', '⬅ Row back'],
      [2, 'Row across ➜', '⬅ Row back'],
      [6, 'Sail across ➜', '⬅ Sail back'],
      [7, 'Fly over ➜', '⬅ Fly back'],
      [11, 'Cast off ➜', '⬅ Cast off'],
    ] as const) {
      test(`level ${number}: the go button says which way it goes, after a move, Undo and Redo`, async ({ page }) => {
        const level = await open(page, number, way);
        await findGo(page);
        const starts = (words: string) => new RegExp(`^${words}`);
        await says(page, GO, starts(there), 'at the start');
        await playMove(page, level.moves[0], 1);
        await says(page, GO, starts(back), 'after the first move');
        await press(page, 'Undo');
        await says(page, GO, starts(there), 'after Undo');
        await press(page, 'Redo');
        await says(page, GO, starts(back), 'after Redo');
      });
    }

    for (const [number, quick, slow, minutes, nobody, limit] of [
      [5, 'Pip, 1 minute', 'Bram, 5 minutes', 5, 'Pick 1 or 2 explorers', 17],
      [9, 'Zip, 1 minute', 'Mira, 3 minutes', 3, 'Pick 1 or 2 travellers', 30],
    ] as const) {
      test(`level ${number}: Cross says the minutes of the pair that is picked`, async ({ page }) => {
        await open(page, number, way);
        await findGo(page);
        // The keyboard's way to press a name label: no other label can lie in the way.
        const pick = async (name: string) => {
          await page.waitForTimeout(600); // The levels let a second press of the same label go for 0.45 s, as a doubled touch.
          const label = page.getByRole('button', { name, exact: true });
          await label.focus();
          await label.press('Enter');
        };
        for (const [left, warning] of [
          [limit, ''],
          [2, ' ⚠ too long'],
        ] as const) {
          if (warning) {
            await setLast(page, { time: limit - left });
            await expect(page.getByRole('button', { name: quick, exact: true })).toBeVisible();
          }
          await says(page, GO, nobody, `nobody picked, ${left} minutes left`);
          await pick(quick);
          await says(page, GO, 'Cross ➜1 min', `the quick one picked, ${left} minutes left`);
          await pick(slow);
          await says(page, GO, `Cross ➜${minutes} min${warning}`, `both picked, ${left} minutes left`);
          await pick(slow);
          await says(page, GO, 'Cross ➜1 min', `the slow one taken back, ${left} minutes left`);
          await pick(quick);
          await says(page, GO, nobody, `both taken back, ${left} minutes left`);
        }
      });
    }

    test('level 12: the panel stays, and its words and count are right', async ({ page }) => {
      await page.addInitScript(READ_SCENE);
      const level = await open(page, 12, way);
      await page.waitForFunction(() => window.__taps.ready());
      await waitCameraStill(page);
      const taps = new Taps(page, level, page.viewportSize()!);
      const coin = async (n: number) => {
        await waitIdle(page);
        await page.waitForTimeout(900);
        await taps.tapWorld(traySlot(n - 1), `coin ${n} on the table`);
      };
      const button = (words: string) => page.locator('.tc-buttons button', { hasText: words }).tap();
      const panel = (buttons: string, when: string) => says(page, '.tc-buttons', buttons, when);
      // The form of the line that this size shows: a small phone has a shorter one.
      const line = async (long: string, short: string, when: string) => {
        const small = await page.evaluate(() => getComputedStyle(document.querySelector('.tc-short, .tc-buttons')!).display === 'inline');
        await says(page, small ? '.tc-message .tc-short' : '.tc-message .tc-long', small ? short : long, when);
      };

      await panel('⚖ Weigh (3 left)🔍 Name the fakeClues on', 'at the start');
      await button('Name the fake');
      await panel('Back', 'Name the fake pressed');
      await button('Back');
      await panel('⚖ Weigh (3 left)🔍 Name the fakeClues on', 'Back pressed');
      await button('Clues');
      await panel('⚖ Weigh (3 left)🔍 Name the fakeClues off', 'Clues pressed');
      await button('Clues');

      for (const used of [1, 2]) {
        await playMove(page, level.moves[used - 1], used);
        await panel(`⚖ Weigh (${3 - used} left)🔍 Name the fakeClues on`, `after weighing ${used}`);
        const clues = ['Tap coins to load the pans. Clues: ⬆ can only be heavier, ⬇ only lighter, faded coins are real.', 'Clues: ⬆ only heavier, ⬇ only lighter, faded: real.'] as const;
        await line(...clues, `after weighing ${used}`);
        await coin(9);
        await panel(`Clear⚖ Weigh (${3 - used} left)🔍 Name the fakeClues on`, `a coin on a pan after weighing ${used}`);
        await line('1 against 0: the pans need the same number.', 'Make the pans even.', `a coin on a pan after weighing ${used}`);
        await button('Clear');
        await line(...clues, `cleared after weighing ${used}`);
        await button('Name the fake');
        await coin(3);
        await panel('⬆ Heavier⬇ LighterBack', `a coin named after weighing ${used}`);
        await button('Back');
        await panel(`⚖ Weigh (${3 - used} left)🔍 Name the fakeClues on`, `Back pressed after weighing ${used}`);
      }
      await press(page, 'Undo');
      await panel('⚖ Weigh (2 left)🔍 Name the fakeClues on', 'after Undo');
    });

    test('level 12: the panel stays on a small phone held upright, and when it is turned', async ({ page }) => {
      // An iPhone SE in Safari. So low a page has the clues in their short form alone (lowPage in the level's Scene.tsx).
      const upright = { width: 375, height: 553 };
      await page.setViewportSize(upright);
      await page.addInitScript(READ_SCENE);
      const level = await open(page, 12, way);
      await page.waitForFunction(() => window.__taps.ready());
      await waitCameraStill(page);
      const taps = new Taps(page, level, upright);
      const panel = (buttons: string, when: string) => says(page, '.tc-buttons', buttons, when);
      const clues = 'Clues: ⬆ only heavier, ⬇ only lighter, faded: real.';

      for (const used of [1, 2]) {
        await playMove(page, level.moves[used - 1], used);
        await says(page, '.tc-message', clues, `after weighing ${used}`);
        await waitIdle(page);
        await page.waitForTimeout(900);
        await taps.tapWorld(traySlot(8), 'coin 9 on the table');
        await panel(`Clear⚖ Weigh (${3 - used} left)🔍 Name the fakeClues on`, `a coin on a pan after weighing ${used}`);
        await says(page, '.tc-message .tc-long', '1 against 0: the pans need the same number.', `a coin on a pan after weighing ${used}`);
        await page.locator('.tc-buttons button', { hasText: 'Clear' }).tap();
        await says(page, '.tc-message', clues, `cleared after weighing ${used}`);
      }
      await page.setViewportSize({ width: 667, height: 375 });
      await says(page, '.tc-message .tc-short', clues, 'turned sideways');
      await panel('⚖ Weigh (1 left)🔍 Name the fakeClues on', 'turned sideways');
      await page.setViewportSize(upright);
      await says(page, '.tc-message', clues, 'turned back upright');
      await panel('⚖ Weigh (1 left)🔍 Name the fakeClues on', 'turned back upright');
    });

    for (const [number, patience] of [
      [18, PATIENCE_18],
      [27, PATIENCE_27],
    ] as const) {
      test(`level ${number}: Dottie's patience counts down, and up again with Undo`, async ({ page }) => {
        await open(page, number, way);
        const slide = async (n: number) => playMove(page, await page.evaluate(() => { const s = window.__riddle!.getState(); return s.level.rules.legalMoves(s.history.at(-1))[0]; }), n);
        await page.evaluate(() => {
          setInterval(() => {
            for (const d of document.querySelectorAll('div')) if (d.style.whiteSpace === 'nowrap' && / left/.test(d.textContent ?? '') && !d.querySelector('div')) d.setAttribute('data-grump', '');
          }, 50);
        });
        await setLast(page, { moves: patience - 6 });
        await says(page, '[data-grump]', 'Dottie is getting grumpy… 6 left', 'six slides left');
        await slide(2);
        await says(page, '[data-grump]', '😤 5 slides left!', 'five slides left');
        await slide(3);
        await says(page, '[data-grump]', '😤 4 slides left!', 'four slides left');
        await press(page, 'Undo');
        await says(page, '[data-grump]', '😤 5 slides left!', 'after Undo');
        await press(page, 'Undo');
        await says(page, '[data-grump]', 'Dottie is getting grumpy… 6 left', 'after a second Undo');
      });
    }

    for (const [number, slides] of [
      [19, 60],
      [28, 80],
    ] as const) {
      test(`level ${number}: Shelly's patience counts down, and up again with Undo`, async ({ page }) => {
        const level = await open(page, number, way);
        const meter = '[role="img"][aria-label^="Shelly\'s patience"]';
        await says(page, meter, `🐢 Shelly's patience: ${slides}`, 'at the start');
        for (const n of [1, 2]) {
          await playMove(page, level.moves[n - 1], n);
          await says(page, meter, `🐢 Shelly's patience: ${slides - n}`, `after slide ${n}`);
        }
        await press(page, 'Undo');
        await says(page, meter, `🐢 Shelly's patience: ${slides - 1}`, 'after Undo');
      });
    }

    test('level 29: a hint asked for while the last one still fades out has the new words', async ({ page }) => {
      const level = await open(page, 29, way);
      const toast = '[data-testid="hint-toast"]';
      const words: string[] = [];
      await playMove(page, level.moves[0], 1);
      for (const n of [0, 1]) {
        if (n) await playMove(page, level.moves[1], 2);
        await page.getByRole('button', { name: 'Hint', exact: true }).filter({ visible: true }).tap();
        words.push(await page.evaluate(() => { const s = window.__riddle!.getState(); return s.level.rules.describeMove(s.hint, s.history.at(-1)); }));
        await says(page, toast, `💡 ${words[n]}`, `hint ${n + 1}`);
      }
      // The toast draws each hyphenated word apart (hyphenParts.ts). The second hint has more of them than the first, so
      // going back to the first takes pieces of text out: the whole page went blank here.
      const hyphens = words.map((w) => w.match(/-/g)?.length ?? 0);
      expect(hyphens[1], words.join(' / ')).toBeGreaterThan(hyphens[0]);
      // Undo, and Hint a tenth of a second later: the old hint's toast is still on its way out, and takes the new words.
      await page.evaluate(async () => {
        const tap = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${name}"]`)].find((b) => b.offsetWidth > 0)!.click();
        tap('Undo');
        await new Promise((r) => setTimeout(r, 100));
        tap('Hint');
      });
      await says(page, toast, `💡 ${words[0]}`, 'the hint after Undo');
      await expect(page.locator('canvas'), 'the page is still there').toBeVisible();
    });
  });
}
