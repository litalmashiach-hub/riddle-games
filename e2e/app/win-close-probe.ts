/**
 * TEST ONLY (branch test/app-play-merged-first-update-B5B8R, never for merging). The app closed just after a winning
 * move, at set delays, on a fresh install each time, for two builds in turn (the merged first update and the launch
 * version): what the app opens on next, and what each store holds (the stars, the unfinished level's save).
 *
 * In the full play of 9 December, level 1 (the first win on a fresh device) closed 166 ms after its winning move
 * reopened on level 1 one move short of the win, with its 3 stars kept; levels 3, 5, 7 and 9, closed 20 to 316 ms
 * after theirs, opened on the map with nothing saved. This probe asks whether that is timing, the first win, or the
 * version.
 *
 * - "first win": a fresh install, level 1 opened from the map by touch, "Let's go!" by touch, its moves made through
 *   the game's debug hook (this is a saving probe: no claim of taps), the last one too, then the close.
 * - "later win": a fresh install, level 1 won and its "Solved!" card left up for 6 s, then "Next level" by touch,
 *   level 2 the same way.
 * The close is Appium's terminate (as in the full play), sent `delay` ms after the winning move was seen.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../levels';
import { closeReopen } from './close-reopen';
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
  apps: { name: string; path: string }[];
  delays: number[];
  /** TEST ONLY (AhX7Q): the trials in order, each app/kind/delay; when given, in place of apps x kinds x delays. */
  trials?: { app: string; kind: 'first win' | 'later win' | 'replay'; delay: number }[];
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  waitMap(timeout?: number): Promise<void>;
  look(level: number, moment: string): Promise<string>;
}

