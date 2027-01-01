/**
 * TEST ONLY, never for merging (task NCWWf). The game played the way a newcomer plays it, on a phone held upright, in Mobile Safari with its own
 * bars on a simulated iPhone: levels opened by touching their cards on the map, wrong moves, touches that the game refuses, a lost level with its
 * loss card, Undo, Redo, Restart, Hint, "Back to levels", a reload in the middle of a level, the win and "Next level".
 * Made from run.ts (task WCafr): every touch is XCTest's, the repository's own tap players say where to touch, and the page writes down what got it.
 *
 *   tsx e2e/upall/newcomer.ts --browser safari|chromium --sites DIR --out DIR --plan newcomer|open --levels 1,2,... [--trials N] [--trials-first N]
 *        [--key F --cert F --caps JSON] [--size 375x549] [--minutes N] [--prefix se] [--port N] [--plant NAME] [--sideways yes]
 *
 *   --plan newcomer: nothing saved, no ?all: a first visit, one level after the other.   --plan open: every level open, chosen from the map.
 *   --loss-max N: levels are lost on purpose where that takes at most N moves (12).
 *   --endless N: after the levels, Endless Jugs (task 89joR): N riddles in a row, back to the map, and in again.
 *   --trials N: after the levels, N times a fresh load of the map and one touch on level 1's card.
 *   --plant: a fault put into the page on purpose, to see that the test notices it.
 */
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { solve } from '../../packages/engine/src/solver';
import { starsFor } from '../../packages/engine/src/stars';
import { READ_SCENE, TapFault, Taps, waitCameraStill, waitIdle, type TapRecord, type Target, type Vec3 } from '../taps/harness';
import { PLAYERS } from '../taps/players';
import { makeRules } from '../../levels/03-two-jugs/src/rules';
import { LocatorLike, PageLike } from './pagelike';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone, type Point } from './phone';
import { LAB, MOMENTS, POWS, RINGS, STEPS, SWAP, VIEWS, type Cam } from './lab';
import { BUTTONS, SAW, TITLE, WATCH_GAME } from './watch';
import { CLOCK, COST, LOSE, RATE, SWEEP } from './water';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', T0 = Date.now(), LIMIT = Number(args.minutes ?? 150) * 60_000, PRE = args.prefix ?? 'se';
const SPOTS = 7;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-run-log.txt`), line + '\n'); };
const short = (e: unknown, n = 600) => String(e instanceof Error ? e.message : e).slice(0, n);
const r1 = (n: number) => Math.round(n * 10) / 10;
const result: any = { plays: [], cards: [] };
/** Faults put into the page on purpose, to see that this test notices them. Never used for a play that counts. */
const PLANTS: Record<string, string> = {
  // Undo on the loss card does nothing.
  'dead-undo': `addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[role=dialog] button'); if (b && b.textContent === 'Undo') { e.stopImmediatePropagation(); e.preventDefault(); } }, true);`,
  // The moves of an unfinished level are lost with the page.
  'lost-moves': `addEventListener('pagehide', () => localStorage.removeItem('riddle-games:level:v1'));`,
  // The first tap on a card of the map after a load does nothing.
  'dead-first-card': `{ let once = false; addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (!once && b && /^Level \\d+:/.test(b.getAttribute('aria-label') || '')) { once = true; e.stopImmediatePropagation(); e.preventDefault(); } }, true); }`,
  // "Next level" does nothing.
  'dead-next': `addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b && b.textContent === 'Next level') { e.stopImmediatePropagation(); e.preventDefault(); } }, true);`,
  // "Next riddle" of Endless Jugs does nothing.
  'dead-next-riddle': `addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b && b.textContent === 'Next riddle') { e.stopImmediatePropagation(); e.preventDefault(); } }, true);`,
  // Endless Jugs writes over the stars of the levels.
  'endless-takes-stars': `addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b && b.textContent === 'Next riddle') localStorage.setItem('riddle-games:progress:v1', '{"stars":{}}'); }, true);`,
  // Leaving Endless Jugs puts the sound back on.
  'endless-forgets-sound': `addEventListener('hashchange', (e) => { if (/endless/.test(e.oldURL)) localStorage.setItem('riddle-games:settings:v1', '{"quality":"low","sound":true,"music":true}'); });`,
  // The run of Endless Jugs counts nothing.
  'endless-counts-wrong': `setInterval(() => { document.querySelectorAll('[role=dialog] p').forEach((p) => { if (/solved this visit/.test(p.textContent) && !/^.{0,3}1 riddle /.test(p.textContent)) p.textContent = '1 riddle solved this visit, 2 stars.'; }); }, 50);`,
  // Undo does nothing while a riddle or level is played.
  'dead-undo-bar': `addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b && b.getAttribute('aria-label') === 'Undo') { e.stopImmediatePropagation(); e.preventDefault(); } }, true);`,
  // The stars of a win are not kept.
  'lost-stars': `{ const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { return set.call(this, k, k === 'riddle-games:progress:v1' ? '{"stars":{}}' : v); }; }`,
};
const save = () => writeFileSync(join(out, `${PRE}-result.json`), JSON.stringify(result));
const EARLY = `${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', args.fps ?? '6')};(${READ_SCENE.toString()})();(${WATCH_GAME})();${PLANTS[args.plant] ?? ''}`;
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const HOST = TLS && SAFARI ? 'play.all-levels.test' : '127.0.0.1';
const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log, { width: +(args.size ?? '375x549').split('x')[0], height: +(args.size ?? '375x549').split('x')[1] });
let site!: Site;
const js = <T>(src: string, arg?: unknown) => site.run<T>(src, arg);
const wait = async (what: string, src: string, ms: number, arg?: unknown) => {
  for (const from = Date.now(); ; await sleep(200)) {
    if (await js<boolean>(src, arg).catch((e) => { if (e instanceof PageGone) throw e; return false; })) return;
    if (Date.now() - from > ms) throw new Error(`not seen in ${ms / 1000} s: ${what}; the page says ${await js<string>('() => location.href + " " + document.body.innerText.replace(/\\s+/g, " ").slice(0, 200)').catch((e) => short(e, 200))}`);
  }
};
/**
 * Draws the open level's scene once more into a buffer of its own every 400 ms and counts the pixels that are no number or endless
 * (half floats whose exponent is all ones). The first time there are any, it hides the drawn things one by one to find which one makes them.
 */
const WATCH = `() => {
  const st = window.__taps.three(), gl = st.gl, log = { looks: 0, bad: [], who: null, target: null, err: null }, t0 = performance.now();
  let Target = null;
  const real = gl.setRenderTarget;
  gl.setRenderTarget = function (t, ...r) { if (t && t.isWebGLRenderTarget && t.texture.type === 1016 && !Target) Target = t; return real.call(this, t, ...r); };
  let mine = null, px = null;
  const look = () => {
    const was = gl.getRenderTarget(), auto = gl.autoClear;
    gl.autoClear = true;
    real.call(gl, mine); gl.render(st.scene, st.camera);
    gl.readRenderTargetPixels(mine, 0, 0, mine.width, mine.height, px);
    real.call(gl, was); gl.autoClear = auto;
    let n = 0, at = null;
    for (let i = 0; i < px.length; i++) if ((px[i] & 0x7c00) === 0x7c00) { n++; at ??= [(i >> 2) % mine.width, Math.floor((i >> 2) / mine.width), i & 3, px[i] & 0x3ff ? 'NaN' : 'Inf']; }
    return { n, at };
  };
  const id = setInterval(() => {
    try {
      if (!Target) return;
      if (!mine) { mine = new Target.constructor(Target.width, Target.height, { type: 1016, depthBuffer: true }); px = new Uint16Array(mine.width * mine.height * 4); log.target = [mine.width, mine.height]; }
      const r = look(); log.looks++;
      if (window.__plantNaN && log.looks === 2) st.scene.traverseVisible((o) => { if (!log.planted && o.isInstancedMesh && o.material.emissive) { o.material.emissiveIntensity = NaN; log.planted = o.geometry.type + ' ' + o.count; } });
      if (!r.n) return;
      log.bad.push([Math.round(performance.now() - t0), r.n, r.at]);
      if (log.who || window.__noWho) return;
      log.who = [];
      const things = []; st.scene.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isSprite || o.isLine) things.push(o); });
      const end = performance.now() + 25000;
      for (const o of things) {
        if (performance.now() > end) { log.who.push('time up'); break; }
        o.visible = false; const n = look().n; o.visible = true;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (n < r.n) log.who.push({ left: n, type: o.type, count: o.count, geometry: o.geometry?.type, material: m?.type, color: m?.color?.getHexString?.(), at: o.getWorldPosition(o.position.clone()).toArray().map((v) => +v.toFixed(2)), shader: (m?.fragmentShader ?? '').slice(0, 160) });
      }
    } catch (e) { log.err = String(e && e.stack || e).slice(0, 400); }
  }, 400);
  window.__watch = { log, stop() { clearInterval(id); gl.setRenderTarget = real; mine?.dispose(); } };
}`;
const shot = async (name: string) => { await phone.shot(join(shots, `${PRE}-${name}`)).catch((e) => log(`picture ${name} failed: ${short(e, 200)}`)); };

