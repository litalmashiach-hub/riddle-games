/**
 * TEST ONLY (branch test/xcode27-5jgt1, never for merging). Resizes the app's window in the simulator, the way a
 * player does: a real drag on the window's corner grabber, sent by XCTest at screen points. iPadOS 26 and later
 * give apps resizable windows when "Windowed Apps" (or Stage Manager) is on in Settings > Multitasking & Gestures;
 * with the iOS 27 SDK, UIRequiresFullScreen no longer keeps the game out of them (Apple's TN3192).
 *
 *   windowed(udid)   turns "Windowed Apps" on in the Settings app by touches, once per simulator
 *   resizeTo(w, h)   drags the corner grabber until the page measures about w by h points, and says what it got
 *   look(name)       a picture of the whole screen and the page's layout facts at the size it has now
 *
 * After each resize the run's backend measures the page again and calibrates its touches again (the window's
 * corner is not the screen's corner, so a touch point is the page point moved by the window's place).
 */
import { execFile } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppiumBackend } from './backends';
import { sleep } from './fake-page';

type Rect = { x: number; y: number; width: number; height: number };

const sh = (cmd: string, args: string[], timeout = 60_000) =>
  new Promise<string>((done) => execFile(cmd, args, { timeout, maxBuffer: 16 << 20 }, (err, out, errOut) => done(String(out ?? '') + (err ? `\n[exit ${err.message.slice(0, 200)}] ${String(errOut ?? '').slice(0, 400)}` : ''))));

export const LAYOUT = `() => {
  const W = innerWidth, H = innerHeight;
  const shown = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; for (let n = e; n; n = n.parentElement) { const st = getComputedStyle(n); if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.15) return false; if (n.classList && n.classList.contains('sr-only')) return false; } return true; };
  const label = (e) => (e.getAttribute('aria-label') || (e.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 40);
  const controls = Array.from(document.querySelectorAll('button, [role=button], [role=switch], a[href], input')).filter(shown);
  const small = controls.map((e) => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => Math.min(r.width, r.height) < 44).map(({ e, r }) => ({ what: label(e), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }));
  const canvas = Array.from(document.querySelectorAll('canvas')).filter(shown).map((c) => { const r = c.getBoundingClientRect(); return { css: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], buffer: [c.width, c.height], ratioCss: +(r.width / r.height).toFixed(3), ratioBuffer: +(c.width / c.height).toFixed(3) }; });
  const docOver = { scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight };
  const mq = { landscape: matchMedia('(orientation: landscape)').matches, portrait: matchMedia('(orientation: portrait)').matches, coarse: matchMedia('(pointer: coarse)').matches };
  const crowd = window.__appCrowd ? window.__appCrowd() : null;
  const tip = Array.from(document.querySelectorAll('*')).find((e) => /Turn your (phone|device)/i.test(e.textContent || '') && e.children.length === 0 && shown(e));
  const rootStyle = getComputedStyle(document.documentElement);
  const boxOf = (sel) => { const e = document.querySelector(sel); if (!e || !shown(e)) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.right), Math.round(r.bottom)]; };
  const win = { check: document.documentElement.getAttribute('data-window-check'), more: document.documentElement.getAttribute('data-window-more'), history: document.documentElement.getAttribute('data-window-history'), attr: document.documentElement.hasAttribute('data-windowed'), left: rootStyle.getPropertyValue('--window-controls-left') || null, top: rootStyle.getPropertyValue('--window-controls-top') || null, textGrow: document.documentElement.dataset.textGrow || null, title: boxOf('header h1'), stars: boxOf('header [role=img]'), home: boxOf('[aria-label="Back to levels"]') };
  return { win, page: [W, H], dpr: devicePixelRatio, screen: [screen.width, screen.height], mq, canvas, docOver, smallControls: small.slice(0, 30), smallCount: small.length, controls: controls.length, overlaps: crowd ? crowd.overlaps : null, outside: crowd ? crowd.outside : null, words: crowd ? crowd.words.slice(0, 25) : null, turnTip: tip ? tip.textContent.trim().slice(0, 80) : null };
}`;