export async function winCloseProbe(c: Ctx) {
  const { page, backend, log } = c;
  const found: any = { trials: [] };
  const save = () => writeFileSync(join(c.out, 'win-close-probe.json'), JSON.stringify(found, null, 1));
  const relaunch = async () => {
    await backend.terminate(c.bundleId).catch((e) => log(`terminate: ${e}`));
    await sleep(2000);
    await backend.activate(c.bundleId);
    await sleep(5000);
    await backend.toWebview(240_000);
  };
  const cr = closeReopen({ page, backend, log, relaunch, waitMap: c.waitMap, drainFaults: async () => undefined, look: c.look });

  const fresh = async (app: string) => {
    await backend.terminate(c.bundleId).catch(() => undefined);
    await sh(`xcrun simctl uninstall ${c.udid} ${c.bundleId}`, 120_000).catch((e) => log(`uninstall: ${e}`));
    await sh(`xcrun simctl install ${c.udid} '${app}'`, 300_000);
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
  const playByHook = async (n: number, upTo: number) => {
    const level = LEVELS.find((l) => l.number === n)!;
    for (let i = 0; i < upTo; i++) {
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

  const plan =
    c.trials ??
    c.apps.flatMap((app) => (['first win', 'later win'] as const).flatMap((kind) => c.delays.map((delay) => ({ app: app.name, kind, delay }))));
  for (const { app: appName, kind, delay } of plan) {
    const app = c.apps.find((a) => a.name === appName)!;
    {
      {
        const t: any = { app: app.name, kind, delay };
        found.trials.push(t);
        try {
          await fresh(app.path);
          let n = 1;
          if (kind === 'replay') {
            // TEST ONLY (AhX7Q): level 1 won, its "Solved!" card left up 6 s, then "Play again" by touch, the replay
            // played to one move short of the win, and the close `delay` ms later: the replay must come back.
            await openFromMap(1);
            await letsGo();
            const one = LEVELS.find((l) => l.number === 1)!;
            await playByHook(1, one.moves.length);
            await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
            await sleep(6000);
            await page.getByRole('button', { name: 'Play again' }).tap();
            await page.waitForFunction(() => (window as any).__riddle?.getState?.().moves.length === 0, undefined, { timeout: 60_000 });
            const go = page.getByRole('button', { name: "Let's go!" });
            if (await go.isVisible().catch(() => false)) await letsGo();
            await c.waitIdle(page);
            await playByHook(1, one.moves.length - 1);
            await c.waitIdle(page);
            const before = await cr.snap();
            t.before = { save: before.local.save, copySave: before.copy?.save ?? null, stars: before.local.stars };
            const movedAt = Date.now();
            if (delay > 0) await sleep(delay);
            t.closedAfterMs = Date.now() - movedAt;
            await relaunch();
            await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') || Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0), undefined, { timeout: 240_000 });
            await sleep(3000);
            const after = await cr.snap(1);
            t.after = { screen: after.map ? 'map' : after.hash, session: after.session, save: after.local.save, copySave: after.copy?.save ?? null, stars: after.local.stars?.[one.id] ?? null, copyStars: after.copy?.stars?.[one.id] ?? null, copyError: after.copyError };
            t.verdict = after.session && after.session.level === one.id && after.session.moves === one.moves.length - 1 ? `replay came back at ${after.session.moves} moves` : `replay lost: ${after.map ? 'map' : after.hash} at ${after.session?.moves ?? '?'} moves`;
            log(`win-close probe: ${app.name}, replay (level 1), close ${t.closedAfterMs} ms after its move ${one.moves.length - 1}: ${t.verdict}; stars ${t.after.stars} (copy ${t.after.copyStars}); save ${JSON.stringify(t.after.save)} (copy ${JSON.stringify(t.after.copySave)})`);
            save();
            continue;
          }
          if (kind === 'later win') {
            await openFromMap(1);
            await letsGo();
            await playByHook(1, LEVELS.find((l) => l.number === 1)!.moves.length);
            await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
            await sleep(6000);
            await page.getByRole('button', { name: 'Next level' }).tap();
            n = 2;
          } else await openFromMap(1);
          await letsGo();
          const level = LEVELS.find((l) => l.number === n)!;
          await playByHook(n, level.moves.length - 1);
          await c.waitIdle(page);
          await sleep(1500);
          const before = await cr.snap();
          t.before = { save: before.local.save, copySave: before.copy?.save ?? null, stars: before.local.stars };
          // The winning move, then the close after `delay` ms.
          await page.evaluate((m) => (window as any).__riddle.getState().play(m), level.moves[level.moves.length - 1]);
          await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length >= k, level.moves.length, { timeout: 30_000 });
          const wonAt = Date.now();
          if (delay > 0) await sleep(delay);
          const atClose = await page.evaluate((key) => ({ kind: (window as any).__riddle.getState().status.kind, save: localStorage.getItem(key) }), 'riddle-games:level:v1').catch(() => null);
          t.closedAfterMs = Date.now() - wonAt;
          t.atClose = atClose ? { kind: atClose.kind, save: atClose.save === '' ? 'cleared' : atClose.save === null ? null : 'held' } : null;
          await relaunch();
          await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') || Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0), undefined, { timeout: 240_000 });
          await sleep(3000);
          const after = await cr.snap(n);
          t.after = { screen: after.map ? 'map' : after.hash, session: after.session, save: after.local.save, copySave: after.copy?.save ?? null, stars: after.local.stars?.[level.id] ?? null, copyStars: after.copy?.stars?.[level.id] ?? null, card: after.card ?? null, copyError: after.copyError };
          t.verdict = after.map && (after.local.save === null || after.local.save === 'cleared') ? 'map, nothing saved' : `reopened on ${after.hash} at ${after.session?.moves ?? '?'} moves`;
          log(`win-close probe: ${app.name}, ${kind} (level ${n}), close ${t.closedAfterMs} ms after the winning move (at the close: ${JSON.stringify(t.atClose)}): ${t.verdict}; stars ${t.after.stars} (copy ${t.after.copyStars}); save ${JSON.stringify(t.after.save)} (copy ${JSON.stringify(t.after.copySave)})`);
        } catch (e) {
          t.error = String(e instanceof Error ? e.message : e).slice(0, 600);
          log(`win-close probe: ${app.name}, ${kind}, delay ${delay}: ERROR ${t.error}`);
        }
        save();
      }
    }
  }
  const sum: Record<string, any> = {};
  for (const t of found.trials) {
    const k = `${t.app} / ${t.kind}`;
    sum[k] ??= [];
    sum[k].push(`${t.delay}ms->${t.closedAfterMs ?? '?'}ms: ${t.error ? 'error' : `${t.verdict}, stars ${t.after?.stars}`}`);
  }
  found.summary = sum;
  save();
  log(`win-close probe summary: ${JSON.stringify(sum)}`);
}