// ---- touches
let off = { x: 0, y: 0 };
/** Finds where the page lies on the screen: a clear sheet in the page is touched, which presses nothing of the game. */
async function aim(): Promise<string> {
  let said = '';
  for (let n = 1; n <= 6; n++) {
    const win = await phone.screen();
    await js(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); return true; }`);
    const pts: Point[] = [[0.3, 0.4], [0.7, 0.62]].map(([a, b]) => ({ x: Math.round(win.width * a), y: Math.round(win.height * b) }));
    const seen: Point[] = [];
    for (const p of pts) {
      await js('() => { window.__qa.ev.length = 0; return true; }');
      await phone.tap(p);
      let t: Point | null = null;
      for (let i = 0; i < 25 && !t; i++) { await sleep(200); t = await js<Point | null>(`() => { const e = window.__qa.ev.find((q) => q.type === 'touchstart'); return e ? { x: e.x, y: e.y } : null; }`); }
      seen.push(t ?? { x: NaN, y: NaN });
    }
    await sleep(500);
    await js(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); window.__qa.ev.length = 0; return true; }`);
    const dx = pts.map((p, i) => p.x - seen[i].x), dy = pts.map((p, i) => p.y - seen[i].y);
    const err = Math.max(...dx.map((d) => Math.abs(d - dx[0])), ...dy.map((d) => Math.abs(d - dy[0])));
    said = `screen ${win.width}x${win.height}, page ${await js<string>('() => window.__qa.size()')} from ${dx[0]},${dy[0]} of the screen, error ${err} pt${n > 1 ? ` (at try ${n})` : ''}`;
    if (err < 2) { off = { x: dx[0], y: dy[0] }; return said; }
    log(`aim, try ${n}: ${said}`);
    await sleep(4000);
  }
  throw new Error(`touches do not land where sent: ${said}`);
}
interface Ev { type: string; t: number; x: number; y: number; on: string }
/** One touch at a point of the page, and what the page got of it. */
async function touch(p: Point): Promise<Ev[]> {
  await js('() => { window.__qa.ev.length = 0; return true; }');
  await phone.tap({ x: p.x + off.x, y: p.y + off.y });
  for (let i = 0; i < 40; i++) { const e = await js<Ev[]>('() => window.__qa.ev.slice()'); if (e.some((q) => q.type === 'touchend' || q.type === 'touchcancel')) break; await sleep(100); }
  await sleep(450);
  return js<Ev[]>('() => window.__qa.ev.slice()');
}
const brief = (e: Ev[]) => e.filter((q) => ['touchstart', 'touchend', 'touchcancel', 'click'].includes(q.type)).map((q) => `${q.type} ${q.x},${q.y} on ${q.on}`).join('; ') || 'nothing';

let rec: any, side = false;
class Stuck extends Error {}
/** Pieces whose middle got a touch in an earlier try and did nothing: the next try starts at another spot. */
let shift: Record<string, number> = {};

interface Survey { inside: boolean; top: string; label: string | null; isButton: boolean; hit: TapRecord['firstHit']; hitsIt: boolean; part: number; size: number; toPage: number; toOther: number; free: Point[] }
interface Aim { uuid: string | null; again(): Promise<Point> }

class PhoneTaps extends Taps {
  private aim: Aim | null = null;
  key = '';
  constructor(readonly p: PageLike, level: LevelCase, size: { width: number; height: number }, readonly turned: () => Promise<boolean>) { super(p as any, level, size); }
  private piece(t: Target, f: (t: Target) => Promise<Point> | Point): Aim {
    return { uuid: t.uuid, again: async () => { const now = (await this.targets()).find((q) => q.uuid === t.uuid); if (!now) throw new Error('the piece is gone'); return f(now); } };
  }
  override async tapTarget(t: Target, what: string) { this.aim = this.piece(t, (q) => this.middleOf(q)); return this.tapAt(this.middleOf(t), what); }
  override async tapClear(t: Target, what: string) { this.aim = this.piece(t, (q) => this.clearMiddleOf(q)); return this.tapAt(await this.clearMiddleOf(t), what); }
  override async tapVisible(t: Target, what: string) { const at = await this.visibleMiddleOf(t, what); this.aim = this.piece(t, (q) => this.visibleMiddleOf(q, what)); return this.tapAt(at, what); }
  override async tapWorld(w: Vec3, what: string) { this.aim = { uuid: null, again: () => this.screenOf(w) }; return this.tapAt(await this.screenOf(w), what); }

  private note(o: any) { const t = { step: this.step, ...o, side: side || undefined }; rec.touches.push(t); return t; }
  private async movesNow() { return (await this.snapshot()).moves.length; }
  /** No spot works. Turned sideways once, as a player would; then the same piece again. */
  private async stuck(what: string, why: string): Promise<void> {
    const w = `${what}, move ${this.step}: ${why}`;
    log(`   STUCK ${side ? 'SIDEWAYS TOO' : 'UPRIGHT'} at ${w}`);
    rec.stuck.push({ side, step: this.step, what, why });
    const mine = rec.touches.filter((t: any) => t.step === this.step && t.what === what && t.at).slice(-SPOTS).map((t: any) => t.at);
    await js(`(a) => { const d = document.createElement('div'); d.id = '__marks'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none'; d.innerHTML = a.map((p) => '<div style="position:absolute;left:' + (p[0] - 5) + 'px;top:' + (p[1] - 5) + 'px;width:10px;height:10px;border-radius:9px;border:2px solid #f0f;box-sizing:border-box"></div>').join(''); document.body.appendChild(d); return true; }`, mine);
    await sleep(700); await shot(`${rec.play}-stuck${side ? '-sideways' : ''}-touches-marked`);
    await js(`() => { document.querySelectorAll('#__marks').forEach((d) => d.remove()); return true; }`);
    save();
    if (side || !(await this.turned())) throw new Stuck(w);
  }