export class Resizer {
  log: (s: string) => void;
  facts: Record<string, unknown>[] = [];
  constructor(
    readonly b: AppiumBackend,
    log: (s: string) => void,
    readonly out: string,
    readonly udid: string,
    readonly bundleId: string,
  ) {
    this.log = (s) => log(`resize: ${s}`);
  }

  private async native<T>(f: () => Promise<T>): Promise<T> {
    const ctx = this.b.webview;
    await this.b.driver.switchContext('NATIVE_APP');
    try {
      return await f();
    } finally {
      await this.b.driver.switchContext(ctx).catch(async () => {
        await this.b.toWebview();
      });
    }
  }

  /** The app's window on the screen, as XCTest sees it, and the screen. */
  async rects(): Promise<{ window: Rect | null; app: Rect | null; screen: unknown }> {
    return this.native(async () => {
      const d = this.b.driver;
      const rectOf = async (sel: string) => {
        try {
          const el = await d.$(sel);
          if (!(await el.isExisting())) return null;
          return (await d.getElementRect(el.elementId)) as Rect;
        } catch {
          return null;
        }
      };
      const window = await rectOf('-ios class chain:**/XCUIElementTypeWindow[1]');
      const app = await rectOf('-ios class chain:XCUIElementTypeApplication');
      const screen = await d.execute('mobile: deviceScreenInfo').catch((e: unknown) => String(e).slice(0, 200));
      return { window, app, screen };
    });
  }

  async pageSize() {
    await this.b.measure();
    return this.b.size();
  }

  /** A picture of the whole simulator screen (simctl), small, and the layout facts of the page. */
  async look(name: string, extra: Record<string, unknown> = {}) {
    const file = join(this.out, 'shots', `resize-${name}.png`);
    await sh('xcrun', ['simctl', 'io', this.udid, 'screenshot', file]);
    const jpg = file.replace(/\.png$/, '.jpg');
    // The simulator's picture is the screen as it is built (an iPad upright); turned back to how the game is held.
    const turn = this.screenT && /turned right/.test(this.screenT.name) ? ['-r', '270'] : this.screenT && /turned left/.test(this.screenT.name) ? ['-r', '90'] : [];
    await sh('sips', [...turn, '-Z', '1400', '-s', 'format', 'jpeg', '-s', 'formatOptions', '70', file, '--out', jpg]);
    await sh('rm', ['-f', file]);
    let layout: unknown = null;
    try {
      layout = await this.b.exec(LAYOUT);
    } catch (e) {
      layout = { error: String(e).slice(0, 300) };
    }
    const rects = await this.rects().catch((e) => ({ error: String(e).slice(0, 200) }));
    const fact = { name, at: new Date().toISOString(), picture: `shots/resize-${name}.jpg`, layout, rects, ...extra };
    this.facts.push(fact);
    writeFileSync(join(this.out, 'resize-facts.json'), JSON.stringify(this.facts, null, 1));
    const l = layout as any;
    this.log(`${name}: window controls ${JSON.stringify(l?.win)}`);
    this.log(`${name}: page ${JSON.stringify(l?.page)}, canvas ${JSON.stringify(l?.canvas?.[0] ?? null)}, controls under 44 pt ${l?.smallCount}, overlaps ${l?.overlaps?.length ?? '?'}, outside ${l?.outside?.length ?? '?'}${l?.outside?.length ? ' ' + JSON.stringify(l.outside).slice(0, 600) : ''}${l?.overlaps?.length ? ' overlaps ' + JSON.stringify(l.overlaps).slice(0, 600) : ''}, turn tip ${JSON.stringify(l?.turnTip)}, window ${JSON.stringify((rects as any)?.window)}`);
    return fact;
  }

