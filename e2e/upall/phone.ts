/** TEST ONLY. Safari in Apple's simulator, touched by XCTest through Appium, with no debugger linked; and the local Chromium, to try the run without a Mac. */
import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, rmSync } from 'node:fs';
export interface Point { x: number; y: number }

export const sh = (cmd: string, a: string[], ms = 60_000) => new Promise<string>((done) => execFile(cmd, a, { timeout: ms, maxBuffer: 1 << 26, killSignal: 'SIGKILL' }, (e, o, x) => done(e && !o ? `ERR ${String(x || e).slice(0, 300)}` : String(o))));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T>(p: Promise<T>, ms: number, what: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${ms / 1000} s`)), ms))]);
const SAFARI = 'com.apple.mobilesafari';
export interface Proc { pid: number; what: string; mb: number }

/** All points are the screen's own, as it is turned now. */
export interface Phone {
  start(): Promise<void>;
  open(url: string): Promise<void>;
  tap(p: Point): Promise<void>;
  doubleTap(p: Point): Promise<void>;
  press(p: Point): Promise<void>;
  drag(a: Point, b: Point, hold?: number): Promise<void>;
  pinch(at: Point, out: boolean): Promise<string>;
  screen(): Promise<{ width: number; height: number }>;
  turn(o: 'PORTRAIT' | 'LANDSCAPE'): Promise<void>;
  /** The same without any wait after it. */
  turnFast(o: 'PORTRAIT' | 'LANDSCAPE'): Promise<void>;
  shot(file: string): Promise<void>;
  /** A film of the screen while `during` runs. */
  film(file: string, during: () => Promise<void>): Promise<void>;
  /** Another app for a while, then Safari again. */
  away(ms: number, back?: boolean): Promise<boolean>;
  quit(): Promise<void>;
  comeBack(): Promise<void>;
  procs(): Promise<Proc[]>;
  /** Words on the screen that are Safari's own. */
  words(): Promise<string[]>;
  end(): Promise<void>;
}

export class SafariPhone implements Phone {
  driver: any;
  private udid: string;
  constructor(readonly caps: any, readonly log: (s: string) => void) { this.udid = caps['appium:udid']; }
  async start() {
    if (this.driver) await within(this.driver.deleteSession(), 60_000, 'end of the session').catch((e) => this.log(`   ${String(e).slice(0, 200)}`));
    const { remote } = await import(createRequire(new URL('./package.json', import.meta.url)).resolve('webdriverio'));
    this.driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 25 * 60_000, connectionRetryCount: 1, capabilities: this.caps });
    await this.driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0, snapshotMaxDepth: 30 }).catch((e: unknown) => this.log(`settings: ${String(e).slice(0, 200)}`));
  }
  private x(name: string, arg: any, ms = 300_000) { return within<any>(this.driver.execute(`mobile: ${name}`, arg), ms, name); }
  async open(url: string) { const o = await sh('xcrun', ['simctl', 'openurl', this.udid, url], 300_000); if (o) this.log(`   openurl: ${o.slice(0, 200)}`); }
  async tap(p: Point) { await this.x('tap', { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 }); }
  async doubleTap(p: Point) { await this.x('doubleTap', { x: Math.round(p.x), y: Math.round(p.y) }); }
  async press(p: Point) { await this.x('touchAndHold', { x: Math.round(p.x), y: Math.round(p.y), duration: 1.5 }); }
  async drag(a: Point, b: Point, hold = 0.05) { await this.x('dragFromToForDuration', { duration: Math.max(hold, 0.05), fromX: Math.round(a.x), fromY: Math.round(a.y), toX: Math.round(b.x), toY: Math.round(b.y) }); }
  async pinch(at: Point, out: boolean) {
    // Two fingers of their own, so that the place is known.
    const finger = (id: string, dir: number) => { const from = out ? 30 : 110, to = out ? 110 : 30; return { type: 'pointer', id, parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(at.x + dir * from), y: Math.round(at.y) }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 80 }, { type: 'pointerMove', duration: 600, x: Math.round(at.x + dir * to), y: Math.round(at.y) }, { type: 'pause', duration: 80 }, { type: 'pointerUp', button: 0 }] }; };
    await within(this.driver.performActions([finger('a', -1), finger('b', 1)]), 300_000, 'pinch');
    await this.driver.releaseActions().catch(() => undefined);
    return 'two fingers';
  }
  async screen() { const r = await within<any>(this.driver.getWindowRect(), 240_000, 'window'); return { width: r.width, height: r.height }; }
  /** On iOS 15.5 the first iPhone SE often refuses the first try ("Unable To Rotate Device"). */
  private async rotate(o: 'PORTRAIT' | 'LANDSCAPE') {
    for (let n = 1; ; n++) {
      try { return await within(this.driver.setOrientation(o), 300_000, 'turn'); } catch (e) { const now = await within<string>(this.driver.getOrientation(), 60_000, 'orientation').catch(() => '?'); this.log(`   turn to ${o}, try ${n}: ${String(e).slice(0, 80)}; now ${now}`); if (now === o) return; if (n >= 5) throw e; await sleep(1500); }
    }
  }
  async turn(o: 'PORTRAIT' | 'LANDSCAPE') { await this.rotate(o); await sleep(3000); }
  async turnFast(o: 'PORTRAIT' | 'LANDSCAPE') { await this.rotate(o); }
  async shot(file: string) {
    const from = Date.now();
    const a = await sh('xcrun', ['simctl', 'io', this.udid, 'screenshot', `${file}.png`], 200_000);
    const b = existsSync(`${file}.png`) ? await sh('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', `${file}.png`, '--out', `${file}.jpg`], 200_000) : 'no picture taken';
    if (existsSync(`${file}.jpg`)) rmSync(`${file}.png`, { force: true });
    else this.log(`   picture ${file.split('/').pop()}: ${a.trim().slice(0, 200)}; ${b.trim().slice(0, 200)}; ${Math.round((Date.now() - from) / 1000)} s`);
  }
  async film(file: string, during: () => Promise<void>) {
    const p = spawn('xcrun', ['simctl', 'io', this.udid, 'recordVideo', '--codec=h264', '--force', file], { stdio: ['ignore', 'pipe', 'pipe'] }); let said = '';
    p.stderr.on('data', (d) => (said += d)); p.stdout.on('data', (d) => (said += d));
    for (let i = 0; i < 60 && !/Recording started/.test(said); i++) await sleep(500);
    try { await during(); } finally { p.kill('SIGINT'); await Promise.race([new Promise((r) => p.once('exit', r)), sleep(60_000)]); p.kill('SIGKILL'); this.log(`   film ${file.split('/').pop()}: ${said.replace(/\s+/g, ' ').slice(0, 160)}`); }
  }
  async away(ms: number, back = true) {
    this.log(`   ${(await sh('xcrun', ['simctl', 'launch', this.udid, 'com.apple.Preferences'], 90_000)).trim().slice(0, 100)}`);
    await sleep(ms);
    if (!back) return true;
    this.log(`   ${(await sh('xcrun', ['simctl', 'launch', this.udid, SAFARI], 90_000)).trim().slice(0, 100)}`);
    await sleep(4000);
    return true;
  }
  async quit() { await sh('xcrun', ['simctl', 'terminate', this.udid, SAFARI], 90_000); await sleep(3000); }
  async comeBack() { await sh('xcrun', ['simctl', 'launch', this.udid, SAFARI], 90_000); await sleep(4000); }
  /** The simulator's WebKit processes, never the Mac's own. */
  async procs() {
    const all = (await sh('ps', ['-axww', '-o', 'pid=,ppid=,rss=,command='])).split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)).filter((m) => !!m).map((m) => ({ pid: +m![1], ppid: +m![2], mb: Math.round(+m![3] / 1024), cmd: m![4] }));
    const sims = new Set(all.filter((x) => /launchd_sim/.test(x.cmd)).map((x) => x.pid));
    return all.filter((x) => sims.has(x.ppid) && /com\.apple\.WebKit\.|MobileSafari\.app/.test(x.cmd)).map((x) => ({ pid: x.pid, mb: x.mb, what: x.cmd.match(/com\.apple\.WebKit\.(\w+)/)?.[1] ?? 'Safari' }));
  }
  async words() {
    const src = await within<string>(this.driver.getPageSource(), 120_000, 'page source').catch((e) => `ERR ${String(e).slice(0, 200)}`);
    return [...new Set([...src.matchAll(/<XCUIElementType(?:StaticText|Button|Alert)[^>]*?(?:label|name)="([^"]{2,120})"/g)].map((m) => m[1]))].slice(0, 60);
  }
  async end() { await within(this.driver.deleteSession(), 60_000, 'end').catch(() => undefined); }
}

export class ChromiumPhone implements Phone {
  private ctx: any;
  private page: any;
  private last = '';
  constructor(readonly profile: string, readonly log: (s: string) => void, private now = { width: 375, height: 549 }, readonly wide = { width: 667, height: 311 }) { this.first = now; }
  private first: { width: number; height: number };
  async start() {
    const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
    // One process for all frames, or test touches don't reach the frame. The frame's sandbox and rules stay as served.
    this.ctx = await chromium.launchPersistentContext(this.profile, { viewport: this.now, hasTouch: true, isMobile: true, deviceScaleFactor: 1, ignoreHTTPSErrors: true, args: ['--no-sandbox', '--no-proxy-server', '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process,IsolateSandboxedIframes,OriginKeyedProcessesByDefault', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
  }
  async open(url: string) { this.last = url; await this.page.goto(url); }
  async tap(p: Point) { await this.page.touchscreen.tap(p.x, p.y); }
  async doubleTap(p: Point) { await this.tap(p); await sleep(80); await this.tap(p); }
  private async cdp(f: (t: (type: string, pts: Point[]) => Promise<unknown>) => Promise<void>) { const c = await this.ctx.newCDPSession(this.page); await f((type, pts) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: i + 1 })) })); await c.detach(); }
  async press(p: Point) { await this.cdp(async (t) => { await t('touchStart', [p]); await sleep(1500); await t('touchEnd', []); }); }
  async drag(a: Point, b: Point, hold = 0.05) { await this.cdp(async (t) => { await t('touchStart', [a]); await sleep(hold * 1000); for (let i = 1; i <= 12; i++) { await t('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 }]); await sleep(16); } await t('touchEnd', []); }); }
  async pinch(at: Point, out: boolean) { await this.cdp(async (t) => { const f = (d: number) => [{ x: at.x - d, y: at.y }, { x: at.x + d, y: at.y }]; const a = out ? 30 : 110, b = out ? 110 : 30; await t('touchStart', f(a)); for (let i = 1; i <= 12; i++) { await t('touchMove', f(a + ((b - a) * i) / 12)); await sleep(30); } await t('touchEnd', []); }); return 'two fingers'; }
  async screen() { return this.now; }
  async turn(o: 'PORTRAIT' | 'LANDSCAPE') { const up = this.now.height > this.now.width; if (up === (o === 'PORTRAIT')) return; await this.turnFast(o); await sleep(1500); }
  async turnFast(o: 'PORTRAIT' | 'LANDSCAPE') { this.now = o === 'LANDSCAPE' ? this.wide : this.first; await this.page.setViewportSize(this.now); }
  async shot(file: string) { await this.page.screenshot({ path: `${file}.png` }); }
  async film(_: string, during: () => Promise<void>) { await during(); }
  async away() { return false; }
  async quit() { await this.ctx.close(); }
  async comeBack() { await this.start(); await this.page.goto(this.last); }
  async procs() { return []; }
  async words() { return []; }
  async end() { await this.ctx.close(); }
}
