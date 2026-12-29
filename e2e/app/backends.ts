/**
 * TEST ONLY. The two backends of the runner: Appium (the app in an iOS simulator) and Chromium (the
 * same app content in a local browser, to try the runner without a Mac).
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Backend, Point } from './fake-page';
import { sleep } from './fake-page';
import { lookFromOutside, NoAnswer, procs, within } from './outside';

const wrap = (src: string) =>
  `var __name = function (f) { return f; }; try { var v = (${src})(arguments[0]); return { ok: true, v: v === undefined ? null : v }; } catch (e) { return { ok: false, e: String(e && e.message ? e.name + ': ' + e.message + ' | ' + e.stack : e) }; }`;

/** Maps a point of the page to the point XCTest must touch, found by calibration (see Appium.calibrate). */
type Transform = { name: string; toDevice(p: Point): Point; toPage(p: Point): Point };

export class AppiumBackend implements Backend {
  driver: any;
  webview = '';
  transform: Transform | null = null;
  private w = 0;
  private h = 0;
  /** Every script call's time, for the report. */
  execTimes: number[] = [];
  constructor(
    readonly caps: Record<string, unknown>,
    readonly log: (s: string) => void,
  ) {}

  /** TEST ONLY (WE986): how long one script call may go unanswered before the iPad is looked at from the Mac and a new link is made (0: the caller watches). */
  execLimitMs = 300_000;