  /** Turns on "Windowed Apps" in Settings > Multitasking & Gestures by touches, then comes back to the game. */
  async windowed(mode: 'Windowed Apps' | 'Stage Manager' | 'Full Screen Apps' = 'Windowed Apps') {
    const before = await sh('xcrun', ['simctl', 'spawn', this.udid, 'defaults', 'read', 'com.apple.springboard']);
    const d = this.b.driver;
    const said: string[] = [];
    await this.native(async () => {
      await d.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
      await sleep(4000);
      const find = async (names: string[], tries = 6) => {
        for (let i = 0; i < tries; i++) {
          for (const n of names) {
            const el = await d.$(`-ios predicate string:(label == "${n}" OR name == "${n}") AND visible == 1`);
            if (await el.isExisting().catch(() => false)) return el;
          }
          await d.execute('mobile: swipe', { direction: 'up' }).catch(() => undefined);
          await sleep(800);
        }
        return null;
      };
      // The settings search field is the surest way to the page on every iPadOS layout.
      const search = await d.$('-ios predicate string:type == "XCUIElementTypeSearchField"');
      let page = null;
      if (await search.isExisting().catch(() => false)) {
        await search.click();
        await search.setValue('Multitasking');
        await sleep(2500);
        page = await find(['Multitasking & Gestures', 'Multitasking & Gestures, Settings', 'Multitasking'], 2);
        said.push(`search: ${page ? 'found the page' : 'no hit'}`);
      }
      if (!page) {
        await d.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
        page = await find(['Multitasking & Gestures', 'Multitasking']);
        said.push(`list: ${page ? 'found the page' : 'no hit'}`);
      }
      if (page) {
        await page.click();
        await sleep(2500);
        const opt = await find([mode]);
        said.push(`option "${mode}": ${opt ? 'found' : 'not found'}`);
        if (opt) {
          await opt.click();
          await sleep(3000);
        }
      }
      const src = String(await d.getPageSource().catch(() => '')).replace(/\s+/g, ' ');
      writeFileSync(join(this.out, 'settings-multitasking-source.xml'), src.slice(0, 400_000));
      await sh('xcrun', ['simctl', 'io', this.udid, 'screenshot', join(this.out, 'shots', 'settings-multitasking.png')]);
      await sh('sips', ['-Z', '1200', '-s', 'format', 'jpeg', join(this.out, 'shots', 'settings-multitasking.png'), '--out', join(this.out, 'shots', 'settings-multitasking.jpg')]);
      await sh('rm', ['-f', join(this.out, 'shots', 'settings-multitasking.png')]);
      // An app that was open full screen stays at full size when the mode changes: start it again, so that it
      // opens as a window, as it would for a player who had turned the mode on before.
      await d.execute('mobile: terminateApp', { bundleId: this.bundleId }).catch((e: unknown) => said.push(`terminate: ${String(e).slice(0, 120)}`));
      await sleep(2500);
      await d.execute('mobile: activateApp', { bundleId: this.bundleId });
      await sleep(8000);
      said.push('app started again');
    });
    const after = await sh('xcrun', ['simctl', 'spawn', this.udid, 'defaults', 'read', 'com.apple.springboard']);
    const keys = (t: string) => new Set(t.split('\n').map((l) => l.trim()).filter((l) => /=/.test(l)));
    const a = keys(before);
    const changed = [...keys(after)].filter((l) => !a.has(l));
    appendFileSync(join(this.out, 'springboard-defaults.txt'), `--- before\n${before}\n--- after\n${after}\n`);
    this.log(`windowed mode "${mode}": ${said.join('; ')}; springboard settings changed: ${JSON.stringify(changed).slice(0, 800)}`);
    await this.b.toWebview();
    await this.b.measure();
    return said.join('; ');
  }

