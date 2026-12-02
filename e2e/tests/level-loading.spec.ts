import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { LEVELS } from '../levels';
import { expect, expectClean, mapButton, passRulesCard, playMove, seedProgress, test, waitForSession, type PageFaults } from './fixtures';

/**
 * Levels load on demand (docs/level-loading.md). The game's first script holds the map and the menus; the play
 * screen with the 3D library, and each level's own code, are files of their own, fetched when a level is opened
 * or a little before.
 *
 * Here: the map needs none of those files; a level that is slow to arrive shows a calm loading sign, said
 * politely to a screen reader, and one that is already here shows none; a level whose file can't be fetched
 * says so and offers two ways out; a level left unfinished comes back exactly, however late its code arrives;
 * and both builds hold every file they ask for, at an address beside the asking file, with nothing fetched
 * from anywhere else, also when the game is served from a folder, as on GitHub Pages and in the app.
 *
 * A file is held back, or refused, by the test: the game is the production build, unchanged.
 */

const WEB_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist');
const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');

const level = (n: number) => LEVELS.find((l) => l.number === n)!;
/** The built file of a level's own code: assets/level-05-bridge-and-torch-<hash>.js. */
const fileOf = (l: { dir: string }) => new RegExp(`/assets/level-${l.dir}-[\\w-]+\\.js$`);

const gate = (page: Page) => page.getByTestId('level-gate');
const sign = (page: Page) => page.getByTestId('level-loading');
const failedCard = (page: Page) => page.getByRole('alertdialog', { name: "This level didn't open" });
const mapTitle = (page: Page) => page.getByRole('heading', { name: 'Riddle Games' });

/** Holds back every request that matches until `release()`; with `refuse` set, the held and later ones then fail. */
async function hold(page: Page, url: RegExp) {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  const state = { refuse: false, asked: 0 };
  await page.route(url, async (route) => {
    state.asked++;
    await opened;
    if (state.refuse) await route.abort('failed');
    else await route.continue();
  });
  return { state, release: open };
}

/** The fault the test plants: a file that was refused. Anything else still fails the test. */
function dropRefused(faults: PageFaults, url: RegExp) {
  faults.badRequests = faults.badRequests.filter((t) => !url.test(t.split(' ')[0]));
  faults.consoleErrors = faults.consoleErrors.filter((t) => !/Failed to load resource/.test(t));
}