  override async tapAt(at: Point, what: string): Promise<TapRecord> {
    const aim: Aim = this.aim ?? { uuid: null, again: async () => at };
    this.aim = null;
    this.key = `${this.step}|${what}`;
    let k = shift[this.key] ?? 0, misses = 0;
    for (;;) {
      const s = await js<Survey>('(a) => window.__qa.survey(a)', { ...at, uuid: aim.uuid });
      const p = k === 0 ? at : s.free[k - 1];
      if (k >= SPOTS || !p) {
        // A piece quite covered by name labels is touched on its own label, as a player would.
        if (s.label && !s.free.length) { const own = what.replace(/ \(.*/, ''); const l = this.p.getByRole('button', { name: own }); if (await l.boundingBox()) { await this.tapButton(l as any, `${what}'s name label`); return this.log[this.log.length - 1]; } }
        await this.stuck(what, `${misses} touches lost, ${s.free.length} free spots seen, ${s.part}% of it free, its middle under ${s.top}`);
        at = await aim.again(); k = 0; misses = 0; continue;
      }
      const base = { what, spot: k === 0 ? 'middle' : `free spot ${k}`, at: [r1(p.x), r1(p.y)], onTop: k === 0 ? s.top : 'scene', freePercent: s.part, size: s.size, toPage: s.toPage, toOther: s.toOther, hitsIt: s.hitsIt };
      if (k === 0 && s.top !== 'scene') {
        const own = !!s.label && s.label.toLowerCase().startsWith(what.replace(/ \(.*/, '').toLowerCase());
        // On another's label, on a button or outside the page nobody touches for this piece: the part that shows is next.
        if (!s.inside || (s.isButton && !own)) { this.note({ ...base, sent: false, did: `not sent: under ${s.top}` }); log(`   move ${this.step}: the middle of ${what} lies under ${s.top}, ${s.part}% free`); k++; continue; }
      }
      const was = await this.movesNow();
      const got = await touch(p), t = this.note({ ...base, sent: true, got: brief(got) });
      const start = got.find((e) => e.type === 'touchstart'), click = got.find((e) => e.type === 'click');
      const fine = (e?: Ev) => !e || e.on === 'scene' || e.on.startsWith('name label') || e.on === 'page';
      this.log.push({ step: this.step, what, kind: 'tap', at: p, onTop: s.top, firstHit: s.hit });
      if (start && fine(start) && fine(click)) { t.did = 'reached the scene'; return this.log[this.log.length - 1]; }
      misses++; rec.lost++;
      t.did = start ? `LOST: taken by ${!fine(start) ? start.on : click!.on}` : 'LOST: the page got no touch';
      log(`   LOST TOUCH ${JSON.stringify(t)}`);
      if ((await this.movesNow()) !== was) throw new TapFault('wrong-move', this.step, `the touch for ${what} pressed something else and changed the moves: ${t.did}`);
      if (start || misses > 2) k++;
      if (k >= SPOTS || !s.free.length) continue;
      at = await aim.again();
    }
  }

  override async tapButton(button: any, what: string, timeout = 90_000): Promise<void> {
    const q = (button as LocatorLike).q;
    try { await button.waitFor({ state: 'visible', timeout }); } catch (e) { if (e instanceof PageGone) throw e; throw new TapFault('no-response', this.step, `${what} did not show`); }
    let was = '';
    for (const end = Date.now() + 15_000; Date.now() < end; await sleep(150)) { const b = await button.boundingBox(), now = b ? `${Math.round(b.x + b.width / 2)},${Math.round(b.y + b.height / 2)}` : ''; if (now && now === was) break; was = now; }
    for (let k = 0, misses = 0; ; ) {
      const s = await js<any>('(a) => window.__qa.surveyButton(a)', q);
      if (!s) throw new TapFault('no-response', this.step, `${what} went away`);
      const p = k === 0 ? s.mid : s.free[k - 1];
      if (k >= SPOTS || !p) { await this.stuck(what, `${misses} touches lost, ${s.part}% of the button free, its middle under ${s.top}`); k = 0; misses = 0; continue; }
      const base = { what, button: true, spot: k === 0 ? 'middle' : `free spot ${k}`, at: [r1(p.x), r1(p.y)], onTop: k === 0 ? s.top : s.name, freePercent: s.part, box: s.box };
      if (k === 0 && !s.own && /^(button|name label)/.test(s.top)) { this.note({ ...base, sent: false, did: `not sent: under ${s.top}` }); log(`   move ${this.step}: the middle of ${what} lies under ${s.top}, ${s.part}% free`); k++; continue; }
      const before = await this.movesNow();
      const got = await touch(p), t = this.note({ ...base, sent: true, got: brief(got) });
      const start = got.find((e) => e.type === 'touchstart'), click = got.find((e) => e.type === 'click');
      this.log.push({ step: this.step, what, kind: 'button', at: p, onTop: 'button', firstHit: null });
      if (start?.on === s.name && (!click || click.on === s.name) && click) { t.did = 'pressed'; return; }
      if ((await this.movesNow()) !== before && start?.on === s.name) { t.did = 'pressed'; return; }
      misses++; rec.lost++;
      t.did = !start ? 'LOST: the page got no touch' : start.on !== s.name ? `LOST: taken by ${start.on}` : click ? `LOST: the click went to ${click.on}` : 'LOST: a touch without a click';
      log(`   LOST TOUCH ${JSON.stringify(t)}`);
      if (start || misses > 2) k++;
    }
  }
}

class Fault extends Error {}
/** A thing of the game that did not come out as it should. The play goes on where it can. */
const fault = async (what: string, more: any = {}) => {
  const f = { play: rec?.play, phase, what, ...more };
  (result.faults ??= []).push(f); rec?.faults?.push(f);
  log(`   FAULT ${JSON.stringify(f).slice(0, 1200)}`);
  await shot(`${rec?.play ?? 'map'}-fault-${result.faults.length}`);
  save();
};
let phase = '';
let port = Number(args.port ?? 8765), opened = false;
const PLAN = args.plan ?? 'open', QUERY = PLAN === 'newcomer' ? '?debug' : '?all&debug';
const EXIT_WAIT = 25_000;

async function newSite(where: string) {
  const last = site;
  site = new Site(resolve(args.sites, where), HOST, port++, TLS, EARLY);
  const url = `${site.url}/${QUERY}`;
  if (opened) await last.run('(u) => { setTimeout(() => { location.href = u; }, 60); return true; }', url, 60_000).catch((e) => log(`   ${short(e, 200)}`));
  else await phone.open(url);
  let b = await site.came(0, opened ? 120_000 : 240_000);
  if (!b) { log(`the page did not come; screen ${JSON.stringify(await phone.words().catch(() => []))}`); await phone.open(url); b = await site.came(0, 240_000); }
  if (!b) throw new Error('Safari never showed the page');
  opened = true;
  return b;
}
/** A new load of the page, by the page itself: a reload, or another address of the same website. */
async function load(to: string | null) {
  const n = site.borns.length;
  const errs = await js<string[]>('() => window.__qa.errors').catch(() => []);
  if (errs.length) (result.errors ??= []).push({ at: rec?.play, phase, errs });
  await site.run('(u) => { setTimeout(() => { if (u == null) location.reload(); else location.href = u; }, 60); return true; }', to, 60_000).catch((e) => log(`   ${short(e, 200)}`));
  const b = await site.came(n, 180_000);
  if (!b) throw new Error('the page did not come back after the load');
  return b;
}

interface Now { id: string; kind: string; moves: number; future: number; hints: number; busy: boolean; ended: boolean; key: string; hash: string; saved: string | null; stars: Record<string, number> }
const now = () => js<Now>(`() => { const s = window.__riddle.getState(); let st = {}; try { st = JSON.parse(localStorage.getItem('riddle-games:progress:v1') || '{}').stars || {}; } catch (e) {} return { id: s.level.id, kind: s.status.kind, moves: s.moves.length, future: s.future.length, hints: s.hintsUsed, busy: s.busy, ended: s.ended, key: s.level.rules.key(s.history[s.history.length - 1]), hash: location.hash, saved: localStorage.getItem('riddle-games:level:v1'), stars: st }; }`);
const ON_MAP = `() => !!window.__qa.find({ role: 'button', name: 'About and settings' })`;
const all = (e: Ev[]) => e.map((q) => `${q.type}@${q.t - e[0].t}`).join(' ');

const ENDLESS = 'endless-jugs';
const hashOf = (l: LevelCase) => (l.id === ENDLESS ? '#/endless' : `#/level/${l.id}`);
/** One touch on a level's card on the map, and up to three more while nothing opens. Every one is written down. */
async function tapCard(level: LevelCase, how: any = {}): Promise<{ opened: boolean; touches: number }> {
  const q = { role: 'button', name: level.id === ENDLESS ? 'Endless Jugs:' : `Level ${level.number}:` };
  const sizes = await js<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })');
  const box = () => js<{ x: number; y: number; w: number; h: number; seen: number } | null>(`(q) => { const e = window.__qa.find(q); if (!e) return null; const r = e.getBoundingClientRect(); let o = 1; for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return { x: r.x, y: r.y, w: r.width, h: r.height, seen: o }; }`, q);
  // A page of 500 points or lower has the map that runs from left to right: a script brings the card into view there.
  if (sizes.h <= 500) { await js('(q) => { const e = window.__qa.find(q); if (e) e.scrollIntoView({ block: "center", inline: "center" }); return true; }', q); await sleep(900); }
  // To the card by a finger's swipes, as a player goes; far down the map a script does the last part.
  let b = await box();
  for (let n = 0; b; n++) {
    const c = b.y + b.h / 2;
    if (sizes.h <= 500 || (c > 75 && c < sizes.h - 45)) break;
    if (n >= 5) { await js('(q) => { window.__qa.find(q).scrollIntoView({ block: "center" }); return true; }', q); await sleep(800); b = await box(); if (n > 7) throw new Error(`card ${level.number} never came into view`); continue; }
    const up = c > sizes.h / 2, x = sizes.w / 2, far = Math.min(sizes.h - 150, Math.abs(c - sizes.h / 2) + 20);
    const from = { x: x + off.x, y: (up ? sizes.h - 60 : 70) + off.y }, to = { x: x + off.x, y: from.y + (up ? -far : far) };
    await phone.drag(from, to); result.swipes = (result.swipes ?? 0) + 1;
    let was = -1e9; for (let i = 0; i < 20; i++) { await sleep(300); b = await box(); if (!b || Math.abs(b.y - was) < 0.5) break; was = b.y; }
    if (!(await js<boolean>(ON_MAP))) { await fault('a swipe on the map opened something'); return { opened: false, touches: 0 }; }
  }
  if (!b) throw new Error(`no card for level ${level.number} on the map`);
  if (!how.atOnce) { let was = ''; for (let i = 0; i < 40; i++) { b = (await box())!; const s = `${Math.round(b.y)},${b.seen.toFixed(2)}`; if (b.seen > 0.98 && s === was) break; was = s; await sleep(150); } }
  for (let k = 1; k <= 4; k++) {
    b = (await box())!;
    const p = { x: b.x + b.w * (how.fx ?? 0.5), y: b.y + b.h * (how.fy ?? 0.5) };
    const before = await js<any>(`(a) => { const el = document.elementFromPoint(a.p.x, a.p.y), c = el && el.closest('button'), f = performance.getEntriesByName('first-contentful-paint')[0]; return { age: Math.round(performance.now()), paint: f ? Math.round(f.startTime) : null, under: c ? c.getAttribute('aria-label') : el && el.tagName, hash: location.hash }; }`, { p });
    const sentAt = new Date().toISOString().slice(11, 23), got = await touch(p);
    let open = false;
    for (const end = Date.now() + EXIT_WAIT; Date.now() < end && !open; await sleep(150)) open = await js<boolean>('(h) => location.hash === h', hashOf(level));
    const has = (t: string) => got.some((e) => e.type === t);
    const click = got.find((e) => e.type === 'click');
    const verdict = open ? 'opened' : click ? 'CLICK CAME, NOTHING OPENED' : !has('touchstart') ? 'the page got no touch' : has('touchcancel') || has('pointercancel') ? 'the system cancelled the touch' : has('mousemove') || has('mouseover') ? 'a touch and a hover, no click' : 'a touch without a click';
    const start = got.find((e) => e.type === 'touchstart'), finish = got.find((e) => e.type === 'touchend');
    const c = { card: level.id === ENDLESS ? 'Endless Jugs' : level.number, touch: k, first: k === 1, ...how, at: [r1(p.x), r1(p.y)], box: [b.x, b.y, b.w, b.h].map(Math.round), seen: +b.seen.toFixed(2), age: before.age, paint: before.paint, under: before.under, held: start && finish ? finish.t - start.t : null, clickAfter: finish && click ? click.t - finish.t : null, verdict, events: all(got), clock: sentAt };
    result.cards.push(c);
    if (k > 1 || !open) { log(`   CARD ${JSON.stringify(c)}`); if (!open) await shot(`card-${result.cards.length}-shut`); }
    if (open) return { opened: true, touches: k };
  }
  return { opened: false, touches: 4 };
}

/** The level's screen is up, by whichever way: its rules card is closed by a touch on "Let's go!", and the scene stands still. */
async function letsGo(taps: PhoneTaps, level: LevelCase) {
  await wait(`level ${level.id}`, '(a) => !!window.__riddle && window.__riddle.getState().level.id === a.id && window.__riddle.getState().level.number === a.n && location.hash === a.h', 240_000, { id: level.id, n: level.number, h: hashOf(level) });
  await wait('the scene', `() => !!(window.__taps && window.__taps.ready()) && !document.querySelector('[role=status][aria-label="Loading level"]') && !!window.__qa.find({ role: 'button', name: "Let's go" })`, 240_000);
  await sleep(600);
  await press(taps, "Let's go", '"Let\'s go!"', `() => !window.__qa.find({ role: 'button', name: "Let's go" })`);
  await waitCameraStill(taps.page as any, 900, 240_000);
  await waitIdle(taps.page as any, 240_000);
}
/** A touch on a button of the page, then the thing it should bring. A touch that brings nothing is a fault, and the button is touched once more. */
async function press(taps: PhoneTaps, name: string, what: string, want: string, arg?: unknown, ms = EXIT_WAIT) {
  for (let k = 1; ; k++) {
    await taps.tapButton((taps.page as unknown as PageLike).getByRole('button', { name }) as any, what);
    const ok = await wait(what, want, ms, arg).then(() => true, (e) => { if (e instanceof PageGone) throw e; return false; });
    if (ok) return;
    await fault(`${what} was pressed and did nothing (touch ${k})`, { now: await now().catch(() => null), got: rec.touches.at(-1)?.got });
    if (k >= 3) throw new Fault(`${what} does nothing`);
  }
}
const player = (level: LevelCase) => PLAYERS[level.id === ENDLESS ? 'two-jugs' : level.id];
/** One move of the level by touch, and the check that the game played just that. */
async function move(taps: PhoneTaps, level: LevelCase, m: any) {
  const before = await taps.snapshot();
  taps.step = before.moves.length + 1;
  await player(level).move(taps, m, before.state, before.moves.length);
  const n = before.moves.length + 1;
  try { await taps.page.waitForFunction((k: any) => (window as any).__riddle.getState().moves.length >= k, n, { timeout: 40_000 }); } catch (e) { if (e instanceof PageGone) throw e; throw new TapFault('no-move', n, `no move followed the touches for ${JSON.stringify(m)}; ${taps.lastTouch()}`); }
  const after = await (taps.page as unknown as PageLike).evaluate<any>(([prev, want]: any) => { const s = (window as any).__riddle.getState(), r = s.level.rules; return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: r.key(s.history[s.history.length - 1]) === r.key(r.apply(prev, want)), kind: s.status.kind }; }, [before.state, m]);
  if (after.count !== n || !after.same) throw new TapFault('wrong-move', n, `aimed at ${JSON.stringify(m)}, the game played ${JSON.stringify(after.played)}, ${after.count} moves; ${taps.lastTouch()}`);
  rec.moved = (rec.moved ?? 0) + 1;
  if (after.kind === 'playing') await waitIdle(taps.page as any, 240_000);
  return after.kind as string;
}
const DIALOG = `(t) => !!window.__qa.find({ role: 'heading', name: t })`;
/** What must be so after a press; what isn't is a fault, and the play goes on. */
async function must(what: string, want: Partial<Now>) {
  let n = await now();
  for (let i = 0; i < 25 && Object.entries(want).some(([k, v]) => (n as any)[k] !== v); i++) { await sleep(200); n = await now(); }
  const bad = Object.entries(want).filter(([k, v]) => (n as any)[k] !== v).map(([k, v]) => `${k} is ${JSON.stringify((n as any)[k])}, not ${JSON.stringify(v)}`);
  if (bad.length) await fault(`${what}: ${bad.join('; ')}`);
  rec.checks++;
  return n;
}
/** Figures' levels: touches on figures that make no move by themselves. */
const FIDDLE = [1, 2, 5, 6, 7, 9, 11];
/** Levels whose player only taps, so that a move which the rules refuse can be tried by touch. */
const REFUSE = [4, 10, 13, 16, 19, 20, 21, 23, 25, 28, 29, 30, 34, 35];

