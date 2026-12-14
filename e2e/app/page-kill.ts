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
  /** When the kill -9 was sent (ms, the Mac's clock). */
  killedAt?: number;
  appBefore: string;
  appAfter?: string;
  /** The app process once the new Appium session was up: must still be appBefore. */
  appAfterSession?: string;
  appBeforeRestart?: string;
  before?: unknown;
  reload?: unknown;
  verdict?: string;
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
      // What the page shows just before (at most 5 s to read, so a kill right after a win stays within 3 s).
      rec.before = await Promise.race([
        b.exec<any>(`() => { const s = window.__riddle?.getState?.(); const inLevel = location.hash.startsWith('#/level/'); let st = {}; try { st = JSON.parse(localStorage.getItem('riddle-games:progress:v1') || '{}').stars || {}; } catch {} let m = null; try { m = JSON.parse(localStorage.getItem('riddle-games:settings:v1') || '{}').music ?? null; } catch {} return { hash: location.hash, level: inLevel ? s?.level?.id ?? null : null, moves: inLevel ? s?.moves?.length ?? null : null, status: inLevel ? s?.status?.kind ?? null : null, map: !!document.querySelector('[aria-label="About and settings"]') && !inLevel, starLevels: Object.keys(st).length, stars3: Object.values(st).filter((n) => n === 3).length, music: m }; }`).catch(() => null),
        sleep(5000).then(() => null),
      ]);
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
        rec.killedAt = tk;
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
        rec.killedAt = from;
        await run('kill', ['-9', ...old]);
        o.log(`page kill ${tag}: ended page process(es) ${rec.ended} in the foreground; app process ${rec.appBefore}`);
      }
      await watch(rec, from, old, [1, 3, 6, 10, 20], `${tag}-after`);
      rec.appAfter = await procs('app');
      // The tool's link stays tied to the dead page (runs 1-3: never back within 120 s; a new session took 5-10 min and
      // restarted the app anyway). So the page's own notes are the record of the reload: once its 40 s note is written,
      // the tool closes and reopens the app on purpose, as run.ts's relaunch does, and reads the notes from the new start.
      while (Date.now() - from < 47_000) await sleep(500);
      rec.appBeforeRestart = await procs('app');
      const t = Date.now();
      await b.driver.execute('mobile: terminateApp', { bundleId: o.bundleId }).catch((e: unknown) => o.log(`terminate: ${String(e).slice(0, 160)}`));
      await sleep(2000);
      await b.driver.execute('mobile: activateApp', { bundleId: o.bundleId });
      await sleep(5000);
      try {
        await b.toWebview(300_000);
      } catch (e) {
        o.log(`page kill ${tag}: the same session found no page after the restart (${String(e).slice(0, 160)}); a new session`);
        rec.renew = await b.renew(() => procs('app'));
      }
      rec.session = Math.round((Date.now() - t) / 100) / 10;
      const loads = await b.exec<any[]>("() => JSON.parse(localStorage.getItem('app-test:loads') || '[]')").catch(() => []);
      rec.loads = loads.filter((l) => l.origin >= from - 2000 && l.origin < t).map((l) => ({ ...l, began: Math.round((l.origin - from) / 100) / 10 }));
      const first = rec.loads[0] as any;
      const last = first ? (rec.loads.filter((l: any) => l.origin === first.origin).pop() as any) : null;
      rec.loadBegan = first ? first.began : null;
      rec.reload = last;
      // The verdict on the reload alone, from its last note (40 s after it began), against the page just before the kill.
      const bf = rec.before as any;
      const v: string[] = [];
      if (!first) v.push('NO page load began before the tool restarted the app (47 s)');
      else {
        if (rec.loads.some((l: any) => l.origin !== first.origin)) v.push(`${new Set(rec.loads.map((l: any) => l.origin)).size} loads in that time`);
        if (!last.drawn) v.push('the page drew nothing');
        if (bf) {
          if (last.music !== bf.music) v.push(`Music ${bf.music} -> ${last.music}`);
          if (last.stars3 < bf.stars3 || last.starLevels < bf.starLevels) v.push(`stars ${bf.starLevels}/${bf.stars3} -> ${last.starLevels}/${last.stars3}`);
          if (bf.status === 'playing' && bf.moves > 0) {
            if (last.level !== bf.level || last.moves !== bf.moves || last.status !== 'playing') v.push(`level ${bf.level} at ${bf.moves} moves came back as ${last.level ?? (last.map ? 'the map' : last.hash)} at ${last.moves} moves (${last.status})`);
            if (!last.rulesCard) v.push('no rules card');
          }
          if (bf.status === 'won' && last.moves) v.push(`the won level came back with ${last.moves} moves (${last.status})`);
          if (bf.map && !last.map) v.push(`the map came back as ${last.hash}`);
        }
      }
      rec.verdict = v.length ? v.join('; ') : 'came back by itself, all kept';
      o.log(`page kill ${tag}: new page process ${rec.newPageProcess === null ? 'NOT seen in 20 s' : `after ${rec.newPageProcess} s`}; the reload began at ${rec.loadBegan} s ${mode === 'bg' ? 'after the return' : 'after the kill'}; app process unchanged until the tool's restart: ${rec.appBeforeRestart === rec.appBefore ? 'yes' : `NO (${rec.appBefore} -> ${rec.appBeforeRestart})`}; before: ${JSON.stringify(bf)}; the reload at its last note: ${JSON.stringify(last)}; VERDICT: ${rec.verdict}; the tool's restart and look took ${rec.session} s`);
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
