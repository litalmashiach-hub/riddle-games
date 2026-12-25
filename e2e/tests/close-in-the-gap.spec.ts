import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { expect, expectCounter, mapButton, passRulesCard, playMove, PROGRESS_KEY, test, waitForSession } from './fixtures';

/**
 * The game closed between a level's last move and its card (packages/engine/src/levelSave.ts, `keepLevelSaved`).
 *
 * A winning move is followed by its celebration, 0.8 s (level 35) to 6.6 s (level 1), and only then by the
 * "Solved!" card. iOS may close an app in the background at any time: before, a game closed in that time kept no
 * stars, as they were saved with the card. They are now saved at the winning move itself.
 *
 * A losing move, likewise, is followed by the "Oh no!" card, whose Undo takes the loss back. Before, the level's
 * save was cleared with the loss, so a game closed then opened on the map, the unfinished level gone. The loss is
 * now kept as one Undo leaves it: the level opens before the losing move, with that move to redo.
 *
 * Here the game is closed by leaving its page for a blank one, in the very turn of the page's work that plays the
 * last move (no timer of the game runs after it), and opened again as the app opens after iOS ended it: with no
 * address. Moves are played through the debug hook, as in levels.spec.ts; on the app build, which has none, level
 * 1 is played with its moves list, as a VoiceOver player plays it.
 */

const LEVEL_KEY = 'riddle-games:level:v1';
const TOTAL = LEVELS.length * 3;

/** Every level before this one solved with two stars, so that it is open on the map. */
const solvedBefore = (number: number) => Object.fromEntries(LEVELS.filter((l) => l.number < number).map((l) => [l.id, 2]));

/** Notes, across the close, whether the "Solved!" or "Oh no!" card ever came into the page. */
async function watchCards(page: Page) {
  await page.addInitScript(() => {
    new MutationObserver(() => {
      for (const name of ['Solved!', 'Oh no!'])
        if (document.querySelector(`[role="dialog"][aria-label="${name}"]`)) sessionStorage.setItem(`card-seen:${name}`, String(performance.now()));
    }).observe(document, { childList: true, subtree: true });
  });
}
const cardSeen = (page: Page, name: string) => page.evaluate((n) => sessionStorage.getItem(`card-seen:${n}`), name);

/**
 * Plays the last move and closes the game in the same turn of the page's work, right after it: what the move left
 * on the device then, and whether the card was up.
 */
async function lastMoveThenClose(page: Page, move: unknown) {
  const at = await page.evaluate(
    ([m, pk, lk]) => {
      const s = window.__riddle!;
      s.getState().play(m);
      const now = s.getState();
      return {
        status: now.status.kind as string,
        ended: now.ended as boolean,
        card: !!document.querySelector('[role="dialog"][aria-label="Solved!"], [role="dialog"][aria-label="Oh no!"]'),
        progress: localStorage.getItem(pk),
        level: localStorage.getItem(lk),
      };
    },
    [move, PROGRESS_KEY, LEVEL_KEY] as const,
  );
  await page.goto('about:blank');
  return at;
}

/** Opens the game as the app opens after iOS ended it: with no address of a screen. */
const reopen = (page: Page) => page.goto('?debug&quality=low');

