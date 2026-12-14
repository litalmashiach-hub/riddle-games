/**
 * TEST ONLY (task YHsV8, never for merging). Ends the game's page process (WebKit's WebContent) in the running iPhone
 * app in a simulator, from the Mac, with kill -9, as iOS does when it takes the memory back or WebKit crashes:
 *   fg  in the foreground, where it is now;
 *   bg  after the app has gone to the background (Home), then the app is brought back.
 * The app process itself is left alone. Then the screen is photographed by the simulator itself (no Appium) at fixed
 * times, and a NEW Appium session is started on the running app (the old link stays tied to the dead page: task
 * 4SCYD), which then reads what the page shows. The page's own clock says when the new page began to load and when it
 * first drew (performance.timeOrigin, first-contentful-paint), against the Mac's clock, which the simulator shares.
 * Every kill is written to kill-results.json.
 */
import { execFile } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppiumBackend } from './backends';
import { sleep } from './fake-page';

export interface KillRecord {
  tag: string;
  mode: 'fg' | 'bg';
  at: string;
  appBefore: string;
  appAfter?: string;
  /** The app process once the new Appium session was up: must still be appBefore. */
  appAfterSession?: string;
  /** How the tool found the page again, with the app's process at each step. */
  renew?: string;
  /** The page's own notes (app-test:loads) of every load that began after the kill (or the return). */
  loads?: unknown[];
  ended: string;
  /** Seconds after the kill (fg) or after the app was brought back (bg) when a new page process was first seen. */
  newPageProcess?: number | null;
  /** bg only: page processes of the app while it was still in the background, 8 s after the kill. */
  whileAway?: string;
  /** bg only: seconds from the kill to the app's return. */
  awaySeconds?: number;
  /** Seconds, from the same start, when the new page began to load and when it first drew, by the page's own clock. */
  loadBegan?: number | null;
  firstDrew?: number | null;
  /** Seconds the new Appium session took to find the game's page. */
  session?: number;
  href?: string;
  shots: string[];
  error?: string;
}

const run = (cmd: string, args: string[], timeout = 60_000) =>
  new Promise<string>((done) => execFile(cmd, args, { timeout, maxBuffer: 8 << 20 }, (err, stdout, stderr) => done(String(stdout || '') + (err && !stdout ? `ERR ${String(stderr || err).slice(0, 200)}` : ''))));