test('the map opens from the first script alone, and then fetches the play screen and the next level in idle moments', async ({ page }) => {
  // Every script but the first is held back.
  const others = await hold(page, /\/assets\/(?!index-)[^/]+\.js$/);
  const asked: string[] = [];
  page.on('request', (r) => /\.js$/.test(r.url()) && asked.push(r.url().split('/').pop()!));

  await page.goto('');
  await expect(mapTitle(page)).toBeVisible();
  const one = level(1);
  await expect(mapButton(page, one.number, one.title)).toBeVisible();
  // The map works: the About screen opens and closes, with the play screen's files still held back.
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await expect(page.getByRole('heading', { name: 'About & settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await expect(mapTitle(page)).toBeVisible();

  // Then, unasked: the play screen, the 3D library, and the level the player is up to (level 1, with no stars yet).
  others.release();
  await expect.poll(() => asked.filter((f) => /^(PlayScreen|three)-/.test(f)).length, 'the play screen and the 3D library are fetched ahead').toBe(2);
  await expect.poll(() => asked.filter((f) => /^level-/.test(f)), 'and level 1, no other level').toEqual([expect.stringMatching(/^level-01-/)]);
});

test('a level that is slow to arrive shows a loading sign after a moment, said politely, and the way back works', async ({ page }) => {
  const five = level(5);
  const file = await hold(page, fileOf(five));
  await page.addInitScript(() => {
    const w = window as any;
    w.__gate = { shownAt: null, saidAt: null };
    new MutationObserver(() => {
      const sign = document.querySelector('[data-testid="level-loading"]');
      if (sign && w.__gate.shownAt == null) w.__gate.shownAt = performance.now();
      if (sign?.textContent && w.__gate.saidAt == null) w.__gate.saidAt = performance.now();
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto('?all&quality=low');
  await mapButton(page, five.number, five.title).tap();

  // The sign: the level's number, in a status region (polite by its role), and no card that takes the focus.
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  await expect(sign(page)).toHaveAttribute('role', 'status');
  expect(await sign(page).getAttribute('aria-live'), 'polite, as a status is by itself').toBeNull();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="level-loading"]')), 'the sign does not take the focus').toBe(false);
  // The region was in the page, empty, before the words were put in it: that is what makes a screen reader say them.
  const seen = await page.evaluate(() => (window as any).__gate as { shownAt: number; saidAt: number });
  expect(seen.saidAt - seen.shownAt, 'the words wait a moment, so a quick level shows none').toBeGreaterThanOrEqual(250);
  await expect(sign(page)).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(600);
  await test.info().attach('loading sign', { body: await page.screenshot(), contentType: 'image/png' });

  // It stays for as long as the level is not here, and the way back is in reach.
  await page.waitForTimeout(1500);
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await expect(mapTitle(page)).toBeVisible();
  await expect(gate(page)).toHaveCount(0);

  // Opened again, and the file let through: the level's own rules card, and the sign is gone.
  await mapButton(page, five.number, five.title).tap();
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  file.release();
  await passRulesCard(page, five.title);
  await expect(gate(page)).toHaveCount(0);
});

test('a level whose code is already here opens with no loading sign at all', async ({ page }) => {
  const one = level(1);
  const two = level(2);
  await page.goto('?all&debug&quality=low');
  await mapButton(page, one.number, one.title).tap();
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  // From now on the page itself notes a gate at any moment, however short.
  await page.evaluate(() => {
    const w = window as any;
    w.__sawGate = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="level-gate"]')) w.__sawGate = true;
    }).observe(document, { childList: true, subtree: true });
  });

  // Won: "Next level" is the likely tap, so level 2 is fetched while the win card is up.
  const fetched = page.waitForResponse(fileOf(two));
  for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
  await expect(page.getByRole('heading', { name: 'Solved!' })).toBeVisible({ timeout: 30_000 });
  await fetched;
  await page.getByRole('button', { name: 'Back to levels' }).or(page.getByRole('button', { name: 'All levels' })).first().tap();
  await expect(mapTitle(page)).toBeVisible();

  // Level 1 again: its code never left.
  await mapButton(page, one.number, one.title).tap();
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  expect(await page.evaluate(() => (window as any).__sawGate), 'a loading screen showed for a level that was already here').toBe(false);
});

test('with Reduce Motion the loading sign stands still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const five = level(5);
  await hold(page, fileOf(five));
  await page.goto(`?quality=low#/level/${five.id}`);
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  // Its dots run once, in a millisecond, and its fade likewise: nothing on the sign keeps moving.
  const motion = await sign(page).evaluate((el) =>
    [el.firstElementChild!, ...el.querySelectorAll('.loading-dots i')].map((x) => {
      const s = getComputedStyle(x);
      return { name: s.animationName, duration: s.animationDuration, count: s.animationIterationCount };
    }),
  );
  expect(motion.length).toBe(4);
  for (const m of motion) expect(m, 'runs once, at once').toMatchObject({ duration: '0.001s', count: '1' });
  await expect(sign(page).locator(':scope > div')).toHaveCSS('opacity', '1');
});

test('a level whose file cannot be fetched says so, and trying again opens it once the file can be read', async ({ page, faults }) => {
  const five = level(5);
  const file = await hold(page, fileOf(five));
  file.state.refuse = true;
  file.release();
  await page.goto('?all&debug&quality=low');
  await mapButton(page, five.number, five.title).tap();

  await expect(failedCard(page)).toBeVisible();
  await expect(failedCard(page)).toContainText("Its files couldn't be read this time.");
  const again = failedCard(page).getByRole('button', { name: 'Try again' });
  const back = failedCard(page).getByRole('button', { name: 'All levels' });
  await expect(again).toBeInViewport({ ratio: 1 });
  await expect(back).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'the card takes the focus, so a screen reader starts at it').toBe('alertdialog');
  await test.info().attach('level did not open', { body: await page.screenshot(), contentType: 'image/png' });

  // Trying again while the fault lasts brings the card back, not a blank screen.
  await again.tap();
  await expect.poll(() => file.state.asked, 'the file is asked for anew').toBeGreaterThanOrEqual(2);
  await expect(failedCard(page)).toBeVisible();

  // Once the file can be read, trying again opens the level, and it plays.
  file.state.refuse = false;
  await again.tap();
  await waitForSession(page, five.id);
  await passRulesCard(page, five.title);
  await expect(gate(page)).toHaveCount(0);
  await playMove(page, five.moves[0], 1);

  dropRefused(faults, fileOf(five));
  expectClean(faults);
});

test('from a level that did not open, "All levels" leads back to the map', async ({ page, faults }) => {
  const five = level(5);
  const file = await hold(page, fileOf(five));
  file.state.refuse = true;
  file.release();
  await page.goto(`?all&quality=low#/level/${five.id}`);
  await expect(failedCard(page)).toBeVisible();
  await failedCard(page).getByRole('button', { name: 'All levels' }).tap();
  await expect(mapTitle(page)).toBeVisible();
  await expect(page).not.toHaveURL(/#\/level\//);
  await expect(failedCard(page)).toHaveCount(0);
  // The other levels are untouched by it.
  const one = level(1);
  await mapButton(page, one.number, one.title).tap();
  await passRulesCard(page, one.title);
  dropRefused(faults, fileOf(five));
  expectClean(faults);
});

test('a level left unfinished comes back exactly, though its code arrives late', async ({ page }) => {
  const two = level(2);
  const run = () =>
    page.evaluate(() => {
      const s = window.__riddle!.getState();
      return { level: s.level.id as string, moves: JSON.stringify(s.moves), states: s.history.map((x: unknown) => s.level.rules.key(x)) as string[], redo: s.future.length as number, hints: s.hintsUsed as number };
    });
  await page.goto(`?debug&quality=low#/level/${two.id}`);
  await waitForSession(page, two.id);
  await passRulesCard(page, two.title);
  for (const [i, move] of two.moves.slice(0, 3).entries()) await playMove(page, move, i + 1);
  await page.evaluate(() => window.__riddle!.getState().askHint());
  await page.evaluate(() => window.__riddle!.getState().undo());
  await page.waitForFunction(() => !window.__riddle!.getState().busy);
  const before = await run();
  expect(before.redo).toBe(1);

  // As the app opens after iOS ended it: no address of a screen. The level's code is held back for a while.
  await page.goto('about:blank');
  const file = await hold(page, fileOf(two));
  await page.goto('?debug&quality=low');
  await expect(sign(page)).toHaveText(`Opening level ${two.number}`);
  await expect(page).toHaveURL(new RegExp(`#/level/${two.id}$`));
  expect(await page.evaluate(() => localStorage.getItem('riddle-games:level:v1')), 'the save waits untouched for the code').toContain(`"level":"${two.id}"`);
  file.release();
  await waitForSession(page, two.id);
  expect(await run(), 'the same level, moves, states, redo list and hints').toEqual(before);
  await passRulesCard(page, two.title);
  await page.evaluate(() => window.__riddle!.getState().redo());
  await page.waitForFunction(() => !window.__riddle!.getState().busy);
  await playMove(page, two.moves[3], 4);
});

test('Endless Jugs loads on demand too: its code, and level 3 which it plays in, come when its card is opened', async ({ page }) => {
  const three = level(3);
  // Its own file and level 3's are held back. Neither is fetched ahead by the map: level 1 is what a new player is up to.
  const files = await hold(page, new RegExp(`/assets/(EndlessJugs-[\\w-]+|level-${three.dir}-[\\w-]+)\\.js$`));
  await page.goto('?seed=7&quality=low');
  await expect(mapTitle(page)).toBeVisible();
  const card = page.getByTestId('endless-card');
  await card.scrollIntoViewIfNeeded();
  expect(files.state.asked, 'nothing of it is asked for before its card is touched').toBe(0);
  await card.tap();
  await expect(sign(page)).toHaveText('Opening Endless Jugs');
  await expect(page.getByRole('button', { name: 'Back to levels' })).toBeVisible();
  files.release();
  await expect(page.getByRole('dialog', { name: /^Rules: riddle 1, Endless Jugs$/ })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
});

/** Every file under a build's folder, as paths from that folder. */
function filesOf(dir: string, under = ''): string[] {
  return readdirSync(join(dir, under)).flatMap((f) => (statSync(join(dir, under, f)).isDirectory() ? filesOf(dir, `${under}${f}/`) : [`${under}${f}`]));
}

for (const [name, dir] of [['website', WEB_BUILD], ['app', APP_BUILD]] as const) {
  test(`the ${name} build holds every script it asks for, beside the asking file, and a first script without the levels or the 3D library`, () => {
    test.skip(!existsSync(join(dir, 'index.html')), 'needs the build: pnpm build and pnpm build:app (pnpm test:e2e makes both)');
    const scripts = filesOf(dir).filter((f) => /^assets\/.*\.js$/.test(f));
    const code = new Map(scripts.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

    // One file per level, named after its folder.
    for (const l of LEVELS) expect(scripts.filter((f) => f.startsWith(`assets/level-${l.dir}-`)), `level ${l.number} has a file of its own`).toHaveLength(1);

    // The page names one script, in its own folder.
    const html = readFileSync(join(dir, 'index.html'), 'utf8');
    const first = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatch(/^\.\/assets\/index-[\w-]+\.js$/);
    expect(html, 'the page asks for no script ahead of the first').not.toMatch(/rel="modulepreload"/);

    // Every script named in a script is in the build, and is named by a path from the asking file's own folder:
    // that is what makes it load from the app's bundle, and from a folder of a website, with no address built in.
    const named = (text: string) => [...text.matchAll(/["'`]((?:\.{1,2}\/|\/|https?:\/\/|\/\/)[^"'`\s]*\.js)["'`]/g)].map((m) => m[1]);
    for (const [f, text] of code) {
      for (const n of named(text)) {
        expect(n, `${f} names a script by a path beside itself`).toMatch(/^\.\/[\w.-]+\.js$/);
        // Beside the asking file; or, for the offline service worker that the page registers, beside the page.
        expect(code.has(`assets/${n.slice(2)}`) || (n === './sw.js' && existsSync(join(dir, 'sw.js'))), `${f} asks for ${n}, which is in the build`).toBe(true);
      }
    }

    // What the first script needs before it runs: itself and what it imports outright. No level, no 3D library.
    const outright = (text: string) => [...text.matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([\w.-]+\.js)["']/g)].map((m) => `assets/${m[1]}`);
    const start = new Set<string>();
    const todo = [first[0].slice(2)];
    while (todo.length) {
      const f = todo.pop()!;
      if (start.has(f)) continue;
      start.add(f);
      todo.push(...outright(code.get(f)!));
    }
    expect([...start].filter((f) => /^assets\/(level-|three-|PlayScreen-|EndlessJugs-)/.test(f)), 'the first script waits for no level, nor for the play screen or the endless mode').toEqual([]);
    const bytes = [...start].reduce((n, f) => n + statSync(join(dir, f)).size, 0);
    // About 0.47 MB when this was written; the whole game in one script was 2.55 MB.
    expect(bytes, 'the first script and what it imports outright').toBeLessThan(650_000);
  });
}

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };

/** Serves a build from a folder two levels down, as GitHub Pages serves the website and the app serves its bundle: not from the top of a host. */
async function serveFromFolder(page: Page, dir: string, folder: string) {
  await page.route(`**/${folder}/**`, (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split(`/${folder}/`)[1] ?? '') || 'index.html';
    const file = join(dir, rel);
    if (!file.startsWith(dir + sep) || !existsSync(file) || statSync(file).isDirectory()) return route.fulfill({ status: 404, body: 'not in the build' });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
}

for (const [name, dir] of [['website', WEB_BUILD], ['app', APP_BUILD]] as const) {
  test(`served from a folder, the ${name} build opens a level from its own files`, async ({ page }) => {
    test.skip(!existsSync(join(dir, 'index.html')), 'needs the build: pnpm build and pnpm build:app (pnpm test:e2e makes both)');
    const three = level(3);
    // Unlocked by stars, as a player would have it: the app build has no `?all`.
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < three.number).map((l) => [l.id, 3])));
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    const folder = `some/folder-of-${name}`;
    await serveFromFolder(page, dir, folder);
    await page.goto(`${folder}/index.html?quality=low`);
    await mapButton(page, three.number, three.title).tap();
    await passRulesCard(page, three.title);
    await expect(sign(page)).toHaveCount(0);
    // Every file came from the folder, the level's own among them.
    expect(asked.filter((p) => !p.startsWith(`/${folder}/`)), 'asked for outside the folder').toEqual([]);
    expect(asked.filter((p) => fileOf(three).test(p))).toHaveLength(1);
    expect(asked.some((p) => /\/assets\/three-[\w-]+\.js$/.test(p))).toBe(true);
  });
}
