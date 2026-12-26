/**
 * TEST ONLY, never for merging (task 8Rhki). How much room Safari leaves the launch website (3df35a8) on a sideways iPhone, with its bars as
 * they are at first, after a swipe and with several tabs open; and some crowded levels won there by real touches.
 *   tsx e2e/low/run.ts --browser safari|chromium --site DIR --out DIR [--caps JSON] [--minutes N] [--levels 9,11] [--size WxH]
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import { READ_SCENE, TapFault, Taps, type Point, type TapRecord } from '../taps/harness';
import { FakePage, sleep, type Backend } from '../app/fake-page';
import { PAGE_HOOKS } from '../app/page-hooks';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone } from './phone';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out);
const shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari';
const T0 = Date.now();
const left = () => Number(args.minutes ?? 100) * 60_000 - (Date.now() - T0);
const log = (s: string) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`;
  console.log(line.slice(0, 1500));
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
};
const short = (e: unknown, n = 600) => String(e instanceof Error ? e.message : e).slice(0, n);
const lv = (n: number) => LEVELS.find((l) => l.number === n)!;
const result: any = { rooms: [], levels: [] };
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
const EARLY = `try{localStorage.setItem('app-test:fps','${args.fps ?? 6}')}catch(e){};(${READ_SCENE.toString()})();(${PAGE_HOOKS.toString()})();`;
const web = new Site(resolve(args.site), Number(args.port ?? 8765), EARLY);

/** The framed game as a page that the real-tap players know. Touches go to the place of the screen where the frame lies. */
class FrameBackend implements Backend {
  w = 0; h = 0;
  m = [1, 0, 0, 1]; ox = 0; oy = 0;
  constructor(readonly phone: Phone) {}
  exec<T>(src: string, arg?: unknown) { return web.run<T>(src, arg); }
  size() { return { width: this.w, height: this.h }; }
  async measure() { const s = await this.exec<any>('() => ({ w: innerWidth, h: innerHeight })'); this.w = s.w; this.h = s.h; }
  dev(p: Point): Point { const [a, b, c, d] = this.m; const x = p.x - this.ox, y = p.y - this.oy; return { x: a * x + c * y, y: b * x + d * y }; }
  tap(x: number, y: number) { return this.phone.tap(this.dev({ x, y })); }
  drag(a: Point, b: Point, o: { holdMs: number }) { return this.phone.drag(this.dev(a), this.dev(b), o.holdMs / 1000); }
  screenshot(f: string) { return this.phone.shot(f.replace(/\.png$/, '')); }
  /** Finds where the frame lies on the screen: a clear sheet in the frame is touched, which presses nothing of the game. */
  async aim(): Promise<string> {
    let said = '';
    for (let n = 1; n <= 6; n++) {
      await this.measure();
      const win = await this.phone.screen();
      await this.exec(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__appTouches.length = 0; return true; }`);
      const pts: Point[] = [[0.35, 0.5], [0.65, 0.68], [0.5, 0.42]].map(([a, b]) => ({ x: Math.round(win.width * a), y: Math.round(win.height * b) }));
      const seen: Point[] = [];
      for (const p of pts) {
        const k = await this.exec<number>('() => window.__appTouches.length');
        await this.phone.tap(p);
        let t: Point[] = [];
        for (let i = 0; i < 25 && t.length <= k; i++) { await sleep(300); t = await this.exec<Point[]>('() => window.__appTouches.map((t) => ({ x: t.x, y: t.y }))'); }
        seen.push(t.length > k ? t[t.length - 1] : { x: NaN, y: NaN });
      }
      await this.exec(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); window.__appTouches.length = 0; return true; }`);
      const rots: [string, number[]][] = [['same', [1, 0, 0, 1]], ['turned right', [0, 1, -1, 0]], ['turned left', [0, -1, 1, 0]], ['upside down', [-1, 0, 0, -1]]];
      let best = { name: 'none', err: Infinity, m: [1, 0, 0, 1], ox: 0, oy: 0 };
      for (const [name, m] of rots) {
        const ap = (p: Point) => ({ x: m[0] * p.x + m[1] * p.y, y: m[2] * p.x + m[3] * p.y });
        const ox = seen[0].x - ap(pts[0]).x, oy = seen[0].y - ap(pts[0]).y;
        const err = [1, 2].reduce((s, i) => s + Math.hypot(ap(pts[i]).x + ox - seen[i].x, ap(pts[i]).y + oy - seen[i].y), 0);
        if (err < best.err) best = { name, err, m, ox, oy };
      }
      said = `screen ${win.width}x${win.height}, frame ${this.w}x${this.h}; touched ${JSON.stringify(pts)}, the frame saw ${JSON.stringify(seen)}: ${best.name}, offset ${best.ox},${best.oy}, error ${best.err.toFixed(1)} pt${n > 1 ? ` (at try ${n})` : ''}`;
      if (best.err < 12) { this.m = best.m; this.ox = best.ox; this.oy = best.oy; return said; }
      log(`aim, try ${n}: ${said}`);
      await sleep(4000);
    }
    throw new Error(`touches do not land where sent: ${said}`);
  }
}

