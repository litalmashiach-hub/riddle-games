import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { DOUBLE_TAP } from '../../apps/web/src/cardLeave';
import { LEVELS } from '../levels';
import { expect, expectClean, mapButton, passRulesCard, playMove, savedStars, seedProgress, test, waitForSession, type PageFaults } from './fixtures';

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
 * And when a file can't be fetched: a page left behind by a newer version of the website reloads itself, once,
 * and opens the level; with no network nothing reloads and the card stays; a level that never arrives and never
 * fails brings the card too, but not on a slow line that still answers; "Try again" fetches a fresh page
 * where one can be had; a level's file that failed once is asked for under a new address, so that a browser
 * that keeps the failure (Safari's engine) opens the level once the file is back, from the card and from the map;
 * the app's build reloads only when a pressed "Try again" fails in place too; and nothing saved is lost on any
 * of these ways.
 *
 * A file is held back, or refused, by the test: the game is the production build, unchanged.
 */

const WEB_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist');
const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');

const level = (n: number) => LEVELS.find((l) => l.number === n)!;
/**
 * The built file of a level's own code: assets/level-05-bridge-and-torch-<hash>.js, also when a new try asks for
 * it under a new address (…js?retry=1, freshImports.ts).
 */
const fileOf = (l: { dir: string }) => new RegExp(`/assets/level-${l.dir}-[\\w-]+\\.js(\\?retry=\\d+)?$`);
/** The address of the app's build, served beside the website's. */
const APP_URL = `http://127.0.0.1:${Number(process.env.E2E_APP_PORT ?? Number(process.env.E2E_PORT ?? 4173) + 1)}/`;

const gate = (page: Page) => page.getByTestId('level-gate');
const sign = (page: Page) => page.getByTestId('level-loading');
const failedCard = (page: Page) => page.getByRole('alertdialog', { name: "This level didn't open" });
/** The level is here: its rules card. (Once the test has wound the page's clock on by a minute or two, no tap closes it.) */
const rulesCard = (page: Page) => page.getByRole('button', { name: "Let's go!" });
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

/**
 * A file that fails, and then is back, as Safari's engine (WebKit) sees it: once a module script has failed to
 * load, the engine keeps that failure for the life of the page, and an import of the same address fails again
 * without the file even being read. Chromium asks again, so the test plays the engine's part: while the file is
 * away, every request for it fails; once it is `back()`, a request by its first address still fails as long as
 * the page is the same one (a fresh page has a fresh engine memory), and only a new address, or a new page,
 * reads it. `asked` lists every address asked for.
 */
async function failsAsWebKitKeepsIt(page: Page, url: RegExp) {
  const state = { away: true, pages: 0, failedOn: new Set<number>(), asked: [] as string[] };
  // A new page begins with its own navigation, which is asked for before any of its files.
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) state.pages++;
  });
  await page.route(url, async (route) => {
    const at = route.request().url();
    state.asked.push(at);
    const first = !/\?retry=\d+$/.test(at);
    if (state.away || (first && state.failedOn.has(state.pages))) {
      if (first) state.failedOn.add(state.pages);
      await route.abort('failed');
    } else await route.continue();
  });
  return { state, back: () => void (state.away = false) };
}

/** Everything the page keeps on the device, as text. */
const stored = (page: Page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));

/**
 * Counts the pages that this tab has loaded since, the first one included. A mark is also put on the page
 * that is open now, and `samePage()` says whether that very page is still the one in the tab.
 */