for (const number of [1, 12, 35]) {
  const level = LEVELS.find((l) => l.number === number)!;
  test(`level ${number} ${level.id}: closed between the winning move and the card, its stars are kept`, async ({ page }) => {
    await watchCards(page);
    const before = solvedBefore(number);
    await page.goto('?debug&quality=low');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [PROGRESS_KEY, JSON.stringify({ stars: before })] as const);
    await page.goto(`?debug&quality=low#/level/${level.id}`);
    await waitForSession(page, level.id);
    await passRulesCard(page, level.title);
    const last = level.moves.length - 1;
    for (const [i, move] of level.moves.slice(0, last).entries()) await playMove(page, move, i + 1);
    expect(await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY), 'the run is saved before the last move').toContain(level.id);

    const at = await lastMoveThenClose(page, level.moves[last]);
    expect(at.status).toBe('won');
    expect(at.ended, 'closed before the card').toBe(false);
    expect(at.card).toBe(false);
    expect(JSON.parse(at.progress!).stars, 'the stars were on the device at the winning move').toEqual({ ...before, [level.id]: 3 });
    expect(at.level, 'and the run, now won, cleared').toBe('');

    await reopen(page);
    expect(await cardSeen(page, 'Solved!'), 'the card never came before the close').toBeNull();
    // The map, not the level: a won level is not reopened.
    const card = mapButton(page, level.number, level.title);
    await expect(card).toBeVisible();
    await expect(card).toHaveAccessibleName(new RegExp(`, 3 of 3 stars$`));
    // Counted once: every other level's two stars, and this one's three.
    const total = Object.keys(before).length * 2 + 3;
    await expect(page.getByRole('img', { name: `${total} of ${TOTAL} stars` }).first()).toBeAttached();
  });
}

for (const number of [1, 5, 12]) {
  const level = LEVELS.find((l) => l.number === number)!;
  for (const when of ['before the card', 'on the card'] as const) {
    test(`level ${number} ${level.id}: closed ${when} after a losing move, it opens where Undo has taken the loss back`, async ({ page }) => {
      const path = lossPath(await levelRules(level.dir))!;
      expect(path, 'the level can be lost').not.toBeNull();
      await watchCards(page);
      await page.goto(`?debug&quality=low#/level/${level.id}`);
      await waitForSession(page, level.id);
      await passRulesCard(page, level.title);
      for (const [i, move] of path.slice(0, -1).entries()) await playMove(page, move, i + 1);
      const losing = path[path.length - 1];
      let saved: string | null;
      if (when === 'before the card') {
        const at = await lastMoveThenClose(page, losing);
        expect(at.status).toBe('lost');
        expect(at.ended).toBe(false);
        expect(at.card).toBe(false);
        saved = at.level;
      } else {
        await page.evaluate((m) => window.__riddle!.getState().play(m), losing);
        await expect(page.getByRole('dialog', { name: 'Oh no!' })).toBeVisible({ timeout: 30_000 });
        saved = await page.evaluate((k) => localStorage.getItem(k), LEVEL_KEY);
        await page.goto('about:blank');
      }
      expect(JSON.parse(saved!), 'kept as one Undo leaves it').toMatchObject({ level: level.id, moves: path.slice(0, -1), undone: [losing] });

      await reopen(page);
      if (when === 'before the card') expect(await cardSeen(page, 'Oh no!')).toBeNull();
      await expect(page).toHaveURL(new RegExp(`#/level/${level.id}$`));
      await waitForSession(page, level.id);
      const back = await page.evaluate(() => {
        const s = window.__riddle!.getState();
        return { status: s.status.kind as string, moves: JSON.stringify(s.moves), redo: s.future.map((f: { move: unknown }) => JSON.stringify(f.move)) as string[] };
      });
      expect(back).toEqual({ status: 'playing', moves: JSON.stringify(path.slice(0, -1)), redo: [JSON.stringify(losing)] });
      await passRulesCard(page, level.title);
      const best = await page.evaluate(() => window.__riddle!.getState().level.bestMoves as number);
      await expectCounter(page, path.length - 1, best);

      // Redo plays the loss again, and its card offers Undo, which takes it back once more.
      await page.getByRole('button', { name: 'Redo' }).tap();
      const lost = page.getByRole('dialog', { name: 'Oh no!' });
      await expect(lost).toBeVisible({ timeout: 30_000 });
      await lost.getByRole('button', { name: 'Undo' }).tap();
      await expect(lost).toBeHidden();
      expect(await page.evaluate(() => window.__riddle!.getState().status.kind)).toBe('playing');
    });
  }
}

// The app build, with a stand-in for the native side of Capacitor's bridge that plays the Preferences plugin, as in
// progress-backup.spec.ts: the app's own copy, which outlives the web view's storage, gets the win at its move too.
const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