/** Moves that are fine elsewhere in the level and not here. */
function refusedMoves(rules: any, state: any): any[] {
  const here = new Set(rules.legalMoves(state).map((m: any) => JSON.stringify(m))), seen = new Set([rules.key(state)]), out: any[] = [];
  let layer = [state];
  for (let d = 0; d < 7 && out.length < 40; d++) {
    const next: any[] = [];
    for (const s of layer) for (const m of rules.legalMoves(s)) {
      const j = JSON.stringify(m);
      if (!here.has(j)) { here.add(j); out.push(m); }
      const a = rules.apply(s, m), k = rules.key(a);
      if (!seen.has(k) && seen.size < 6000 && rules.status(a).kind === 'playing') { seen.add(k); next.push(a); }
    }
    layer = next;
  }
  return out;
}

/** The whole newcomer's play of one level. It is on the screen already, with its rules card up. */
async function newcomer(level: LevelCase, taps: PhoneTaps, rules: any) {
  const best = level.moves.length, start = rules.key(rules.initialState), from = Date.now();
  const say = (s: string) => log(`   ${phase}: ${s} (${Math.round((Date.now() - from) / 1000)} s)`);
  const done = (p: string) => { rec.phases.push(p); };
  phase = 'open';
  await letsGo(taps, level);
  await must('the level opens at its start', { moves: 0, kind: 'playing', key: start, future: 0, hints: 0 });
  await sleep(rec.first ? 5000 : 0);
  await shot(`${rec.play}-1-open`);
  await player(level).setup?.(taps);
  done('opened, "Let\'s go!"');

  phase = 'wrong move';
  const legal = rules.legalMoves(rules.initialState) as any[], good = JSON.stringify(level.moves[0]);
  const weight = (m: any) => JSON.stringify(m).length;
  const plays = legal.filter((m) => rules.status(rules.apply(rules.initialState, m)).kind === 'playing');
  const wrong = plays.filter((m) => JSON.stringify(m) !== good && m.kind !== 'accuse').sort((a, b) => weight(a) - weight(b))[0] ?? level.moves[0];
  const isWrong = JSON.stringify(wrong) !== good;
  await move(taps, level, wrong);
  const afterWrong = rules.apply(rules.initialState, wrong);
  say(`${isWrong ? 'a move off the shortest way' : 'the only move there is'}: ${JSON.stringify(wrong)}`);
  done(isWrong ? 'a wrong move' : 'a first move (no wrong one exists)');

  phase = 'refused touch';
  const n0 = await now();
  if (FIDDLE.includes(level.number)) {
    const ts = (await taps.targets()).filter((t) => t.handlers.includes('onClick') && t.visible && t.drawn);
    let sent = 0, setOff = 0;
    for (const t of ts) {
      if (sent >= 3) break;
      const p = taps.middleOf(t), s = await js<Survey>('(a) => window.__qa.survey(a)', { ...p, uuid: t.uuid });
      if (!s.inside || s.top !== 'scene' || !s.hitsIt) continue;
      await touch(p); sent++; rec.extra++;
      await sleep(700);
      // The boat or raft goes at a touch as well: a real move, which a player takes back.
      let k = await now();
      if (k.moves > n0.moves) {
        say(`the touch at ${r1(p.x)},${r1(p.y)} set off a move`); rec.setOff = true;
        if (k.kind === 'lost') { await wait('the loss card', DIALOG, 120_000, 'Oh no!'); await sleep(900); } else await waitIdle(taps.page as any, 240_000);
        await press(taps, 'Undo', 'Undo', '(n) => window.__riddle.getState().moves.length === n', n0.moves);
        await waitIdle(taps.page as any, 240_000); await sleep(600);
        if (++setOff > 1) break;
      }
    }
    await sleep(700);
    say(`${sent} touches on figures, without going`);
    done('touches on figures without going');
  } else if (REFUSE.includes(level.number)) {
    let tried: any = null;
    for (const m of refusedMoves(rules, afterWrong).slice(0, 5)) {
      const was = rec.touches.length;
      try { await player(level).move(taps, m, (await taps.snapshot()).state, 1); tried = m; } catch (e) { if (e instanceof PageGone || e instanceof Stuck) throw e; }
      await sleep(1200);
      if (rec.touches.length > was) { tried ??= m; break; }
    }
    say(`a move that the rules refuse, tried by touch: ${JSON.stringify(tried)}`);
    if (tried) done('a refused move');
  }
  // Two readouts that the repairs move: level 7's "the balloon is over there", level 8's "Pour into…".
  if (level.number === 7) {
    const st: any = (await taps.snapshot()).state, far = (['L', 'R'] as const).find((q) => q !== st.balloon);
    for (const t of (await taps.targets()).filter((q) => q.handlers.includes('onClick') && q.visible && q.drawn)) {
      const p = taps.middleOf(t), s = await js<Survey>('(a) => window.__qa.survey(a)', { ...p, uuid: t.uuid });
      if (!s.inside || s.top !== 'scene' || !s.hitsIt) continue;
      await touch(p); rec.extra++;
      if (await wait('the notice', `() => Object.keys(window.__words).some((k) => /^The balloon is/.test(k))`, 2500).then(() => true, () => false)) { await shot(`${rec.play}-notice`); break; }
    }
    say(`a bird on the island without the balloon (${far}): ${JSON.stringify(await js(SAW))}`);
    await waitIdle(taps.page as any, 240_000); await sleep(1500);
    while ((await now()).moves > n0.moves) { await press(taps, 'Undo', 'Undo', '(n) => window.__riddle.getState().moves.length <= n', (await now()).moves - 1); await waitIdle(taps.page as any, 240_000); }
  }
  // And a touch on nothing: a spot of the scene where nothing listens.
  const bare = await js<Point | null>(`() => { const c = Array.prototype.find.call(document.querySelectorAll('canvas'), window.__qa.shown); for (let y = innerHeight - 120; y > 110; y -= 12) for (let x = 30; x < innerWidth - 20; x += 24) if ([[0,0],[-14,0],[14,0],[0,-14],[0,14]].every(([a, b]) => document.elementFromPoint(x + a, y + b) === c && !window.__taps.firstHit(x + a, y + b))) return { x, y }; return null; }`);
  if (bare) { await touch(bare); rec.extra++; await sleep(700); done('a touch on nothing'); }
  await must('touches that the game refuses change nothing', { moves: n0.moves, key: n0.key, kind: 'playing' });

  phase = 'Undo, Redo, Restart';
  const f0 = (await now()).future;
  await press(taps, 'Undo', 'Undo', '() => window.__riddle.getState().moves.length === 0');
  await must('Undo takes the wrong move back', { moves: 0, key: start, future: f0 + 1, kind: 'playing' });
  await press(taps, 'Redo', 'Redo', '() => window.__riddle.getState().moves.length === 1');
  await must('Redo brings it back', { moves: 1, key: n0.key, future: f0, kind: 'playing' });
  await waitIdle(taps.page as any, 240_000);
  await press(taps, 'Restart', 'Restart', '() => window.__riddle.getState().moves.length === 0');
  await must('Restart goes to the start', { moves: 0, key: start, future: 0, hints: 0, kind: 'playing' });
  await waitIdle(taps.page as any, 240_000);
  done('Undo, Redo, Restart');

  phase = 'loss';
  const lost = lossPath(rules) as any[] | null;
  if (lost && lost.length <= Number(args['loss-max'] ?? 12)) {
    await sleep(800);
    await player(level).setup?.(taps);
    for (const m of lost.slice(0, -1)) await move(taps, level, m);
    const last = lost.at(-1), n1 = await now();
    // --watch-loss N: loses N times more, looks at every drawing of the scene for pixels that are no number, and takes pictures for 10 s.
    for (let r = 1; r <= Number(args['watch-loss'] ?? 0); r++) {
      if (args.plant === 'nan') await js('() => { window.__plantNaN = true; }');
      if (args['only-loss']) await js('() => { window.__noWho = true; return true; }');
      await js(WATCH);
      if ((await move(taps, level, last)) !== 'lost') await fault('the losing move did not lose');
      await wait('the loss card', DIALOG, 120_000, 'Oh no!');
      for (const s of [1, 5, 10]) { await sleep(s === 1 ? 900 : 4500); await shot(`${rec.play}-watch-${r}-${s}s`); }
      say(`watch ${r}: water ${JSON.stringify(await js(CLOCK))} ${JSON.stringify(await js('() => { const w = window.__watch; w.stop(); return w.log; }'))}`);
      if (args.lab && r === Number(args['watch-loss'])) await (args.lab === 'water' ? waterLab(level) : lab(level)).catch(async (e) => { await fault(`the lab broke off: ${short(e)}`); });
      await press(taps, 'Undo', 'Undo on the loss card', `() => !window.__qa.find({ role: 'heading', name: 'Oh no!' })`);
      await waitIdle(taps.page as any, 240_000); await sleep(600);
    }
    if (args.lab === 'water') await turning(level);
    if (args['only-loss']) { rec.onlyLoss = true; done(`lost ${args['watch-loss']} times`); return; }
    for (const [button, i] of [['Undo', 0], ['Restart', 1]] as [string, number][]) {
      const kind = await move(taps, level, last);
      if (kind !== 'lost') await fault(`the losing move did not lose: ${kind}`);
      await wait('the loss card', DIALOG, 120_000, 'Oh no!');
      await sleep(900);
      if (!i) { await shot(`${rec.play}-2-lost`); await sleep(5000); await shot(`${rec.play}-2b-lost-5s`); rec.lossWords = await js<string>(`() => document.querySelector('[role=dialog]').innerText.replace(/\\s+/g, ' ').slice(0, 200)`); }
      await press(taps, button, `${button} on the loss card`, `() => !window.__qa.find({ role: 'heading', name: 'Oh no!' })`);
      if (button === 'Undo') await must('Undo on the loss card goes back one move', { kind: 'playing', moves: lost.length - 1, key: n1.key });
      else await must('Restart on the loss card goes to the start', { kind: 'playing', moves: 0, key: start, future: 0 });
      await waitIdle(taps.page as any, 240_000); await sleep(600);
    }
    say(`lost twice in ${lost.length} move(s); Undo, then Restart on its card`);
    done(`lost twice in ${lost.length}, loss card: Undo, then Restart`);
  } else say(lost ? `the shortest loss that I know takes ${lost.length} moves: left out` : 'cannot be lost');

  phase = 'Back to levels';
  if (rec.back) {
    await move(taps, level, wrong);
    await press(taps, 'Back to levels', '"Back to levels"', ON_MAP);
    await sleep(1200);
    const c = await tapCard(level, { why: 'after Back to levels' });
    if (!c.opened) { await fault(`four touches on the card of level ${level.number} opened nothing`); throw new Fault('the card opens nothing'); }
    await letsGo(taps, level);
    await must('opened again from the map, the level starts anew', { moves: 0, key: start, kind: 'playing', future: 0 });
    done('"Back to levels" and in again by its card');
  }

  phase = 'Hint';
  await sleep(500);
  await player(level).setup?.(taps);
  await press(taps, 'Hint', 'Hint', `() => !!document.querySelector('[data-testid=hint-toast]')`);
  rec.hint = await js<string>(`() => document.querySelector('[data-testid=hint-toast]').innerText.replace(/\\s+/g, ' ')`);
  await must('Hint counts once', { hints: 1, moves: 0 });
  await sleep(900); await shot(`${rec.play}-3-hint`);
  if (rec.closeHint) { await press(taps, 'Close', 'the hint\'s "Close"', `() => !document.querySelector('[data-testid=hint-toast]')`); done('Hint, closed by its cross'); } else done('Hint, left open while moving');

  phase = 'to the win';
  // The way from here on is the game's own hint, move by move, as the solver sees it, with one more wrong move in the middle where there is one.
  let way = solve<any, any>(rules, (await taps.snapshot()).state)!.moves;
  const half = Math.max(1, Math.floor(way.length / 2));
  for (const m of way.slice(0, half)) await move(taps, level, m);
  if (await js<boolean>(`() => !!document.querySelector('[data-testid=hint-toast]')`)) await fault('the hint is still up after a move');
  phase = 'reload';
  const mid = await now();
  await shot(`${rec.play}-4-before-reload`);
  (rec.saw ??= []).push(await js(SAW));
  await load(null);
  await letsGo(taps, level);
  const back = await must('after the reload the level stands where it stood', { id: level.id, moves: mid.moves, key: mid.key, hints: 1, kind: 'playing' });
  if (back.moves !== mid.moves) result.lostProgress = true;
  await sleep(800); await shot(`${rec.play}-5-after-reload`);
  done(`reload at move ${half} of ${way.length}`);
  phase = 'to the win';
  const here = (await taps.snapshot()).state;
  await player(level).setup?.(taps);
  const detour = (rules.legalMoves(here) as any[]).filter((m) => m.kind !== 'accuse' && m.kind !== 'weigh' && JSON.stringify(m) !== JSON.stringify(way[half])).find((m) => { const a = rules.apply(here, m); return rules.status(a).kind === 'playing' && !!solve(rules, a, 60_000); });
  if (detour) { await move(taps, level, detour); done('a detour, not undone'); }
  way = solve<any, any>(rules, (await taps.snapshot()).state)!.moves;
  for (const m of way) await move(taps, level, m);
  await wait('the win card', DIALOG, 120_000, 'Solved');
  await sleep(1300);
  const end = await now(), want = starsFor(end.moves, best, end.hints);
  await shot(`${rec.play}-6-won`);
  if (end.kind !== 'won') await fault(`the win card is up and the level is ${end.kind}`);
  const shown = await js<string>(`() => (document.querySelector('[role=dialog] [aria-label*="of 3 stars"]') || { getAttribute() { return 'none'; } }).getAttribute('aria-label')`);
  if (!shown.startsWith(`${want} of 3`)) await fault(`the card shows ${shown}, not ${want}`);
  if (end.stars[level.id] !== want) { result.lostProgress = true; await fault(`the stars kept are ${end.stars[level.id]}, not ${want}`); }
  rec.end = { moves: end.moves, best, hints: end.hints, stars: want };
  rec.won = true;
  say(`WON in ${end.moves} (best ${best}), ${want} stars`);
  done('won');
}

