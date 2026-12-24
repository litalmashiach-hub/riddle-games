/** TEST ONLY (8E69T). Safari in the iPhone simulator, touched by XCTest (Appium); and the local Chromium, to try the run without a Mac. */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

export const sh = (cmd: string, a: string[], ms = 60_000) => new Promise<string>((done) => execFile(cmd, a, { timeout: ms, maxBuffer: 1 << 26, killSignal: 'SIGKILL' }, (e, o, x) => done(e && !o ? `ERR ${String(x || e).slice(0, 300)}` : String(o))));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T>(p: Promise<T>, ms: number, what: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${ms / 1000} s`)), ms))]);
const SAFARI = 'com.apple.mobilesafari';

export interface Phone {
  start(): Promise<void>;
  /** Opens Safari (its process is new) at an address, as a link tapped in another app would. */
  open(url: string): Promise<void>;
  /** Ends Safari's own process, and with it every page and every page process of it. */
  quit(): Promise<void>;
  /** Opens Safari again as from the home screen: it brings back its last tab by itself. */
  launch(): Promise<void>;
  tap(x: number, y: number): Promise<void>;
  sideways(): Promise<void>;
  shot(file: string): Promise<void>;
  webContent(): Promise<number[]>;
  /** Links the test tool's debugger to the tab, as in the test of the morning, and opens addresses through it. Off by default. */
  attach?(address: string): Promise<void>;
  viaDebugger?(url: string): void;
  end(): Promise<void>;
}

export class SafariPhone implements Phone {
  driver: any;
  private udid: string;
  private attached = false;
  readonly caps: any;
  readonly log: (s: string) => void;
  constructor(caps: any, log: (s: string) => void) { this.caps = caps; this.log = log; this.udid = caps['appium:udid']; }
  async start() {
    if (this.driver) await within(this.driver.deleteSession(), 60_000, 'end of the session').catch((e) => this.log(`   ${String(e).slice(0, 200)}`));
    const { remote } = await import(createRequire(new URL('../app/package.json', import.meta.url)).resolve('webdriverio'));
    this.driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 25 * 60_000, connectionRetryCount: 1, capabilities: this.caps });
    await this.driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0, snapshotMaxDepth: 30 }).catch((e: unknown) => this.log(`settings: ${String(e).slice(0, 200)}`));
  }
  async open(url: string) { const o = await sh('xcrun', ['simctl', 'openurl', this.udid, url], 120_000); if (o) this.log(`   openurl: ${o.slice(0, 200)}`); }
  async quit() { if (this.attached) await within(this.driver.switchContext('NATIVE_APP'), 30_000, 'native').catch((e) => this.log(`   ${String(e).slice(0, 160)}`)); this.attached = false; await sh('xcrun', ['simctl', 'terminate', this.udid, SAFARI], 90_000); await sleep(1500); }
  async launch() { await sh('xcrun', ['simctl', 'launch', this.udid, SAFARI], 90_000); }
  async attach(address: string) {
    const end = Date.now() + 120_000;
    for (;;) {
      const all: any[] = await within<any[]>(this.driver.getContexts(), 60_000, 'getContexts').catch((e) => { this.log(`   ${String(e).slice(0, 160)}`); return []; });
      for (const c of all.map((x) => (typeof x === 'string' ? x : x.id)).filter((n: string) => n.startsWith('WEBVIEW')).reverse()) {
        try {
          await within(this.driver.switchContext(c), 60_000, 'switchContext');
          const href = await within<string>(this.driver.execute('return location.href'), 30_000, 'execute');
          if (href === address) { this.attached = true; return; }
        } catch (e) { this.log(`   ${c}: ${String(e).slice(0, 160)}`); }
      }
      if (Date.now() > end) throw new Error('the debugger found no tab of this test');
      await sleep(1500);
    }
  }
  viaDebugger(url: string) { this.driver.url(url).catch((e: unknown) => this.log(`   url: ${String(e).slice(0, 160)}`)); }
  async tap(x: number, y: number) { await within(this.driver.execute('mobile: tap', { x: Math.round(x), y: Math.round(y) }), 90_000, 'touch'); }
  async sideways() { await within(this.driver.setOrientation('LANDSCAPE'), 90_000, 'turn'); await sleep(2000); }
  async shot(file: string) {
    await sh('xcrun', ['simctl', 'io', this.udid, 'screenshot', `${file}.png`], 60_000);
    await sh('sips', ['-Z', '1100', '-s', 'format', 'jpeg', '-s', 'formatOptions', '65', `${file}.png`, '--out', `${file}.jpg`]);
    await sh('rm', ['-f', `${file}.png`]);
  }
  /** The page processes of the simulator, never the Mac's own Safari's. */
  async webContent() {
    const all = (await sh('ps', ['-axww', '-o', 'pid=,ppid=,command='])).split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter((m) => !!m).map((m) => ({ pid: +m![1], ppid: +m![2], cmd: m![3] }));
    const sims = new Set(all.filter((x) => /launchd_sim/.test(x.cmd)).map((x) => x.pid));
    return all.filter((x) => /com\.apple\.WebKit\.WebContent/.test(x.cmd) && sims.has(x.ppid)).map((x) => x.pid);
  }
  async end() { await within(this.driver.deleteSession(), 60_000, 'end').catch(() => undefined); }
}

export class ChromiumPhone implements Phone {
  ctx: any;
  page: any;
  last = 'about:blank';
  readonly profile: string;
  readonly log: (s: string) => void;
  constructor(profile: string, log: (s: string) => void) { this.profile = profile; this.log = log; }
  async start() {}
  private async up() {
    const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
    this.ctx = await chromium.launchPersistentContext(this.profile, { viewport: { width: 874, height: 338 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
    this.page.on('framenavigated', () => { this.last = this.page.url(); });
  }
  async open(url: string) { if (!this.ctx) await this.up(); await this.page.goto(url).catch(() => undefined); }
  async quit() { await this.ctx?.close().catch(() => undefined); this.ctx = null; }
  async launch() { const l = this.last; await this.up(); await this.page.goto(l).catch(() => undefined); }
  async tap(x: number, y: number) { await this.page.touchscreen.tap(x, y); }
  async attach() { if (process.env.NO_LINK) throw new Error('made to fail, to try the run without a link'); }
  viaDebugger(url: string) { this.page.goto(url).catch(() => undefined); }
  async sideways() {}
  async shot(file: string) { await this.page.screenshot({ path: `${file}.png` }).catch(() => undefined); }
  async webContent() { return []; }
  async end() { await this.quit(); }
}