async function watchReloads(page: Page) {
  const count = { loads: 0 };
  page.on('load', () => count.loads++);
  await page.evaluate(() => ((window as any).__neverReloaded = true));
  return { count, samePage: () => page.evaluate(() => (window as any).__neverReloaded === true) };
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
  await page.getByRole('button', { name: 'Levels, back to the map' }).tap();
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
  const tab = await watchReloads(page);
  await mapButton(page, five.number, five.title).tap();

  await expect(failedCard(page)).toBeVisible();
  await expect(failedCard(page)).toContainText("Its files couldn't be read this time.");
  const again = failedCard(page).getByRole('button', { name: 'Try again' });
  const back = failedCard(page).getByRole('button', { name: 'All levels' });
  await expect(again).toBeInViewport({ ratio: 1 });
  await expect(back).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'the card takes the focus, so a screen reader starts at it').toBe('alertdialog');
  await test.info().attach('level did not open', { body: await page.screenshot(), contentType: 'image/png' });

  // The game's page is the same one as before, so nothing reloaded by itself: the card stays until it is answered.
  expect(await tab.samePage(), 'no reload by itself').toBe(true);
  expect(tab.count.loads).toBe(0);
  const kept = await stored(page);

  // Trying again while the fault lasts brings the card back, not a blank screen. The page can be read, so the
  // try is a fresh page, once for the one press, which comes back to this level.
  await again.tap();
  await expect.poll(() => file.state.asked, 'the file is asked for anew').toBeGreaterThanOrEqual(2);
  await expect(failedCard(page)).toBeVisible();
  expect(tab.count.loads, 'one fresh page for one press, and no more by itself').toBe(1);
  await expect(page).toHaveURL(new RegExp(`#/level/${five.id}$`));
  expect(await stored(page), 'what is kept on the device').toBe(kept);

  // Once the file can be read, trying again opens the level, and it plays.
  file.state.refuse = false;
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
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

/** Plays three moves of a level on the website's build and leaves the page: the level's save, as a player leaves it. */
async function leaveUnfinished(page: Page, l: (typeof LEVELS)[number]) {
  await page.goto(`?debug&quality=low#/level/${l.id}`);
  await waitForSession(page, l.id);
  await passRulesCard(page, l.title);
  for (const [i, move] of l.moves.slice(0, 3).entries()) await playMove(page, move, i + 1);
  const saved = await page.evaluate(() => localStorage.getItem('riddle-games:level:v1'));
  expect(saved).toContain(`"level":"${l.id}"`);
  await page.goto('about:blank');
  return saved!;
}

const levelSave = (page: Page) => page.evaluate(() => localStorage.getItem('riddle-games:level:v1'));

test('a level whose code did not come keeps its unfinished moves when the player goes back to the map, and they come back when it opens', async ({ page, faults }) => {
  const two = level(2);
  const saved = await leaveUnfinished(page, two);
  // The game opens the unfinished level at start, and its file can't be fetched.
  const file = await hold(page, fileOf(two));
  file.state.refuse = true;
  file.release();
  await page.goto('?all&debug&quality=low');
  await expect(failedCard(page)).toBeVisible();
  await failedCard(page).getByRole('button', { name: 'All levels' }).tap();
  await expect(mapTitle(page)).toBeVisible();
  expect(await levelSave(page), 'the moves, kept on the device').toBe(saved);
  // About and back, and the map again: still kept.
  await page.getByRole('button', { name: 'About and settings' }).tap();
  await page.getByRole('button', { name: 'Levels, back to the map' }).tap();
  await expect(mapTitle(page)).toBeVisible();
  expect(await levelSave(page)).toBe(saved);

  // The file is back: the level opens from the map with its three moves.
  file.state.refuse = false;
  await mapButton(page, two.number, two.title).tap();
  await waitForSession(page, two.id);
  expect(await page.evaluate(() => window.__riddle!.getState().moves.length), 'the moves came back').toBe(3);
  await passRulesCard(page, two.title);
  await playMove(page, two.moves[3], 4);

  dropRefused(faults, fileOf(two));
  expectClean(faults);
});

