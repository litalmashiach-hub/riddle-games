/**
 * TEST ONLY (task FJMjf). Where the lost-tap test runs: the app in Apple's simulator (Appium, the tools of backends.ts as
 * they are), or the same app content in Chromium or WebKitGTK, to try the test without a Mac. Same calls for all.
 */
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { AppiumBackend, serve } from './backends';
import { sleep } from './fake-page';

const HERE = import.meta.dirname;
export type Json = Record<string, any>;
export interface World {
  exec<T>(src: string, arg?: unknown): Promise<T>;
  /** One finger. 'tap' is XCTest's tap, 'finger' a finger down for `hold` ms (W3C actions). */
  touch(x: number, y: number, how: 'tap' | 'finger', hold: number): Promise<void>;
  /** Home Screen, or another app in front. */
  leave(app: string): Promise<void>;
  back(how: 'activate' | 'launch'): Promise<void>;
  /** After a return or a reload: the tool finds the page again. */
  find(): Promise<void>;
  restart(): Promise<void>;
  helper(...args: string[]): Promise<Json>;
  picture(name: string): Promise<string>;
  load(): number;
  end(): Promise<void>;
}
/** Other apps of the simulator. Not Safari: it has a graphics process of its own. */
export const APPS = ['com.apple.Preferences', 'com.apple.mobileslideshow', 'com.apple.MobileAddressBook'];

const run = (cmd: string, args: string[], ms: number) =>
  new Promise<{ ok: boolean; out: string }>((done) => execFile(cmd, args, { timeout: ms, killSignal: 'SIGKILL', maxBuffer: 4 << 20 }, (e, out, err) => done({ ok: !e, out: e ? `${String(e).slice(0, 200)} ${String(err).slice(0, 300)}` : String(out) })));
const helper = (who: string) => async (...args: string[]) => {
  const r = await run('python3', [join(HERE, 'lost-tap-helper.py'), who, ...args], 60_000);
  try { return JSON.parse(r.out) as Json; } catch { return { error: r.out.slice(0, 400) }; }
};

export async function simulator(o: { caps: Json; bundleId: string; udid: string; orientation?: string; out: string; log(s: string): void }): Promise<World> {
  const { loadavg } = await import('node:os');
  const b = new AppiumBackend(o.caps, o.log);
  b.execLimitMs = 0;
  await b.start();
  if (o.orientation) await b.setOrientation(o.orientation as 'LANDSCAPE');
  o.log(`calibration: ${await b.calibrate()}`);
  // The simulator's page is asked with a limit, so that a page that is gone can't hold the run for 20 minutes.
  const limited = <T>(p: Promise<T>, ms: number, what: string) => { let t: NodeJS.Timeout; return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error(`no answer in ${ms / 1000} s: ${what}`)), ms); })]).finally(() => clearTimeout(t)); };
  return {
    exec: (s, a) => limited(b.exec(s, a), 150_000, 'a script in the page'),
    touch: async (x, y, how, hold) => {
      if (how === 'tap') return limited(b.tap(x, y), 120_000, 'a tap');
      const p = b.transform ? b.transform.toDevice({ x, y }) : { x, y };
      await limited(b.driver.performActions([{ type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(p.x), y: Math.round(p.y) }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: hold }, { type: 'pointerUp', button: 0 }] }]), 120_000, 'a finger');
      await b.driver.releaseActions().catch(() => undefined);
    },
    leave: async (app) => {
      if (app === 'home') await limited(b.driver.execute('mobile: backgroundApp', { seconds: -1 }), 120_000, 'Home');
      else await limited(b.activate(app), 120_000, app);
    },
    back: async (how) => {
      if (how === 'activate') await limited(b.activate(o.bundleId), 120_000, 'coming back');
      else { const r = await run('xcrun', ['simctl', 'launch', o.udid, o.bundleId], 120_000); if (!r.ok) throw new Error(`simctl launch: ${r.out}`); }
    },
    find: () => limited(b.toWebview(120_000), 200_000, 'the page after a return'),
    restart: async () => {
      await limited(b.terminate(o.bundleId), 120_000, 'ending the app').catch((e) => o.log(String(e)));
      await sleep(2000);
      try { await limited(b.activate(o.bundleId), 120_000, 'opening the app'); await sleep(4000); await limited(b.toWebview(240_000), 300_000, 'the page'); }
      catch (e) { o.log(`the app opened with no answer (${String(e).slice(0, 200)}): a new session`); await limited(b.restartSession(), 20 * 60_000, 'a new session'); }
    },
    helper: helper(o.udid),
    picture: async (name) => { const f = join(o.out, 'shots', `${name}.jpg`); await run('xcrun', ['simctl', 'io', o.udid, 'screenshot', '--type=jpeg', f], 60_000); await run('sips', ['-Z', '800', '-s', 'formatOptions', '60', f], 30_000); return `${name}.jpg`; },
    load: () => Math.round(loadavg()[0]),
    end: () => b.end(),
  };
}