export function pageKill(o: { backend: AppiumBackend; udid: string; bundleId: string; out: string; shots: string; device: string; log(s: string): void }) {
  const records: KillRecord[] = [];
  const procs = async (what: string) => (await run('python3', [join(import.meta.dirname, 'procs.py'), o.udid, what])).trim();
  const save = () => writeFileSync(join(o.out, 'kill-results.json'), JSON.stringify(records, null, 1));
  /** A picture taken by the simulator itself: it doesn't need the page or Appium. */
  const simShot = async (name: string) => {
    const file = `${o.device}-${name}.jpg`;
    await run('xcrun', ['simctl', 'io', o.udid, 'screenshot', '--type=jpeg', join(o.shots, file)], 30_000);
    if (!existsSync(join(o.shots, file))) return '';
    // Smaller, for the results branch.
    await run('sips', ['-Z', '1200', '-s', 'formatOptions', '60', join(o.shots, file), '--out', join(o.shots, file)], 30_000);
    return file;
  };
  const pagesNow = async () => (await procs('appweb')).split(/\s+/).filter(Boolean);

  /** Pictures at these seconds after `from`, while watching for a new page process; returns when it came. */
  const watch = async (rec: KillRecord, from: number, old: string[], times: number[], prefix: string) => {
    rec.newPageProcess = null;
    for (const s of times) {
      while (Date.now() - from < s * 1000) {
        if (rec.newPageProcess === null) {
          const now = await pagesNow();
          if (now.some((p) => !old.includes(p))) rec.newPageProcess = Math.round((Date.now() - from) / 100) / 10;
        }
        await sleep(400);
      }
      rec.shots.push(await simShot(`${prefix}-${s}s`));
    }
  };

  async function kill(mode: 'fg' | 'bg', tag: string): Promise<KillRecord> {
    const b = o.backend;
    const rec: KillRecord = { tag, mode, at: new Date().toISOString(), appBefore: await procs('app'), ended: '', shots: [] };
    records.push(rec);
    try {
      // Off the page first, so that nothing of Appium's waits on the page while it dies.
      await b.driver.switchContext('NATIVE_APP').catch(() => undefined);
      let old = await pagesNow();
      if (!old.length) old = (await procs('web')).split(/\s+/).filter(Boolean);
      let from: number;
      if (mode === 'bg') {
        await b.driver.execute('mobile: backgroundApp', { seconds: -1 });
        await sleep(3000);
        rec.shots.push(await simShot(`${tag}-0-in-background`));
        const tk = Date.now();
        rec.ended = old.join(' ');
        await run('kill', ['-9', ...old]);
        o.log(`page kill ${tag}: app in the background; ended page process(es) ${rec.ended}; app process ${rec.appBefore}`);
        await sleep(8000);
        rec.whileAway = await procs('appweb');
        rec.shots.push(await simShot(`${tag}-1-still-away`));
        from = Date.now();
        rec.awaySeconds = Math.round((from - tk) / 100) / 10;
        await b.driver.execute('mobile: activateApp', { bundleId: o.bundleId });
        o.log(`page kill ${tag}: app brought back ${rec.awaySeconds} s after the kill; page processes while away: ${rec.whileAway || 'none'}`);
      } else {
        rec.ended = old.join(' ');
        from = Date.now();
        await run('kill', ['-9', ...old]);
        o.log(`page kill ${tag}: ended page process(es) ${rec.ended} in the foreground; app process ${rec.appBefore}`);
      }
      await watch(rec, from, old, [1, 3, 6, 10, 20], `${tag}-after`);
      rec.appAfter = await procs('app');
      const t = Date.now();
      rec.renew = await b.renew(() => procs('app'));
      o.log(`page kill ${tag}: finding the page again: ${rec.renew}`);
      rec.session = Math.round((Date.now() - t) / 100) / 10;
      // The tool must not have restarted the app: then what is read next is a fresh start, not the page's own reload.
      rec.appAfterSession = await procs('app');
      if (rec.appAfterSession !== rec.appBefore) o.log(`page kill ${tag}: TOOL FAULT: the app process changed while the new Appium session started (${rec.appBefore} -> ${rec.appAfterSession}); what follows is a fresh start, not the reload`);
      const p = await b.exec<{ origin: number; fcp: number | null; href: string }>(
        "() => ({ origin: performance.timeOrigin, fcp: (performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint') || {}).startTime ?? null, href: location.href })",
      );
      rec.href = p.href;
      // What each load since the kill showed, by its own notes: also a load the tool never reached.
      const loads = await b.exec<any[]>("() => JSON.parse(localStorage.getItem('app-test:loads') || '[]')").catch(() => []);
      rec.loads = loads.filter((l) => l.origin >= from - 2000).map((l) => ({ ...l, began: Math.round((l.origin - from) / 100) / 10 }));
      o.log(`page kill ${tag}: the page's own notes since then: ${JSON.stringify(rec.loads.map((l: any) => ({ began: l.began, after: l.after, hash: l.hash, level: l.level, moves: l.moves, status: l.status, rulesCard: l.rulesCard, map: l.map, drawn: l.drawn, starLevels: l.starLevels, stars3: l.stars3, music: l.music, save: l.save })))}`);
      rec.loadBegan = Math.round((p.origin - from) / 100) / 10;
      rec.firstDrew = p.fcp === null ? null : Math.round((p.origin + p.fcp - from) / 100) / 10;
      o.log(
        `page kill ${tag}: new page process ${rec.newPageProcess === null ? 'NOT seen in 20 s' : `after ${rec.newPageProcess} s`}; the page began loading at ${rec.loadBegan} s and first drew at ${rec.firstDrew} s (${mode === 'bg' ? 'after the return' : 'after the kill'}); app process ${rec.appAfter}${rec.appAfter !== rec.appBefore ? ' (CHANGED: the app itself restarted)' : ' (same)'}; new Appium session found the page in ${rec.session} s at ${rec.href}`,
      );
    } catch (e) {
      rec.error = String(e instanceof Error ? e.message : e).slice(0, 600);
      o.log(`page kill ${tag}: ERROR ${rec.error}`);
      rec.shots.push(await simShot(`${tag}-error`));
      throw e;
    } finally {
      save();
    }
    return rec;
  }

  return { kill, records, save, simShot, last: () => records[records.length - 1] };
}
