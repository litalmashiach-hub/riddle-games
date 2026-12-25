import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { APP_INFO } from '../../apps/web/src/about/appInfo';
import { contactWords } from '../../apps/web/src/about/contact';
import { policyPhrases, privacyPolicy } from '../../apps/web/src/about/privacyPolicy';
import { PUBLIC_PAGES, supportPageHtml } from '../../apps/web/src/about/publicPages';
import { QUICK_ANSWERS } from '../../apps/web/src/about/quickAnswers';
import { expect, test } from './fixtures';

/**
 * The website's public privacy policy and support pages, privacy/ and support/, which the App Store listing
 * links to (docs/about-screen.md, "The public privacy and support pages"). The website build only.
 */

const WEB_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist');
const APP_BUILD = join(WEB_BUILD, '..', 'dist-app');
const policy = privacyPolicy();
const contact = contactWords();

/** Upright first: a link from the App Store opens in Safari, most often with the phone upright. */
const SIZES = [
  { name: 'phone upright, small', width: 375, height: 667 },
  { name: 'phone upright', width: 393, height: 852 },
  { name: 'iPhone sideways, small', width: 667, height: 375 },
  { name: 'iPhone sideways, large', width: 956, height: 440 },
  { name: 'iPad upright', width: 768, height: 1024 },
];

/** Whether anything on the page is wider than the screen, as a sideways scroll would show. */
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

test('the privacy page says the whole policy, fits every screen and leads to support', async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto('privacy/');
    await expect(page).toHaveTitle(policy.title);
    await expect(page.getByRole('heading', { level: 1, name: policy.title })).toBeVisible();
    for (const s of policy.sections) await expect(page.getByRole('heading', { level: 2, name: s.heading })).toBeVisible();
    expect(await overflows(page), `nothing wider than the screen, ${size.name}`).toBe(false);
  }
  const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  expect(policyPhrases().filter((phrase) => !text.includes(phrase)), 'words of the policy missing from the page').toEqual([]);
  await page.getByRole('link', { name: 'Contact and support' }).tap();
  await expect(page).toHaveURL(/\/support\/$/);
  await expect(page.getByRole('heading', { level: 1, name: contact.title })).toBeVisible();
});

test("the support page says what the app's Contact page says, fits every screen and leads to the policy", async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto('support/');
    await expect(page.getByRole('heading', { level: 1, name: contact.title })).toBeVisible();
    await expect(page.getByText(contact.invite)).toBeVisible();
    if (contact.mailto) {
      await expect(page.getByRole('link', { name: contact.button })).toHaveAttribute('href', contact.mailto);
      await expect(page.getByText(contact.email!, { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText(contact.pending)).toBeVisible();
    }
    await expect(page.getByText(contact.madeBy)).toBeVisible();
    expect(await overflows(page), `nothing wider than the screen, ${size.name}`).toBe(false);
  }
  await page.getByRole('link', { name: 'Privacy policy' }).tap();
  await expect(page).toHaveURL(/\/privacy\/$/);
  await expect(page.getByRole('heading', { level: 1, name: policy.title })).toBeVisible();
});

test('the quick answers stand below the contact, and fit every screen, at the largest text too', async ({ page }) => {
  for (const size of SIZES) {
    for (const text of ['100%', '300%']) {
      await page.setViewportSize(size);
      await page.goto('support/');
      // Safari's largest page text size, from its page menu.
      await page.addStyleTag({ content: `html { font-size: ${text}; }` });
      const answers = page.getByRole('heading', { level: 2, name: 'Quick answers' });
      await expect(answers).toBeVisible();
      for (const { question, answer } of QUICK_ANSWERS) {
        await expect(page.getByRole('heading', { level: 3, name: question })).toBeVisible();
        await expect(page.getByText(answer)).toBeVisible();
      }
      const contactBottom = await page.locator('.contact').evaluate((e) => e.getBoundingClientRect().bottom);
      expect(contactBottom, `the contact first, ${size.name}, text ${text}`).toBeLessThanOrEqual(await answers.evaluate((e) => e.getBoundingClientRect().top));
      expect(await overflows(page), `nothing wider than the screen, ${size.name}, text ${text}`).toBe(false);
    }
  }
});

