/**
 * TEST ONLY (branch test/save-close-launch-WSbWh, never for merging). The launch version (27fabe0) as the iPhone
 * app, closed 0 to 3 s after it saved something: a win's stars (counted from the moment the stars are written to the
 * page's storage, which in the launch version is when the "Solved!" card shows), a move inside an unfinished level,
 * and a settings change. Then the app is opened again and both stores are read: the page's storage and the app's own
 * copy (Capacitor Preferences).
 *
 * - The age of the save at the close is measured from the page's own write: localStorage.setItem is wrapped (read
 *   only: it records the time and the key, then writes as before) right before the action.
 * - Two ways to close: "kill9", a hard kill of the app's process from the Mac (like iOS ending a suspended app for
 *   memory: no notice at all), and "xctest", XCTest's terminate (like a swipe-away, as in the earlier probes).
 * - "home": the app sent to the background (Home), left there 10 s, then killed hard: iOS reclaiming a backgrounded
 *   app. "gap" sends it Home right after the winning move, before the card; "card" right after the card's stars write.
 * - Every trial starts from a fresh install. Moves are made through the game's debug hook (a saving probe, no claim
 *   of taps); the settings change and the buttons are touches.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { closeReopen, LEVEL, PROGRESS, SETTINGS } from './close-reopen';
import { sleep, type FakePage } from './fake-page';
import type { AppiumBackend } from './backends';

const sh = (cmd: string, timeout = 600_000) =>
  new Promise<string>((done, fail) =>
    execFile('/bin/sh', ['-c', cmd], { timeout, maxBuffer: 16 << 20 }, (err, stdout, stderr) => (err ? fail(new Error(`${cmd}: ${err.message} ${String(stderr).slice(0, 400)}`)) : done(String(stdout)))),
  );

interface Ctx {
  page: FakePage;
  backend: AppiumBackend;
  log(s: string): void;
  out: string;
  udid: string;
  bundleId: string;
  app: string;
  /** Builds to try, in turn (run 2: the launch version and the fix). Defaults to `app` alone, as "launch". */
  apps?: { name: string; path: string }[];
  /** The trial list: "first" (run 1, the launch version alone) or "second" (run 2, both builds). */
  plan?: string;
  only?: string[];
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  waitMap(timeout?: number): Promise<void>;
  look(level: number, moment: string): Promise<string>;
}

type Kind = 'card-later' | 'card-first' | 'move' | 'setting' | 'home-gap' | 'home-card' | 'win-move' | 'card-pred';
type Method = 'kill9' | 'xctest';
interface Trial {
  kind: Kind;
  delay: number;
  method: Method;
  /** Only for this build (run 2). */
  app?: string;
}

/** Most telling first, so that a run cut short still covers each kind. */
export const TRIALS: Trial[] = [
  { kind: 'card-later', delay: 0, method: 'kill9' },
  { kind: 'move', delay: 0, method: 'kill9' },
  { kind: 'setting', delay: 0, method: 'kill9' },
  { kind: 'card-first', delay: 0, method: 'kill9' },
  { kind: 'home-gap', delay: 0, method: 'kill9' },
  { kind: 'home-card', delay: 0, method: 'kill9' },
  { kind: 'card-later', delay: 0, method: 'xctest' },
  { kind: 'move', delay: 0, method: 'xctest' },
  { kind: 'setting', delay: 0, method: 'xctest' },
  { kind: 'card-later', delay: 250, method: 'kill9' },
  { kind: 'move', delay: 250, method: 'kill9' },
  { kind: 'setting', delay: 500, method: 'kill9' },
  { kind: 'card-later', delay: 500, method: 'kill9' },
  { kind: 'move', delay: 500, method: 'kill9' },
  { kind: 'card-later', delay: 1000, method: 'kill9' },
  { kind: 'move', delay: 1000, method: 'kill9' },
  { kind: 'setting', delay: 1000, method: 'kill9' },
  { kind: 'card-later', delay: 3000, method: 'kill9' },
  { kind: 'move', delay: 3000, method: 'kill9' },
  { kind: 'setting', delay: 3000, method: 'kill9' },
  { kind: 'card-first', delay: 0, method: 'xctest' },
  { kind: 'card-first', delay: 1000, method: 'kill9' },
  { kind: 'card-later', delay: 500, method: 'xctest' },
  { kind: 'move', delay: 500, method: 'xctest' },
  { kind: 'card-later', delay: 0, method: 'kill9' },
  { kind: 'move', delay: 0, method: 'kill9' },
  { kind: 'setting', delay: 0, method: 'kill9' },
];