  /**
   * The full-screen calibration, kept: XCTest's touch points are the screen's (on iPad, turned from the interface),
   * while the window's place (from XCTest's element frame) is in the interface's points. A point of the interface
   * goes to XCTest through this, and a point of the page is first moved by the window's place.
   */
  screenT: { toDevice(p: { x: number; y: number }): { x: number; y: number }; toPage(p: { x: number; y: number }): { x: number; y: number }; name: string } | null = null;
  keepScreenTransform() {
    this.screenT = this.b.transform ? { ...this.b.transform } : null;
    this.full = this.b.size();
    this.log(`screen transform kept: ${this.screenT?.name ?? 'none'}; full screen ${this.full.width}x${this.full.height}`);
  }
  /** The window's top left corner on the screen, in the interface's points, as last found by touches. */
  origin: { x: number; y: number } = { x: 0, y: 0 };
  full: { width: number; height: number } | null = null;

  /**
   * XCTest reports the window at 0, 0 even when the system has moved it (iPadOS 27 recentres a window after each
   * resize), so the window's place is found by touches: a clear sheet covers the page, points near the screen's
   * middle (never the dock's edge) are touched one by one, and the first touch that the page sees gives the place.
   */
  async findOrigin(): Promise<string> {
    if (!this.full) return 'no full-screen size';
    await this.b.measure();
    const { width: W, height: H } = this.b.size();
    const F = this.full;
    const guesses: { x: number; y: number }[] = [];
    // first the middle of where the window was, then the middle of the screen, then a ring around it
    guesses.push({ x: this.origin.x + W / 2, y: this.origin.y + H / 2 });
    guesses.push({ x: F.width / 2, y: F.height / 2 });
    for (const [fx, fy] of [[0.4, 0.45], [0.6, 0.55], [0.35, 0.6], [0.65, 0.4], [0.5, 0.3], [0.5, 0.7], [0.3, 0.35], [0.7, 0.65]]) {
      guesses.push({ x: F.width * fx, y: F.height * fy });
    }
    await this.b.exec(`() => { const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
    const tried: string[] = [];
    let found: { x: number; y: number } | null = null;
    try {
      for (const g of guesses) {
        const i = { x: Math.round(g.x), y: Math.round(g.y) };
        const d = this.dev(i);
        await this.b.exec('() => { window.__appTouches.length = 0; return true; }');
        await this.native(async () => { await this.b.driver.execute('mobile: tap', { x: Math.round(d.x), y: Math.round(d.y) }); });
        await sleep(900);
        const t = await this.b.exec<{ x: number; y: number }[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y }))');
        const seen = t[t.length - 1];
        tried.push(`${i.x},${i.y}->${seen ? `${Math.round(seen.x)},${Math.round(seen.y)}` : 'none'}`);
        if (seen && Number.isFinite(seen.x)) {
          found = { x: i.x - seen.x, y: i.y - seen.y };
          break;
        }
      }
    } finally {
      await this.b.exec(`() => { document.getElementById('__calib')?.remove(); window.__appTouches.length = 0; return true; }`);
    }
    if (found) this.origin = { x: Math.round(found.x), y: Math.round(found.y) };
    return `window place by touches: ${found ? `${this.origin.x}, ${this.origin.y}` : 'not found'} (${tried.join('; ')})`;
  }
  private dev(p: { x: number; y: number }) {
    return this.screenT ? this.screenT.toDevice(p) : p;
  }

  /** Sets the backend's touch transform for a window at `win`, and checks it by two touches on a clear sheet. */
  async calibrateWindow(_win: Rect | null) {
    const how = await this.findOrigin();
    this.log(how);
    const o = this.origin;
    const T = this.screenT;
    const cand = {
      name: `screen ${T?.name ?? 'same'}, window at ${Math.round(o.x)}, ${Math.round(o.y)}`,
      toDevice: (p: { x: number; y: number }) => this.dev({ x: p.x + o.x, y: p.y + o.y }),
      toPage: (d: { x: number; y: number }) => { const q = T ? T.toPage(d) : d; return { x: q.x - o.x, y: q.y - o.y }; },
    };
    await this.b.measure();
    const { width: W, height: H } = this.b.size();
    const pts = [{ x: Math.round(W * 0.3), y: Math.round(H * 0.4) }, { x: Math.round(W * 0.7), y: Math.round(H * 0.75) }];
    await this.b.exec(`() => { const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
    const seen: { x: number; y: number }[] = [];
    for (const p of pts) {
      const d = cand.toDevice(p);
      await this.native(async () => { await this.b.driver.execute('mobile: tap', { x: Math.round(d.x), y: Math.round(d.y) }); });
      await sleep(900);
      const t = await this.b.exec<{ x: number; y: number }[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y }))');
      seen.push(t[t.length - 1] ?? { x: NaN, y: NaN });
    }
    await this.b.exec(`() => { document.getElementById('__calib')?.remove(); window.__appTouches.length = 0; return true; }`);
    const err = pts.reduce((a, p, i) => a + Math.hypot(p.x - seen[i].x, p.y - seen[i].y), 0);
    if (err < 14) {
      this.b.transform = cand;
      return `aimed at ${JSON.stringify(pts)} through "${cand.name}", the page saw ${JSON.stringify(seen)} (error ${err.toFixed(1)} pt): kept`;
    }
    const fallback = await this.b.calibrate(this.screenT ? undefined : o);
    return `aimed at ${JSON.stringify(pts)} through "${cand.name}", the page saw ${JSON.stringify(seen)} (error ${err.toFixed(1)} pt): NOT kept; the run's own calibration: ${fallback}`;
  }

