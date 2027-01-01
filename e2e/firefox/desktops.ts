/**
 * TEST ONLY. The two desktop browsers of this run: the Firefox that GitHub's runner comes with, driven by its
 * geckodriver (W3C WebDriver, real mouse input), and the local Chromium, to try the run before it goes to a runner.
 * Both keep one profile on disk, so storage, the offline worker and the page cache outlive a closed browser.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { sleep, type Backend, type Point } from './fake-page';

const code = (src: string, arg: unknown) =>
  `(function () { var __name = function (f) { return f; }; try { var v = (${src})(${JSON.stringify(arg ?? null)}); return JSON.stringify({ ok: true, v: v === undefined ? null : v }); } catch (e) { return JSON.stringify({ ok: false, e: String(e && e.message ? e.name + ': ' + e.message + ' | ' + e.stack : e).slice(0, 900) }); } })()`;

export interface Desktop extends Backend {
  about: string;
  start(): Promise<void>;
  open(url: string): Promise<void>;
  reload(): Promise<void>;
  /** The browser is closed (its process ends). `start` opens it again on the same profile. */
  quit(): Promise<void>;
  consoleLines(): string[];
}

export class Firefox implements Desktop {
  about = '';
  private id = '';
  private driver: ChildProcess | null = null;
  private ws: any;
  private lines: string[] = [];
  private w = 0;
  private h = 0;
  constructor(readonly o: { profile: string; out: string; geckodriver: string; binary?: string; prefs?: Record<string, unknown>; log: (s: string) => void; width: number; height: number }) {
    mkdirSync(o.profile, { recursive: true });
  }
  private async wd(method: string, path: string, body?: unknown): Promise<any> {
    const r = await fetch(`http://127.0.0.1:4444${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined, signal: AbortSignal.timeout(180_000) });
    const j: any = await r.json();
    if (!r.ok) throw new Error(`webdriver ${method} ${path.replace(this.id, '*')}: ${j?.value?.error}: ${String(j?.value?.message).slice(0, 300)}`);
    return j.value;
  }
  private s(method: string, path: string, body?: unknown) { return this.wd(method, `/session/${this.id}${path}`, body); }
  async start() {
    if (!this.driver) {
      const fd = openSync(`${this.o.out}/geckodriver.txt`, 'a');
      this.driver = spawn(this.o.geckodriver, ['--host', '127.0.0.1', '--port', '4444', '--log', 'info'], { stdio: ['ignore', fd, fd] });
      this.driver.on('exit', (c) => this.o.log(`geckodriver ended (${c})`));
      for (let i = 0; i < 50; i++) { try { if ((await this.wd('GET', '/status')).ready) break; } catch { /* not up yet */ } await sleep(200); }
    }
    const v = await this.wd('POST', '/session', { capabilities: { alwaysMatch: {
      browserName: 'firefox', webSocketUrl: true, timeouts: { script: 120_000, pageLoad: 120_000, implicit: 0 },
      'moz:firefoxOptions': { ...(this.o.binary ? { binary: this.o.binary } : {}), args: ['-profile', this.o.profile], prefs: { 'devtools.console.stdout.content': true, 'browser.dom.window.dump.enabled': true, ...(this.o.prefs ?? {}) } },
    } } });
    this.id = v.sessionId;
    this.about = `${v.capabilities.browserName} ${v.capabilities.browserVersion} (${v.capabilities['moz:buildID']}) on ${v.capabilities.platformName}, headless ${v.capabilities['moz:headless']}`;
    await this.listen(v.capabilities.webSocketUrl).catch((e) => this.o.log(`no live console: ${String(e).slice(0, 200)}`));
    await this.s('POST', '/window/rect', { x: 0, y: 0, width: this.o.width, height: this.o.height });
    await sleep(800);
    await this.measure();
  }
  private async listen(url: string) {
    const { default: WS } = await import('ws' as string);
    const ws = new WS(url);
    this.ws = ws;
    await new Promise<void>((ok, no) => { ws.on('open', ok); ws.on('error', no); setTimeout(() => no(new Error('no answer in 10 s')), 10_000).unref(); });
    const answer = new Promise<any>((ok) => ws.on('message', (d: any) => {
      const m = JSON.parse(String(d));
      if (m.id === 1) ok(m);
      if (m.method === 'log.entryAdded') {
        const p = m.params;
        const line = `${p.level} ${p.type}: ${String(p.text).slice(0, 500)}`;
        appendFileSync(`${this.o.out}/console.txt`, line + '\n');
        if (p.level === 'error' || p.level === 'warn') this.lines.push(line);
      }
    }));
    ws.send(JSON.stringify({ id: 1, method: 'session.subscribe', params: { events: ['log.entryAdded'] } }));
    const a = await Promise.race([answer, sleep(10_000).then(() => ({ type: 'no answer' }))]);
    this.o.log(`live console: ${a.type}`);
  }
  async measure() { const m = await this.exec<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })'); this.w = m.w; this.h = m.h; }
  size() { return { width: this.w, height: this.h }; }
  async exec<T>(src: string, arg?: unknown): Promise<T> {
    let raw: string;
    const body = { script: 'return window.eval(arguments[0]);', args: [code(src, arg)] };
    try { raw = await this.s('POST', '/execute/sync', body); } catch (e) {
      // A reload can cut the call: ask once more.
      if (!/unload|navigat|no such|javascript error/i.test(String(e))) throw e;
      await sleep(1000);
      raw = await this.s('POST', '/execute/sync', body);
    }
    const r = JSON.parse(raw);
    if (!r.ok) throw new Error(`in the page: ${r.e}`);
    return r.v as T;
  }
  private async mouse(actions: unknown[]) { await this.s('POST', '/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions }] }); }
  private at = (p: Point, duration = 0) => ({ type: 'pointerMove', origin: 'viewport', x: Math.round(p.x), y: Math.round(p.y), duration });
  /** The mouse goes there and clicks: a mouse, not a touch. */
  async tap(x: number, y: number) {
    await this.mouse([this.at({ x, y }, 60), { type: 'pause', duration: 40 }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }]);
  }
  async drag(from: Point, to: Point, o: { steps: number; stepMs: number; holdMs: number }) {
    const path = Array.from({ length: o.steps }, (_, i) => this.at({ x: from.x + ((to.x - from.x) * (i + 1)) / o.steps, y: from.y + ((to.y - from.y) * (i + 1)) / o.steps }, o.stepMs));
    await this.mouse([this.at(from), { type: 'pointerDown', button: 0 }, { type: 'pause', duration: o.holdMs }, ...path, { type: 'pause', duration: o.holdMs }, { type: 'pointerUp', button: 0 }]);
  }
  async screenshot(file: string) { writeFileSync(file, Buffer.from(await this.s('GET', '/screenshot'), 'base64')); }
  async open(url: string) { await this.s('POST', '/url', { url }); }
  async reload() { await this.s('POST', '/refresh', {}); }
  async quit() { this.ws?.close(); await this.s('DELETE', ''); await sleep(1500); }
  stop() { this.driver?.kill(); }
  consoleLines() { return this.lines.splice(0); }
}

/** Local try only. */
export class Chromium implements Desktop {
  about = 'the local Chromium (a try of the run, not a result)';
  ctx: any; page: any;
  private lines: string[] = [];
  constructor(readonly profile: string, readonly vp: { width: number; height: number }) {}
  async start() {
    const { chromium } = await import('playwright-core' as string);
    this.ctx = await chromium.launchPersistentContext(this.profile, { executablePath: process.env.CHROMIUM_PATH, viewport: this.vp, deviceScaleFactor: 1 });
    this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
    this.page.on('console', (m: any) => { if (m.type() === 'error') this.lines.push(m.text()); });
    this.page.on('pageerror', (e: any) => this.lines.push(`pageerror ${e.message}`));
  }
  size() { return this.vp; }
  async exec<T>(src: string, arg?: unknown): Promise<T> {
    const r = JSON.parse(await this.page.evaluate((c: string) => (0, eval)(c), code(src, arg)));
    if (!r.ok) throw new Error(`in the page: ${r.e}`);
    return r.v as T;
  }
  async tap(x: number, y: number) { await this.page.mouse.move(x, y); await this.page.mouse.down(); await sleep(60); await this.page.mouse.up(); }
  async drag(a: Point, b: Point, o: { steps: number; stepMs: number; holdMs: number }) { await this.page.mouse.move(a.x, a.y); await this.page.mouse.down(); await sleep(o.holdMs); await this.page.mouse.move(b.x, b.y, { steps: o.steps }); await sleep(o.holdMs); await this.page.mouse.up(); }
  async screenshot(file: string) { await this.page.screenshot({ path: file }); }
  async open(url: string) { await this.page.goto(url); }
  async reload() { await this.page.reload(); }
  async quit() { await this.ctx.close(); }
  consoleLines() { return this.lines.splice(0); }
}