async function openAppBuild(page: Page) {
  await page.route('**/app-build/**', (route) => {
    const rel = normalize(decodeURIComponent(new URL(route.request().url()).pathname.replace(/^.*\/app-build\//, '')) || 'index.html');
    const file = join(APP_BUILD, rel);
    if (!file.startsWith(APP_BUILD + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not in the app build' });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
  await page.addInitScript(() => {
    const PREFIX = 'stand-in-userdefaults:';
    Object.assign(window, {
      webkit: { messageHandlers: { bridge: { postMessage() {} } } },
      Capacitor: {
        PluginHeaders: [
          { name: 'Haptics', methods: [{ name: 'impact', rtype: 'promise' }] },
          { name: 'Preferences', methods: ['get', 'set', 'remove', 'keys', 'clear'].map((name) => ({ name, rtype: 'promise' })) },
        ],
        nativePromise: (plugin: string, method: string, options: { key?: string; value?: string }) => {
          if (plugin !== 'Preferences') return Promise.resolve();
          if (method === 'get') return Promise.resolve({ value: sessionStorage.getItem(PREFIX + options.key) });
          if (method === 'set') sessionStorage.setItem(PREFIX + options.key!, options.value!);
          return Promise.resolve();
        },
      },
    });
  });
}

/** Level 1's winning crossings, by the moves list's button names (level-1-screen-reader.spec.ts). */
const WIN = ['Take the wolf across', 'Cross back alone', 'Take a sheep across', 'Bring the wolf back', 'Take a sheep across', 'Cross back alone', 'Take the wolf across'];

test('the app build: level 1 won with its moves list and closed before the card keeps its stars in the app\'s own copy too', async ({ page }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes it)');
  const one = LEVELS[0];
  await openAppBuild(page);
  await page.goto(`app-build/index.html#/level/${one.id}`);
  await passRulesCard(page, one.title);
  const list = page.getByRole('list', { name: 'Moves you can make' });
  for (const [i, name] of WIN.entries()) {
    const button = list.getByRole('button', { name, exact: true });
    await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
    await button.focus();
    if (i < WIN.length - 1) {
      await button.press('Enter');
      continue;
    }
    // The winning crossing, and the close in the same turn of the page's work.
    const at = await page.evaluate((pk) => {
      (document.activeElement as HTMLElement).click();
      return {
        card: !!document.querySelector('[role="dialog"][aria-label="Solved!"]'),
        local: localStorage.getItem(pk),
        copy: sessionStorage.getItem('stand-in-userdefaults:' + pk),
      };
    }, PROGRESS_KEY);
    expect(at.card).toBe(false);
    expect(JSON.parse(at.local!).stars).toEqual({ [one.id]: 3 });
    expect(JSON.parse(at.local!).firstWin, 'and the first win\'s day, for the rating request').toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The app's own copy is written through the bridge to iOS, which answers in a later turn of the page's work: it
    // has the stars a moment later, still well before the card (level 1's celebration lasts 6.6 s).
    await expect
      .poll(() => page.evaluate((pk) => ({ card: !!document.querySelector('[role="dialog"][aria-label="Solved!"]'), copy: JSON.parse(sessionStorage.getItem('stand-in-userdefaults:' + pk) ?? '{}').stars }), PROGRESS_KEY), {
        timeout: 3000,
        intervals: [20],
      })
      .toEqual({ card: false, copy: { [one.id]: 3 } });
  }
  await page.goto('about:blank');
  // The worst case: the web view's storage gone too. The app's own copy brings the stars back.
  await page.evaluate(() => localStorage.clear()).catch(() => {});
  await openAppBuild(page);
  await page.goto('app-build/index.html');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('img', { name: `3 of ${TOTAL} stars` }).first()).toBeAttached();
  await expect(mapButton(page, one.number, one.title)).toHaveAccessibleName(/, 3 of 3 stars$/);
});
