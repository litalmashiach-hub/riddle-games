/**
 * TEST ONLY, never for merging (task G5L9g). The launch website (3df35a8) with all 35 levels open, inside a frame of another website,
 * played in Mobile Safari on a simulated iPhone or iPad by real touches.
 *
 *   tsx e2e/framed/run.ts --browser safari|chromium --site DIR --out DIR [--key F --cert F] [--caps JSON] [--minutes N] [--only a,b]
 * Exit 3: Safari never showed the page.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import { READ_SCENE, TapFault, Taps, type Point, type TapRecord } from '../taps/harness';
import { FakePage, sleep, type Backend } from '../app/fake-page';
import { PAGE_HOOKS } from '../app/page-hooks';
import { Framed, PageGone, type Where } from './server';
import { ChromiumPhone, SafariPhone, type Phone } from './phone';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out);
const shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari';
const T0 = Date.now();
const LIMIT = Number(args.minutes ?? 150) * 60_000;
const left = () => LIMIT - (Date.now() - T0);
const ONLY = args.only?.split(',');
const K = { progress: 'riddle-games:progress:v1', level: 'riddle-games:level:v1' };
const log = (s: string) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`;
  console.log(line.slice(0, 1500));
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
};
const short = (e: unknown, n = 600) => String(e instanceof Error ? e.message : e).slice(0, n);
const lv = (n: number) => LEVELS.find((l) => l.number === n)!;
const result: any = { checks: [], levels: [], gestures: [], sitting: [], loads: [], sound: {}, kept: {} };
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
const check = (what: string, ok: boolean, saw: unknown) => { const s = typeof saw === 'string' ? saw : JSON.stringify(saw); result.checks.push({ what, ok, saw: s }); log(`${ok ? 'OK  ' : 'FAIL'} ${what}: ${s}`); save(); };

const EARLY = `try{localStorage.setItem('app-test:fps','${args.fps ?? 6}')}catch(e){};(${READ_SCENE.toString()})();(${PAGE_HOOKS.toString()})();`;
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const secureSite = TLS && new Framed(resolve(args.site), SAFARI ? 'play.outer-page.test' : '127.0.0.1', SAFARI ? 'one.inner-files.test' : 'localhost', Number(args.port ?? 8765), TLS, EARLY);
const plainSite = new Framed(resolve(args.site), '127.0.0.1', 'localhost', Number(args.port ?? 8765) + 10, null, EARLY);
let web: Framed = secureSite || plainSite;

/** The framed game as a page that the real-tap players know. Touches go to the place of the screen where the frame lies. */
class FrameBackend implements Backend {
  w = 0; h = 0;
  m = [1, 0, 0, 1]; ox = 0; oy = 0;
  constructor(readonly phone: Phone) {}
  exec<T>(src: string, arg?: unknown) { return web.run<T>('frame', src, arg); }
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
  const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log, args.size ? { width: +args.size.split('x')[0], height: +args.size.split('x')[1] } : undefined);
  const back = new FrameBackend(phone);
  const page = new FakePage(back);
  const js = <T>(src: string, arg?: unknown) => web.run<T>('frame', src, arg);
  const top = <T>(src: string, arg?: unknown) => web.run<T>('top', src, arg);
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  let noPicturesUntil = 0;
  const shot = async (name: string) => {
    if (Date.now() < noPicturesUntil) return;
    const from = Date.now();
    await phone.shot(join(shots, name)).catch((e) => log(`picture ${name} failed: ${short(e, 200)}`));
    if (Date.now() - from > 90_000) { noPicturesUntil = Date.now() + 12 * 60_000; log('pictures take minutes here: none for the next twelve'); }
  };
  const wait = async (what: string, src: string, ms: number, arg?: unknown): Promise<number> => {
    const from = Date.now();
    for (;;) {
      if (await js<boolean>(src, arg).catch((e) => { if (e instanceof PageGone) throw e; return false; })) return Date.now() - from;
      if (Date.now() - from > ms) throw new Error(`not seen in ${ms / 1000} s: ${what}; the page says ${JSON.stringify(await said())}`);
      await sleep(200);
    }
  };
  const said = () => js<any>('() => ({ href: location.href.replace(location.origin, ""), text: (document.body.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 240) })').catch((e) => short(e, 200));
  const store = () => js<any>('(k) => { try { const p = JSON.parse(localStorage.getItem(k.progress) || "null"), l = JSON.parse(localStorage.getItem(k.level) || "null"); return { stars: p && p.stars, level: l && l.level, moves: l && l.moves ? l.moves.length : 0 }; } catch (e) { return { error: String(e) }; } }', K);
  const starSum = (s: any) => Object.values(s?.stars ?? {}).reduce((a: number, b: any) => a + b, 0);
  const session = () => js<any>('() => { const g = window.__riddle; if (!g) return null; const s = g.getState(); return { id: s.level.id, moves: s.moves.length, kind: s.status.kind, busy: !!s.busy, hints: s.hintsUsed }; }');
  const errors = async (where: Where) => web.run<string[]>(where, '() => window.__qa.errors.splice(0)').catch(() => []);
  const sound = (at: string) => js<any>('() => window.__qa.sound()').then((s) => { result.sound[at] = s; log(`sound, ${at}: ${JSON.stringify(s)}`); return s; }).catch((e) => log(`sound, ${at}: ${short(e, 200)}`));

  // ---- loads: any page that comes without being asked for is written down
  let known = 0;
  const asked = () => { known = web.borns.length; };
  const strays = (where: string) => {
    const s = web.borns.slice(known);
    asked();
    if (s.length) { log(`PAGE CAME BY ITSELF, ${where}: ${JSON.stringify(s.map((b) => [b.where, b.type, b.how, new Date(b.at).toISOString().slice(11, 19)]))}`); result.loads.push({ where, s }); save(); }
    return s.length;
  };
  const onMap = (ms = 120_000) => wait('the map', `() => !!document.querySelector('[aria-label="About and settings"]') && document.querySelectorAll('button[aria-label^="Level "]').length > 30 && !document.querySelector('button[aria-label^="Level 1:"]').closest('[inert]')`, ms);
  const bothCame = async (count: number, ms: number) => {
    const t = await web.came('top', count, ms);
    const f = t && (await web.came('frame', count, ms));
    if (f) asked();
    return { t, f };
  };
  const reload = async () => {
    const n = web.borns.length;
    await top('() => { setTimeout(() => location.reload(), 60); return true; }');
    const { f } = await bothCame(n, 300_000);
    if (!f) throw new Error('nothing came after the reload');
  };
  let aimed = '';
  const aim = async (force = false) => {
    await back.measure();
    const key = `${back.w}x${back.h}`;
    if (key === aimed && !force) return;
    const s = await back.aim();
    log(`aim: ${s}`);
    (result.aim ??= []).push(s);
    aimed = key;
  };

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
  async function openCard(n: number, bySwipe = false) {
    await onMap();
    await aim();
    await sleep(900);
    const inView = () => js<boolean>('(n) => { const r = document.querySelector(`button[aria-label^="Level ${n}:"]`).getBoundingClientRect(); const y = (r.top + r.bottom) / 2; return r.left >= 4 && r.right <= innerWidth - 4 && y > innerHeight * 0.12 && y < innerHeight * 0.92; }', n);
    let swipes = 0;
    const { width, height } = back.size();
    while (bySwipe && !(await inView()) && swipes < 12) {
      const at = await js<any>('(n) => { const r = document.querySelector(`button[aria-label^="Level ${n}:"]`).getBoundingClientRect(); return { left: r.left, right: r.right, y: (r.top + r.bottom) / 2 }; }', n);
      const toRight = at.left < 4;
      const y = height * 0.55;
      if (!toRight && at.right <= width - 4) {
        // The tall map of an iPad goes up and down.
        const down = at.y < height * 0.12;
        await back.drag({ x: width / 2, y: height * (down ? 0.3 : 0.8) }, { x: width / 2, y: height * (down ? 0.8 : 0.3) }, { holdMs: 50 });
        swipes++;
        await sleep(1800);
        continue;
      }
      await back.drag({ x: width * (toRight ? 0.25 : 0.8), y }, { x: width * (toRight ? 0.8 : 0.25), y }, { holdMs: 50 });
      swipes++;
      await sleep(1800);
    }
    if (!(await inView())) await js('(n) => { document.querySelector(`button[aria-label^="Level ${n}:"]`).scrollIntoView({ inline: "center", block: "center" }); return true; }', n);
    await sleep(700);
    const ms = await press(new RegExp(`^Level ${n}:`), '(id) => location.hash === "#/level/" + id', lv(n).id);
    return { swipes, ms };
  }
  const backToMap = async () => { await press(/^Back to levels/, `() => !location.hash.startsWith('#/level/')`); await onMap(); };
  /** Plays the open level by touches from where it stands. `hints`: every move, or only the first. */
  async function play(n: number, o: { upTo?: number; hints?: 'every' | 'first' } = {}) {
    const l = lv(n);
    const upTo = Math.min(o.upTo ?? 999, l.moves.length);
    const taps = new PhoneTaps(page, l);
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
  async function win(n: number, hints: 'every' | 'first' | undefined) {
    const r = await play(n, { hints });
    if (!r.fault) {
      await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 300_000 }).catch((e) => { r.fault = `no win card: ${short(e, 200)}`; });
      await sleep(2000);
      await shot(`won-L${n}`);
    }
    const st = await store();
    r.savedStars = st.stars?.[lv(n).id] ?? null;
    r.errors = await errors('frame');
    result.levels.push(r);
    check(`level ${n} won by touches, star saved`, !r.fault && r.savedStars >= 2, r);
    strays(`level ${n}`);
    return r;
  }
  const part = async (name: string, fn: () => Promise<void>) => {
    if (ONLY && !ONLY.includes(name.split(' ')[0])) return;
    if (left() < 6 * 60_000) { log(`LEFT OUT for lack of time: ${name}`); (result.leftOut ??= []).push(name); return; }
    log(`===== ${name}`);
    try { await fn(); } catch (e) {
      check(`${name}: ran to its end`, false, short(e instanceof Error ? e.stack : e, 900));
      await shot(`stopped-${name.split(' ')[0]}`);
      strays(name);
      log(`the screen's own words: ${JSON.stringify(await phone.words().catch(() => []))}`);
      // Start again from the outer page, so that the next part has its chance.
      const c = web.borns.length;
      await phone.open(`${web.top}/page?debug`).catch(() => undefined);
      await bothCame(c, 300_000);
      await onMapOrBack().catch((x) => log(`after the stop: ${short(x, 200)}`));
      await aim(true).catch((x) => log(`after the stop: ${short(x, 200)}`));
    }
    save();
  };
  /** A page that comes back in the middle of a level opens that level again. */
  async function onMapOrBack() {
    // A level that has just been won shows its card with "All levels".
    const won = () => js<boolean>(`() => location.hash.startsWith('#/level/') && Array.from(document.querySelectorAll('button')).some((b) => b.textContent.trim() === 'All levels')`);
    if (await won()) {
      // On a low screen the card's last row is below its edge, and a player scrolls the card.
      await js(`() => { Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'All levels').scrollIntoView({ block: 'nearest' }); return true; }`);
      await sleep(900);
      await press('All levels', `() => !location.hash.startsWith('#/level/')`); await onMap();
      return;
    }
    await wait('the map or a level', `() => document.querySelectorAll('button[aria-label^="Level "]').length > 30 || (!!window.__riddle && Array.from(document.querySelectorAll('button')).some((b) => /Let.s go/.test(b.textContent)))`, 180_000);
    const s = await session();
    if (s && (await js<boolean>(`() => location.hash.startsWith('#/level/')`))) { await letsGo(LEVELS.find((l) => l.id === s.id)!.number); await backToMap(); }
  }
  const mem = async () => (await phone.procs()).map((p) => `${p.what} ${p.pid} ${p.mb}MB`).join(', ');

  await phone.start();
  log('phone ready');
  const url = () => `${web.top}/page?debug`;
  await phone.open(url());
  let came = await bothCame(0, 240_000);
  if (!came.f && web === secureSite) {
    await shot('no-page-over-https');
    log(`over https: outer page ${came.t ? 'came' : 'did not come'}, frame did not; ${JSON.stringify(secureSite.asked.slice(0, 10))}; screen ${JSON.stringify(await phone.words())}. Once more, then the same over http.`);
    result.https = { top: !!came.t, frame: false };
    await phone.open(url());
    came = await bothCame(0, 120_000);
    if (!came.f) { web = plainSite; await phone.open(url()); came = await bothCame(0, 240_000); }
  }
  if (!came.f) { await shot('no-page'); check('the game loads in the frame', false, { asked: web.asked.slice(0, 20) }); process.exitCode = 3; return; }
  result.over = web.top;
  log(`outer page and frame are there: ${JSON.stringify(web.borns)}`);

  await part('1 load', async () => {
    const ms = await onMap(180_000);
    await sleep(3000);
    await shot('1-map-as-opened');
    await phone.turn('LANDSCAPE');
    await sleep(1500);
    await shot('1-map-sideways');
    await aim();
    const m = await js<any>(`() => { const c = Array.from(document.querySelectorAll('button[aria-label^="Level "]')); return { cards: c.length, locked: c.filter((b) => /locked/i.test(b.getAttribute('aria-label')) || b.disabled).length, inView: c.filter((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }).map((b) => +b.getAttribute('aria-label').match(/\\d+/)[0]), stars: (document.querySelector('[aria-label*="of 105 stars"]') || { getAttribute() {} }).getAttribute('aria-label'), origin: location.origin, outer: String(document.referrer), ua: navigator.userAgent }; }`);
    const errs = await errors('frame');
    check('the game loads in the frame, all 35 levels open', m.cards === 35 && m.locked === 0, { ms, ...m });
    check("the frame's pass came with every file of the game", web.withoutPass.length === 0, web.withoutPass.slice(0, 5));
    check('nothing refused or broken at the start, but the offline worker', errs.every((e) => /worker|sw\.js|ResizeObserver/i.test(e)), errs);
    log(`answers other than 200: ${JSON.stringify(web.asked.filter((a) => !a.startsWith('200')))}`);
    log(`outer page: ${JSON.stringify(await top('() => window.__qa.look()'))}; errors ${JSON.stringify(await errors('top'))}; memory ${await mem()}`);
    strays('at the start');
  });

  /** One gesture, and how the outer page and the frame's own window looked meanwhile and after. */
  const gesture = async (what: string, fn: () => Promise<unknown>, wanted = true) => measure(what, fn, wanted).catch((e) => { check(`${what}: measured`, false, short(e, 300)); return { stays: false } as any; });
  const measure = async (what: string, fn: () => Promise<unknown>, wanted: boolean) => {
    const base = await top<any>('() => { window.__qa.states(); return window.__qa.look(); }');
    const fbase = await js<any>('() => { window.__qa.states(); window.__qa.ev.length = 0; return window.__qa.look(); }');
    let err = '';
    await fn().catch((e) => { err = short(e, 200); });
    await sleep(1500);
    const st = await top<Record<string, number>>('() => window.__qa.states()');
    const fst = await js<Record<string, number>>('() => window.__qa.states()');
    const after = await top<any>('() => window.__qa.look()');
    const others = Object.keys(st).filter((s) => s !== JSON.stringify(base));
    const fothers = Object.keys(fst).filter((s) => s !== JSON.stringify(fbase));
    const got = [...new Set((await js<any[]>('() => window.__qa.ev')).map((e) => e[0]))];
    const r = { what, err, samples: Object.values(st).reduce((a, b) => a + b, 0), moved: others.slice(0, 4), frameMoved: fothers.slice(0, 4), after, stays: JSON.stringify(after) !== JSON.stringify(base), frameGot: got };
    result.gestures.push(r);
    if (wanted) check(`${what}: the outer page stays still`, !err && !others.length && !fothers.length, r); else log(`${what}: ${JSON.stringify(r)}`);
    const came = strays(what);
    return { moved: others.length > 0 || fothers.length > 0, stays: r.stays, came };
  };

  await part('2 gestures', async () => {
    await onMap();
    const { width: W, height: H } = back.size();
    const mid = { x: W * 0.5, y: H * 0.5 };
    const drag = (a: Point, b: Point) => () => back.drag(a, b, { holdMs: 50 });
    await gesture('map, swipe left at its end', drag({ x: W * 0.8, y: H * 0.55 }, { x: W * 0.25, y: H * 0.55 }));
    await gesture('map, swipe right', drag({ x: W * 0.25, y: H * 0.55 }, { x: W * 0.8, y: H * 0.55 }));
    await gesture('map, swipe up', drag({ x: W * 0.5, y: H * 0.85 }, { x: W * 0.5, y: H * 0.15 }));
    await gesture('map, swipe down', drag({ x: W * 0.5, y: H * 0.15 }, { x: W * 0.5, y: H * 0.85 }));
    await gesture('map, double tap on the words at the top', () => phone.doubleTap(back.dev({ x: W * 0.5, y: 22 })));
    await gesture('map, two fingers apart', () => phone.pinch(back.dev(mid), true));
    await gesture('map, two fingers together', () => phone.pinch(back.dev(mid), false));
    await shot('2-map-after-gestures');
    await onMapOrBack();
    await openCard(26);
    await letsGo(26);
    await gesture('level 26, finger drawn across', drag({ x: W * 0.35, y: H * 0.5 }, { x: W * 0.65, y: H * 0.5 }));
    await gesture('level 26, finger drawn up', drag({ x: W * 0.5, y: H * 0.8 }, { x: W * 0.5, y: H * 0.25 }));
    await gesture('level 26, finger drawn down', drag({ x: W * 0.5, y: H * 0.25 }, { x: W * 0.5, y: H * 0.8 }));
    await gesture('level 26, double tap', () => phone.doubleTap(back.dev(mid)));
    await gesture('level 26, long press', () => phone.press(back.dev(mid)));
    await gesture('level 26, two fingers apart', () => phone.pinch(back.dev(mid), true));
    await gesture('level 26, two fingers together', () => phone.pinch(back.dev(mid), false));
    await shot('2-level-after-gestures');
    log(`after the gestures: ${JSON.stringify(await session())}`);
    // On the outer page's own bar, which the game can't guard. It is brought back by the opposite gesture, as a player would.
    const bar = { x: W * 0.5, y: -24 };
    await gesture("the outer page's bar, double tap", () => phone.doubleTap(back.dev(bar)), false);
    await gesture("the outer page's bar, drawn down", drag(bar, { x: W * 0.5, y: H * 0.6 }), false);
    const z = await gesture("the outer page's bar, two fingers apart", () => phone.pinch(back.dev(bar), true), false);
    if (z.stays) {
      await shot('2-zoomed-from-the-bar');
      await gesture('then two fingers together on the game', () => phone.pinch(back.dev(mid), false), false);
      await shot('2-zoomed-then-pinched-on-the-game');
      await gesture('then two fingers together on the bar', () => phone.pinch(back.dev(bar), false), false);
    }
    log(`outer page at the end: ${JSON.stringify(await top('() => window.__qa.look()'))}`);
  });

  const play3 = () => part('3 play', async () => {
    await js('() => { localStorage.removeItem("riddle-games:level:v1"); return true; }');
    await reload();
    await onMap();
    if (await js<boolean>(`() => location.hash.startsWith('#/level/')`)) await backToMap();
    await aim(true);
    await reload();
    await onMap();
    await sleep(2500);
    await sound('new page, before any touch');
    const o = await openCard(26, true);
    log(`level 26 by ${o.swipes} swipes and one touch`);
    result.swipesTo26 = o.swipes;
    await sleep(2500);
    const s1 = await sound('after the touch on the card');
    await letsGo(26);
    await sleep(4000);
    const s2 = await sound("in level 26, after Let's go");
    check('the sound engine runs after the first touches, and something reaches its end', !!s2 && /running/.test(s2.now?.join() ?? '') && Math.max(s1?.peak ?? 0, s2.peak) > 0.001, { afterCard: s1, inLevel: s2 });
    await shot('3-level-26');
    let next = (await win(26, 'every')).fault === null;
    for (const n of [27, 28, 29, 30]) try {
      if (next) await press('Next level', '(id) => !!window.__riddle && window.__riddle.getState().level.id === id', lv(n).id, 60_000);
      else { const c = web.borns.length; await phone.open(url()); await bothCame(c, 300_000); await onMapOrBack(); await openCard(n); }
      next = false;
      await letsGo(n);
      await shot(`3-level-${n}`);
      if (n === 27) {
        // A reload in the middle of the level.
        const p = await play(27, { upTo: 4 });
        const was = { ...(await session()), store: await store() };
        await reload();
        await letsGo(27).catch(async (e) => { check('a reload in the middle of a level opens it again', false, `${short(e, 300)} ${JSON.stringify(await store())}`); await onMapOrBack().catch(() => undefined); });
        const now = { ...(await session()), store: await store() };
        result.kept.reload = { was, now, p };
        check('a reload in the middle of a level keeps the moves and the stars', now.id === was.id && now.moves === was.moves && starSum(now.store) === starSum(was.store), { was: [was.id, was.moves, starSum(was.store)], now: [now.id, now.moves, starSum(now.store)] });
        await shot('3-level-27-after-reload');
        await aim(true);
      }
      if (n === 28) await leave('a minute in another app', 60_000);
      if (n === 29) await leave('six minutes in another app', 6 * 60_000);
      next = (await win(n, 'first')).fault === null;
    } catch (e) { check(`level ${n}: ran to its end`, false, short(e instanceof Error ? e.stack : e, 500)); }
    await sound('after the win of level 30');
  });
  const LATE = !!ONLY && ONLY.indexOf('3') > 0;
  if (!LATE) await play3();
  /** Safari is left for another app in the middle of the level, and opened again. */
  async function leave(what: string, ms: number) {
    const cur = await session();
    const num = LEVELS.find((l) => l.id === cur.id)!.number;
    await play(num, { upTo: 3 });
    const was = { ...(await session()), store: await store() };
    const c = web.borns.length;
    if (!(await phone.away(ms))) return log(`${what}: not tried in this browser`);
    await js('() => true').catch(() => undefined);
    await sleep(5000);
    const loadedAgain = web.borns.length > c;
    if (loadedAgain) { strays(what); await letsGo(num); }
    const now = { ...(await session()), store: await store() };
    result.kept[what] = { was, now, loadedAgain };
    check(`${what}, in the middle of level ${num}: the moves and the stars are still there`, now.id === was.id && now.moves === was.moves && starSum(now.store) === starSum(was.store), { was: [was.moves, starSum(was.store)], now: [now.moves, starSum(now.store)], loadedAgain });
    await shot(`back-after-${what.replace(/\W+/g, '-')}`);
    await sound(`back after ${what}`);
  }

  await part('4 level-11', async () => {
    await onMapOrBack();
    await openCard(11);
    await letsGo(11);
    await shot('4-level-11');
    await win(11, 'first');
  });

  await part('5 closed', async () => {
    // Safari is closed for good in the middle of a level and opened again: once from the front, once after it was left for another app.
    // The outer page notes something of its own beside it, to tell a frame's storage from a page's.
    for (const way of ['from the front', 'after leaving it']) {
      await onMapOrBack();
      await openCard(29);
      await letsGo(29);
      const p = await play(29, { hints: 'first' });
      await sleep(4000);
      await onMapOrBack();
      await openCard(26);
      await letsGo(26);
      const q = await play(26, { upTo: 3 });
      await top('(w) => { localStorage.setItem("of-the-outer-page", w); return true; }', way);
      await sleep(20_000);
      const was = { ...(await session()), store: await store() };
      const c = web.borns.length;
      if (way !== 'from the front') await phone.away(20_000, false);
      await phone.quit();
      await phone.comeBack();
      let { f } = await bothCame(c, 200_000);
      const byItself = !!f;
      if (!f) { log(`Safari opened again without the page; ${JSON.stringify(await phone.words())}`); await phone.open(url()); ({ f } = await bothCame(c, 300_000)); }
      if (!f) throw new Error('the page did not come back');
      await sleep(8000);
      const now = await store();
      const outer = await top<string | null>('() => localStorage.getItem("of-the-outer-page")');
      await shot(`5-after-closing-${way.replace(/ /g, '-')}`);
      const seen = await said();
      (result.kept.closed ??= []).push({ way, was, now, byItself, outer, seen, borns: web.borns.slice(c), faults: [p.fault, q.fault] });
      check(`Safari closed ${way} and opened again: the unfinished level and the real stars are still there`, now.moves === was.moves && starSum(now) === starSum(was.store), { was: [was.id, was.moves, starSum(was.store)], now: [now.level, now.moves, starSum(now)], theOuterPagesOwnNoteIsKept: outer === way, byItself, shows: seen, faults: [p.fault, q.fault] });
      await onMapOrBack();
      const locked = await js<any>(`() => { const c = Array.from(document.querySelectorAll('button[aria-label^="Level "]')); return { cards: c.length, locked: c.filter((b) => /locked/i.test(b.getAttribute('aria-label')) || b.disabled).length }; }`);
      check('and all levels are open', locked.cards === 35 && locked.locked === 0, locked);
      await aim(true);
    }
  });

  await part('6 sitting', async () => {
    // Every level opened in one sitting, in one page that is never loaded again.
    await onMapOrBack();
    const c = web.borns.length;
    const t = Date.now();
    log(`memory at the start: ${await mem()}`);
    let opened = 0;
    for (let round = 1; round <= 2; round++)
      for (let n = 1; n <= 35; n++) {
        if (left() < 25 * 60_000 || Date.now() - t > Number(args.sitting ?? 55) * 60_000) { log(`the sitting ends for lack of time, at level ${n} of round ${round}`); round = 9; break; }
        const at = Date.now();
        const r: any = { round, level: n };
        try {
          r.cardMs = (await openCard(n)).ms;
          await letsGo(n);
          r.openMs = Date.now() - at;
          r.card = await faultCard();
          if (round === 1) await shot(`6-level-${String(n).padStart(2, '0')}`);
          await backToMap();
          opened++;
        } catch (e) {
          r.fault = short(e, 400);
          await shot(`6-fault-level-${n}`);
          log(`level ${n}: ${r.fault}; ${JSON.stringify(await said())}; ${JSON.stringify(await phone.words().catch(() => []))}`);
          await onMapOrBack().catch(() => undefined);
        }
        r.errors = (await errors('frame')).filter((e) => !/ResizeObserver/.test(e));
        r.lost = (await js<any[]>('() => window.__qa.ev.filter((e) => /webgl/.test(e[0]))').catch(() => [])).length;
        r.cameByItself = strays(`sitting, level ${n}`);
        r.memory = await mem();
        result.sitting.push(r);
        log(`sitting ${JSON.stringify(r)}`);
        save();
      }
    check('many levels opened in one sitting: no load by itself, no fault', result.sitting.every((r: any) => !r.fault && !r.card && !r.cameByItself) && web.borns.length === c, { opened, tried: result.sitting.length, faults: result.sitting.filter((r: any) => r.fault || r.card || r.cameByItself).map((r: any) => [r.level, r.fault ?? r.card ?? 'loaded by itself']) });
    await sound('at the end of the sitting');
  });

  const midLevel = async (n: number, upTo: number) => { await onMapOrBack(); await onMap(); await openCard(n); await letsGo(n); await play(n, { upTo }); await sleep(2500); return { ...(await session()), store: await store() }; };

  await part('7 storage-process', async () => {
    if (!SAFARI) return log('only in the simulator');
    const was = await midLevel(29, 3);
    const nets = (await phone.procs()).filter((p) => p.what === 'Networking');
    log(`network processes of the simulator: ${JSON.stringify(nets)}`);
    if (nets.length !== 1) return log('not told apart: nothing ended');
    process.kill(nets[0].pid, 'SIGKILL');
    await sleep(6000);
    const c = web.borns.length;
    const after = { ...(await session().catch(() => null)), store: await store().catch(() => null) };
    log(`network process ended: was ${JSON.stringify([was.moves, starSum(was.store), was.store.moves])}; the page now ${JSON.stringify([after.moves, starSum(after.store), after.store?.moves])}; processes ${await mem()}`);
    const p = await play(29, { upTo: 5 });
    await sleep(2500);
    if (web.borns.length > c) { log(`THE PAGE CAME ANEW after its network process ended: ${JSON.stringify(web.borns.slice(c))}`); await letsGo(29).catch((e) => log(short(e, 200))); }
    const later = { ...(await session()), store: await store() };
    await reload();
    await sleep(8000);
    const reloaded = await store();
    result.kept.storageProcess = { was, after, p, later, reloaded, cameByItself: web.borns.length - c - 2 };
    check("Safari's network process ended in the middle of a level: played on, and a reload brings the moves back", !p.fault && reloaded.moves === later.moves, { stars: [starSum(was.store), starSum(after.store), starSum(later.store), starSum(reloaded)], moves: [was.moves, after.store?.moves, later.moves, reloaded.moves] });
    await shot('7-after-the-network-process-ended');
  });

  await part('8 page-process', async () => {
    if (!SAFARI) return log('only in the simulator');
    for (let k = 1; k <= 2; k++) {
      const was = await midLevel(29, 2 + k);
      const pages = (await phone.procs()).filter((p) => p.what === 'WebContent').sort((a, b) => b.mb - a.mb);
      log(`page processes: ${JSON.stringify(pages)}`);
      if (!pages.length) return;
      const c = web.borns.length;
      process.kill(pages[0].pid, 'SIGKILL');
      let { f } = await bothCame(c, 300_000);
      const byItself = !!f;
      await shot(`8-page-process-ended-${k}`);
      const words = await phone.words();
      if (!f) { await phone.open(url()); ({ f } = await bothCame(c, 300_000)); }
      await sleep(8000);
      const now = await store();
      result.kept[`pageProcess${k}`] = { was, now, byItself, words };
      check(`the page's process ended in the middle of a level, as when memory is short (${k}): the moves and stars are there once the page is back`, now.moves === was.moves && starSum(now) === starSum(was.store), { byItself, was: [was.moves, starSum(was.store)], now: [now.moves, starSum(now)], safariSays: words.filter((w) => /problem|reload|again/i.test(w)) });
      await shot(`8-page-back-${k}`);
      await onMapOrBack();
      await aim(true);
    }
  });

  if (LATE) await play3();
  log(`touches on buttons: ${JSON.stringify(result.presses)}`);
  result.withoutPass = web.withoutPass.slice(0, 20);
  save();
  const bad = result.checks.filter((c: any) => !c.ok);
  log(`done: ${result.checks.length - bad.length} of ${result.checks.length} checks passed${bad.length ? `; not: ${bad.map((b: any) => b.what).join(' | ')}` : ''}`);
  await phone.end();
}
await main().then(() => 0, (e) => { log(`BROKE OFF: ${short(e instanceof Error ? e.stack : e, 1500)}`); save(); process.exitCode ||= 1; });
process.exit();