class PhoneTaps extends Taps {
  constructor(readonly fake: FakePage, level: LevelCase) { super(fake as any, level, fake.viewportSize()); }
  /** Touches people by their name labels only, as a player does who missed the figure. */
  byLabel = false;
  override async tapSeenOrLabel(t: Parameters<Taps['tapSeenOrLabel']>[0], what: string, label: Parameters<Taps['tapSeenOrLabel']>[2]): Promise<void> {
    if (this.byLabel) {
      try { return await this.tapButton(label, `${what}'s name label`); } catch (e) { if (!(e instanceof TapFault)) throw e; this.log.pop(); }
    }
    return super.tapSeenOrLabel(t, what, label);
  }
  /** A figure whose middle lies under a name label is touched where it shows clear of every label, as a person would. */
  override async tapTarget(t: Parameters<Taps['tapTarget']>[0], what: string): Promise<TapRecord> {
    try { return await super.tapTarget(t, what); } catch (e) {
      if (!(e instanceof TapFault) || e.kind !== 'covered') throw e;
      this.log.pop();
      return this.tapSeen(t, what);
    }
  }
  override async dragAt(from: Point, to: Point, what: string, o: { steps?: number; stepMs?: number; holdMs?: number } = {}): Promise<TapRecord> {
    const seen = await (this as any).look(from, what);
    const rec: TapRecord = { step: this.step, what, kind: 'drag', at: from, to, ...seen };
    this.log.push(rec);
    await this.fake.backend.drag(from, to, { steps: o.steps ?? 8, stepMs: o.stepMs ?? 40, holdMs: o.holdMs ?? 120 });
    return rec;
  }
}