/**
 * Run 2. "win-move": level 2 as a later win, closed `delay` ms after the winning move was sent (no read in between),
 * on both builds: the launch version keeps the stars only at the card, the fix at the move. "card-pred": the launch
 * version alone, closed at the card's own stars write plus `delay`, timed from the gap between the winning move and
 * that write as measured in the page on the trial before (a read of the write is too slow over Appium: about 0.5 s).
 */
export const TRIALS_2: Trial[] = [
  { kind: 'win-move', delay: 0, method: 'kill9', app: 'launch' },
  { kind: 'win-move', delay: 0, method: 'kill9', app: 'fix' },
  { kind: 'card-later', delay: 3000, method: 'kill9', app: 'launch' },
  { kind: 'card-pred', delay: -150, method: 'kill9', app: 'launch' },
  { kind: 'card-pred', delay: 0, method: 'kill9', app: 'launch' },
  { kind: 'win-move', delay: 150, method: 'kill9', app: 'fix' },
  { kind: 'win-move', delay: 1000, method: 'kill9', app: 'launch' },
  { kind: 'win-move', delay: 1000, method: 'kill9', app: 'fix' },
  { kind: 'card-pred', delay: 100, method: 'kill9', app: 'launch' },
  { kind: 'card-pred', delay: -100, method: 'kill9', app: 'launch' },
  { kind: 'win-move', delay: 0, method: 'xctest', app: 'fix' },
  { kind: 'win-move', delay: 3000, method: 'kill9', app: 'launch' },
  { kind: 'win-move', delay: 3000, method: 'kill9', app: 'fix' },
  { kind: 'home-gap', delay: 0, method: 'kill9', app: 'fix' },
  { kind: 'card-pred', delay: 200, method: 'kill9', app: 'launch' },
  { kind: 'card-pred', delay: -50, method: 'kill9', app: 'launch' },
  { kind: 'win-move', delay: 0, method: 'kill9', app: 'fix' },
  { kind: 'win-move', delay: 400, method: 'kill9', app: 'fix' },
  { kind: 'move', delay: 250, method: 'kill9', app: 'launch' },
  { kind: 'move', delay: 250, method: 'kill9', app: 'fix' },
  { kind: 'move', delay: 100, method: 'kill9', app: 'launch' },
  { kind: 'move', delay: 100, method: 'kill9', app: 'fix' },
  { kind: 'move', delay: 0, method: 'kill9', app: 'fix' },
  { kind: 'setting', delay: 0, method: 'kill9', app: 'fix' },
  { kind: 'move', delay: 250, method: 'kill9', app: 'launch' },
  { kind: 'move', delay: 250, method: 'kill9', app: 'fix' },
];