/** Chromium: real touches by its input channel, a real loss of its graphics process, and a page truly frozen while "away". */
export async function chromium(o: { dist: string; size: string; out: string; log(s: string): void }): Promise<World> {
  const { loadavg } = await import('node:os');
  const { chromium } = await import('playwright-core');
  const [width, height] = o.size.split('x').map(Number);
  const site = await serve(o.dist);
  const server = await chromium.launchServer({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--disable-gpu-process-crash-limit', '--disable-domain-blocking-for-3d-apis', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const browser = await chromium.connect(server.wsEndpoint());
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  // Headless Chromium has no other app to go to: the page is told that it is hidden, then frozen, as iOS does.
  // (As text: the TypeScript runner puts helpers into functions that the page doesn't have.)
  await ctx.addInitScript({ content: "{ let h = false; const D = Document.prototype; Object.defineProperty(D, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(D, 'visibilityState', { get: () => (h ? 'hidden' : 'visible'), configurable: true }); window.__away = (v) => { h = v; document.dispatchEvent(new Event('visibilitychange')); }; }" });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const freeze = process.env.LT_NO_FREEZE ? async () => undefined : (state: 'frozen' | 'active') => cdp.send('Page.setWebLifecycleState', { state });
  // LT_CPU=8: a page 8 times slower, to leave it while its level is still loading.
  if (process.env.LT_CPU) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.LT_CPU) });
  await page.goto(site.url);
  return {
    exec: async (s, a) => { const r = await page.evaluate(([f, x]: [string, unknown]) => { try { return { ok: true, v: (0, eval)(`(${f})`)(x) ?? null }; } catch (e) { return { ok: false, v: String(e) }; } }, [s, a ?? null] as [string, unknown]); if (!r.ok) throw new Error(`in the page: ${r.v}`); return r.v as any; },
    touch: async (x, y, _how, hold) => {
      // Not waited for: a page that stands still answers only later, and a finger doesn't wait for it either.
      const a = cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }).catch(() => undefined);
      await sleep(hold);
      const z = cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => undefined);
      await Promise.race([Promise.all([a, z]), sleep(300)]);
    },
    leave: async () => { await page.evaluate(() => (window as any).__away(true)); await freeze('frozen'); },
    back: async () => { await freeze('active'); void page.evaluate(() => (window as any).__away(false)).catch(() => undefined); await sleep(20); },
    find: async () => { await page.waitForFunction(() => !!(window as any).__lt); },
    restart: async () => { await page.goto('about:blank'); await page.goto(site.url); },
    helper: helper(`try:${server.process().pid}`),
    picture: async (name) => { await page.screenshot({ path: join(o.out, 'shots', `${name}.jpg`), type: 'jpeg', quality: 60, timeout: 10_000 }).catch(() => undefined); return `${name}.jpg`; },
    load: () => Math.round(loadavg()[0]),
    end: async () => { await browser.close(); await server.close(); site.close(); },
  };
}

/** WebKit on Linux (lost-tap-gtk.py). It has no graphics process of its own to end, and its page isn't frozen while hidden. */
export async function gtk(o: { dist: string; size: string; out: string; log(s: string): void }): Promise<World> {
  const { loadavg } = await import('node:os');
  const [width, height] = o.size.split('x');
  const site = await serve(o.dist);
  const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1400x900x24', process.env.LT_PYTHON || '/usr/bin/python3', join(HERE, 'lost-tap-gtk.py'), site.url, width, height], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, LIBGL_ALWAYS_SOFTWARE: '1' } });
  const waiting = new Map<number, (a: Json) => void>();
  createInterface({ input: child.stdout }).on('line', (l) => { try { const a = JSON.parse(l); if (a.note) o.log(a.note); else waiting.get(a.id)?.(a); waiting.delete(a.id); } catch { o.log(`from WebKit: ${l.slice(0, 200)}`); } });
  let k = 0;
  const ask = (q: Json) => new Promise<Json>((done, no) => { const id = ++k, t = setTimeout(() => no(new Error(`no answer from WebKit in 90 s: ${q.op}`)), 90_000); waiting.set(id, (a) => { clearTimeout(t); if (a.error) no(new Error(a.error)); else done(a); }); child.stdin.write(JSON.stringify({ ...q, id }) + '\n'); });
  const exec = async (src: string, arg?: unknown) => { const a = JSON.parse((await ask({ op: 'exec', src, arg })).text); if ('e' in a) throw new Error(`in the page: ${a.e}`); return a.v; };
  const ready = async () => { for (let i = 0; i < 100; i++) { if (await exec('() => !!window.__lt').catch(() => false)) return; await sleep(300); } throw new Error('no page in WebKit'); };
  await ready();
  return {
    exec, find: ready, load: () => Math.round(loadavg()[0]), helper: async () => ({ error: 'no helper process found', gpu: [], how: 'none in WebKitGTK' }),
    touch: async (x, y, _how, hold) => { await ask({ op: 'touch', x, y, hold }); },
    leave: async () => { await ask({ op: 'hide' }); }, back: async () => { await ask({ op: 'show' }); },
    restart: async () => { await ask({ op: 'load', url: 'about:blank' }); for (let i = 0; i < 100 && (await exec('() => !!window.__lt').catch(() => true)); i++) await sleep(200); await ask({ op: 'load', url: site.url }); await sleep(500); await ready(); },
    picture: async (name) => { await ask({ op: 'picture', file: join(o.out, 'shots', `${name}.png`) }).catch(() => undefined); return `${name}.png`; },
    end: async () => { await ask({ op: 'end' }).catch(() => undefined); child.kill(); site.close(); },
  };
}