test("a level left from its loading sign, before its code came, keeps its unfinished moves; another level that opens ends that run", async ({ page }) => {
  const two = level(2);
  const one = level(1);
  const saved = await leaveUnfinished(page, two);
  const file = await hold(page, fileOf(two));
  await page.goto('?all&debug&quality=low');
  await expect(sign(page)).toHaveText(`Opening level ${two.number}`);
  await page.getByRole('button', { name: 'Back to levels' }).tap();
  await expect(mapTitle(page)).toBeVisible();
  expect(await levelSave(page), 'the moves, kept on the device').toBe(saved);
  file.release();

  // A level of its own that opens is a new run: the old save is over, as when a player leaves a level for another.
  await mapButton(page, one.number, one.title).tap();
  await waitForSession(page, one.id);
  await expect.poll(() => levelSave(page), 'cleared once another level opened').not.toBe(saved);
  expect(await levelSave(page) ?? '').not.toContain(two.id);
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

test('with no network a level that is not here says so, and nothing reloads until the network is back', async ({ page, context, faults }) => {
  const five = level(5);
  await seedProgress(page, { [level(1).id]: 3, [level(2).id]: 2 });
  await page.goto('?all&debug&quality=low');
  await expect(mapTitle(page)).toBeVisible();
  const tab = await watchReloads(page);
  const kept = await stored(page);

  await context.setOffline(true);
  await mapButton(page, five.number, five.title).tap();
  await expect(failedCard(page)).toBeVisible();
  await expect(failedCard(page)).toContainText("Its files couldn't be read this time. Try again, or go back and pick a level.");
  // "Try again", three times over: the card each time, on the same page. A reload would leave the browser's own error page.
  for (let i = 0; i < 3; i++) {
    await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
    await expect(failedCard(page)).toBeVisible();
  }
  expect(await tab.samePage(), 'the page was never reloaded').toBe(true);
  expect(tab.count.loads).toBe(0);
  expect(await stored(page), 'what is kept on the device').toBe(kept);

  // The network is back: trying again opens the level.
  await context.setOffline(false);
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await waitForSession(page, five.id);
  await passRulesCard(page, five.title);
  await playMove(page, five.moves[0], 1);
  expect(await savedStars(page), 'the stars are as they were').toEqual({ [level(1).id]: 3, [level(2).id]: 2 });

  faults.badRequests = faults.badRequests.filter((t) => !/ERR_INTERNET_DISCONNECTED/.test(t));
  faults.consoleErrors = faults.consoleErrors.filter((t) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(t));
  expectClean(faults);
});

/**
 * Lists the questions that the page asks while no file arrives (silentLine.ts), and answers them or never does. The
 * clock is the test's from here on, so that a minute of waiting takes a moment.
 */
async function questions(page: Page, answered: boolean) {
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const method = route.request().method();
      if (method === 'GET') return route.fallback();
      asked.push(method);
      if (answered) await route.fulfill({ status: 200 });
    },
  );
  await page.clock.install();
  return asked;
}

test('a level that never arrives and never fails brings the card, and "Try again" opens it', async ({ page, faults }) => {
  const five = level(5);
  // The level's file is asked for on a connection that died: no answer, and no failure either.
  const dead = { state: true };
  await page.route(fileOf(five), async (route) => {
    if (!dead.state) await route.continue();
  });
  const asked = await questions(page, false);
  await seedProgress(page, { [level(1).id]: 3, [level(2).id]: 2 });
  await page.goto('?all&debug&quality=low');
  const kept = await stored(page);
  await mapButton(page, five.number, five.title).tap();
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  // The play screen's files may still be on their way, and each one that comes starts the wait anew.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(1000);

  // After a while of silence something new is asked for, so that the browser looks at its connection. No answer: the card.
  expect(asked, 'nothing is asked for at first').toEqual([]);
  await page.clock.fastForward(16_000);
  await expect.poll(() => asked).toEqual(['HEAD']);
  await expect(failedCard(page)).toHaveCount(0);
  await page.clock.fastForward(30_000);
  await expect(failedCard(page)).toBeVisible();
  expect(await stored(page), 'what is kept on the device').toBe(kept);

  // The line is good again.
  dead.state = false;
  const tab = await watchReloads(page);
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await waitForSession(page, five.id);
  await expect(rulesCard(page)).toBeVisible();
  expect(tab.count.loads, 'one fresh page for one press').toBe(1);
  expect(await savedStars(page), 'the stars are as they were').toEqual({ [level(1).id]: 3, [level(2).id]: 2 });

  // The test's own doing: what was left without an answer ended with the page.
  faults.badRequests = faults.badRequests.filter((t) => !/ERR_ABORTED/.test(t));
  expectClean(faults);
});

test('on a slow line that still answers, the loading sign stays for minutes, and a level that comes after the card opens by itself', async ({ page }) => {
  const five = level(5);
  const file = await hold(page, fileOf(five));
  const asked = await questions(page, true);
  await page.goto('?all&debug&quality=low');
  await mapButton(page, five.number, five.title).tap();
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  await page.waitForTimeout(1000);
  // Nearly three minutes in which the line answers, though no file is whole.
  for (let i = 1; i <= 11; i++) {
    await page.clock.fastForward(15_500);
    await expect.poll(() => asked.length, 'one question in each pause').toBe(i);
    await page.waitForTimeout(200);
    await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  }
  expect(new Set(asked)).toEqual(new Set(['HEAD']));
  // Then the card all the same: a line that answers and never brings the file would hold the player for good.
  await page.clock.fastForward(30_000);
  await expect(failedCard(page)).toBeVisible();
  file.release();
  await waitForSession(page, five.id);
  await expect(rulesCard(page)).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
});