  /**
   * One drag on the window's lower right corner, from its corner grabber to where that corner should be, in the
   * interface's points, sent to XCTest through the full-screen transform. Tried 4, 10 and 18 pt in from the corner.
   */
  async resizeTo(w: number, h: number, name: string) {
    const before = await this.pageSize();
    const r = await this.rects();
    const rep = r.window ?? r.app;
    if (!rep) throw new Error('no window rect');
    // the size is XCTest's, the place is the one found by touches
    const win = { x: this.origin.x, y: this.origin.y, width: before.width || rep.width, height: before.height || rep.height };
    let got = null;
    for (const corner of [4, 10, 18]) {
      const from = { x: win.x + win.width - corner, y: win.y + win.height - corner };
      const F = this.full ?? { width: 1e5, height: 1e5 };
      const to = { x: Math.min(win.x + w - corner, F.width - 6), y: Math.min(win.y + h - corner, F.height - 6) };
      let a = this.dev(from);
      let b = this.dev(to);
      // a scaled window (iPadOS 26, an app that asks for full screen): its corner is where the scaled page's corner is
      const T = this.b.transform;
      if (T && T.name.startsWith('scaled')) {
        const o = T.toDevice({ x: 0, y: 0 });
        const c = T.toDevice({ x: before.width || rep.width, y: before.height || rep.height });
        a = { x: Math.round(c.x - corner), y: Math.round(c.y - corner) };
        b = { x: Math.round(Math.min(o.x + w, (this.full?.width ?? 1e5) - 6) - corner), y: Math.round(Math.min(o.y + h, (this.full?.height ?? 1e5) - 6) - corner) };
      }
      await this.native(async () => {
        await this.b.driver.execute('mobile: dragFromToForDuration', { duration: 0.8, fromX: a.x, fromY: a.y, toX: b.x, toY: b.y });
      });
      await sleep(3500);
      const now = await this.pageSize();
      this.log(`${name}: drag ${corner} pt in from the corner, interface ${JSON.stringify(from)} -> ${JSON.stringify(to)} (XCTest ${JSON.stringify(a)} -> ${JSON.stringify(b)}): page ${before.width}x${before.height} -> ${now.width}x${now.height}`);
      if (now.width !== before.width || now.height !== before.height) {
        got = now;
        break;
      }
    }
    const now = await this.rects();
    const cal = await this.calibrateWindow(now.window ?? now.app);
    this.log(`${name}: asked ${w}x${h}, got ${got ? `${got.width}x${got.height}` : 'no change'}; window now ${JSON.stringify(now.window)} at ${this.origin.x}, ${this.origin.y} on the screen; calibration ${cal}`);
    return { asked: [w, h], got: got ? [got.width, got.height] : null, window: now.window, origin: { ...this.origin }, calibration: cal };
  }
}