/** The level is lost and its card is up: which step of the water breaks, and pictures with one part of the mend put in at a time. */
async function lab(level: LevelCase) {
  const L = `L${level.number}`, tell = (k: string, v: any) => { (result.lab ??= {})[`${L} ${k}`] = v; log(`   LAB ${L} ${k}: ${JSON.stringify(v)}`); save(); };
  tell('page', await js(LAB));
  if (!result.lab.pow) { result.lab.pow = await js(POWS); log(`   LAB pow: ${JSON.stringify(result.lab.pow)}`); }
  tell('steps at the loss', await js(STEPS));
  if (args.glow) {
    const glow = readFileSync(args.glow, 'utf8');
    for (const [name, a] of [['as-built', {}], ['only-water-mended', { water: true }], ['only-glow-guarded', { glow }], ['as-built-again', {}]] as [string, any][]) { await js(SWAP, a); await sleep(3500); await shot(`${rec.play}-swap-${name}`); }
  }
  if (args.cams) tell('views', await js(VIEWS, (JSON.parse(readFileSync(args.cams, 'utf8')) as Cam[]).filter((c) => c.level === level.id)));
}
/** MuEH4. The level is lost and its card is up: random views of the moving water, with the old line put back as a control. */
async function waterLab(level: LevelCase) {
  const L = `L${level.number}`, tell = (k: string, v: any) => { (result.lab ??= {})[`${L} ${k}`] = v; log(`   LAB ${L} ${k}: ${JSON.stringify(v)}`); save(); };
  tell('page', await js(LAB));
  if (args.cams) {
    // Views that broke on the simulated iPhone before the mend (still water), as built and with the old line put back.
    const cams = (JSON.parse(readFileSync(args.cams, 'utf8')) as Cam[]).filter((c) => c.level === level.id && ['375x549', '820x1180', '430x932'].includes(c.size));
    const calm = '() => { const u = window.__lab.waters[0].material.uniforms; u.uSplash.value.w = 0; return true; }';
    await js(calm); tell('known views, as built', await js(VIEWS, cams.map((c) => ({ ...c, time: 0 }))));
    await js("() => { const L = window.__lab; L.set((f) => f.replace(L.FRES, (m, n, x, b, c, d, e) => 'float ' + n + ' = pow(1.0 - max(' + (x || c || 'abs(' + (b || d) + ')') + ', 0.0), ' + e + ');')); return true; }");
    tell('known views, old line back', await js(VIEWS, cams.map((c) => ({ ...c, time: 0 })))); await js('() => { window.__lab.set((f) => f); return true; }');
  }
  for (let k = 0; k < 3; k++) tell(`random views ${k + 1}`, await site.run(SWEEP, { ms: Number(args['sweep-ms'] ?? 40_000), max: 4000, seed: 11 + k * 1000 + (args.site === 'moving' ? 0 : 500) + Number(args.seed ?? 0) }, 200_000));
}
/** Fingers turn and zoom the camera while the water moves, and every look at the finished scene is searched. */
async function turning(level: LevelCase) {
  await js(WATCH);
  const size = await js<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })'), cams: any[] = [];
  const at = (x: number, y: number) => ({ x: Math.round(size.w * x) + off.x, y: Math.round(size.h * y) + off.y });
  const drags: [number, number, number, number][] = [[0.2, 0.79, 0.75, 0.79], [0.75, 0.79, 0.3, 0.74], [0.25, 0.8, 0.6, 0.6], [0.8, 0.8, 0.2, 0.8], [0.15, 0.8, 0.4, 0.83], [0.5, 0.79, 0.8, 0.7], [0.75, 0.8, 0.35, 0.8], [0.3, 0.75, 0.5, 0.82]];
  for (const [i, d] of drags.entries()) {
    await phone.drag(at(d[0], d[1]), at(d[2], d[3])).catch((e) => log(`   drag: ${short(e, 200)}`)); await sleep(2500);
    if (i === 3 || i === 6) { await phone.pinch(at(0.5, 0.45), i === 3).catch((e) => log(`   pinch: ${short(e, 200)}`)); await sleep(1500); }
    cams.push((await js<any>(CLOCK))?.cam); if (i % 2) await shot(`L${level.number}-turned-${i}`);
  }
  log(`   TURNED L${level.number}: ${JSON.stringify(await js('() => { const w = window.__watch; w.stop(); return w.log; }'))} cameras ${JSON.stringify(cams)}`);
}
/** MuEH4. Without this test's limit on frames: drawings a second, the time of one drawing, films, and the 3D context lost and given back. */
async function plain(numbers: number[]) {
  for (const n of numbers) {
    const level = LEVELS.find((l) => l.number === n)!;
    if (LIMIT - (Date.now() - T0) < 4 * 60_000) { log(`LEFT OUT for lack of time: the plain play of level ${n}`); continue; }
    const tell = (k: string, v: any) => { ((result.plain ??= {})[n] ??= {})[k] = v; log(`   PLAIN L${n} ${k}: ${JSON.stringify(v)}`); save(); };
    try {
      phase = `plain ${n}`; shift = {};
      rec = { play: `P${n}`, level: n, id: level.id, title: level.title, touches: [], lost: 0, extra: 0, checks: 0, stuck: [], faults: [], phases: [], tries: [], won: false };
      await load(`${site.url}/${QUERY}&nofps&plain=${n}#/level/${level.id}`);
      const page = new PageLike(site, touch), size = await js<{ width: number; height: number }>('() => ({ width: innerWidth, height: innerHeight })');
      const taps = new PhoneTaps(page, level, size, async () => false);
      await letsGo(taps, level);
      await sleep(9000);
      tell('at rest', await site.run(RATE, { ms: 12_000 }, 100_000));
      const c0 = await js<any>(CLOCK); await sleep(3000); tell('clock', [c0, await js(CLOCK)]);
      await js(LAB); tell('one drawing', await site.run(COST, { n: 25 }, 200_000));
      await phone.film(join(out, `${PRE}-L${n}-rest.mp4`), async () => { await sleep(12_000); });
      const lost = lossPath(await levelRules(level.dir) as any) as any[];
      for (const m of lost.slice(0, -1)) await move(taps, level, m);
      await phone.film(join(out, `${PRE}-L${n}-fall.mp4`), async () => { await sleep(1500); await move(taps, level, lost.at(-1)); await wait('the loss card', DIALOG, 120_000, 'Oh no!'); await sleep(2500); });
      await shot(`P${n}-lost`);
      await press(taps, 'Undo', 'Undo on the loss card', `() => !window.__qa.find({ role: 'heading', name: 'Oh no!' })`); await waitIdle(taps.page as any, 240_000);
      tell('after Undo', await js(CLOCK)); tell('in use', await site.run(RATE, { ms: 3000 }, 100_000));
      for (let i = 0; i < 3; i++) { await shot(`P${n}-rest-${i}`); await sleep(1500); }
      if (args.context) { tell('3D context', await site.run(LOSE, undefined, 100_000)); const a = await js(CLOCK).catch((e) => short(e, 200)); await sleep(3000); tell('clock after it came back', [a, await js(CLOCK).catch((e) => short(e, 200))]); await shot(`P${n}-context-back`); }
      tell('page errors', await js('() => window.__qa.errors'));
    } catch (e) { log(`   PLAIN L${n} broke off: ${short(e)}`); await shot(`P${n}-broke-off`); }
  }
}
/** Levels at rest, opened by their address: how often the moving water has a pixel that is no number. */
async function moments(numbers: number[]) {
  for (const n of numbers) {
    const level = LEVELS.find((l) => l.number === n)!;
    if (LIMIT - (Date.now() - T0) < 3 * 60_000) { log(`LEFT OUT for lack of time: moments of level ${n} and on`); return; }
    try {
      phase = `moments ${n}`;
      await load(`${site.url}/${QUERY}&moments=${n}#/level/${level.id}`);
      await wait('the scene', '() => !!(window.__taps && window.__taps.three && window.__taps.three())', 120_000);
      await waitCameraStill(new PageLike(site, touch) as any, 900, 120_000).catch((e) => log(`   camera: ${short(e, 150)}`));
      const page = await js<any>(LAB), m = page.waters ? await js<any>(MOMENTS, { n: 150, ms: Number(args['moments-ms'] ?? 40_000), probe: true }) : null;
      (result.moments ??= {})[n] = { page, m, rings: n === 14 ? await js(RINGS) : undefined };
      log(`   MOMENTS level ${n}: ${JSON.stringify(result.moments[n])}`); save();
    } catch (e) { log(`   MOMENTS level ${n} broke off: ${short(e)}`); }
  }
}

