/**
 * TEST ONLY (task WE986). Looks at the simulated iPad from the Mac, never through the test tool: the screen, the app's and
 * its page's processes, what the app has on its disk, and the Mac's own crash reports. So that, when something stops
 * answering, the game, the test tool and the Mac can be told apart. Every call has its own time limit: one that runs
 * out points to the Mac (or its simulator service), not to the game.
 */
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, loadavg } from 'node:os';
import { join } from 'node:path';

const HERE = import.meta.dirname;
const mac = process.platform === 'darwin';
export const outside = {
  udid: '', bundleId: '', out: '', log: (s: string) => console.log(s), since: Date.now(), seen: new Set<string>(),
  /** The Mac's reports of a crash of the app or of a page process, all through the run. */
  crashes: [] as { file: string; what: string; at: string }[],
};

export function run(cmd: string, args: string[], ms = 60_000): Promise<{ ok: boolean; text: string; ms: number }> {
  const t = Date.now();
  return new Promise((done) => execFile(cmd, args, { timeout: ms, maxBuffer: 8 << 20, killSignal: 'SIGKILL' }, (err, out, errOut) => done({ ok: !err, text: err ? `${String(err).slice(0, 200)} ${String(errOut).slice(0, 200)}` : String(out), ms: Date.now() - t })));
}

/** A picture of the simulator's screen by the Mac's own tool, 800 points wide. Returns its file, or '' with the reason in the log. */
export async function simShot(name: string): Promise<string> {
  if (!mac) return '';
  const dir = join(outside.out, 'shots');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `mac-${name}.jpg`);
  const r = await run('xcrun', ['simctl', 'io', outside.udid, 'screenshot', '--type=jpeg', file], 90_000);
  if (!r.ok || !existsSync(file)) {
    outside.log(`OUTSIDE: no picture ${name} after ${r.ms} ms: ${r.text}`);
    return '';
  }
  await run('sips', ['-Z', '800', '-s', 'formatOptions', '60', file], 30_000);
  return `mac-${name}.jpg`;
}

/** The app's process and its page processes, by number. */
export async function procs(): Promise<{ app: string; web: string; load: number }> {
  if (!mac) return { app: '-', web: '-', load: loadavg()[0] };
  const [a, w] = await Promise.all([run('python3', [join(HERE, 'procs.py'), outside.udid, 'app']), run('python3', [join(HERE, 'procs.py'), outside.udid, 'appweb'])]);
  return { app: a.ok ? a.text.trim() : `? ${a.text}`, web: w.ok ? w.text.trim() : `? ${w.text}`, load: Math.round(loadavg()[0]) };
}

/** What both of the game's stores hold on the disk (app-disk.py). */
export async function disk(): Promise<any> {
  if (!mac) return null;
  const r = await run('python3', [join(HERE, 'app-disk.py'), outside.udid, outside.bundleId], 90_000);
  try { return r.ok ? JSON.parse(r.text) : { error: r.text }; } catch { return { error: r.text.slice(0, 200) }; }
}

/** Crash reports of the app or a page process that the Mac has written since the last call. */
export function newCrashes(): string[] {
  if (!mac) return [];
  const dir = join(homedir(), 'Library/Logs/DiagnosticReports');
  if (!existsSync(dir)) return [];
  const fresh: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!/^(com\.apple\.WebKit\.|App-)/.test(f) || !f.endsWith('.ips') || outside.seen.has(f)) continue;
    const p = join(dir, f);
    if (statSync(p).mtimeMs < outside.since) continue;
    outside.seen.add(f);
    let what = '';
    try {
      const body = JSON.parse(readFileSync(p, 'utf8').split('\n').slice(1).join('\n'));
      const th = body.threads?.[body.faultingThread];
      what = `${body.procName} pid ${body.pid}, ${body.exception?.type} ${body.exception?.signal ?? ''}, thread "${th?.name ?? th?.queue ?? '?'}": ${(th?.frames ?? []).slice(0, 5).map((x: any) => x.symbol ?? x.imageOffset).join(' < ')}`.slice(0, 700);
    } catch (e) { what = `could not be read: ${String(e).slice(0, 100)}`; }
    mkdirSync(join(outside.out, 'crashes'), { recursive: true });
    copyFileSync(p, join(outside.out, 'crashes', f));
    outside.crashes.push({ file: f, what, at: new Date().toISOString() });
    outside.log(`CRASH REPORT of the Mac: ${f}: ${what}`);
    fresh.push(f);
  }
  return fresh;
}

export class NoAnswer extends Error {}
/** A wait with an end: the test tool can hang for 20 minutes on a page that is gone. */
export function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  if (process.env.QA_LIMIT_SCALE) ms *= Number(process.env.QA_LIMIT_SCALE); // for the local try
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new NoAnswer(`no answer in ${ms / 1000} s: ${what}`)), ms); })]).finally(() => clearTimeout(t));
}

/** When something stops answering: the screen, the processes, the disk and the crash reports, over a minute and a half. */
export async function lookFromOutside(tag: string): Promise<any[]> {
  const all: any[] = [];
  const t = Date.now();
  for (const at of mac ? [0, 10, 30, 60, 90] : [0, 1]) {
    const wait = t + at * 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const rec = { at: Math.round((Date.now() - t) / 1000), ...(await procs()), disk: at === 0 || at === 90 || !mac ? await disk() : undefined, shot: await simShot(`${tag}-stopped-${at}s`), crashes: newCrashes() };
    all.push(rec);
    outside.log(`OUTSIDE ${tag}: ${JSON.stringify(rec)}`);
  }
  return all;
}
