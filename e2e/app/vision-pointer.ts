/**
 * TEST ONLY (NfvbT), never for merging. The Apple Vision Pro simulator's own input: the Mac's pointer in
 * Simulator's window, where moving is looking and a click is a pinch. XCTest's touches did not reach the app on
 * visionOS (the page saw none) and WebDriverAgent stopped answering, so every touch here is a real pointer click
 * on the Mac (vclick), mapped from the page's points to the screen by calibration on a clear sheet. Scripts still
 * run in the page through Appium's web inspector link; screenshots, closing and opening go through simctl.
 * If no click reaches the page, the run says so and, only then, presses by events made inside the page
 * ("synthetic"), so the 3D scenes, saves and cards can still be looked at; such presses prove nothing about input.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { AppiumBackend } from './backends';
import { sleep, type Point } from './fake-page';

const run = (cmd: string, args: string[], timeout = 60_000) =>
  new Promise<string>((done, fail) =>
    execFile(cmd, args, { timeout }, (e, out, err) => (e ? fail(new Error(`${cmd} ${args.join(' ')}: ${e.message} ${err}`.slice(0, 600))) : done(String(out)))),
  );

type Map1 = { sx: number; ox: number; sy: number; oy: number };

export class PointerBackend extends AppiumBackend {
  synthetic = false;
  map: Map1 | null = null;
  clicks = 0;
  constructor(
    caps: Record<string, unknown>,
    log: (s: string) => void,
    readonly udid: string,
    readonly bundle: string,
    readonly vclick: string,
  ) {
    super(caps, log);
  }

  private toScreen(p: Point): Point {
    const m = this.map!;
    return { x: Math.round(m.sx * p.x + m.ox), y: Math.round(m.sy * p.y + m.oy) };
  }

  private async click(s: Point, holdMs = 70) {
    this.clicks++;
    await run(this.vclick, ['tap', String(s.x), String(s.y), String(holdMs)]);
  }

  private async front() {
    await run('osascript', ['-e', 'tell application "Simulator" to activate']).catch((e) => this.log(`Simulator to the front: ${e}`));
    await sleep(800);
  }

  /** A press in the page by events made inside it: only when no pointer click can reach the page. */
  private async syntheticTap(x: number, y: number) {
    await this.exec(
      `(p) => { const el = document.elementFromPoint(p.x, p.y) || document.body; const o = { bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 };
        el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); el.dispatchEvent(new MouseEvent('click', o)); return el.tagName; }`,
      { x, y },
    );
  }

  override async tap(x: number, y: number) {
    if (this.synthetic || !this.map) return this.syntheticTap(x, y);
    await this.click(this.toScreen({ x, y }));
  }

  async doubleTap(x: number, y: number) {
    await this.tap(x, y);
    await sleep(120);
    await this.tap(x, y);
  }

  override async tapChain(points: Point[], gaps: number[]): Promise<string> {
    for (const [i, p] of points.entries()) {
      if (i > 0) await sleep(gaps[i - 1]);
      await this.tap(p.x, p.y);
    }
    return this.synthetic ? 'synthetic presses, one after another' : 'Mac pointer clicks (look and pinch), one after another';
  }

  override async drag(from: Point, to: Point, opts: { holdMs: number; steps?: number; stepMs?: number }) {
    if (this.synthetic || !this.map) {
      await this.exec(
        `(q) => { const el = document.elementFromPoint(q.a.x, q.a.y) || document.body; const mk = (t, p, b) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, pointerId: 8, pointerType: 'touch', isPrimary: true, button: 0, buttons: b });
          el.dispatchEvent(mk('pointerdown', q.a, 1)); for (let i = 1; i <= 8; i++) el.dispatchEvent(mk('pointermove', { x: q.a.x + (q.b.x - q.a.x) * i / 8, y: q.a.y + (q.b.y - q.a.y) * i / 8 }, 1)); el.dispatchEvent(mk('pointerup', q.b, 0)); return true; }`,
        { a: from, b: to },
      );
      return;
    }
    const a = this.toScreen(from);
    const b = this.toScreen(to);
    const ms = Math.max(300, (opts.steps ?? 8) * (opts.stepMs ?? 40) + opts.holdMs);
    this.clicks++;
    await run(this.vclick, ['drag', String(a.x), String(a.y), String(b.x), String(b.y), String(ms)]);
  }

  override async screenshot(file: string) {
    await run('xcrun', ['simctl', 'io', this.udid, 'screenshot', file], 120_000);
  }

  override async terminate(bundleId: string) {
    await run('xcrun', ['simctl', 'terminate', this.udid, bundleId]);
  }
  override async activate(bundleId: string) {
    await run('xcrun', ['simctl', 'launch', this.udid, bundleId]);
    await sleep(3000);
    await this.front();
  }
  override async launch(bundleId: string, argv: string[]) {
    await run('xcrun', ['simctl', 'launch', this.udid, bundleId, ...argv]);
    await sleep(3000);
    await this.front();
  }
  /** visionOS keeps windows side by side: another app is opened in front for a while, then this one again. */
  override async background(seconds: number) {
    await run('xcrun', ['simctl', 'launch', this.udid, 'com.apple.Preferences']).catch((e) => this.log(`background: Settings did not open (${e})`));
    await sleep(seconds * 1000);
    await this.activate(this.bundle);
  }

  private pngSize(file: string) {
    const b = readFileSync(file);
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  }

  /** Where the page saw the last pointer down on a clear sheet, after a click at screen point s. */
  private async probe(s: Point): Promise<Point | null> {
    await this.exec('() => { window.__appTouches.length = 0; return true; }');
    await this.click(s);
    await sleep(900);
    const t = await this.exec<{ x: number; y: number; kind: string }[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y, kind: t.kind }))');
    const last = t[t.length - 1];
    if (last) this.lastKind = last.kind;
    return last ? { x: last.x, y: last.y } : null;
  }
  lastKind = '';

  override async calibrate(): Promise<string> {
    await this.measure();
    const { width: W, height: H } = this.size();
    await this.front();
    const trusted = await run(this.vclick, ['trusted']).catch((e) => `? ${e}`);
    const wins = JSON.parse(await run(this.vclick, ['windows'])) as { owner: string; name: string; layer: number; x: number; y: number; w: number; h: number }[];
    const sim = wins.filter((w) => w.owner === 'Simulator' && w.layer === 0).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const screen = await run(this.vclick, ['screen']).catch(() => '?');
    this.log(`pointer: ${trusted.trim()}; screen ${screen.trim()}; Simulator window ${JSON.stringify(sim ?? null)}; windows ${JSON.stringify(wins.map((w) => `${w.owner}:${w.layer}:${Math.round(w.w)}x${Math.round(w.h)}@${Math.round(w.x)},${Math.round(w.y)}`)).slice(0, 600)}`);
    const tmp = '/tmp/vision-cal.png';
    await this.screenshot(tmp);
    const px = this.pngSize(tmp);
    if (!sim) {
      this.synthetic = true;
      return `no Simulator window on the Mac's screen: presses are SYNTHETIC from here on (display ${px.w}x${px.h})`;
    }
    // The device's picture fills the window's width under its title bar (or its height, centred, if narrower).
    const A = px.w / px.h;
    let cw = sim.w;
    let ch = sim.w / A;
    let cx = sim.x;
    let cy = sim.y + Math.max(0, sim.h - ch);
    if (ch > sim.h) {
      ch = sim.h;
      cw = sim.h * A;
      cx = sim.x + (sim.w - cw) / 2;
      cy = sim.y;
    }
    // The app's window in the device's picture, as the first run's screenshots showed it (460-1140 by 255-728 of 1600x900).
    const fx0 = 0.2875;
    const fxs = 0.425;
    const fy0 = 0.2833;
    const fys = 0.5256;
    this.map = { sx: (cw * fxs) / W, ox: cx + cw * fx0, sy: (ch * fys) / H, oy: cy + ch * fy0 };
    await this.exec(`() => { const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
    const notes: string[] = [`picture ${Math.round(cw)}x${Math.round(ch)} at ${Math.round(cx)},${Math.round(cy)}`];
    try {
      const pts: Point[] = [
        { x: W * 0.3, y: H * 0.4 },
        { x: W * 0.7, y: H * 0.75 },
      ];
      let sent = pts.map((p) => this.toScreen(p));
      let seen = [await this.probe(sent[0]), await this.probe(sent[1])];
      notes.push(`first guess: clicked ${JSON.stringify(sent)}, the page saw ${JSON.stringify(seen)} (${this.lastKind || 'nothing'})`);
      if (!seen[0] || !seen[1]) {
        // Search the picture for the app's window: a grid of clicks until one lands, then two around it.
        let hit: { s: Point; p: Point } | null = null;
        for (let gy = 0.25; gy <= 0.8 && !hit; gy += 0.11) {
          for (let gx = 0.2; gx <= 0.8 && !hit; gx += 0.1) {
            const s = { x: Math.round(cx + cw * gx), y: Math.round(cy + ch * gy) };
            const p = await this.probe(s);
            if (p) hit = { s, p };
          }
        }
        notes.push(`grid search: ${hit ? `a click at ${JSON.stringify(hit.s)} landed at ${JSON.stringify(hit.p)}` : 'no click landed'}`);
        if (!hit) throw new Error('no click reached the page');
        const s2 = { x: hit.s.x + Math.round(this.map.sx * (hit.p.x < W / 2 ? 200 : -200)), y: hit.s.y + Math.round(this.map.sy * (hit.p.y < H / 2 ? 150 : -150)) };
        sent = [hit.s, s2];
        seen = [hit.p, await this.probe(s2)];
        if (!seen[1]) throw new Error(`the second click at ${JSON.stringify(s2)} did not land`);
      }
      const [a, b] = seen as Point[];
      const sx = (sent[1].x - sent[0].x) / (b.x - a.x);
      const sy = (sent[1].y - sent[0].y) / (b.y - a.y);
      this.map = { sx, ox: sent[0].x - sx * a.x, sy, oy: sent[0].y - sy * a.y };
      // Check at a third point.
      const c = { x: W * 0.55, y: H * 0.55 };
      const got = await this.probe(this.toScreen(c));
      const err = got ? Math.hypot(got.x - c.x, got.y - c.y) : Infinity;
      notes.push(`fitted ${JSON.stringify(this.map)}; check at ${JSON.stringify(c)} saw ${JSON.stringify(got)} (${this.lastKind}), error ${err.toFixed(1)} pt`);
      if (!(err < 15)) throw new Error('the check click missed');
      return `Mac pointer clicks (look and pinch) reach the page: ${notes.join('; ')}`;
    } catch (e) {
      this.synthetic = true;
      return `pointer calibration FAILED (${String(e).slice(0, 200)}): presses are SYNTHETIC from here on; ${notes.join('; ')}`;
    } finally {
      await this.exec(`() => { document.getElementById('__calib')?.remove(); window.__appTouches.length = 0; return true; }`).catch(() => undefined);
    }
  }
}