const visited = new Set<string>();
/** Opens a level by its card, or finds it opened by "Next level", plays it, and leaves it by the way that the next one needs. */
async function play(level: LevelCase, next: LevelCase | undefined, came: 'map' | 'next') {
  const name = `L${String(level.number).padStart(2, '0')}`, from = Date.now();
  const nth = result.plays.length;
  rec = { play: name, level: level.number, id: level.id, title: level.title, came, first: nth === 0, back: nth % 2 === 1 || came === 'map' && PLAN === 'open', closeHint: nth % 2 === 0, touches: [], lost: 0, extra: 0, checks: 0, stuck: [], faults: [], phases: [], tries: [], won: false };
  result.plays.push(rec);
  shift = {}; side = false;
  log(`===== ${name} ${level.title}, by ${came === 'map' ? 'its card on the map' : '"Next level"'}`);
  const rules = await levelRules(level.dir) as any;
  const page = new PageLike(site, touch), size = await js<{ width: number; height: number }>('() => ({ width: innerWidth, height: innerHeight })');
  const turn = async () => { await phone.turn('LANDSCAPE'); side = true; await sleep(1500); Object.assign(size, await js('() => ({ width: innerWidth, height: innerHeight })')); await waitCameraStill(page as any, 900, 120_000); await aim(); return true; };
  const taps = new PhoneTaps(page, level, size, turn);
  let left = false;
  for (let n = 1; n <= 3 && !rec.won && !rec.onlyLoss; n++) {
    try {
      phase = 'map';
      if (came === 'map' && n === 1) {
        await wait('the map', ON_MAP, 120_000);
        const c = await tapCard(level, { why: visited.has('map') ? 'chosen from the map' : 'the first visit' });
        visited.add('map');
        if (!c.opened) { await fault(`four touches on the card of level ${level.number} opened nothing`); throw new Fault('the card opens nothing'); }
      }
      await newcomer(level, taps, rules);
    } catch (e) {
      const t = { try: n, phase, side, kind: e instanceof TapFault ? e.kind : e instanceof Stuck ? 'STUCK' : e instanceof Fault ? 'fault' : e instanceof PageGone ? 'page gone' : 'test', why: short(e, 500) };
      rec.tries.push(t);
      log(`   TRY ${n} ENDED: ${JSON.stringify(t)}`);
      await shot(`${name}-try-${n}-ended`);
      save();
      if (n === 3) break;
      // Anew, with the level's own address, as a player who loads the page again.
      if (side) { await phone.turn('PORTRAIT'); side = false; await sleep(1500); }
      await js(`() => { localStorage.setItem('riddle-games:level:v1', ''); return true; }`).catch(() => undefined);
      await load(`${site.url}/${QUERY}&again=${n}-${level.number}#/level/${level.id}`);
      await aim().catch((x) => log(`   ${short(x, 200)}`));
      rec.phases = [];
    }
  }
  // On from the win card: "Next level" where the next one is next, else the map.
  try {
    if (rec.won) {
      phase = 'on';
      if (next && next.number === level.number + 1) { await press(taps, 'Next level', '"Next level"', '(id) => location.hash === "#/level/" + id', next.id); rec.phases.push('"Next level"'); left = true; } else {
        await press(taps, 'All levels', '"All levels"', ON_MAP); rec.phases.push('"All levels"');
        await sleep(1000);
        const label = await js<string>('(q) => { const e = window.__qa.find(q); return e ? e.getAttribute("aria-label") : "none"; }', { role: 'button', name: `Level ${level.number}:` });
        if (!label.includes(`${rec.end.stars} of 3 stars`)) await fault(`the map says "${label}"`);
      }
    }
  } catch (e) { log(`   ON: ${short(e, 300)}`); }
  (rec.saw ??= []).push(await js(SAW).catch(() => null));
  for (const w of rec.saw) for (const [k, v] of Object.entries<any>(w?.words ?? {})) log(`   WORDS ${name} ${k}: ${JSON.stringify(v)}`);
  rec.errors = await js<any>('() => window.__qa.errors').catch(() => null);
  rec.borns = site.borns.length;
  rec.sizes = await js<any>('() => window.__qa.sizes').catch(() => null);
  rec.seconds = Math.round((Date.now() - from) / 1000);
  const sent = rec.touches.filter((t: any) => t.sent).length + rec.extra;
  log(`RESULT ${name}: ${rec.won ? 'WON' : 'NOT WON'}; ${sent} touches, ${rec.lost} lost, ${rec.faults.length} faults, ${rec.stuck.length} stuck, ${rec.tries.length} tries ended early, ${rec.checks} checks; ${rec.phases.join(' | ')}; hint "${rec.hint}"; end ${JSON.stringify(rec.end)}; errors ${JSON.stringify(rec.errors)}; ${rec.seconds} s`);
  save();
  if (next && !left && !(await js<boolean>(ON_MAP).catch(() => false))) { await load(`${site.url}/${QUERY}&map=${nth}#/`); await wait('the map', ON_MAP, 120_000); }
  return left ? 'next' as const : 'map' as const;
}

/** What is on the device and what the map shows of it. */
const keptNow = () => js<any>(`() => { const star = document.querySelector('[role=img][aria-label$=" stars"]'), snd = window.__qa.find({ role: 'button', name: 'Sound' }); return { progress: localStorage.getItem('riddle-games:progress:v1'), settings: localStorage.getItem('riddle-games:settings:v1'), level: localStorage.getItem('riddle-games:level:v1'), keys: Object.keys(localStorage).sort().join(), total: star && star.getAttribute('aria-label'), sound: snd && snd.getAttribute('aria-pressed'), cards: Array.prototype.map.call(document.querySelectorAll('button[aria-label^="Level "]'), (b) => b.getAttribute('aria-label')).join('|') }; }`);
/** The same as before Endless Jugs, or a fault for each thing that isn't. */
async function sameAsBefore(what: string, before: any, onMap = true) {
  const n = await keptNow(), look = onMap ? Object.keys(before) : ['progress', 'settings', 'level', 'keys'];
  const bad = look.filter((k) => (n[k] || null) !== (before[k] || null));
  rec.checks++;
  if (bad.length) { if (bad.includes('progress')) result.lostProgress = true; await fault(`${what}: ${bad.map((k) => `${k} was ${JSON.stringify(before[k])?.slice(0, 200)} and is ${JSON.stringify(n[k])?.slice(0, 200)}`).join('; ')}`); }
  return n;
}
/**
 * Endless Jugs by touch: `count` riddles in a row with a newcomer's slips, "All levels", what the map shows; then in again by the card, a riddle left
 * half way by a reload and by "Back to levels", and level 3, which has the same yard with its own jugs. Every riddle is read from its rules card and
 * worked out here, by level 3's rules with those numbers.
 */