test('a level that arrives while a pressed "Try again" still asks for the page is not reloaded away', async ({ page }) => {
  const five = level(5);
  const file = await hold(page, fileOf(five));
  // Neither the questions nor the page that "Try again" reads get an answer, until the test says so.
  let answer!: () => void;
  const answered = new Promise<void>((r) => (answer = r));
  let reads = 0;
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      if (route.request().isNavigationRequest()) return route.fallback();
      if (route.request().method() !== 'GET') return;
      reads++;
      await answered;
      await route.continue();
    },
  );
  await page.clock.install();
  await page.goto('?all&debug&quality=low');
  await mapButton(page, five.number, five.title).tap();
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(1000);
  await page.clock.fastForward(46_000);
  await expect(failedCard(page)).toBeVisible();

  const tab = await watchReloads(page);
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await expect.poll(() => reads).toBe(1);
  // The level comes first, and only then the page.
  file.release();
  await waitForSession(page, five.id);
  await expect(rulesCard(page)).toBeVisible();
  const read = page.waitForResponse((r) => new URL(r.url()).pathname === '/' && r.request().method() === 'GET');
  answer();
  await (await read).finished();
  await page.waitForTimeout(1500);
  expect(tab.count.loads, 'no fresh page under a player whose level is open').toBe(0);
  expect(await tab.samePage()).toBe(true);
  await expect(rulesCard(page)).toBeVisible();
});

test("the app's build asks nothing of its address while a level is on its way, and brings no card by itself", async ({ page, faults }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
  const five = level(5);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < five.number).map((l) => [l.id, 3])));
  const file = await hold(page, fileOf(five));
  const asked = await questions(page, true);
  await page.goto(`${APP_URL}?quality=low`);
  await mapButton(page, five.number, five.title).tap();
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  for (let i = 0; i < 5; i++) {
    await page.clock.fastForward(60_000);
    await page.waitForTimeout(200);
  }
  await expect(sign(page)).toHaveText(`Opening level ${five.number}`);
  expect(asked).toEqual([]);
  file.release();
  await expect(rulesCard(page)).toBeVisible();
  faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(APP_URL));
  expectClean(faults);
});

test('a level left unfinished whose file cannot be fetched keeps its moves through every new try', async ({ page, faults }) => {
  const two = level(2);
  const run = () =>
    page.evaluate(() => {
      const s = window.__riddle!.getState();
      return { level: s.level.id as string, moves: JSON.stringify(s.moves), states: s.history.map((x: unknown) => s.level.rules.key(x)) as string[] };
    });
  const save = () => page.evaluate(() => localStorage.getItem('riddle-games:level:v1'));
  await page.goto(`?debug&quality=low#/level/${two.id}`);
  await waitForSession(page, two.id);
  await passRulesCard(page, two.title);
  for (const [i, move] of two.moves.slice(0, 3).entries()) await playMove(page, move, i + 1);
  const before = await run();
  const saved = await save();
  expect(saved).toContain(`"level":"${two.id}"`);

  // The game is opened again, and the level's file can't be fetched.
  await page.goto('about:blank');
  const file = await hold(page, fileOf(two));
  file.state.refuse = true;
  file.release();
  await page.goto('?debug&quality=low');
  await expect(failedCard(page)).toBeVisible();
  expect(await save(), 'the save, with the card up').toBe(saved);
  // A new try, which is a fresh page, with the fault still there: the card again, the save untouched.
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await expect.poll(() => file.state.asked).toBeGreaterThanOrEqual(2);
  await expect(failedCard(page)).toBeVisible();
  expect(await save(), 'the save, after a new try').toBe(saved);
  // The file can be read again: the level comes back as it was left.
  file.state.refuse = false;
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await waitForSession(page, two.id);
  expect(await run(), 'the same level, moves and states').toEqual(before);
  await passRulesCard(page, two.title);
  await playMove(page, two.moves[3], 4);

  dropRefused(faults, fileOf(two));
  expectClean(faults);
});