export async function saveCloseProbe(c: Ctx) {
  const { page, backend, log } = c;
  const found: any = { apps: c.apps ?? [{ name: 'launch', path: c.app }], plan: c.plan ?? 'first', trials: [] };
  const save = () => writeFileSync(join(c.out, 'save-close-probe.json'), JSON.stringify(found, null, 1));
  const reopen = async () => {
    await sleep(2000);
    await backend.activate(c.bundleId);
    await sleep(5000);
    await backend.toWebview(240_000);
  };
  const cr = closeReopen({ page, backend, log, relaunch: reopen, waitMap: c.waitMap, drainFaults: async () => undefined, look: c.look });

  const pidOf = async () => {
    const l = await sh(`xcrun simctl spawn ${c.udid} launchctl list | grep 'UIKitApplication:${c.bundleId}' || true`, 60_000);
    const pid = Number(l.trim().split(/\s+/)[0]);
    return Number.isFinite(pid) && pid > 0 ? pid : null;
  };
  const close = async (method: Method, pid: number | null) => {
    if (method === 'kill9' && pid) await sh(`kill -9 ${pid}`, 30_000);
    else await backend.terminate(c.bundleId);
  };
  const apps = c.apps ?? [{ name: 'launch', path: c.app }];
  const fresh = async (appPath: string) => {
    await backend.terminate(c.bundleId).catch(() => undefined);
    await sh(`xcrun simctl uninstall ${c.udid} ${c.bundleId}`, 120_000).catch((e) => log(`uninstall: ${e}`));
    await sh(`xcrun simctl install ${c.udid} '${appPath}'`, 300_000);
    await backend.activate(c.bundleId);
    await sleep(5000);
    await backend.toWebview(240_000);
    // TEST ONLY: the frame cap of the full play (page-hooks.ts), then a reload so it takes hold.
    await page.evaluate(() => { localStorage.setItem('app-test:fps', '6'); return true; });
    await backend.exec('() => { setTimeout(() => location.reload(), 50); return true; }');
    await sleep(4000);
    await backend.toWebview(240_000);
    await c.waitMap(180_000);
    await sleep(1500);
  };
  /** Wraps localStorage.setItem to note the time of each write of the game's three entries. Writes as before. */
  const watchWrites = () =>
    page.evaluate(() => {
      const w = window as any;
      w.__wr = w.__wr ?? {};
      if (!w.__wrapped) {
        const o = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k: string, v: string) {
          w.__wr[k] = { t: performance.now(), n: (w.__wr[k]?.n ?? 0) + 1, len: String(v).length };
          return o.call(this, k, v);
        };
        w.__wrapped = true;
      }
      return true;
    });
  const writes = (key: string) => page.evaluate((k: string) => { const r = (window as any).__wr?.[k]; return r ? { n: r.n as number, age: performance.now() - r.t } : { n: 0, age: -1 }; }, key);
  /** Waits for the next write of `key` after `n0` writes, polling fast. Returns the write's age when seen, and the host time then. */
  const nextWrite = async (key: string, n0: number, timeout = 30_000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const r = await writes(key);
      if (r.n > n0) return { age: r.age, seenAt: Date.now() };
      if (Date.now() > end) throw new Error(`no write of ${key} within ${timeout} ms`);
      await sleep(15);
    }
  };
  const letsGo = async () => {
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await sleep(1500);
    for (let i = 0; i < 3 && (await go.isVisible()); i++) {
      await go.tap();
      await sleep(3000);
    }
    await page.waitForFunction(() => (window as any).__taps?.ready?.() !== false && !!(window as any).__riddle?.getState?.(), undefined, { timeout: 120_000 });
    await c.waitIdle(page);
  };
  const play = async (n: number, from: number, upTo: number) => {
    const level = LEVELS.find((l) => l.number === n)!;
    for (let i = from; i < upTo; i++) {
      await c.waitIdle(page);
      await page.evaluate((m) => (window as any).__riddle.getState().play(m), level.moves[i]);
      await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length >= k, i + 1, { timeout: 30_000 });
    }
    return level;
  };
  const openFromMap = async (n: number) => {
    const card = page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
    await card.waitFor({ state: 'attached', timeout: 30_000 });
    await card.tap();
  };
  const winLevel1ThenNext = async () => {
    await openFromMap(1);
    await letsGo();
    await play(1, 0, LEVELS.find((l) => l.number === 1)!.moves.length);
    await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
    await sleep(6000);
    await page.getByRole('button', { name: 'Next level' }).tap();
  };
  const reopenAndRead = async (n: number) => {
    await reopen();
    await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') || Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0), undefined, { timeout: 240_000 });
    await sleep(3000);
    return cr.snap(n);
  };
  const soundOf = (t: string | null) => {
    try {
      return JSON.parse(t ?? '{}').sound ?? null;
    } catch {
      return 'bad';
    }
  };
  /** Sleeps what is left of `delay` after a write seen `age` ms old at host time `seenAt`; returns the save's age at the close. */
  const holdThenAge = async (delay: number, w: { age: number; seenAt: number }) => {
    const left = delay - (w.age + (Date.now() - w.seenAt));
    if (left > 0) await sleep(left);
    return Math.round(w.age + (Date.now() - w.seenAt));
  };

  const all = c.plan === 'second' ? TRIALS_2 : TRIALS;
  const list = c.only ? all.filter((t) => c.only!.includes(t.kind)) : all;
  /** The page's own gap from the winning move to the card's stars write, by build, from the last card trial. */
  const cardGap: Record<string, number> = {};
  for (const plan of list) {
    const app = apps.find((a) => a.name === (plan.app ?? apps[0].name));
    if (!app) continue;
    const t: any = { ...plan, app: app.name };
    found.trials.push(t);
    try {
      await fresh(app.path);
      const pid = await pidOf();
      t.pid = pid;
      if (plan.kind === 'win-move' || plan.kind === 'card-pred') {
        await winLevel1ThenNext();
        const n = 2;
        await letsGo();
        const level = await play(n, 0, LEVELS.find((l) => l.number === n)!.moves.length - 1);
        await c.waitIdle(page);
        await sleep(1500);
        await watchWrites();
        const before = await cr.snap();
        t.before = { stars: before.local.stars, copyStars: before.copy?.stars ?? null };
        const gap = cardGap[app.name];
        if (plan.kind === 'card-pred' && gap === undefined) throw new Error('no card gap measured yet on this build');
        await page.evaluate((m) => { (window as any).__movedAt = performance.now(); (window as any).__riddle.getState().play(m); return true; }, level.moves[level.moves.length - 1]);
        const sentAt = Date.now();
        const wait = plan.kind === 'card-pred' ? gap! + plan.delay : plan.delay;
        if (wait - (Date.now() - sentAt) > 0) await sleep(wait - (Date.now() - sentAt));
        t.closedAfterMoveMs = Date.now() - sentAt;
        if (plan.kind === 'card-pred') t.predictedAgeAtClose = t.closedAfterMoveMs - gap!;
        await close(plan.method, pid);
        const after = await reopenAndRead(n);
        t.after = { screen: after.map ? 'map' : after.hash, session: after.session, stars: after.local.stars?.[level.id] ?? null, copyStars: after.copy?.stars?.[level.id] ?? null, allStars: after.local.stars, copyAllStars: after.copy?.stars ?? null, save: after.local.save, copySave: after.copy?.save ?? null, copyError: after.copyError };
        t.kept = t.after.stars === 3;
        t.verdict = `level ${n}: stars ${t.after.stars} (copy ${t.after.copyStars}), ${t.after.screen}${after.session ? ` at ${after.session.moves} moves` : ''}`;
        t.ageAtClose = plan.kind === 'card-pred' ? t.predictedAgeAtClose : undefined;
      } else if (plan.kind === 'card-later' || plan.kind === 'card-first' || plan.kind === 'home-gap' || plan.kind === 'home-card') {
        let n = 1;
        if (plan.kind === 'card-later') {
          await winLevel1ThenNext();
          n = 2;
        } else await openFromMap(1);
        await letsGo();
        const level = await play(n, 0, LEVELS.find((l) => l.number === n)!.moves.length - 1);
        await c.waitIdle(page);
        await sleep(1500);
        await watchWrites();
        const n0 = (await writes(PROGRESS)).n;
        const before = await cr.snap();
        t.before = { stars: before.local.stars, save: before.local.save, copyStars: before.copy?.stars ?? null };
        await page.evaluate((m) => { (window as any).__movedAt = performance.now(); (window as any).__riddle.getState().play(m); return true; }, level.moves[level.moves.length - 1]);
        const movedAt = Date.now();
        if (plan.kind === 'home-gap') {
          await sleep(300);
          t.homeAfterMoveMs = Date.now() - movedAt;
          await backend.driver.execute('mobile: backgroundApp', { seconds: -1 });
          await sleep(10_000);
          await sh(`kill -9 ${pid}`, 30_000);
        } else {
          const w = await nextWrite(PROGRESS, n0, 20_000);
          t.cardAfterMoveMs = Date.now() - movedAt;
          const g = await page.evaluate(() => { const w = window as any; return w.__movedAt !== undefined && w.__wr?.['riddle-games:progress:v1'] ? w.__wr['riddle-games:progress:v1'].t - w.__movedAt : null; }).catch(() => null);
          if (typeof g === 'number' && plan.kind === 'card-later') {
            t.pageGapMs = Math.round(g);
            cardGap[app.name] = g;
          }
          if (plan.kind === 'home-card') {
            t.ageAtClose = await holdThenAge(0, w);
            await backend.driver.execute('mobile: backgroundApp', { seconds: -1 });
            await sleep(10_000);
            await sh(`kill -9 ${pid}`, 30_000);
          } else {
            t.ageAtClose = await holdThenAge(plan.delay, w);
            await close(plan.method, pid);
          }
        }
        const after = await reopenAndRead(n);
        t.after = { screen: after.map ? 'map' : after.hash, session: after.session, stars: after.local.stars?.[level.id] ?? null, copyStars: after.copy?.stars?.[level.id] ?? null, allStars: after.local.stars, copyAllStars: after.copy?.stars ?? null, save: after.local.save, copySave: after.copy?.save ?? null, card: after.card ?? null, copyError: after.copyError };
        t.kept = t.after.stars === 3;
        t.verdict = `level ${n}: stars ${t.after.stars} (copy ${t.after.copyStars}), ${t.after.screen}${after.session ? ` at ${after.session.moves} moves` : ''}`;
      } else if (plan.kind === 'move') {
        const n = 1;
        await openFromMap(n);
        await letsGo();
        await play(n, 0, 3);
        await c.waitIdle(page);
        await sleep(3000);
        await watchWrites();
        const n0 = (await writes(LEVEL)).n;
        t.before = (await cr.snap()).local.save;
        const level = LEVELS.find((l) => l.number === n)!;
        await page.evaluate((m) => (window as any).__riddle.getState().play(m), level.moves[3]);
        const w = await nextWrite(LEVEL, n0, 10_000);
        t.ageAtClose = await holdThenAge(plan.delay, w);
        await close(plan.method, pid);
        const after = await reopenAndRead(n);
        t.after = { screen: after.map ? 'map' : after.hash, session: after.session, save: after.local.save, copySave: after.copy?.save ?? null, copyError: after.copyError };
        t.kept = after.session?.moves === 4;
        t.verdict = after.session ? `reopened at ${after.session.moves} moves (4 made)` : `opened ${t.after.screen}; save ${JSON.stringify(after.local.save)}`;
      } else if (plan.kind === 'setting') {
        const sound = page.getByRole('button', { name: 'Sound' });
        await sound.tap();
        await sleep(4000);
        await watchWrites();
        const n0 = (await writes(SETTINGS)).n;
        const before = await cr.snap();
        t.before = { sound: soundOf(before.local.settings), copySound: soundOf(before.copy?.settings ?? null) };
        await sound.tap();
        const w = await nextWrite(SETTINGS, n0, 10_000);
        t.ageAtClose = await holdThenAge(plan.delay, w);
        await close(plan.method, pid);
        const after = await reopenAndRead(0);
        t.after = { screen: after.map ? 'map' : after.hash, sound: soundOf(after.local.settings), copySound: soundOf(after.copy?.settings ?? null), copyError: after.copyError };
        t.kept = t.after.sound === true;
        t.verdict = `sound ${t.after.sound} (copy ${t.after.copySound}); wanted on, was off before the change`;
      }
      log(`save-close probe: [${app.name}] ${plan.kind} ${plan.method} target ${plan.delay} ms, save ${t.ageAtClose ?? '?'} ms old at the close: ${t.kept ? 'KEPT' : 'LOST'}: ${t.verdict}`);
    } catch (e) {
      t.error = String(e instanceof Error ? e.message : e).slice(0, 600);
      log(`save-close probe: ${plan.kind} ${plan.method} ${plan.delay}: ERROR ${t.error}`);
    }
    save();
  }
  const sum: Record<string, string[]> = {};
  for (const t of found.trials) (sum[`${t.app} ${t.kind}`] ??= []).push(`${t.method} ${t.delay}->${t.ageAtClose ?? '?'}ms: ${t.error ? 'error' : t.kept ? 'kept' : 'LOST'}`);
  found.summary = sum;
  save();
  log(`save-close probe summary: ${JSON.stringify(sum)}`);
}