async function endless(count: number) {
  const from = Date.now();
  const size = await js<{ width: number; height: number }>('() => ({ width: innerWidth, height: innerHeight })');
  const page = new PageLike(site, touch), noTurn = async () => false;
  let taps = null as unknown as PhoneTaps, lvl = null as unknown as LevelCase, rules: any = null;
  const riddles: any[] = [];
  const stars: number[] = [];
  rec = { play: 'E', level: 0, id: ENDLESS, title: 'Endless Jugs', came: 'map', touches: [], lost: 0, extra: 0, checks: 0, stuck: [], faults: [], phases: [], tries: [], riddles, won: false };
  result.plays.push(rec); shift = {}; side = false;
  log(`===== Endless Jugs, ${count} riddles in a row, by its card on the map`);
  const say = (s: string) => log(`   ${phase}: ${s} (${Math.round((Date.now() - from) / 1000)} s)`);
  const done = (p: string) => { rec.phases.push(p); };
  /** The rules card of riddle `n` is up: its numbers, as a player reads them, then "Let's go!". */
  const open = async (n: number) => {
    rec.play = `E${n}`;
    await wait(`the rules card of riddle ${n}`, `(n) => { const d = document.querySelector('[role=dialog][aria-label="Rules: riddle ' + n + ', Endless Jugs"]'); return !!d && !d.closest('[inert]'); }`, 240_000, n);
    const text = await js<string>(`(n) => document.querySelector('[role=dialog][aria-label="Rules: riddle ' + n + ', Endless Jugs"]').innerText.replace(/\\s+/g, ' ')`, n);
    const goal = Number(text.match(/Get exactly (\d+) litres? of water into one jug\./)?.[1]), j = text.match(/You have an? (\d+) L jug and an? (\d+) L jug/), par = Number(text.match(/Solve it in (\d+) moves/)?.[1]);
    if (!goal || !j || !par) throw new Error(`the rules card can't be read: ${text.slice(0, 400)}`);
    rules = makeRules({ capacity: { small: Number(j[1]), big: Number(j[2]) }, goal });
    const best = solve<any, any>(rules, rules.initialState);
    if (!best) throw new Error(`riddle ${n} can't be won: ${text.slice(0, 300)}`);
    lvl = { number: n, id: ENDLESS, title: 'Endless Jugs', dir: '', moves: best.moves };
    taps = new PhoneTaps(page, lvl, size, noTurn);
    const r = { n, small: Number(j[1]), big: Number(j[2]), goal, best: best.moves.length, card: par };
    riddles.push(r);
    log(`   riddle ${n}: ${r.small} L and ${r.big} L, measure ${goal}; best ${r.best}, the card says ${par}`);
    if (par !== r.best) await fault(`the card's best is ${par}, and the fewest moves are ${r.best}`);
    if (n === 1 || n === count) await shot(`E${n}-0-rules${riddles.length > count ? '-again' : ''}`);
    await letsGo(taps, lvl);
    await must(`riddle ${n} opens empty`, { moves: 0, kind: 'playing', key: '0,0', future: 0, hints: 0 });
    return r;
  };
  const slip = () => (rules.legalMoves(rules.initialState) as any[]).find((m) => JSON.stringify(m) !== JSON.stringify(lvl.moves[0]))!;
  const button = (name: string, m: number) => press(taps, name, name, '(n) => window.__riddle.getState().moves.length === n', m);
  const rest = async () => { for (const m of solve<any, any>(rules, (await taps.snapshot()).state)!.moves) await move(taps, lvl, m); };
  const hint = async (left: boolean, name: string) => {
    const was = await now();
    await press(taps, 'Hint', 'Hint', `() => !!document.querySelector('[data-testid=hint-toast]')`);
    rec.hint = await js<string>(`() => document.querySelector('[data-testid=hint-toast]').innerText.replace(/\\s+/g, ' ')`);
    const next = solve<any, any>(rules, (await taps.snapshot()).state)!.moves[0], words = rules.describeMove(next, (await taps.snapshot()).state);
    log(`   the hint: "${rec.hint}"; worked out here: "${words}"`);
    if (!rec.hint.includes(words)) await fault(`the hint says "${rec.hint}", and the next move of the shortest way is "${words}"`);
    await must('Hint counts once and moves nothing', { hints: was.hints + 1, moves: was.moves, key: was.key });
    await sleep(900); await shot(name);
    if (!left) await press(taps, 'Close', 'the hint\'s "Close"', `() => !document.querySelector('[data-testid=hint-toast]')`);
  };
  /** The win card: its stars, and its line on the run so far. */
  const won = async (r: any) => {
    await wait('the win card', DIALOG, 120_000, 'Solved');
    await sleep(1300);
    const end = await now(), want = starsFor(end.moves, r.best, end.hints), n = r.n;
    stars[n - 1] = Math.max(stars[n - 1] ?? 0, want);
    const all = stars.filter(Boolean), sum = all.reduce((a, b) => a + b, 0), line = `${all.length} ${all.length === 1 ? 'riddle' : 'riddles'} solved this visit, ${sum} ${sum === 1 ? 'star' : 'stars'}.`;
    const card = await js<{ stars: string; text: string }>(`() => { const d = document.querySelector('[role=dialog][aria-label="Solved!"]') || document.querySelector('[role=dialog]'), s = d.querySelector('[aria-label*="of 3 stars"]'); return { stars: s ? s.getAttribute('aria-label') : 'none', text: d.innerText.replace(/\\s+/g, ' ') }; }`);
    await shot(`E${n}-9-won${r.wins ? '-again' : ''}${riddles.length > count ? '-second-visit' : ''}`);
    if (end.kind !== 'won') await fault(`the win card is up and the riddle is ${end.kind}`);
    if (!card.stars.startsWith(`${want} of 3`)) await fault(`the card shows ${card.stars}, not ${want}`);
    if (!card.text.includes(line)) await fault(`the card says "${card.text.slice(0, 260)}", not "${line}"`);
    rec.checks += 3;
    (r.wins ??= []).push({ moves: end.moves, hints: end.hints, stars: want });
    say(`riddle ${n} WON in ${end.moves} (best ${r.best}), ${end.hints} hints, ${want} stars; "${line}"`);
    save();
  };
  /** On the map: sound off by a touch, so that there is a choice to keep. */
  phase = 'endless: map';
  await wait('the map', ON_MAP, 120_000);
  await js(`() => { const e = window.__qa.find({ role: 'button', name: 'About and settings' }); e.scrollIntoView({ block: 'center' }); return true; }`); await sleep(800);
  if ((await keptNow()).sound !== 'false') {
    const at = await js<Point>(`() => { const r = window.__qa.find({ role: 'button', name: 'Sound' }).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }`);
    log(`   sound off: ${brief(await touch(at))}`); rec.extra++;
    if ((await keptNow()).sound !== 'false') await fault('a touch on Sound on the map did not turn it off');
  }
  await sleep(500);
  const before = await keptNow();
  rec.before = { ...before, cards: before.cards.slice(0, 200) };
  log(`   before: ${before.total}; settings ${before.settings}; stars ${before.progress}`);
  await shot('E-map-before');
  const door = { number: 0, id: ENDLESS } as LevelCase;
  const enter = async (why: string) => { const c = await tapCard(door, { why }); if (!c.opened) { await fault("four touches on Endless Jugs' card opened nothing"); throw new Fault('the card opens nothing'); } };
  await enter('Endless Jugs, first visit');

  for (let n = 1; n <= count; n++) {
    phase = `endless: riddle ${n}`;
    const r = await open(n), m0 = rules.initialState;
    if (n === 1) await shot('E1-1-open');
    if (n === 1 || n === 4) {
      // A slip, a move that the rules refuse, Undo, Redo, Restart, a hint closed by its cross.
      const m = slip(); await move(taps, lvl, m);
      const after = rules.apply(m0, m), other = { kind: 'empty', jug: m.jug === 'small' ? 'big' : 'small' };
      await player(lvl).move(taps, other, after, 1); await sleep(700); await shot(`E${n}-2-refused`); await sleep(1500);
      await must('emptying an empty jug changes nothing', { moves: 1, key: rules.key(after), kind: 'playing' });
      await button('Undo', 0); await must('Undo takes the slip back', { moves: 0, key: '0,0', future: 1 });
      await button('Redo', 1); await must('Redo brings it back', { moves: 1, key: rules.key(after), future: 0 });
      await waitIdle(page as any, 240_000);
      await button('Restart', 0); await must('Restart goes to the start', { moves: 0, key: '0,0', future: 0, hints: 0, kind: 'playing' });
      await waitIdle(page as any, 240_000); await sleep(600);
      await hint(false, `E${n}-3-hint`);
      await rest();
    } else if (n === 2) {
      // The shortest way with no help, "Play again" on the card, and once more with a hint: the better stars count.
      await rest(); await won(r);
      await press(taps, 'Play again', '"Play again"', '() => window.__riddle.getState().moves.length === 0');
      await must('"Play again" goes to the start of the same riddle', { moves: 0, key: '0,0', kind: 'playing', hints: 0 });
      await waitIdle(page as any, 240_000); await sleep(600);
      await hint(true, 'E2-3-hint'); await rest();
    } else {
      // Half the way, a detour that is not taken back, a hint left up, Undo half way.
      for (const m of lvl.moves.slice(0, Math.floor(lvl.moves.length / 2))) await move(taps, lvl, m);
      const s0 = (await taps.snapshot()), nxt = JSON.stringify(solve<any, any>(rules, s0.state)!.moves[0]);
      const m = (rules.legalMoves(s0.state) as any[]).find((q) => JSON.stringify(q) !== nxt && rules.status(rules.apply(s0.state, q)).kind === 'playing' && rules.key(rules.apply(s0.state, q)) !== '0,0');
      if (m) { await move(taps, lvl, m); await button('Undo', s0.moves.length); await must('Undo half way', { moves: s0.moves.length, key: rules.key(s0.state), future: 1 }); await waitIdle(page as any, 240_000); await sleep(600); await move(taps, lvl, m); }
      await hint(true, `E${n}-3-hint`); await rest();
    }
    await won(r);
    await sameAsBefore(`after riddle ${n}, what is kept`, before, false);
    if (n < count) await press(taps, 'Next riddle', '"Next riddle"', `(n) => window.__riddle.getState().level.number === n`, n + 1);
  }
  rec.play = 'E';
  done(`${count} riddles in a row`);

  phase = 'endless: All levels';
  await press(taps, 'All levels', '"All levels"', ON_MAP);
  await sleep(2500); await shot('E-map-after');
  const a = await sameAsBefore('back on the map by "All levels"', before);
  say(`the map says ${a.total}, sound ${a.sound}`);
  done('"All levels": stars and settings as before');
  rec.won = true;

  phase = 'endless: second visit';
  await enter('Endless Jugs, second visit');
  stars.length = 0;
  const r2 = await open(1);
  await move(taps, lvl, slip());
  await load(null);
  // The run isn't kept, on purpose: riddle 1 of a new run comes.
  const r3 = await open(1);
  say(`after a reload with one move made: riddle 1 again, ${r2.small}-${r2.big}-${r2.goal} before, ${r3.small}-${r3.big}-${r3.goal} after`);
  await rest(); await won(r3);
  await press(taps, 'Next riddle', '"Next riddle"', `(n) => window.__riddle.getState().level.number === n`, 2);
  await open(2); await move(taps, lvl, slip());
  await press(taps, 'Back to levels', '"Back to levels"', ON_MAP);
  await sleep(2500);
  await sameAsBefore('back on the map by "Back to levels" from the middle of a riddle', before);
  done('second visit: a reload in the middle, won, left in the middle');

  // Level 3 has the same yard: its own jugs must be there again.
  phase = 'endless: level 3 after it';
  rec.play = 'E-L03';
  const three = LEVELS.find((l) => l.number === 3)!;
  const c = await tapCard(three, { why: 'level 3 after Endless Jugs' });
  if (!c.opened) throw new Fault("level 3's card opens nothing");
  rules = await levelRules(three.dir); lvl = three;
  taps = new PhoneTaps(page, three, size, noTurn);
  await letsGo(taps, three);
  await must('level 3 opens with its own jugs', { id: three.id, moves: 0, key: '0,0', kind: 'playing' });
  for (const m of three.moves) await move(taps, three, m);
  await wait('the win card', DIALOG, 120_000, 'Solved'); await sleep(1300);
  await shot('E-L03-won');
  const end = await now();
  if (end.stars[three.id] !== 3) await fault(`level 3 won in ${end.moves} moves keeps ${end.stars[three.id]} stars, not 3`);
  await press(taps, 'All levels', '"All levels"', ON_MAP);
  await sleep(1500);
  const last = await keptNow(), want = { ...JSON.parse(before.progress || '{"stars":{}}').stars, [three.id]: 3 }, got = JSON.parse(last.progress).stars;
  if (Object.keys(want).some((k) => want[k] !== got[k]) || Object.keys(got).length !== Object.keys(want).length) { result.lostProgress = true; await fault(`the stars kept at the end are ${last.progress}, not ${JSON.stringify(want)}`); }
  if (last.settings !== before.settings) await fault(`the settings at the end are ${last.settings}, not ${before.settings}`);
  rec.play = 'E'; rec.checks += 2;
  done('level 3 won after it, with its own jugs');
}