  async start(attach = false) {
    const { remote } = await import('webdriverio');
    this.driver = await remote({
      hostname: '127.0.0.1',
      port: 4723,
      path: '/',
      logLevel: 'warn',
      connectionRetryTimeout: 30 * 60_000,
      connectionRetryCount: 1,
      capabilities: (attach ? { ...this.caps, 'appium:forceAppLaunch': false, 'appium:shouldTerminateApp': false } : this.caps) as any,
    });
    // The game draws all the time: XCTest must not wait for the app to go idle before each touch.
    await this.driver.setTimeout({ script: 600_000 }).catch((e: unknown) => this.log(`script timeout: ${e}`));
    await this.driver.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0, snapshotMaxDepth: 30 }).catch((e: unknown) => this.log(`settings: ${e}`));
    try {
      // The first look: on a hosted Mac under load the large iPad's page showed up a minute after 180 s had passed.
      await this.toWebview(attach ? 240_000 : 900_000);
    } catch (e) {
      const state = await this.driver.execute('mobile: queryAppState', { bundleId: (this.caps as any)['appium:bundleId'] }).catch((x: unknown) => `? ${x}`);
      this.log(`app state: ${state}`);
      const full = await this.driver.execute('mobile: getContexts', { waitForWebviewMs: 20000 }).catch((x: unknown) => `? ${x}`);
      this.log(`contexts in full: ${JSON.stringify(full).slice(0, 1500)}`);
      const shot = (globalThis as any).__outDir;
      if (shot) await this.screenshot(`${shot}/no-webview.png`).catch(() => undefined);
      throw e;
    }
  }

  /** Finds the app's web view and makes it the place where scripts run. */
  async toWebview(timeout = 180_000) {
    const end = Date.now() + timeout;
    for (;;) {
      const contexts: any[] = await this.driver.getContexts().catch((x: unknown) => { this.log(`getContexts: ${String(x).slice(0, 200)}`); return []; });
      const names = contexts.map((c) => (typeof c === 'string' ? c : c.id));
      for (const web of names.filter((n) => n.startsWith('WEBVIEW')).reverse()) {
        try {
          await this.driver.switchContext(web);
          this.webview = web;
          // The web view can be found before the game's page is in it (about:blank): wait for the page and its hooks.
          const r = await this.driver.execute(wrap("() => ({ ok: !!document.body && location.protocol === 'capacitor:' && typeof window.__appq === 'function', href: location.href, hooks: typeof window.__appq, scene: typeof window.__taps })"), null);
          if (r?.ok && r.v?.ok) {
            this.log(`page in ${web}: ${JSON.stringify(r.v)}`);
            await this.measure();
            return;
          }
          this.log(`${web}: not the game page yet (${JSON.stringify(r?.v ?? r).slice(0, 200)})`);
        } catch (e) {
          this.log(`${web} not ready: ${String(e).slice(0, 200)}`);
        }
      }
      if (Date.now() > end) throw new Error(`no web view found in ${timeout / 1000} s; contexts: ${names.join(', ')}`);
      await sleep(2000);
    }
  }

  async measure() {
    const s = await this.exec<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })');
    this.w = s.w;
    this.h = s.h;
  }

  size() {
    return { width: this.w, height: this.h };
  }

  async exec<T>(src: string, arg?: unknown): Promise<T> {
    const t0 = Date.now();
    let r: any;
    try {
      const call = this.driver.execute(wrap(src), arg === undefined ? null : arg);
      r = await (this.execLimitMs ? within(call, this.execLimitMs, 'a script in the page') : call);
    } catch (e) {
      if (e instanceof NoAnswer) {
        // The test tool can stay tied to a page process that is gone (14 December): look from the Mac, then a new link, the app left as it is.
        const before = await procs();
        this.log(`STOPPED in play: ${e.message}`);
        await lookFromOutside(`play-${Date.now()}`);
        await within(this.newLink(), 12 * 60_000, 'a new link');
        this.log(`STOPPED in play: a new link answers; processes then ${JSON.stringify(before)}, now ${JSON.stringify(await procs())}; the page shows ${JSON.stringify(await this.driver.execute(wrap("() => ({ hash: location.hash, map: !!document.querySelector('[aria-label=\"About and settings\"]'), level: !!window.__riddle, stars: localStorage.getItem('riddle-games:progress:v1') })"), null))}`);
        throw new Error(`the tool's call was not answered in ${this.execLimitMs / 1000} s; a new link was made`);
      }
      // A reload or a return from the background can cut the web view's link: find it again, once.
      const msg = String(e);
      if (/disconnect|No such context|context|target|page/i.test(msg)) {
        this.log(`script link lost (${msg.slice(0, 160)}); finding the web view again`);
        await this.toWebview();
        r = await this.driver.execute(wrap(src), arg === undefined ? null : arg);
      } else throw e;
    } finally {
      this.execTimes.push(Date.now() - t0);
    }
    if (!r || typeof r !== 'object' || !('ok' in r)) return r as T;
    if (!r.ok) throw new Error(`in the page: ${r.e}`);
    return r.v as T;
  }

  private device(p: Point): Point {
    return this.transform ? this.transform.toDevice(p) : p;
  }

  async tap(x: number, y: number) {
    const d = this.device({ x, y });
    await this.touchAt({ x: Math.round(d.x), y: Math.round(d.y) });
  }

  /**
   * TEST ONLY (final app play, tap trials): several touches as one chain with fixed gaps between a lift and the
   * next finger down, so that the second comes quickly whatever a single touch call costs on this Mac. The chain
   * is tried once on a clear sheet first (as the calibration does, so it presses nothing): if the page does not
   * see each finger where it was sent, the touches go out as one touch call after another from then on. Says
   * which way it went.
   */
  async tapChain(points: Point[], gaps: number[]): Promise<string> {
    if (!this.chainChecked) await this.checkChain();
    if (!this.chainBroken) {
      try {
        return await this.sendChain(points, gaps);
      } catch (e) {
        this.chainBroken = true;
        this.log(`tapChain: the chain was refused (${String(e).slice(0, 300)}); from now on one touch call after another`);
      }
    }
    if (points.length === 3 && points[1].x === points[2].x && points[1].y === points[2].y) {
      await this.tap(points[0].x, points[0].y);
      await this.doubleTap(points[1].x, points[1].y);
      return "a touch, then XCTest's own double tap";
    }
    for (const [i, p] of points.entries()) {
      if (i > 0) await sleep(gaps[i - 1]);
      await this.tap(p.x, p.y);
    }
    return 'one touch call after another (this simulator did not take a chain of touches)';
  }
  private chainBroken = false;
  private chainChecked = false;
  private async sendChain(points: Point[], gaps: number[]): Promise<string> {
    // One finger for each touch, each with its own line of actions (one finger that lifts and comes down again in
    // the same line reached the page as three touches on the first Mac run). Finger i comes down when the fingers
    // before it have lifted and the gap has passed. The lines are padded so that they read the same whether the
    // driver counts each line's own times or lines the steps up one under another (W3C ticks).
    const HOLD = 60;
    const seqs = points.map((p, i) => {
      const d = this.device(p);
      // The waits come before the finger is placed: the driver puts a finger down at its first move, so with the move
      // first, finger 2 came down at once (seen on 22 December: both at the same moment, then finger 2 again).
      const acts: any[] = [];
      for (let k = 0; k < i; k++) acts.push({ type: 'pause', duration: 0 }, { type: 'pause', duration: HOLD }, { type: 'pause', duration: 0 }, { type: 'pause', duration: gaps[k] });
      acts.push({ type: 'pointerMove', duration: 0, x: Math.round(d.x), y: Math.round(d.y) });
      acts.push({ type: 'pointerDown', button: 0 }, { type: 'pause', duration: HOLD }, { type: 'pointerUp', button: 0 });
      return { type: 'pointer', id: `finger${i + 1}`, parameters: { pointerType: 'touch' }, actions: acts };
    });
    await this.driver.performActions(seqs);
    await this.driver.releaseActions().catch(() => undefined);
    return `one call with ${points.length} fingers, each down after the one before has lifted (W3C actions)`;
  }
  private async checkChain() {
    this.chainChecked = true;
    const pts: Point[] = [
      { x: Math.round(this.w * 0.35), y: Math.round(this.h * 0.5) },
      { x: Math.round(this.w * 0.65), y: Math.round(this.h * 0.62) },
    ];
    let how = '';
    try {
      await this.exec(`() => { const d = document.createElement('div'); d.id = '__chaincheck'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
      try {
        how = await this.sendChain(pts, [200]);
      } catch (e) {
        how = `refused: ${String(e).slice(0, 300)}`;
      }
      await sleep(1500);
      const seen = await this.exec<{ x: number; y: number; t: number }[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y, t: t.t }))');
      const ok = seen.length === 2 && seen.every((t, i) => Math.hypot(t.x - pts[i].x, t.y - pts[i].y) < 12) && seen[1].t - seen[0].t >= 100 && seen[1].t - seen[0].t <= 700;
      if (!ok) this.chainBroken = true;
      this.log(`tapChain check on a clear sheet: sent ${JSON.stringify(pts)} 200 ms apart (${how}); the page saw ${JSON.stringify(seen)}${seen.length === 2 ? `, ${seen[1].t - seen[0].t} ms apart` : ''}: ${ok ? 'a chain of touches works here' : 'NOT as sent; the trials send one touch call after another'}`);
    } catch (e) {
      this.chainBroken = true;
      this.log(`tapChain check failed (${String(e).slice(0, 300)}); the trials send one touch call after another`);
    } finally {
      await this.exec(`() => { const d = document.getElementById('__chaincheck'); if (d) d.remove(); window.__appTouches.length = 0; return true; }`).catch(() => undefined);
    }
  }


  /** TEST ONLY (QA's look at pull request 201): XCTest's own double tap. */
  async doubleTap(x: number, y: number) {
    const d = this.device({ x, y });
    await this.driver.execute('mobile: doubleTap', { x: Math.round(d.x), y: Math.round(d.y) });
  }

  async drag(from: Point, to: Point, opts: { holdMs: number }) {
    const a = this.device(from);
    const b = this.device(to);
    await this.driver.execute('mobile: dragFromToForDuration', { duration: Math.max(0.5, opts.holdMs / 1000), fromX: a.x, fromY: a.y, toX: b.x, toY: b.y });
  }

  async screenshot(file: string) {
    const b64 = await this.driver.takeScreenshot();
    writeFileSync(file, Buffer.from(b64, 'base64'));
  }

  /**
   * TEST ONLY (GJWSB, iPhone Duo). The game's window may lie anywhere on the screen, turned and scaled. A clear sheet is
   * laid over the page for a moment (so the touches press nothing) and touched at points of the screen, from its middle
   * out, until four that are not in a line were seen; the straight map (turn, scale and place) from page to screen is
   * worked out from three and tried on the fourth.
   */
  async calibrate(): Promise<string> {
    let r = await this.calibrateOnce();
    if (!/FAILED/.test(r)) return r;
    // Opened, the iPhone Duo shows the game on its second display: some of the tool's ways to touch may not reach it there.
    const way = this.touchBy;
    this.touchBy = way === 'tap' ? 'actions' : 'tap';
    this.log(`calibration by "${way}": ${r}; now by "${this.touchBy}"`);
    r = await this.calibrateOnce();
    if (/FAILED/.test(r)) {
      this.touchBy = way;
      const src = await this.driver.execute('mobile: source', { format: 'description' }).catch((e: unknown) => String(e));
      this.log(`calibration failed both ways; what the tool sees: ${String(src).slice(0, 1800)}`);
    }
    return `(by ${this.touchBy}) ${r}`;
  }
  /** TEST ONLY (GJWSB): how a touch is sent, XCTest's tap or W3C actions. */
  touchBy: 'tap' | 'actions' = 'tap';
  private async touchAt(d: Point) {
    if (this.touchBy === 'tap') return this.driver.execute('mobile: tap', { x: d.x, y: d.y });
    await this.driver.performActions([{ type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' }, actions: [
      { type: 'pointerMove', duration: 0, x: Math.round(d.x), y: Math.round(d.y) }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]);
    await this.driver.releaseActions().catch(() => undefined);
  }
  private async calibrateOnce(): Promise<string> {
    await this.measure();
    const info = await this.driver.execute('mobile: deviceScreenInfo').catch((e: unknown) => ({ error: String(e).slice(0, 200) }));
    const rect = info?.screenSize ?? { width: this.w, height: this.h, info };
    await this.exec(`() => { document.getElementById('__calib')?.remove(); const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
    const seen: { d: Point; p: Point }[] = [];
    const missed: Point[] = [];
    const cands: Point[] = [];
    for (const [W, H] of [[rect.width, rect.height], [rect.height, rect.width]])
      for (const [fx, fy] of [[0.42, 0.45], [0.6, 0.5], [0.5, 0.62], [0.36, 0.6], [0.62, 0.36], [0.5, 0.5]]) cands.push({ x: Math.round(W * fx), y: Math.round(H * fy) });
    const area = (a: Point, b: Point, c: Point) => Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));
    for (const d of cands) {
      if (seen.length >= 4) break;
      await this.exec('() => { window.__appTouches.length = 0; return true; }');
      await this.touchAt(d).catch((e: unknown) => this.log(`calibration touch at ${JSON.stringify(d)}: ${String(e).slice(0, 200)}`));
      await sleep(900);
      const t = await this.exec<Point[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y }))');
      if (!t.length) missed.push(d);
      else if (seen.length !== 2 || area(seen[0].d, seen[1].d, d) > 400) seen.push({ d, p: t[t.length - 1] });
    }
    await this.exec(`() => { document.getElementById('__calib')?.remove(); window.__appTouches.length = 0; return true; }`);
    if (seen.length < 4) {
      this.transform = { name: 'same (calibration failed)', toDevice: (p) => p, toPage: (p) => p };
      return `CALIBRATION FAILED: seen ${JSON.stringify(seen)}, missed ${JSON.stringify(missed)}, app rect ${JSON.stringify(rect)}`;
    }
    // d = M p + o, from the first three touches.
    const [s0, s1, s2, s3] = seen;
    const det = (s1.p.x - s0.p.x) * (s2.p.y - s0.p.y) - (s2.p.x - s0.p.x) * (s1.p.y - s0.p.y);
    const row = (k: 'x' | 'y') => {
      const u = s1.d[k] - s0.d[k], v = s2.d[k] - s0.d[k];
      const a = (u * (s2.p.y - s0.p.y) - v * (s1.p.y - s0.p.y)) / det, b = (v * (s1.p.x - s0.p.x) - u * (s2.p.x - s0.p.x)) / det;
      return [a, b, s0.d[k] - a * s0.p.x - b * s0.p.y];
    };
    const X = row('x'), Y = row('y');
    const toDevice = (p: Point) => ({ x: X[0] * p.x + X[1] * p.y + X[2], y: Y[0] * p.x + Y[1] * p.y + Y[2] });
    const D = X[0] * Y[1] - X[1] * Y[0];
    const toPage = (d: Point) => ({ x: (Y[1] * (d.x - X[2]) - X[1] * (d.y - Y[2])) / D, y: (X[0] * (d.y - Y[2]) - Y[0] * (d.x - X[2])) / D });
    const err = Math.hypot(toDevice(s3.p).x - s3.d.x, toDevice(s3.p).y - s3.d.y);
    // TEST ONLY (VxbAY): the turn is named, so that resize.ts can turn its pictures.
    this.transform = { name: Math.abs(X[0]) > 0.5 ? 'map' : X[1] < 0 ? 'turned right (map)' : 'turned left (map)', toDevice, toPage };
    const r = (n: number) => Math.round(n * 1000) / 1000;
    return `page ${this.w}x${this.h} in app rect ${JSON.stringify(rect)}: screen x = ${X.map(r)}, y = ${Y.map(r)} (times page x, page y, plus); fourth touch off by ${err.toFixed(1)} pt; missed ${JSON.stringify(missed)}${err > 4 ? ' CALIBRATION POOR' : ''}`;
  }

  /** TEST ONLY (task 8mggj): touches these screen points on a clear sheet (it presses nothing); where the page saw each. */
  async touchSheet(points: Point[]): Promise<Point[]> {
    const seen: Point[] = [];
    await this.exec(`() => { const d = document.createElement('div'); d.id = '__sheet'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); return true; }`);
    try {
      for (const p of points) {
        await this.exec('() => { window.__appTouches.length = 0; return true; }');
        await this.driver.execute('mobile: tap', { x: p.x, y: p.y });
        await sleep(900);
        const t = await this.exec<Point[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y }))');
        seen.push(t[t.length - 1] ?? { x: NaN, y: NaN });
      }
    } finally {
      await this.exec(`() => { document.getElementById('__sheet')?.remove(); window.__appTouches.length = 0; return true; }`);
    }
    return seen;
  }

  /** Sends the app to the background for `seconds`, then brings it back (XCTest presses Home). */
  async background(seconds: number) {
    await this.driver.execute('mobile: backgroundApp', { seconds });
  }
  async terminate(bundleId: string) {
    await this.driver.execute('mobile: terminateApp', { bundleId });
  }
  async activate(bundleId: string) {
    await this.driver.execute('mobile: activateApp', { bundleId });
  }
  /** Starts the app with launch arguments (it must not be running). */
  async launch(bundleId: string, argv: string[]) {
    await this.driver.execute('mobile: launchApp', { bundleId, arguments: argv });
  }
  async setOrientation(o: 'PORTRAIT' | 'LANDSCAPE') {
    const ctx = this.webview;
    await this.driver.switchContext('NATIVE_APP');
    await this.driver.setOrientation(o);
    await this.driver.switchContext(ctx).catch(() => undefined);
    await sleep(2500);
    await this.measure();
  }
  /** TEST ONLY (task PbhDK): a new test session after the tool's link to the page has died. It starts the app anew. */
  async restartSession() {
    const old = this.driver;
    await Promise.race([old?.deleteSession().catch((e: unknown) => this.log(`deleteSession: ${String(e).slice(0, 200)}`)), sleep(60_000)]);
    await this.start();
  }
  /** TEST ONLY (task WE986): a new test session tied to the app as it runs now: the app is neither ended nor started. */
  async newLink() {
    const old = this.driver;
    await Promise.race([old?.deleteSession().catch((e: unknown) => this.log(`deleteSession: ${String(e).slice(0, 200)}`)), sleep(60_000)]);
    await this.start(true);
  }
  async end() {
    await this.driver?.deleteSession().catch(() => undefined);
  }
}

