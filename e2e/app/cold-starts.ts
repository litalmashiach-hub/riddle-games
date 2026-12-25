/**
 * TEST ONLY (task 44f1k). The app ended and started anew, over and over. On the large iPad one cold start showed only
 * black pictures while the page answered. Here each start is looked at by two cameras that don't share a path (XCTest's,
 * and the simulator's own `simctl io screenshot`), and the page is asked whether it is shown and draws.
 * One line for each start in cold-starts.jsonl. Reads only; the one press is on level 1's card.
 */
import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AppiumBackend } from './backends';
import { sleep, type Backend, type FakePage } from './fake-page';

interface Ctx { page: FakePage; backend: Backend; out: string; udid?: string; bundleId: string; log(s: string): void; shot(name: string): Promise<string>; waitMap(t?: number): Promise<void> }

const sh = (cmd: string, args: string[], ms = 60_000) =>
  new Promise<string>((done) => execFile(cmd, args, { timeout: ms, maxBuffer: 8 << 20 }, (e, so, se) => done(e ? `failed: ${String(e).slice(0, 200)} ${se}` : String(so))));

/** The picture's mean light, 0 to 255, and its brightest value; null if it can't be read. */
async function light(file: string): Promise<{ mean: number; max: number } | null> {
  const bmp = `${file}.bmp`;
  await sh('sips', ['-s', 'format', 'bmp', '-z', '48', '64', file, '--out', bmp]);
  if (!existsSync(bmp)) return null;
  const b = readFileSync(bmp);
  rmSync(bmp);
  const step = b.readUInt16LE(28) / 8;
  // Four bytes a point can hold a channel that is always 255 (alpha), at either end: it is left out.
  const top = Array(step).fill(0), sum = Array(step).fill(0);
  let n = 0;
  for (let i = b.readUInt32LE(10); i + step <= b.length; i += step, n++) for (let k = 0; k < step; k++) { sum[k] += b[i + k]; if (b[i + k] > top[k]) top[k] = b[i + k]; }
  const kept = [...sum.keys()].filter((k) => step === 3 || sum[k] < 255 * n).slice(0, 3);
  if (!kept.length) return { mean: 255, max: 255 };
  return { mean: Math.round((kept.reduce((s, k) => s + sum[k] / n, 0) / kept.length) * 10) / 10, max: Math.max(...kept.map((k) => top[k])) };
}

export async function coldStarts(c: Ctx, count: number, minutes: number) {
  if (!(c.backend instanceof AppiumBackend)) return c.log('cold starts: not on this backend');
  const b = c.backend;
  const until = Date.now() + minutes * 60_000;
  let black = 0, done = 0, seen = 0, unread = 0;
  for (let i = 1; i <= count && Date.now() < until; i++) {
    const row: Record<string, unknown> = { n: i, by: i % 2 ? 'launchApp' : 'activateApp' };
    try {
      if (i % 4 >= 2) {
        const card = c.page.getByRole('button', { name: /^Level 1: / });
        if (await card.isVisible()) {
          await card.tap();
          await c.page.getByRole('button', { name: "Let's go!" }).waitFor({ state: 'visible', timeout: 180_000 });
          row.from = 'level 1';
        }
      }
      await b.terminate(c.bundleId);
      await sleep(2000);
      const t0 = Date.now();
      const at = () => Math.round((Date.now() - t0) / 100) / 10;
      if (i % 2) await b.driver.execute('mobile: launchApp', { bundleId: c.bundleId });
      else await b.activate(c.bundleId);
      row.started = at();
      const looks: { at: number; cam: string; light: { mean: number; max: number } | null }[] = [];
      const look = async (k: number) => {
        const one = join(c.out, 'shots', `start-${i}-${k}-xctest.png`);
        const a1 = at();
        await b.screenshot(one).catch((e) => c.log(`xctest picture: ${String(e).slice(0, 160)}`));
        looks.push({ at: a1, cam: 'xctest', light: await light(one) });
        const two = join(c.out, 'shots', `start-${i}-${k}-simctl.png`);
        const a2 = at();
        if (c.udid) await sh('xcrun', ['simctl', 'io', c.udid, 'screenshot', '--type=png', two]);
        looks.push({ at: a2, cam: 'simctl', light: await light(two) });
        const isBlack = looks.slice(-2).some((l) => l.light && l.light.max <= 4);
        for (const f of [one, two]) {
          if (isBlack || k === 1 || i <= 2) await sh('sips', ['-s', 'format', 'jpeg', '-Z', '1100', f, '--out', f.replace(/png$/, 'jpg')]);
          rmSync(f, { force: true });
        }
        return isBlack;
      };
      let last = false;
      for (let k = 1; k <= 4; k++) { last = await look(k); await sleep(500); }
      await b.toWebview();
      // Scripts can't wait in the page here, so the frames are counted between two looks, two seconds apart.
      const ask = async () => {
        await b.exec('() => { const w = window; w.__cs = { n: 0 }; const f = () => { w.__cs.n++; if (w.__cs.n < 600) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; }');
        await sleep(2000);
        return b.exec('() => ({ cards: document.querySelectorAll(\'button[aria-label^="Level "]\').length, hash: location.hash, shown: document.visibilityState, w: innerWidth, h: innerHeight, frames: window.__cs.n, faults: window.__appFaults ? window.__appFaults.pageErrors.length + window.__appFaults.consoleErrors.length : null })');
      };
      row.page = await ask();
      for (let k = 5; last && k <= 14; k++) { last = await look(k); await sleep(4000); }
      row.appState = await b.driver.execute('mobile: queryAppState', { bundleId: c.bundleId }).catch((e: unknown) => String(e).slice(0, 160));
      const blacks = looks.filter((l) => l.light && l.light.max <= 4);
      row.looks = looks;
      row.blackPictures = blacks.length;
      seen += looks.length;
      unread += looks.filter((l) => !l.light).length;
      if (blacks.length) {
        black++;
        row.active = await b.driver.execute('mobile: activeAppInfo', {}).catch((e: unknown) => String(e).slice(0, 160));
        row.pageLater = await ask();
        row.stillBlack = last;
        row.load = (await sh('uptime', [])).trim();
      }
      done++;
    } catch (e) {
      row.error = String(e).slice(0, 400);
      await c.shot(`start-${i}-error`).catch(() => '');
      await b.activate(c.bundleId).catch(() => undefined);
      await b.toWebview().catch(() => undefined);
    }
    appendFileSync(join(c.out, 'cold-starts.jsonl'), JSON.stringify(row) + '\n');
    c.log(`cold start ${i} of ${count}: ${JSON.stringify(row).slice(0, 1500)}`);
    const back = c.page.getByRole('button', { name: 'Back to levels' });
    if (await back.isVisible().catch(() => false)) await back.tap().catch(() => undefined);
    await c.waitMap().catch((e) => c.log(`no map after start ${i}: ${String(e).slice(0, 160)}`));
  }
  c.log(`cold starts: ${done} finished, ${black} with a black picture; ${seen} pictures, ${unread} of them unread`);
}
