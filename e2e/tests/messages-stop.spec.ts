import type { Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../levels';
import { expect, mapButton, passRulesCard, playMove, test, waitForSession } from './fixtures';

/**
 * WebKit can close every message channel of a page that goes on living, when its networking process ends (WebKit
 * bug 327470). React asks for its work through one, so levels no longer opened and "Next level" left a blank screen
 * (apps/web/src/steadyScheduler.ts). Chromium keeps its channels, so here they are closed by hand.
 *
 * Both builds are opened: the mend only works while the bundler keeps it ahead of React.
 */

const APP_BUILD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'dist-app');
/** The address of the app's build, served beside the website's. */
const APP_URL = `http://127.0.0.1:${Number(process.env.E2E_APP_PORT ?? Number(process.env.E2E_PORT ?? 4173) + 1)}/`;
const [one, two] = LEVELS;

/** Opens the page and keeps hold of each message port it makes. Gives a way to close them all. */
async function openWithPorts(page: Page, url: string) {
  await page.addInitScript(() => {
    const w = window as any;
    w.__ports = [];
    w.MessageChannel = class extends MessageChannel {
      constructor() {
        super();
        w.__ports.push(this.port1, this.port2);
      }
    };
  });
  await page.goto(url);
  return async () => {
    const closed = await page.evaluate(() => (window as any).__ports.map((p: MessagePort) => p.close()).length);
    expect(closed, 'message ports the page had').toBeGreaterThan(0);
  };
}

for (const [name, base] of [['website', ''], ['app', APP_URL]] as const) {
  test(`${name}: a level opens from the map after the message channels were closed`, async ({ page, faults }) => {
    if (name === 'app') test.skip(!existsSync(join(APP_BUILD, 'index.html')), 'needs the app build: pnpm build:app (pnpm test:e2e makes both)');
    const closePorts = await openWithPorts(page, `${base}?quality=low`);
    await expect(mapButton(page, one.number, one.title)).toBeVisible();
    await closePorts();
    await mapButton(page, one.number, one.title).tap();
    await passRulesCard(page, one.title);
    await expect(page.getByRole('button', { name: 'Back to levels' })).toBeVisible();
    // The app build is served from an address of its own here.
    if (name === 'app') faults.outsideRequests = faults.outsideRequests.filter((u) => !u.startsWith(APP_URL));
  });
}

test('"Next level" opens level 2 after the message channels were closed in level 1', async ({ page }) => {
  const closePorts = await openWithPorts(page, `?debug&quality=low#/level/${one.id}`);
  await waitForSession(page, one.id);
  await passRulesCard(page, one.title);
  await closePorts();
  for (const [i, move] of one.moves.entries()) await playMove(page, move, i + 1);
  await page.getByRole('button', { name: 'Next level' }).tap();
  await waitForSession(page, two.id);
  await passRulesCard(page, two.title);
});
