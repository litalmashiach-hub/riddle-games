import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, expectClean, test, type PageFaults } from './fixtures';

/**
 * The connection dies while the first dots stand (docs/level-loading.md): none of the game's code is here yet, so a
 * few lines in index.html look after the visitor. On the website only.
 *
 * The first script is held back or refused by the test, and the clock is the test's, so that a minute takes a moment.
 */

const FIRST_SCRIPT = /\/assets\/index-[\w-]+\.js$/;
const dots = (page: Page) => page.getByRole('status', { name: 'Loading Riddle Games' });
const map = (page: Page) => page.getByRole('heading', { name: 'Riddle Games' });

/** The visitor's line. `script`: what becomes of the first script. `answers`: which questions are answered. */
async function visit(page: Page, line: { script: 'comes' | 'never' | 'fails'; answers: 'all' | 'none' | 'after a POST' }) {
  const seen = { pages: 0, asked: [] as string[] };
  let posted = false;
  const waiting: (() => void)[] = [];
  await page.route(FIRST_SCRIPT, async (route) => {
    if (line.script === 'comes') await route.continue();
    else if (line.script === 'fails') await route.abort('failed');
    else waiting.push(() => void route.continue());
  });
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        seen.pages++;
        return route.continue();
      }
      seen.asked.push(method);
      if (line.answers === 'none') return;
      if (line.answers === 'after a POST' && !posted && method !== 'POST') return;
      if (method === 'POST') posted = true;
      await route.fulfill({ status: method === 'POST' ? 405 : 200 });
    },
  );
  await page.clock.install();
  await page.goto('', { waitUntil: 'commit' });
  await expect(dots(page)).toBeVisible();
  /** Lets so many quarters of a minute pass. */
  const pass = async (quarters: number) => {
    for (let i = 0; i < quarters; i++) {
      await page.clock.fastForward(15_000);
      await page.waitForTimeout(150);
    }
  };
  return { seen, pass, scriptComes: () => waiting.forEach((go) => go()) };
}

/** What the test did itself: a script refused, or left without an answer when its page ended, and the POST's 405. */
function dropOwnFaults(faults: PageFaults) {
  faults.badRequests = faults.badRequests.filter((t) => !/ERR_ABORTED|ERR_FAILED|\(405\)/.test(t));
  faults.consoleErrors = faults.consoleErrors.filter((t) => !/Failed to load resource/.test(t));
}

test('a first script that fails brings one fresh page once the website answers, and none before', async ({ page, faults }) => {
  const line = { script: 'fails', answers: 'none' } as Parameters<typeof visit>[1];
  const { seen, pass } = await visit(page, line);
  await pass(8);
  expect(seen.asked.length, 'it keeps asking').toBeGreaterThan(6);
  expect(seen.pages, 'no fresh page without an answer').toBe(1);
  await expect(dots(page)).toBeVisible();

  line.script = 'comes';
  line.answers = 'all';
  await pass(1);
  await expect(map(page)).toBeVisible();
  expect(seen.pages, 'one fresh page').toBe(2);
  dropOwnFaults(faults);
  expectClean(faults);
});

test('a first script on a dead connection: where only a POST gets a new one, a fresh page comes after a minute', async ({ page, faults }) => {
  const line = { script: 'never', answers: 'after a POST' } as Parameters<typeof visit>[1];
  const { seen, pass } = await visit(page, line);
  await pass(3);
  expect(seen).toEqual({ pages: 1, asked: ['HEAD', 'HEAD', 'HEAD'] });
  line.script = 'comes';
  await pass(1);
  await expect(map(page)).toBeVisible();
  expect(seen).toEqual({ pages: 2, asked: ['HEAD', 'HEAD', 'HEAD', 'POST', 'HEAD'] });
  dropOwnFaults(faults);
  expectClean(faults);
});

test('a first script that never comes brings one fresh page and no more, also in a browser that stores nothing', async ({ page, faults }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('The test keeps nothing.', 'SecurityError');
        },
      });
    }
  });
  const { seen, pass } = await visit(page, { script: 'never', answers: 'all' });
  await pass(11);
  expect(seen.pages, 'nearly three minutes of answers: the line may only be slow').toBe(1);
  await pass(1);
  await expect.poll(() => seen.pages).toBe(2);
  await expect(dots(page)).toBeVisible();
  const asked = seen.asked.length;
  await pass(24);
  expect(seen.pages, 'the fresh page brings no other').toBe(2);
  expect(seen.asked.length, 'and asks nothing').toBe(asked);
  dropOwnFaults(faults);
  expectClean(faults);
});

test('on a slow line the first script is waited for, and once the game is there nothing is asked', async ({ page, faults }) => {
  const { seen, pass, scriptComes } = await visit(page, { script: 'never', answers: 'all' });
  await pass(6);
  expect(seen).toEqual({ pages: 1, asked: Array(6).fill('HEAD') });
  scriptComes();
  await expect(map(page)).toBeVisible();
  await pass(24);
  expect(seen).toEqual({ pages: 1, asked: Array(6).fill('HEAD') });
  expectClean(faults);
});

test('a style that fails before the dots are there brings a fresh page too', async ({ page, faults }) => {
  // The page comes in two parts: a script of the test, held back, stands between the head and the dots.
  let rest = () => {};
  const restComes = new Promise<void>((go) => (rest = go));
  await page.route('**/rest.js', async (route) => {
    await restComes;
    await route.fulfill({ contentType: 'text/javascript', body: '' });
  });
  await page.route(/\/assets\/index-[\w-]+\.css$/, (route) => route.abort('failed'), { times: 1 });
  await page.route(FIRST_SCRIPT, () => {}, { times: 1 });
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const page = await route.fetch();
      await route.fulfill({ response: page, body: (await page.text()).replace('</head>', '<script src="./rest.js"></script></head>') });
    },
    { times: 1 },
  );
  await page.clock.install();
  const styleFailed = page.waitForEvent('requestfailed');
  await page.goto('', { waitUntil: 'commit' });
  await styleFailed;
  await page.waitForTimeout(150);
  await expect(dots(page)).toHaveCount(0);
  rest();
  await expect(dots(page)).toBeVisible();
  await page.clock.fastForward(15_000);
  await expect(map(page)).toBeVisible();
  dropOwnFaults(faults);
  expectClean(faults);
});

test("a script that isn't the game's own brings no fresh page when it fails", async ({ page, faults }) => {
  const { seen, pass, scriptComes } = await visit(page, { script: 'never', answers: 'all' });
  await page.route('**/not-ours.js', (route) => route.abort('failed'));
  const failed = page.waitForEvent('requestfailed');
  await page.evaluate(() => document.head.append(Object.assign(document.createElement('script'), { src: './not-ours.js' })));
  await failed;
  await pass(6);
  expect(seen).toEqual({ pages: 1, asked: Array(6).fill('HEAD') });
  scriptComes();
  await expect(map(page)).toBeVisible();
  dropOwnFaults(faults);
  expectClean(faults);
});

test("the app's page holds no script but the game's own", () => {
  const build = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app', 'index.html');
  test.skip(!existsSync(build), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
  const html = readFileSync(build, 'utf8');
  expect(html.match(/<script[^>]*>/g)).toEqual([expect.stringMatching(/ src="\.\/assets\/index-[\w-]+\.js"/)]);
  expect(html).not.toMatch(/fetch|reload|Website only/);
});