async function main() {
  const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log, { width: +(args.size ?? '667x325').split('x')[0], height: +(args.size ?? '667x325').split('x')[1] });
  const back = new FrameBackend(phone);
  const page = new FakePage(back);
  const js = <T>(src: string, arg?: unknown) => web.run<T>(src, arg);
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  const shot = (name: string) => phone.shot(join(shots, name)).catch((e) => log(`picture ${name} failed: ${short(e, 200)}`));
  const said = () => js<any>('() => ({ href: location.href.replace(location.origin, ""), text: (document.body.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 240) })').catch((e) => short(e, 200));
  const wait = async (what: string, src: string, ms: number, arg?: unknown): Promise<number> => {
    const from = Date.now();
    for (;;) {
      if (await js<boolean>(src, arg).catch((e) => { if (e instanceof PageGone) throw e; return false; })) return Date.now() - from;
      if (Date.now() - from > ms) throw new Error(`not seen in ${ms / 1000} s: ${what}; the page says ${JSON.stringify(await said())}`);
      await sleep(200);
    }
  };
  const session = () => js<any>('() => { const g = window.__riddle; if (!g) return null; const s = g.getState(); return { id: s.level.id, moves: s.moves.length, kind: s.status.kind, busy: !!s.busy, hints: s.hintsUsed }; }');
  // ---- playing
  const curtainGone = () => wait('the scene without its curtain', `() => !!(window.__taps && window.__taps.ready()) && !document.querySelector('[role=status][aria-label="Loading level"]')`, 240_000);
  const cameraStill = async (quiet = 800, timeout = 240_000) => {
    let last = '', since = Date.now();
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(150)) {
      const now = JSON.stringify(await js('() => (window.__taps.camera() || []).map((n) => Math.round(n * 1e4))'));
      if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= quiet) return;
    }
    throw new Error('the camera never came to rest');
  };
  const idle = () => wait('the end of the move', '() => { const s = window.__riddle.getState(); return s.status.kind !== "playing" || !s.busy; }', 300_000);
  const faultCard = () => js<string | null>(`() => { const m = document.body.innerText.match(/(This level didn.t open|This level can.t be shown|didn.t draw)[^\\n]*/); return m ? m[0] : null; }`);
  const ev = (n = 14) => js<any>(`() => window.__qa.ev.slice(-${n})`).catch(() => null);
  /** A touch on a button until `done` holds; every touch that did nothing is written down with what the page got of it. */
  async function press(name: string | RegExp, done: string, arg?: unknown, ms = 30_000) {
    const b = button(name);
    await b.waitFor({ state: 'visible', timeout: 240_000 });
    let at = '';
    for (let i = 0; i < 40; i++) { const x = JSON.stringify(await b.boundingBox()); if (x === at) break; at = x; await sleep(250); }
    for (let k = 1; k <= 3; k++) {
      await js('() => { window.__qa.ev.length = 0; return true; }');
      await b.tap();
      const from = Date.now();
      // A slow Mac: a touch that the page has got is given four minutes, one that never came is sent again after `ms`.
      const got = () => js<boolean>(`() => window.__qa.ev.some((e) => e[0] === 'click')`).catch(() => false);
      while (Date.now() - from < ms || (Date.now() - from < 240_000 && (await got()))) { if (await js<boolean>(done, arg)) { (result.presses ??= { first: 0, more: 0 })[k === 1 ? 'first' : 'more']++; return Date.now() - from; } await sleep(200); }
      log(`TOUCH ${k} DID NOTHING in ${Math.round((Date.now() - from) / 1000)} s: button ${name}, at ${JSON.stringify(page.lastTap)}, the page got ${JSON.stringify(await ev())}, says ${JSON.stringify(await said())}`);
      await shot(`touch-did-nothing-${Date.now() % 1e6}`);
    }
    throw new Error(`three touches on ${name} did nothing`);
  }
  async function letsGo(n: number) {
    await wait(`level ${n}`, '(id) => !!window.__riddle && window.__riddle.getState().level.id === id', 240_000, lv(n).id);
    await button("Let's go!").waitFor({ state: 'visible', timeout: 240_000 });
    await curtainGone();
    await sleep(800);
    await press("Let's go!", `() => !Array.from(document.querySelectorAll('button')).some((b) => /Let.s go/.test(b.textContent) && !b.closest('[inert]') && getComputedStyle(b).visibility !== 'hidden')`);
    await curtainGone();
    await cameraStill();
    await idle();
  }
  /** Plays the open level by touches from where it stands. `hints`: every move, or only the first. */
  async function play(n: number, o: { upTo?: number; hints?: 'every' | 'first'; byLabel?: boolean } = {}) {
    const l = lv(n);
    const upTo = Math.min(o.upTo ?? 999, l.moves.length);
    const taps = new PhoneTaps(page, l);
    taps.byLabel = !!o.byLabel;
    const player = PLAYERS[l.id];
    const from = (await taps.snapshot()).moves.length;
    const rec: any = { level: n, from, byTaps: 0, of: upTo - from, hints: 0, again: 0, fault: null };
    const t = Date.now();
    try {
      await player.setup?.(taps);
      for (let i = from; i < upTo; i++) {
        taps.step = i + 1;
        if (o.hints === 'every' || (o.hints === 'first' && i === from)) {
          const h = (await session()).hints;
          await press(/^Hint$/, '(h) => window.__riddle.getState().hintsUsed > h', h);
          rec.hints++;
          rec.hintSaid ??= await js<string>('() => (document.querySelector("[data-testid=hint-toast]") || {}).textContent || ""');
          await sleep(500);
        }
        const before = await taps.snapshot();
        const moved = () => wait(`move ${i + 1}`, '(n) => window.__riddle.getState().moves.length >= n', SAFARI ? 120_000 : 30_000, i + 1);
        await js('() => { window.__qa.ev.length = 0; return true; }');
        await player.move(taps, l.moves[i] as any, before.state, i);
        await moved().catch(async (e) => {
          if (e instanceof PageGone) throw e;
          rec.again++;
          log(`L${n} move ${i + 1}: no move followed; ${taps.lastTouch()}; the page got ${JSON.stringify(await ev(20))}`);
          await shot(`no-move-L${n}-${i + 1}`);
          await player.move(taps, l.moves[i] as any, before.state, i);
          await moved();
        });
        const same = await js<boolean>('(a) => { const s = window.__riddle.getState(), r = s.level.rules; return r.key(s.history[s.history.length - 1]) === r.key(r.apply(a[0], a[1])); }', [before.state, l.moves[i]]);
        if (!same) throw new TapFault('wrong-move', i + 1, `not the move aimed at. ${taps.lastTouch()}`);
        rec.byTaps++;
        await idle();
      }
    } catch (e) {
      rec.fault = short(e, 700);
      log(`L${n}: the play stopped: ${rec.fault}; ${JSON.stringify(await said())}`);
      await shot(`fault-L${n}`);
    }
    rec.touches = taps.log.length;
    rec.seconds = Math.round((Date.now() - t) / 1000);
    return rec;
  }

  /** The page's own room, once it has been the same for two seconds. */
  const room = async (state: string, picture = true) => {
    const read = () => js<any>(`() => { const p = (u) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;width:1px;top:0;left:0;' + u; document.body.appendChild(d); const c = getComputedStyle(d), r = { h: d.getBoundingClientRect().height, t: c.paddingTop, r: c.paddingRight, b: c.paddingBottom, l: c.paddingLeft }; d.remove(); return r; };
      const s = p('padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)');
      return { w: innerWidth, h: innerHeight, screen: screen.width + 'x' + screen.height, seen: visualViewport ? Math.round(visualViewport.width) + 'x' + Math.round(visualViewport.height) : '', scale: visualViewport && visualViewport.scale, svh: p('height:100svh').h, lvh: p('height:100lvh').h, dvh: p('height:100dvh').h, insets: [s.t, s.r, s.b, s.l].join(' '), scrolled: Math.round(scrollY) }; }`);
    let last = '', r: any;
    for (let i = 0; i < 20; i++) { r = await read(); const k = JSON.stringify(r); if (k === last) break; last = k; await sleep(2000); }
    result.rooms.push({ state, ...r });
    log(`ROOM ${state}: ${JSON.stringify(r)}`);
    if (picture) await shot(`room-${result.rooms.length}-${state.replace(/[^a-z0-9]+/gi, '-').slice(0, 50)}`);
    save();
    return r;
  };
  const open = async (path: string) => { const n = web.borns.length; await phone.open(web.at + path); if (!(await web.came(n, 300_000))) throw new Error(`${path} never came; the screen says ${JSON.stringify(await phone.words().catch(() => []))}`); log(`came: ${JSON.stringify(web.page())}`); };
  const mapThere = () => wait('the map', `() => document.querySelectorAll('button[aria-label^="Level "]').length > 30`, 240_000);
  const swipe = async (up: boolean) => { const s = await phone.screen(); const x = Math.round(s.width / 2), a = { x, y: Math.round(s.height * 0.8) }, b = { x, y: Math.round(s.height * 0.4) }; await phone.drag(up ? a : b, up ? b : a); await sleep(2500); };
  const part = async (name: string, fn: () => Promise<void>) => { if (left() < 5 * 60_000) return log(`LEFT OUT for lack of time: ${name}`); log(`===== ${name}`); try { await fn(); } catch (e) { log(`STOPPED ${name}: ${short(e, 900)}`); (result.stopped ??= []).push({ name, why: short(e, 900) }); await shot(`stopped-${name.replace(/\W+/g, '-')}`); } save(); };

  await phone.start();
  log('phone ready');
  await part('one tab', async () => {
    await open('/?debug');
    await mapThere();
    await phone.turn('LANDSCAPE');
    await room('one tab, the game');
    await swipe(true); await swipe(true);
    await room('one tab, the game, after two swipes up');
    await swipe(false);
    await room('one tab, the game, after a swipe down', false);
  });
  await part('a tall page', async () => {
    await open('/tall');
    await room('a page that scrolls, as opened');
    await swipe(true); await swipe(true);
    await room('a page that scrolls, after two swipes up');
  });
  await part('several tabs', async () => {
    await open('/tall?2');
    await open('/?debug');
    await mapThere();
    await room('several tabs, the game');
    await swipe(true); await swipe(true);
    await room('several tabs, the game, after two swipes up');
    log(`the screen's own words: ${JSON.stringify(await phone.words().catch(() => []))}`);
  });
  await part('turned upright and back', async () => {
    await phone.turn('PORTRAIT');
    await phone.turn('LANDSCAPE');
    await room('several tabs, the game, turned upright and back', false);
  });
  await part('where touches land', async () => { log(`aim: ${await back.aim()}`); });
  // Beside the Cross button of level 9: whom a touch picks, all the way down the figure that stands nearest the button, and just above the button.
  await part('beside the Cross button', async () => {
    await js('() => { location.hash = "#/level/bridge-five"; return true; }');
    await letsGo(9);
    await sleep(1500);
    await shot('level-9-start');
    const lit = () => js<string[]>(`() => Array.from(document.querySelectorAll('button[aria-pressed="true"]')).map((b) => b.getAttribute('aria-label')).filter((n) => /minute/.test(n)).map((n) => n.split(',')[0])`);
    const press = (n: string) => js('(n) => { Array.from(document.querySelectorAll("button[aria-pressed]")).find((b) => b.getAttribute("aria-label").startsWith(n)).click(); return true; }', n);
    await press('Zip');
    await sleep(2500);
    await shot('level-9-zip-picked');
    const taps = new PhoneTaps(page, lv(9));
    const rows: any[] = [];
    const box = (name: string) => js<any>('(n) => { const b = Array.from(document.querySelectorAll("button")).find((b) => (b.getAttribute("aria-label") || "").startsWith(n)); if (!b) return null; const r = (n === "Cross" ? b : b.lastElementChild).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }', name);
    const cross = await box('Cross');
    const labels = Object.fromEntries(await Promise.all(['Zip', 'Mira', 'Bo', 'Granny Elm', 'Tuk'].map(async (n) => [n, await box(n)])));
    const mira = await taps.targetNear([-4.2, 0, 1.65], { handler: 'onClick', within: 0.2 });
    log(`level 9, Zip picked: Cross button ${JSON.stringify(cross)}, name labels ${JSON.stringify(labels)}, Mira drawn ${JSON.stringify(mira?.drawn)}`);
    const pts: [string, number, number][] = [];
    if (mira?.drawn) { const m = mira.drawn, x = Math.round((m.x0 + m.x1) / 2); for (let y = Math.round(m.y0) + 2; y < Math.min(m.y1 + 12, cross.y + 6); y += 3) pts.push(['down Mira', x, y]); }
    for (const up of [2, 4, 7, 10, 14]) for (const f of [0.15, 0.5]) pts.push([`${up} above the Cross button`, Math.round(cross.x + cross.width * f), Math.round(cross.y - up)]);
    for (const n of ['Mira', 'Bo', 'Granny Elm', 'Tuk']) pts.push([`the name ${n}`, 0, 0], [`the figure ${n}`, 0, 0]);
    const ids: Record<string, [number, number]> = { Mira: [0.25, 1.65], Bo: [-0.7, 0.95], 'Granny Elm': [-0.75, -0.3], Tuk: [0.5, -0.85] };
    for (let [what, x, y] of pts) {
      // Names and figures are looked up afresh: the names slide apart after each pick.
      const who = what.match(/^the (name|figure) (.*)$/);
      if (who?.[1] === 'name') { const b = await box(who[2]); if (!b) continue; x = Math.round(b.x + b.width / 2); y = Math.round(b.y + b.height / 2); }
      if (who?.[1] === 'figure') {
        const [lx, z] = ids[who[2]];
        const t = await taps.targetNear([-(4.45 - lx), 0, z], { handler: 'onClick', within: 0.3 });
        const p = t && (await taps.visibleMiddleOf(t, who[2], 2, true).catch(() => null));
        if (!p) { rows.push({ what, lit: null, note: 'no part of the figure shows' }); log(`touch ${what}: no part of it shows`); continue; }
        x = Math.round(p.x); y = Math.round(p.y);
      }
      const top = await js<string>('(p) => { const e = document.elementFromPoint(p[0], p[1]); return e ? (e.closest("button") || {}).textContent || e.tagName : "nothing"; }', [x, y]);
      await back.tap(x, y);
      await sleep(1500);
      const now = await lit();
      const moves = (await session()).moves;
      rows.push({ what, x, y, top: top.slice(0, 30), lit: now, moves });
      log(`touch ${what} at ${x},${y} (on ${top.slice(0, 30)}): lit ${now.join('+') || 'nobody'}${moves ? ', CROSSED' : ''}`);
      if (moves) { await js('() => { window.__riddle.getState().restart(); return true; }'); await sleep(6000); await press('Zip'); await sleep(2000); continue; }
      for (const n of now) if (n !== 'Zip') { await press(n); await sleep(1200); }
      if (!now.includes('Zip')) { await press('Zip'); await sleep(2000); }
    }
    result.besideCross = { size: `${back.w}x${back.h}`, cross, labels, mira: mira?.drawn, rows };
  });
  for (const n of (args.levels ?? '9').split(',').map(Number)) await part(`level ${n}`, async () => {
    await js('() => { location.hash = ""; return true; }');
    await mapThere();
    await sleep(3000);
    await js('(id) => { location.hash = "#/level/" + id; return true; }', lv(n).id);
    await letsGo(n);
    await sleep(1500);
    await shot(`level-${n}-start`);
    let r = await play(n);
    if (r.fault && [9, 11].includes(n)) {
      result.levels.push(r);
      log(`NOT WON by touching the figures, level ${n}; now by their names: ${JSON.stringify(r)}`);
      await js('() => { window.__riddle.getState().restart(); return true; }');
      await sleep(6000);
      await js('() => { document.querySelectorAll("button[aria-pressed=true]").forEach((b) => { if (/minute/.test(b.getAttribute("aria-label"))) b.click(); }); return true; }');
      await sleep(2000);
      r = await play(n, { byLabel: true });
      r.byLabel = true;
    }
    if (!r.fault) await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 300_000 }).catch((e) => { r.fault = `no win card: ${short(e, 200)}`; });
    await sleep(2000);
    await shot(`level-${n}-end`);
    r.size = `${back.w}x${back.h}`;
    r.seen = await session();
    result.levels.push(r);
    log(`${r.fault ? 'NOT WON' : 'WON'} level ${n} at ${r.size}: ${JSON.stringify(r)}`);
  });
  await phone.end();
  log('end');
}
main().then(() => process.exit(process.exitCode ?? 0), (e) => { log(`THE RUN STOPPED: ${short(e?.stack ?? e, 1500)}`); save(); process.exit(1); });