/** Serves a folder over http on a free port. */
export function serve(dir: string): Promise<{ url: string; close(): void }> {
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
  const server = createServer((req, res) => {
    let p = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = join(dir, p);
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${(server.address() as any).port}/`, close: () => server.close() })));
}

export class ChromiumBackend implements Backend {
  page: any;
  browser: any;
  constructor(readonly url: string, readonly vp: { width: number; height: number }) {}
  async start() {
    const { chromium } = await import('playwright-core');
    this.browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    const ctx = await this.browser.newContext({ viewport: this.vp, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    this.page = await ctx.newPage();
    await this.page.goto(this.url);
  }
  size() {
    return this.vp;
  }
  async exec<T>(src: string, arg?: unknown): Promise<T> {
    const r = await this.page.evaluate(([s, a]: [string, unknown]) => new Function(s).call(null, a), [wrap(src), arg ?? null]);
    if (!r.ok) throw new Error(`in the page: ${r.e}`);
    return r.v as T;
  }
  /**
   * Local try of the close-and-reopen test (task WE986), with FAKE_APP=1: the calls that the app's backend has, played on the
   * page. HANG_AT=n: the n-th opening leaves the tool without any answer until a new link is made; HANG_KIND=dead: also after it.
   */
  static fake(b: any) {
    let opens = 0;
    let hung = false;
    const exec = b.exec.bind(b);
    b.exec = (s: string, a: unknown) => (hung ? new Promise(() => {}) : exec(s, a));
    b.driver = { execute: async () => 1, deleteSession: async () => undefined };
    b.terminate = async () => { await b.page.goto('about:blank'); };
    b.activate = async () => { if (++opens === Number(process.env.HANG_AT)) hung = true; await b.page.goto(b.url); };
    b.toWebview = async () => { await b.exec('() => 1'); };
    b.newLink = async () => { if (process.env.HANG_KIND === 'dead') throw new Error('no web view found'); hung = false; };
    b.restartSession = async () => { hung = false; await b.page.goto(b.url); };
    return b;
  }
  private taps = 0;
  async tap(x: number, y: number) {
    // Local try of the run itself: DROP_TAP=n leaves out the n-th touch, as if the simulator had lost it.
    if (++this.taps === Number(process.env.DROP_TAP)) return;
    // CANCEL_TAP=n: the n-th finger is called off by the system; DEAD_TAP=n: its click comes, and the game is kept from hearing it.
    if (this.taps === Number(process.env.CANCEL_TAP)) {
      const cdp = await this.page.context().newCDPSession(this.page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await sleep(180);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      return;
    }
    if (this.taps === Number(process.env.DEAD_TAP)) await this.page.evaluate(() => document.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true }));
    await this.page.touchscreen.tap(x, y);
  }
  async tapChain(points: Point[], gaps: number[]): Promise<string> {
    // Local try only: touches by the browser's own input channel, set on a clock of this process (nothing waits for the page between them).
    const cdp = await this.page.context().newCDPSession(this.page);
    const sends: Promise<unknown>[] = [];
    let at = 0;
    const later = (ms: number, f: () => Promise<unknown>) => new Promise<void>((res) => setTimeout(() => { sends.push(f().catch(() => {})); res(); }, ms));
    const timers: Promise<void>[] = [];
    for (const [i, p] of points.entries()) {
      if (i > 0) at += gaps[i - 1];
      const pt = { x: Math.round(p.x), y: Math.round(p.y), id: i + 1 };
      timers.push(later(at, () => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] })));
      at += 40;
      timers.push(later(at, () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })));
    }
    await Promise.all(timers);
    await Promise.all(sends);
    await cdp.detach();
    return 'Chromium touches by its input channel, on a clock';
  }
  async drag(from: Point, to: Point, opts: { steps: number; stepMs: number; holdMs: number }) {
    const cdp = await this.page.context().newCDPSession(this.page);
    const touch = (type: string, p?: Point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }] : [] });
    await touch('touchStart', from);
    await sleep(opts.holdMs);
    for (let i = 1; i <= opts.steps; i++) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / opts.steps, y: from.y + ((to.y - from.y) * i) / opts.steps });
      await sleep(opts.stepMs);
    }
    await touch('touchEnd');
    await cdp.detach();
  }
  async screenshot(file: string) {
    await this.page.screenshot({ path: file });
  }
  async reload() {
    await this.page.reload();
  }
  async end() {
    await this.browser?.close();
  }
}