for (const [name, base] of [['website', ''], ['app', APP_URL]] as const) {
  test(`${name}: a level whose file failed once opens from the map once the file is back, though the browser keeps the failure`, async ({ page, faults }) => {
    if (name === 'app') test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
    const five = level(5);
    // Unlocked by stars, as a player would have it (the app build has no `?all`), so the map also fetches level 5 ahead.
    await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < five.number).map((l) => [l.id, 3])));
    const file = await failsAsWebKitKeepsIt(page, fileOf(five));
    await page.goto(`${base}?quality=low`);
    const tab = await watchReloads(page);
    const kept = await stored(page);
    await mapButton(page, five.number, five.title).tap();
    await expect(failedCard(page)).toBeVisible();
    await failedCard(page).getByRole('button', { name: 'All levels' }).tap();
    await expect(mapButton(page, five.number, five.title)).toBeVisible();
    // Level 5's card lies where "All levels" was, and the map keeps that place from a double tap's second touch for
    // DOUBLE_TAP after the press (App.tsx, useKeptLeavingPress): the player's own tap on the card comes after it.
    await page.waitForTimeout(DOUBLE_TAP);

    // The file is back. Its first address stays failed in this page, as Safari's engine keeps it: the card on the
    // map asks for the file under a new address, and the level opens, in this very page.
    file.back();
    const before = file.state.asked.length;
    await mapButton(page, five.number, five.title).tap();
    await passRulesCard(page, five.title);
    await expect(gate(page)).toHaveCount(0);
    await expect(page.locator('canvas')).toBeVisible();
    expect(file.state.asked.slice(before), 'one new address, read once').toEqual([expect.stringMatching(/\?retry=\d+$/)]);
    expect(await tab.samePage(), 'the same page, never reloaded').toBe(true);
    expect(tab.count.loads).toBe(0);
    expect(JSON.parse(await stored(page)).filter(([k]: [string]) => k !== 'riddle-games:level:v1'), 'nothing else kept on the device changed').toEqual(
      JSON.parse(kept).filter(([k]: [string]) => k !== 'riddle-games:level:v1'),
    );

    dropRefused(faults, fileOf(five));
    if (name === 'app') faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(APP_URL));
    expectClean(faults);
  });
}

test("the app's build: \"Try again\" asks for the level's file under a new address, and opens it in place once it can be read", async ({ page, faults }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
  const five = level(5);
  await seedProgress(page, Object.fromEntries(LEVELS.filter((l) => l.number < five.number).map((l) => [l.id, 3])));
  const file = await failsAsWebKitKeepsIt(page, fileOf(five));
  await page.goto(`${APP_URL}?quality=low`);
  const tab = await watchReloads(page);
  await mapButton(page, five.number, five.title).tap();
  await expect(failedCard(page)).toBeVisible();

  // The file is back, its first address still failed in this page (Safari's engine): "Try again" opens the level
  // in place, from a new address, with no reload.
  file.back();
  const before = file.state.asked.length;
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await passRulesCard(page, five.title);
  await expect(gate(page)).toHaveCount(0);
  await expect(page.locator('canvas')).toBeVisible();
  expect(file.state.asked.slice(before), 'one new address, read once').toEqual([expect.stringMatching(/\?retry=\d+$/)]);
  expect(await tab.samePage(), 'the page was never reloaded').toBe(true);
  expect(tab.count.loads).toBe(0);

  dropRefused(faults, fileOf(five));
  faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(APP_URL));
  expectClean(faults);
});

/** A level left unfinished, three moves in, as the website's build saves it: the app's build keeps the very same save. */
async function unfinishedSave(page: Page, l: (typeof LEVELS)[number]) {
  await page.goto(`?debug&quality=low#/level/${l.id}`);
  await waitForSession(page, l.id);
  await passRulesCard(page, l.title);
  for (const [i, move] of l.moves.slice(0, 3).entries()) await playMove(page, move, i + 1);
  const saved = await page.evaluate(() => localStorage.getItem('riddle-games:level:v1'));
  expect(saved).toContain(`"level":"${l.id}"`);
  await page.goto('about:blank');
  return saved!;
}

/** Opens the app's build with a level left unfinished: it opens that level at once, as the app does after iOS ended it. */
async function openAppWithSave(page: Page, saved: string) {
  await page.addInitScript((text) => {
    // Once, as the device had it before this start; later loads find what the game itself kept.
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('riddle-games:level:v1', text);
      sessionStorage.setItem('seeded', '1');
    }
  }, saved);
  await page.goto(`${APP_URL}?quality=low`);
}

