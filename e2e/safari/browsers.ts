/**
 * TEST ONLY. The two browsers of this run: Mobile Safari in the iPhone simulator (Appium, touches by XCTest), and the
 * local Chromium, to try the run before it goes to a Mac.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { AppiumBackend, ChromiumBackend } from '../app/backends';
import { sleep, type Backend, type Point } from '../app/fake-page';

export interface Phone extends Backend {
  start(): Promise<void>;
  /** Opens an address in the one tab. */
  open(url: string): Promise<void>;
  reload(): Promise<void>;
  /** The browser is closed (its process ends) and opened again, as a player who comes back. Its own tab restore shows what it shows. */
  quit(): Promise<void>;
  comeBack(): Promise<void>;
  turn(o: 'PORTRAIT' | 'LANDSCAPE'): Promise<void>;
  /** Finds where the page lies on the screen, by touching a clear sheet. Needs the page's hooks. */
  aim(): Promise<string>;
  consoleLines(): Promise<string[]>;
  end(): Promise<void>;
}

const SAFARI = 'com.apple.mobilesafari';
const wrap = (src: string) => `try { var v = (${src})(arguments[0]); return { ok: true, v: v === undefined ? null : v }; } catch (e) { return { ok: false, e: String(e) }; }`;

export class SafariPhone extends AppiumBackend implements Phone {
  private pw = 0;
  private ph = 0;
  constructor(caps: Record<string, unknown>, log: (s: string) => void, readonly origin: string) {
    super(caps, log);
  }
  override async start() {
    const { remote } = await import('webdriverio');
    this.driver = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 30 * 60_000, connectionRetryCount: 1, capabilities: this.caps as any });
    await this.driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0, snapshotMaxDepth: 30 }).catch((e: unknown) => this.log(`settings: ${e}`));
    // Safari starts on its own start page, whose hidden empty tab goes nowhere when a script sends it: the address is
    // opened as a tapped link would open it.
    await sleep(3000);
    await this.openLink(`${this.origin}blank.html`);
    try {
      await this.toWebview(180_000);
    } catch (e) {
      this.log(`first try: ${String(e).slice(0, 300)}; once more`);
      await this.openLink(`${this.origin}blank.html`);
      await this.toWebview(240_000);
    }
    this.log(`log types: ${JSON.stringify(await this.driver.getLogTypes().catch((e: unknown) => String(e).slice(0, 200)))}`);
  }
  /** As a link tapped in another app: iOS hands the address to Safari. */
  private openLink(url: string) {
    return new Promise<void>((done) => execFile('xcrun', ['simctl', 'openurl', String((this.caps as any)['appium:udid']), url], { timeout: 120_000 }, (e, o, x) => {
      if (e) this.log(`openurl: ${String(x || e).slice(0, 300)}`);
      done();
    }));
  }
  /** The tab that shows this run's address. */
  override async toWebview(timeout = 180_000) {
    const end = Date.now() + timeout;
    for (;;) {
      const contexts: any[] = await this.driver.getContexts().catch((x: unknown) => { this.log(`getContexts: ${String(x).slice(0, 200)}`); return []; });
      const names = contexts.map((c) => (typeof c === 'string' ? c : c.id)).filter((n: string) => n.startsWith('WEBVIEW'));
      const seen: string[] = [];
      for (const web of names.reverse()) {
        try {
          await this.driver.switchContext(web);
          const r = await this.driver.execute(wrap('() => ({ href: location.href, body: !!document.body })'), null);
          seen.push(`${web} ${r?.v?.href}`);
          if (r?.ok && r.v.body && String(r.v.href).startsWith(this.origin)) {
            this.webview = web;
            await this.measure();
            return;
          }
        } catch (e) {
          seen.push(`${web} ${String(e).slice(0, 120)}`);
        }
      }
      if (Date.now() > end) throw new Error(`no Safari tab with ${this.origin} in ${timeout / 1000} s; tabs: ${seen.join(', ') || 'none'}`);
      await sleep(1500);
    }
  }
  override async measure() {
    const s = await this.exec<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })');
    this.pw = s.w;
    this.ph = s.h;
  }
  override size() {
    return { width: this.pw, height: this.ph };
  }
  async open(url: string) {
    await this.driver.url(url);
    const there = async () => {
      await this.toWebview();
      return (await this.exec<string>('() => location.href')).split('#')[0] === url.split('#')[0];
    };
    for (let i = 0; i < 10; i++) {
      if (await there()) return;
      await sleep(1500);
    }
    this.log(`the script could not send the tab to ${url}; opened as a link`);
    await this.openLink(url);
    await sleep(4000);
    if (!(await there())) throw new Error(`Safari did not open ${url}`);
  }
  async reload() {
    await this.exec('() => { setTimeout(() => location.reload(), 50); return true; }');
    await sleep(3000);
    await this.toWebview();
  }
  async quit() {
    await this.terminate(SAFARI);
    await sleep(2500);
  }
  async comeBack() {
    await this.activate(SAFARI);
    await sleep(4000);
    try {
      await this.toWebview(120_000);
    } catch (e) {
      // Safari did not bring the page's tab back by itself: the visitor types the address.
      this.log(`Safari reopened without the page's tab (${String(e).slice(0, 300)}); the address is opened anew`);
      await this.openLink(`${this.origin}riddle-games/`);
      await this.toWebview(180_000);
    }
  }
  async turn(o: 'PORTRAIT' | 'LANDSCAPE') {
    await this.driver.switchContext('NATIVE_APP');
    try {
      await this.driver.setOrientation(o);
    } finally {
      await sleep(2500);
      await this.toWebview();
    }
  }
  /**
   * On a first visit iOS 26 shows a tip of Safari's own over the page, and a touch can be spent on it or lost: the
   * clear sheet (which presses nothing of the game) is then touched again, up to five times. Every miss is logged.
   */
  async aim(): Promise<string> {
    for (let n = 1; ; n++) {
      try {
        return `${await this.aimOnce()}${n > 1 ? ` (at try ${n})` : ''}`;
      } catch (e) {
        await this.exec(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); return true; }`);
        if (n >= 5) throw e;
        this.log(`aim, try ${n}: ${String(e).slice(0, 400)}`);
        await sleep(4000);
      }
    }
  }
  private async aimOnce(): Promise<string> {
    await this.measure();
    await this.driver.switchContext('NATIVE_APP');
    const win = await this.driver.getWindowRect();
    await this.driver.switchContext(this.webview);
    await this.exec(`() => { const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
    const shots: Point[] = [[0.35, 0.5], [0.65, 0.68], [0.5, 0.4]].map(([a, b]) => ({ x: Math.round(win.width * a), y: Math.round(win.height * b) }));
    const seen: Point[] = [];
    for (const p of shots) {
      const n = await this.exec<number>('() => window.__appTouches.length');
      await this.driver.execute('mobile: tap', p);
      let t: Point[] = [];
      for (let i = 0; i < 20 && t.length <= n; i++) {
        await sleep(300);
        t = await this.exec<Point[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y }))');
      }
      seen.push(t.length > n ? t[t.length - 1] : { x: NaN, y: NaN });
    }
    await this.exec(`() => { document.getElementById('__calib')?.remove(); window.__appTouches.length = 0; return true; }`);
    const rots: [string, number, number, number, number][] = [['same', 1, 0, 0, 1], ['turned right', 0, 1, -1, 0], ['turned left', 0, -1, 1, 0], ['upside down', -1, 0, 0, -1]];
    let best = { name: 'none', err: Infinity, m: [1, 0, 0, 1], ox: 0, oy: 0 };
    for (const [name, a, b, c, d] of rots) {
      const ap = (p: Point) => ({ x: a * p.x + b * p.y, y: c * p.x + d * p.y });
      const ox = seen[0].x - ap(shots[0]).x;
      const oy = seen[0].y - ap(shots[0]).y;
      const err = [1, 2].reduce((s, i) => s + Math.hypot(ap(shots[i]).x + ox - seen[i].x, ap(shots[i]).y + oy - seen[i].y), 0);
      if (err < best.err) best = { name, err, m: [a, b, c, d], ox, oy };
    }
    const said = `window ${win.width}x${win.height}, page ${this.pw}x${this.ph}; touched ${JSON.stringify(shots)}, the page saw ${JSON.stringify(seen)}: ${best.name}, offset ${best.ox},${best.oy} (error ${best.err.toFixed(1)} pt)`;
    if (!(best.err < 12)) throw new Error(`touches do not land where sent: ${said}`);
    const [a, b, c, d] = best.m;
    this.transform = {
      name: best.name,
      toDevice: (p) => ({ x: a * (p.x - best.ox) + c * (p.y - best.oy), y: b * (p.x - best.ox) + d * (p.y - best.oy) }),
      toPage: (p) => ({ x: a * p.x + b * p.y + best.ox, y: c * p.x + d * p.y + best.oy }),
    };
    return said;
  }
  async consoleLines() {
    const l: any[] = await this.driver.getLogs('safariConsole').catch((e: unknown) => [`(no console log: ${String(e).slice(0, 160)})`]);
    return l.map((x) => (typeof x === 'string' ? x : String(x.message ?? JSON.stringify(x))).slice(0, 500));
  }
}