test('the email button and the address stay inside their box, at the largest text too', async ({ page }) => {
  // With a made-up address, whatever the code holds today: the page is drawn by the build's own function.
  const html = supportPageHtml({ ...APP_INFO, contactEmail: 'hello@example.com', publisherName: 'A. Publisher' });
  for (const size of SIZES) {
    for (const text of ['100%', '300%']) {
      await page.setViewportSize(size);
      await page.setContent(html);
      await page.addStyleTag({ content: `html { font-size: ${text}; }` });
      const [box, button, address] = await Promise.all(['.contact', '.button', '.email'].map((s) => page.locator(s).evaluate((e) => ({ left: e.getBoundingClientRect().left, right: e.getBoundingClientRect().right }))));
      for (const inside of [button, address]) {
        expect(inside.left, `${size.name}, text ${text}`).toBeGreaterThanOrEqual(box.left);
        expect(inside.right, `${size.name}, text ${text}`).toBeLessThanOrEqual(box.right);
      }
      expect(await overflows(page), `nothing wider than the screen, ${size.name}, text ${text}`).toBe(false);
    }
  }
});

test('only the support page holds the quick answers: neither the game on the website nor the app does', () => {
  const holds = (dir: string) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(js|css|html|json|webmanifest)$/.test(f))
      .filter((f) => QUICK_ANSWERS.some((a) => readFileSync(join(dir, f), 'utf8').includes(a.answer)))
      .map((f) => f.split(sep).join('/'));
  expect(holds(WEB_BUILD)).toEqual([PUBLIC_PAGES.support]);
  expect(holds(APP_BUILD)).toEqual([]);
});

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };

/**
 * The website as GitHub Pages serves it: from a folder (/riddle-games/), a folder's address giving its
 * index.html, and nothing kept by the browser's own store, so that only the offline worker keeps anything.
 * With `online` off, every connection is cut, as with no network at all.
 */
async function serveLikePages(dir: string, folder: string) {
  const net = { online: true };
  const server = createServer((req, res) => {
    if (!net.online) return void req.socket.destroy();
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (!path.startsWith(`/${folder}/`)) return void res.writeHead(404, { 'Cache-Control': 'no-store' }).end('not on the site');
    const rel = path.slice(folder.length + 2);
    const file = join(dir, rel.endsWith('/') || rel === '' ? `${rel}index.html` : rel);
    if (!file.startsWith(dir + sep) || !existsSync(file) || statSync(file).isDirectory()) return void res.writeHead(404, { 'Cache-Control': 'no-store' }).end('not on the site');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/${folder}/`,
    net,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

test.describe('the offline worker and the public pages', () => {
  // The real worker of the build, as a player who added the game to the home screen has it.
  test.use({ serviceWorkers: 'allow' });

  test('after a visit to the privacy page, the game opened with no network is the game, not the policy', async ({ page, faults }) => {
    test.skip(!existsSync(join(WEB_BUILD, 'sw.js')), 'needs the website build: pnpm build (pnpm test:e2e makes both)');
    const site = await serveLikePages(WEB_BUILD, 'riddle-games');
    const game = () => page.getByRole('button', { name: 'About and settings' });
    try {
      // The game, online, under its offline worker.
      await page.goto(`${site.url}?quality=low`);
      await expect(game()).toBeVisible();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);

      // The policy and the support page, online, as from the App Store's links.
      await page.goto(`${site.url}privacy/`);
      await expect(page.getByRole('heading', { level: 1, name: policy.title })).toBeVisible();
      await page.goto(`${site.url}support/`);
      await expect(page.getByRole('heading', { level: 1, name: contact.title })).toBeVisible();
      await page.goto(`${site.url}privacy/`);
      await expect(page.getByRole('heading', { level: 1, name: policy.title })).toBeVisible();

      // No network. The home-screen icon opens the game's address: the game comes up, from the worker's cache.
      site.net.online = false;
      for (const address of [site.url, `${site.url}?quality=low`]) {
        await page.goto(address);
        await expect(game(), `the game at ${address}`).toBeVisible();
        await expect(page.getByRole('heading', { name: policy.title })).toHaveCount(0);
      }
    } finally {
      await site.close();
    }
    // The test's own doing: another address than the suite's, and what failed with the network cut.
    faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(site.url));
    faults.badRequests = faults.badRequests.filter((t) => !t.startsWith(site.url));
    faults.consoleErrors = faults.consoleErrors.filter((t) => !/Failed to load resource|ERR_/.test(t));
  });
});