test("the app's build: a \"Try again\" that fails in place too brings a fresh page, once for the press, with the level and its moves kept", async ({ page, faults }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
  const two = level(2);
  const saved = await unfinishedSave(page, two);
  const save = () => page.evaluate(() => localStorage.getItem('riddle-games:level:v1'));
  const file = await failsAsWebKitKeepsIt(page, fileOf(two));
  await openAppWithSave(page, saved);
  await expect(failedCard(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/level/${two.id}$`));
  const tab = await watchReloads(page);

  // The file is still away: the new try in place fails, and the press brings a fresh page, which says so again.
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await expect.poll(() => tab.count.loads, 'one fresh page for the press').toBe(1);
  await expect(failedCard(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/level/${two.id}$`));
  expect(await save(), 'the moves, kept on the device').toBe(saved);
  expect(file.state.asked.some((u) => /\?retry=\d+$/.test(u)), 'the try in place asked for a new address').toBe(true);
  // Never by itself: the card stays.
  await page.waitForTimeout(3000);
  expect(tab.count.loads, 'no more reloads by itself').toBe(1);
  await expect(failedCard(page)).toBeVisible();

  // The file is back: "Try again" opens the level in place, with its moves.
  file.back();
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  await passRulesCard(page, two.title);
  await expect(gate(page)).toHaveCount(0);
  expect(tab.count.loads, 'opened in place').toBe(1);
  expect(await save(), 'the moves, as they were left').toBe(saved);

  dropRefused(faults, fileOf(two));
  faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(APP_URL));
  expectClean(faults);
});