/** Local try only. A browser profile on disk keeps storage, the offline worker and the page cache when it is closed. */
export class ChromiumPhone extends ChromiumBackend implements Phone {
  ctx: any;
  lines: string[] = [];
  last = 'about:blank';
  now: { width: number; height: number };
  constructor(readonly profile: string, readonly up: { width: number; height: number }, readonly side: { width: number; height: number }) {
    super('', up);
    this.now = up;
  }
  private async launch() {
    const { chromium } = await import('playwright-core');
    this.ctx = await chromium.launchPersistentContext(this.profile, { executablePath: process.env.CHROMIUM_PATH || undefined, viewport: this.now, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
    this.page.on('console', (m: any) => { if (m.type() === 'error') this.lines.push(m.text()); });
    this.page.on('pageerror', (e: any) => this.lines.push(`pageerror ${e.message}`));
  }
  override start() { return this.launch(); }
  override size() { return this.now; }
  async open(url: string) { this.last = url; await this.page.goto(url, { timeout: 30_000 }); }
  override async reload() { await this.page.reload(); }
  async quit() { this.last = this.page.url(); await this.ctx.close(); }
  async comeBack() { await this.launch(); await this.page.goto(this.last); }
  async turn(o: 'PORTRAIT' | 'LANDSCAPE') { this.now = o === 'PORTRAIT' ? this.up : this.side; await this.page.setViewportSize(this.now); await sleep(600); }
  async aim() { return 'Chromium: page points are touch points'; }
  async consoleLines() { return this.lines.splice(0); }
  override async screenshot(file: string) { writeFileSync(file, await this.page.screenshot()); }
  override async end() { await this.ctx.close(); }
}