/** The map loaded afresh, and one touch on level 1's card, again and again. */
let trialsDone = 0;
/** How the page is kept busy around a touch, to see when Safari gives a tap up. Each stop happens once in a load. */
const BUSY: [string, number][] = [['none', 0], ['before', 500], ['before', 1500], ['before', 4000], ['during', 500], ['during', 1500], ['during', 4000], ['after', 1500], ['after', 4000]];
/** 'before': from the first word of the finger, so the whole touch waits. 'during': from just after the finger is down. 'after': from just after it is up. */
const keepBusy = (kind: string, ms: number) => js(`(a) => { const stop = () => { const end = performance.now() + a.ms; while (performance.now() < end); }; if (a.kind === 'before') addEventListener('pointerover', stop, { capture: true, once: true }); if (a.kind === 'during') addEventListener('touchstart', () => setTimeout(stop, 0), { capture: true, once: true }); if (a.kind === 'after') addEventListener('touchend', () => setTimeout(stop, 0), { capture: true, once: true }); return true; }`, { kind, ms });
async function trials(count: number) {
  phase = 'trials'; const set = ++trialsDone;
  const level = LEVELS[0], waits = [0, 0, 800, 2000, 0, 4000];
  rec = null;
  let miss = 0;
  log(`===== ${count} fresh loads of the map, one touch each on level 1's card`);
  for (let i = 0; i < count; i++) {
    if (LIMIT - (Date.now() - T0) < 60_000) { log(`no time for more after ${i}`); break; }
    const nofps = !args.busy && i % 3 === 2;
    try {
      await js(`() => { localStorage.setItem('riddle-games:level:v1', ''); return true; }`).catch(() => undefined);
      await load(`${site.url}/${QUERY}${nofps ? '&nofps' : ''}&t=${set}-${i}#/`);
      await wait('the card', `(q) => !!window.__qa.find(q)`, 120_000, { role: 'button', name: 'Level 1:' });
      const w = args.busy ? 3000 : waits[i % waits.length];
      await sleep(w);
      const [kind, ms] = args.busy ? BUSY[i % BUSY.length] : ['none', 0];
      if (ms) await keepBusy(kind, ms);
      const c = await tapCard(level, { why: 'trial', set, i, waited: w, nofps, atOnce: w === 0, ...(args.busy ? { busy: `${kind} ${ms}` } : {}) });
      if (c.touches !== 1 || !c.opened) miss++;
    } catch (e) { log(`   trial ${i}: ${short(e, 300)}`); }
    if (i % 10 === 9) { log(`   ${i + 1} loads, ${miss} first touches that opened nothing`); save(); }
  }
  log(`TRIALS: ${miss} of ${result.cards.filter((c: any) => c.why === 'trial' && c.first).length} first touches opened nothing`);
}

try {
  await phone.start();
  log('phone ready');
  if (args.sideways) await phone.turn('LANDSCAPE');
  const b = await newSite(args.site || 'new');
  await wait('the page', '() => !!document.querySelector("button")', 120_000);
  log(`${await aim()}; ${JSON.stringify(await js('() => window.__qa.units()'))}; ${b.ua}`);
  if (args['trials-first']) { await trials(Number(args['trials-first'])); await newSite(args.site || 'new'); }
  // The aim's touches are over: the visit starts here, with a fresh load and nothing kept.
  await load(`${site.url}/${QUERY}&visit#/`);
  const kept = await js<string[]>('() => Object.keys(localStorage)');
  log(`a first visit: kept on the device before: ${JSON.stringify(kept)}`);
  const list = (args.levels ? args.levels.split(',').map(Number) : []).map((n) => LEVELS.find((l) => l.number === n)!).filter(Boolean);
  if (PLAN === 'newcomer' && list.length) {
    // A locked level says so and stays shut.
    await wait('the map', ON_MAP, 120_000); await sleep(2500);
    await shot('map-first-visit');
    const q = { role: 'button', name: 'Level 2:' };
    const p = await js<Point>('(q) => { const e = window.__qa.find(q), r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: Math.min(r.y + r.height / 2, innerHeight - 30) }; }', q);
    const got = await touch(p); await sleep(500);
    const note = await js<string | null>(`() => { const e = document.querySelector('[data-testid=locked-note]'); return e && e.innerText; }`);
    log(`   a locked card: ${brief(got)}; note "${note}"; still on the map ${await js(ON_MAP)}`);
    result.lockedNote = note;
  }
  let came: 'map' | 'next' = 'map';
  for (const [i, level] of list.entries()) {
    const kept = Number(args.trials ?? 0) * 14_000;
    if (LIMIT - (Date.now() - T0) - kept < 5 * 60_000) { log(`LEFT OUT for lack of time: levels ${list.slice(i).map((l) => l.number)}`); break; }
    came = await play(level, list[i + 1], came);
  }
  log(`ALL: ${result.plays.map((p: any) => `${p.play} ${p.won ? 'won' : 'NOT WON'}${p.faults.length ? `, ${p.faults.length} faults` : ''}${p.lost ? `, ${p.lost} touches lost` : ''}`).join(' | ')}`);
  save();
  if (args.endless) {
    const t = Date.now();
    try { await endless(Number(args.endless)); } catch (e) {
      const why = { phase, kind: e instanceof TapFault ? e.kind : e instanceof Stuck ? 'STUCK' : e instanceof Fault ? 'fault' : e instanceof PageGone ? 'page gone' : 'test', why: short(e, 500) };
      rec.tries.push(why); log(`   ENDLESS ENDED EARLY: ${JSON.stringify(why)}`); await shot('E-ended-early');
    }
    rec.errors = await js<any>('() => window.__qa.errors').catch(() => null);
    rec.sizes = await js<any>('() => window.__qa.sizes').catch(() => null);
    log(`RESULT Endless Jugs: ${rec.riddles.map((r: any) => `${r.n}: ${r.small}-${r.big}-${r.goal} ${(r.wins ?? []).map((w: any) => `won ${w.moves}/${r.best}, ${w.hints} hints, ${w.stars} stars`).join(' and ') || 'left'}`).join(' | ')}; ${rec.touches.filter((q: any) => q.sent).length + rec.extra} touches, ${rec.lost} lost, ${rec.faults.length} faults, ${rec.stuck.length} stuck, ${rec.tries.length} ended early, ${rec.checks} checks; ${rec.phases.join(' | ')}; errors ${JSON.stringify(rec.errors)}; ${Math.round((Date.now() - t) / 1000)} s`);
    save();
  }
  if (args.trials) await trials(Number(args.trials));
  if (args.plain) await plain(args.plain.split(',').map(Number));
  if (args.moments) await moments(args.moments.split(',').map(Number));
  save();
  await phone.end();
} catch (e) { log(`BROKE OFF: ${short(e instanceof Error ? e.stack : e, 1500)}`); save(); process.exitCode ||= 1; }
process.exit();