test("the app's build: a file that several levels share, failed once, is mended by the fresh page that \"Try again\" brings", async ({ page, faults }) => {
  test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
  const two = level(2);
  // A file that level 2's own file imports outright, other than the first script, the play screen and the 3D library.
  const own = readdirSync(join(APP_BUILD, 'assets')).find((f) => fileOf(two).test(`/assets/${f}`))!;
  const shared = [...readFileSync(join(APP_BUILD, 'assets', own), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([\w.-]+\.js)["']/g)]
    .map((m) => m[1])
    .find((f) => !/^(index|three|PlayScreen)-/.test(f));
  expect(shared, 'level 2 imports a shared file').toBeTruthy();
  const sharedUrl = new RegExp(`/assets/${shared!.replace(/[.-]/g, '\\$&')}$`);
  const saved = await unfinishedSave(page, two);
  const save = () => page.evaluate(() => localStorage.getItem('riddle-games:level:v1'));

  // The shared file fails once and is back at once; but this page keeps the failure (Safari's engine), and a new
  // address for level 2's own file still imports the shared one by its first address.
  const file = await failsAsWebKitKeepsIt(page, sharedUrl);
  await openAppWithSave(page, saved);
  await expect(failedCard(page)).toBeVisible();
  file.back();
  const tab = await watchReloads(page);
  await failedCard(page).getByRole('button', { name: 'Try again' }).tap();
  // The try in place can't mend it; the fresh page can, and opens the level with its moves.
  await passRulesCard(page, two.title);
  await expect(gate(page)).toHaveCount(0);
  expect(tab.count.loads, 'one fresh page for the press').toBe(1);
  expect(await save(), 'the moves, as they were left').toBe(saved);

  dropRefused(faults, sharedUrl);
  dropRefused(faults, fileOf(two));
  faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(APP_URL));
  expectClean(faults);
});

/**
 * The website as a server holds it, for the tests that publish it again: the build's files from a folder that
 * can be swapped, never kept by the browser's own store (`no-store`), so that only the offline worker keeps any.
 */
async function serveSite(dir: string) {
  const now = { dir };
  const server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const file = join(now.dir, rel);
    if (!file.startsWith(now.dir + sep) || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404, { 'Cache-Control': 'no-store' }).end('not on the site');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    publish: (next: string) => void (now.dir = next),
    // The browser keeps connections open for a next request, and a server waits for those before it is closed: they are ended first.
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

/**
 * The website published again with a change: a copy of the build in which every script has a new name, as a
 * new build gives them (each name carries a hash, and the first script names the others), and the offline
 * worker a new version. The old names are not in it. Returns the folder and the worker's new cache name.
 */
function publishedAgain(build: string) {
  const dir = mkdtempSync(join(tmpdir(), 'riddle-published-again-'));
  cpSync(build, dir, { recursive: true });
  const scripts = readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js'));
  const renamed = new Map(scripts.map((f) => [f, f.replace(/\.js$/, 'Z.js')]));
  for (const [from, to] of renamed) renameSync(join(dir, 'assets', from), join(dir, 'assets', to));
  let version = '';
  for (const f of [join(dir, 'index.html'), join(dir, 'sw.js'), ...[...renamed.values()].map((f) => join(dir, 'assets', f))]) {
    let text = readFileSync(f, 'utf8');
    for (const [from, to] of renamed) text = text.split(from).join(to);
    if (f.endsWith('sw.js')) text = text.replace(/const VERSION = '(\w+)'/, (_, v) => `const VERSION = '${(version = `${v}z`)}'`);
    writeFileSync(f, text);
  }
  if (!version) throw new Error('the offline worker names no version');
  return { dir, cache: `riddle-games-${version}` };
}

test.describe('the website published again under an open page', () => {
  // The offline worker is part of it: the new one drops the old one's files.
  test.use({ serviceWorkers: 'allow' });

  for (const what of ['a level', 'Endless Jugs'] as const) {
    test(`${what} that was not fetched before brings the new page, once, and opens`, async ({ page, context, faults }) => {
      test.setTimeout(240_000);
      test.skip(!existsSync(join(WEB_BUILD, 'sw.js')), 'needs the website build: pnpm build (pnpm test:e2e makes both)');
      const five = level(5);
      const site = await serveSite(WEB_BUILD);
      const again = publishedAgain(WEB_BUILD);
      try {
        // The game is open in a tab, under its offline worker, with stars and a setting saved.
        await seedProgress(page, { [level(1).id]: 3, [level(2).id]: 2 });
        await page.goto(`${site.url}?all&debug&quality=low&seed=7`);
        await expect(mapTitle(page)).toBeVisible();
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        const firstScript = () => page.evaluate(() => document.querySelector('script[type="module"][src*="assets/index-"]')!.getAttribute('src'));
        const old = await firstScript();
        const kept = await stored(page);
        const tab = await watchReloads(page);

        // It is published again, and opened in a second tab: the new worker takes over and drops the old files.
        site.publish(again.dir);
        const second = await context.newPage();
        await second.goto(`${site.url}?quality=low`);
        await expect(mapTitle(second)).toBeVisible();
        await expect.poll(() => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('riddle-games-')).join()), { timeout: 90_000, message: 'only the new files are kept' }).toBe(again.cache);
        await second.close();

        // In the first tab, something whose old file is gone is opened. The new page comes by itself, once, and opens it.
        await page.bringToFront();
        if (what === 'a level') {
          await mapButton(page, five.number, five.title).tap();
          await waitForSession(page, five.id);
          await passRulesCard(page, five.title);
          await playMove(page, five.moves[0], 1);
        } else {
          await page.evaluate(() => (location.hash = '#/endless'));
          await expect(page.getByRole('dialog', { name: /^Rules: riddle 1, Endless Jugs$/ })).toBeVisible({ timeout: 60_000 });
        }
        expect(tab.count.loads, 'one reload, by itself').toBe(1);
        expect(await firstScript(), "the new version's first script").not.toBe(old);
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        expect(await savedStars(page), 'the stars are as they were').toEqual({ [level(1).id]: 3, [level(2).id]: 2 });
        if (what !== 'a level') expect(await stored(page), 'what is kept on the device').toBe(kept);
      } finally {
        await site.close();
        rmSync(again.dir, { recursive: true, force: true });
      }
      // The test's own doing: another address than the suite's, and the old files that are gone.
      faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(site.url));
      const gone = new Set(readdirSync(join(WEB_BUILD, 'assets')).filter((f) => f.endsWith('.js')));
      faults.badRequests = faults.badRequests.filter((t) => !(t.startsWith(`${site.url}assets/`) && gone.has(t.split(' ')[0].split('/').pop()!.split('?')[0])));
      faults.consoleErrors = faults.consoleErrors.filter((t) => !/Failed to load resource/.test(t));
      expectClean(faults);
    });
  }
});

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
