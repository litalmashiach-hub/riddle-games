/**
 * TEST ONLY, never for merging (task 4XceC). Levels played by touch in Mobile Safari on a simulated iPhone that is turned upright and sideways in the
 * middle of a level: with the rules card up, before a move, between the two touches of a move, while a piece is moving, with a hint up, in the losing
 * move and on the loss card, in the winning move and on the win card, and on the map. Made from newcomer.ts (NCWWf) and run.ts (WCafr).
 *
 *   tsx e2e/upall/turn.ts --browser safari|chromium --sites DIR --out DIR --levels 12,5,... [--first up|side|both] [--key F --cert F --caps JSON]
 *        [--size 375x549] [--side 667x311] [--minutes N] [--prefix se] [--port N] [--plant NAME] [--site new|old]
 *
 *   --first: how the phone is held when a level is opened. A level opened sideways and then turned upright is seen from a flatter angle than one
 *   opened upright (CameraRig keeps the player's angle), so both ways are played.
 */
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { solve } from '../../packages/engine/src/solver';
import { starsFor } from '../../packages/engine/src/stars';
import { READ_SCENE, TapFault, Taps, waitCameraStill, waitIdle, type TapRecord, type Target, type Vec3 } from '../taps/harness';
import { PLAYERS } from '../taps/players';
import { LocatorLike, PageLike } from './pagelike';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone, type Point } from './phone';
import { BUTTONS, SAW, TITLE, WATCH_GAME } from './watch';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', T0 = Date.now(), LIMIT = Number(args.minutes ?? 150) * 60_000, PRE = args.prefix ?? 'se';
const SPOTS = 7, ATTEMPTS = Number(args.attempts ?? 4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-run-log.txt`), line + '\n'); };
const short = (e: unknown, n = 600) => String(e instanceof Error ? e.message : e).slice(0, n);
const r1 = (n: number) => Math.round(n * 10) / 10;
const result: any = { plays: [], cards: [] };
/** Faults put into the page on purpose, to see that this test notices them. Never used for a play that counts. */
const PLANTS: Record<string, string> = {
  // The picture keeps the size it had: the game's own watchers never hear of the turn.
  'old-size': `{ const real = window.ResizeObserver; window.ResizeObserver = class extends real { constructor(f) { let n = 0; super((e, o) => { if (n++ < 1) f(e, o); }); } }; const add = window.addEventListener; window.addEventListener = function (t, f, o) { if (t === 'resize' && !String(f).includes('qa-look')) return; return add.call(window, t, f, o); }; }`,
  // A turn takes back the last move.
  'lost-move': `{ let o = innerWidth > innerHeight; setInterval(() => { const n = innerWidth > innerHeight; if (n !== o) { o = n; const s = window.__riddle && window.__riddle.getState(); if (s && s.moves.length > 1 && !s.busy) s.undo(); } }, 50); }`,
  // A turn closes the hint.
  'lost-hint': `{ let o = innerWidth > innerHeight; setInterval(() => { const n = innerWidth > innerHeight; if (n !== o) { o = n; const t = document.querySelector('[data-testid=hint-toast]'); if (t) t.style.display = 'none'; } }, 50); }`,
  // After a turn, touches on the scene are taken by a sheet nobody sees.
  'sheet': `{ let o = innerWidth > innerHeight; setInterval(() => { const n = innerWidth > innerHeight; if (n !== o) { o = n; const c = document.querySelector('canvas'); if (c && !document.getElementById('plant')) { const d = document.createElement('div'); d.id = 'plant'; d.style.cssText = 'position:fixed;left:0;right:0;top:35%;height:30%;z-index:5'; document.body.appendChild(d); } } }, 50); }`,
  // The tip never leaves.
  'tip-stays': `{ const st = window.setTimeout; window.setTimeout = function (f, ms, ...a) { return ms === 4500 ? 0 : st.call(window, f, ms, ...a); }; }`,
};
/** In the page: what was going on at the moment that the page took its new size, and when the tip to turn the phone was there. It presses nothing. */
const WATCH_TURNS = `function () {
  var T = (window.__turns = []), P = (window.__tip = []), last = innerWidth > innerHeight, tip = false;
  var now = function () { var s = window.__riddle && window.__riddle.getState(); return { t: Math.round(performance.now()), size: innerWidth + 'x' + innerHeight, busy: !!(s && s.busy), moves: s ? s.moves.length : null, kind: s ? s.status.kind : null, ended: !!(s && s.ended), hint: !!document.querySelector('[data-testid=hint-toast]'), tip: tip }; };
  var look = function () {
    var e = document.querySelector('[data-tip-drop]'), on = !!e && /Turn your phone/.test(e.textContent) && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.05, side = innerWidth > innerHeight;
    if (on !== tip) { tip = on; var r = on && e.firstElementChild.getBoundingClientRect(); P.push({ on: on, t: Math.round(performance.now()), size: innerWidth + 'x' + innerHeight, box: r ? [r.x, r.y, r.width, r.height].map(Math.round) : null }); }
    if (side !== last) { last = side; T.push(now()); }
  };
  setInterval(look, 40); addEventListener('resize', look);
}`;
const save = () => writeFileSync(join(out, `${PRE}-result.json`), JSON.stringify(result));
const EARLY = `${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', args.fps ?? '6')};(${READ_SCENE.toString()})();(${WATCH_TURNS})();(${WATCH_GAME})();${PLANTS[args.plant] ?? ''}`;
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const HOST = TLS && SAFARI ? 'play.all-levels.test' : '127.0.0.1';
const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log, { width: +(args.size ?? '375x549').split('x')[0], height: +(args.size ?? '375x549').split('x')[1] }, { width: +(args.side ?? '667x311').split('x')[0], height: +(args.side ?? '667x311').split('x')[1] });
let site: Site;
const js = <T>(src: string, arg?: unknown) => site.run<T>(src, arg);
const wait = async (what: string, src: string, ms: number, arg?: unknown) => {
  for (const from = Date.now(); ; await sleep(200)) {
    if (await js<boolean>(src, arg).catch((e) => { if (e instanceof PageGone) throw e; return false; })) return;
    if (Date.now() - from > ms) throw new Error(`not seen in ${ms / 1000} s: ${what}; the page says ${await js<string>('() => location.href + " " + document.body.innerText.replace(/\\s+/g, " ").slice(0, 200)').catch((e) => short(e, 200))}`);
  }
};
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
  if (args.verbose) log(`     touch ${r1(p.x)},${r1(p.y)} (${phase})`);
  await phone.tap({ x: p.x + off.x, y: p.y + off.y });
  if (armed) await armed();
  for (let i = 0; i < 40; i++) { const e = await js<Ev[]>('() => window.__qa.ev.slice()'); if (e.some((q) => q.type === 'touchend' || q.type === 'touchcancel')) break; await sleep(100); }
  await sleep(450);
  const got = await js<Ev[]>('() => window.__qa.ev.slice()'), at = got.find((q) => q.type === 'touchstart');
  if (at && Math.hypot(at.x - p.x, at.y - p.y) > 3) { result.offAim = (result.offAim ?? 0) + 1; log(`   the touch for ${r1(p.x)},${r1(p.y)} landed at ${at.x},${at.y}: the page lies elsewhere on the screen now; aimed anew`); for (const k of Object.keys(offs)) delete offs[k]; await place(); }
  return got;
}
/** What to do right after the next touch of a move, before anything else is asked: a turn. */
let armed: null | (() => Promise<void>) = null;
/** Where the page lies on the screen, kept for each size that the page has taken. */
const offs: Record<string, Point> = {};
async function place() {
  const k = await js<string>('() => innerWidth + "x" + innerHeight');
  if (offs[k]) { off = offs[k]; return; }
  const said = await aim(); offs[await js<string>('() => innerWidth + "x" + innerHeight')] = off; log(`   ${said}`);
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
    // The phone was turned since this piece was looked up.
    if (turnedSince) { turnedSince = false; await waitCameraStill(this.page as any, 400, 60_000).catch(() => undefined); at = await aim.again(); }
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

/** One touch on a level's card on the map, and up to three more while nothing opens. Every one is written down. */
async function tapCard(level: LevelCase, how: any = {}): Promise<{ opened: boolean; touches: number }> {
  const q = { role: 'button', name: `Level ${level.number}:` };
  const sizes = await js<{ w: number; h: number }>('() => ({ w: innerWidth, h: innerHeight })');
  const box = () => js<{ x: number; y: number; w: number; h: number; seen: number } | null>(`(q) => { const e = window.__qa.find(q); if (!e) return null; const r = e.getBoundingClientRect(); let o = 1; for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return { x: r.x, y: r.y, w: r.width, h: r.height, seen: o }; }`, q);
  // Sideways the map runs from left to right; a script brings the card into view there.
  if (sizes.w > sizes.h || sizes.h <= 500) { await js('(q) => { const e = window.__qa.find(q); if (e) e.scrollIntoView({ block: "center", inline: "center" }); return true; }', q); await sleep(900); }
  // Upright to the card by a finger's swipes, as a player goes; far down the map a script does the last part.
  let b = await box();
  for (let n = 0; b; n++) {
    const c = b.y + b.h / 2;
    if (sizes.w > sizes.h || sizes.h <= 500 || (c > 75 && c < sizes.h - 45)) break;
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
    for (const end = Date.now() + EXIT_WAIT; Date.now() < end && !open; await sleep(150)) open = await js<boolean>('(id) => location.hash === "#/level/" + id', level.id);
    const has = (t: string) => got.some((e) => e.type === t);
    const click = got.find((e) => e.type === 'click');
    const verdict = open ? 'opened' : click ? 'CLICK CAME, NOTHING OPENED' : !has('touchstart') ? 'the page got no touch' : has('touchcancel') || has('pointercancel') ? 'the system cancelled the touch' : has('mousemove') || has('mouseover') ? 'a touch and a hover, no click' : 'a touch without a click';
    const start = got.find((e) => e.type === 'touchstart'), finish = got.find((e) => e.type === 'touchend');
    const c = { card: level.number, touch: k, first: k === 1, ...how, at: [r1(p.x), r1(p.y)], box: [b.x, b.y, b.w, b.h].map(Math.round), seen: +b.seen.toFixed(2), age: before.age, paint: before.paint, under: before.under, held: start && finish ? finish.t - start.t : null, clickAfter: finish && click ? click.t - finish.t : null, verdict, events: all(got), clock: sentAt };
    result.cards.push(c);
    if (k > 1 || !open) { log(`   CARD ${JSON.stringify(c)}`); if (!open) await shot(`card-${result.cards.length}-shut`); }
    if (open) return { opened: true, touches: k };
  }
  return { opened: false, touches: 4 };
}

/** The level's screen is up, by whichever way: its rules card is closed by a touch on "Let's go!", and the scene stands still. */
async function letsGo(taps: PhoneTaps, level: LevelCase) {
  await wait(`level ${level.id}`, '(id) => !!window.__riddle && window.__riddle.getState().level.id === id && location.hash === "#/level/" + id', 240_000, level.id);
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
const player = (level: LevelCase) => PLAYERS[level.id];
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
type Way = 'P' | 'L';
const FULL = { P: 'PORTRAIT', L: 'LANDSCAPE' } as const, WORD = { P: 'upright', L: 'sideways' };
const other = (w: Way): Way => (w === 'P' ? 'L' : 'P');
let held: Way = 'P', turnedSince = false, size = { width: 0, height: 0 };
/** The view that the camera had in each way of holding, since the level was opened or restarted. */
let views: Partial<Record<Way, number[]>> = {};
interface Look { heading: string | null; toast: string | null; tip: boolean; bad: string[]; covered: string[]; view: number[] | null }
/** Is the picture whole? The canvas fills the page at the page's own shape, nothing is zoomed or scrolled away, every button that is up can be reached, every piece shows. */
const LOOK = `() => {
  const bad = [], covered = [], W = innerWidth, H = innerHeight, vv = window.visualViewport, near = (a, b, d) => Math.abs(a - b) <= d;
  const inside = (r, d) => r.left >= -d && r.top >= -d && r.right <= W + d && r.bottom <= H + d, say = (r) => [r.left, r.top, r.width, r.height].map(Math.round).join(',');
  if (scrollX || scrollY) bad.push('the page is scrolled by ' + scrollX + ',' + scrollY);
  if (vv && !near(vv.scale, 1, 0.01)) bad.push('the page is zoomed: ' + vv.scale);
  if (document.documentElement.scrollWidth > W + 1) bad.push('the page is ' + document.documentElement.scrollWidth + ' wide on ' + W);
  const c = Array.prototype.find.call(document.querySelectorAll('canvas'), window.__qa.shown);
  if (window.__riddle && location.hash.startsWith('#/level/')) {
    if (!c) bad.push('no scene is there');
    else {
      const r = c.getBoundingClientRect();
      if (!near(r.width, W, 2) || !near(r.height, H, 2) || !near(r.left, 0, 1) || !near(r.top, 0, 1)) bad.push('the scene lies at ' + say(r) + ' on ' + W + 'x' + H);
      if (!near(c.width / c.height, W / H, 0.02)) bad.push('the scene is drawn ' + c.width + 'x' + c.height + ' for ' + W + 'x' + H);
      const cam = window.__camera && window.__camera.camera;
      if (cam && !near(cam.aspect, W / H, 0.01)) bad.push('the camera is set for a shape of ' + cam.aspect.toFixed(2) + ', the page has ' + (W / H).toFixed(2));
    }
  }
  const dialog = document.querySelector('[role=dialog]'), head = dialog && dialog.querySelector('h1,h2,h3'), hint = document.querySelector('[data-testid=hint-toast]');
  const seen = (e) => { let o = 1; for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return o > 0.6; }, toast = hint && window.__qa.shown(hint) && seen(hint) ? hint : null;
  document.querySelectorAll(dialog ? '[role=dialog] button' : location.hash.startsWith('#/level/') ? 'button:not([aria-pressed])' : 'button[aria-label="About and settings"]').forEach((b) => {
    if (!window.__qa.shown(b) || !seen(b) || b.closest('[data-testid=moves-list],.sr-only')) return;
    const r = b.getBoundingClientRect(); if (r.width < 8 || inside(r, 1)) return;
    bad.push('button "' + (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 40) + '" at ' + say(r) + ' is not wholly on ' + W + 'x' + H);
  });
  if (toast && !inside(toast.getBoundingClientRect(), 1)) bad.push('the hint at ' + say(toast.getBoundingClientRect()) + ' is not wholly on ' + W + 'x' + H);
  if (!dialog && c && window.__taps && window.__taps.ready()) window.__taps.targets().forEach((t) => {
    if (!t.visible || !t.drawn) return;
    const x = (t.drawn.x0 + t.drawn.x1) / 2, y = (t.drawn.y0 + t.drawn.y1) / 2;
    if (x < 0 || y < 0 || x > W || y > H) { covered.push('outside ' + Math.round(x) + ',' + Math.round(y)); return; }
    const e = document.elementsFromPoint(x, y).find((q) => !window.__qa.pad(q)); if (e !== c) covered.push(Math.round(x) + ',' + Math.round(y) + ' under ' + window.__qa.name(e));
  });
  return { heading: head ? head.textContent.replace(/[^\\w ]/g, '').trim() : null, toast: toast ? toast.textContent : null, tip: !!document.querySelector('[data-tip-drop]'), bad, covered, view: window.__taps ? window.__taps.camera() : null };
}`;
const look = () => js<Look>(LOOK);
/** The page is as large as the phone now has it: the same size for a while. */
async function sized(w: Way, quiet: number) {
  let last = '', since = Date.now();
  for (const end = Date.now() + 40_000; Date.now() < end; await sleep(80)) {
    const s = await js<{ width: number; height: number }>('() => ({ width: innerWidth, height: innerHeight })'), k = `${s.width}x${s.height}`;
    if (k !== last) { last = k; since = Date.now(); } else if ((s.width > s.height) === (w === 'L') && Date.now() - since >= quiet) { Object.assign(size, s); return k; }
  }
  await fault(`the page did not follow the phone's turn ${WORD[w]}: ${last}`);
  return last;
}
/** Turns the phone, and looks whether everything is as it was. `quick`: the next touch comes as soon as the picture has its new size. */
async function turnTo(w: Way, why: string, o: { quick?: boolean; picture?: string; moving?: boolean } = {}) {
  const was = await now().catch(() => null), seen = o.moving || o.quick ? null : await look(), marks = await js<number>('() => window.__turns.length');
  await phone.turnFast(FULL[w]);
  const page = await sized(w, o.quick ? 200 : 700);
  held = w; side = w === 'L'; turnedSince = true;
  await place();
  const land = (await js<any[]>('(n) => window.__turns.slice(n)', marks))[0] ?? null;
  const t: any = { n: rec.turns.length + 1, to: WORD[w], why, phase, page, moves: was?.moves, landedBusy: land?.busy, landed: land };
  rec.turns.push(t);
  if (args.verbose) log(`     turned ${t.to}, ${why}, ${page}, piece moving ${land?.busy}`);
  if (o.quick) { await waitCameraStill(new PageLike(site, touch) as any, 250, 60_000); return t; }
  if (was?.id && !seen?.heading) { await waitIdle(new PageLike(site, touch) as any, 240_000); }
  await waitCameraStill(new PageLike(site, touch) as any, 700, seen?.heading || (await now().catch(() => null))?.kind !== 'playing' ? 2000 : 30_000).catch(() => undefined); // behind a card the camera may never rest
  await sleep(o.moving ? 300 : 900);
  await asBefore(t, was, seen);
  if (o.picture) await shot(`${rec.play}-${o.picture}-${WORD[w]}`);
  return t;
}
async function asBefore(t: any, was: Now | null, seen: Look | null) {
  const is = await now().catch(() => null), l = await look();
  rec.checks++;
  if (was && is) for (const k of ['id', 'moves', 'future', 'hints', 'key', 'kind'] as const) if (was[k] !== is[k]) await fault(`turned ${t.to}, ${t.why}: ${k} was ${JSON.stringify(was[k])} and is ${JSON.stringify(is[k])}`);
  if (seen && seen.heading !== l.heading) await fault(`turned ${t.to}, ${t.why}: the card was ${seen.heading} and is ${l.heading}`);
  if (seen && seen.toast !== l.toast) await fault(`turned ${t.to}, ${t.why}: the hint was ${seen.toast} and is ${l.toast}`);
  if (l.bad.length) await fault(`turned ${t.to}, ${t.why}: ${l.bad.join('; ')}`);
  t.view = l.view?.map((v) => Math.round(v * 100) / 100);
  t.covered = l.covered.length ? l.covered : undefined;
  // There and back again is the same view.
  if (l.view && is && is.kind === 'playing' && !l.heading) {
    const old = views[t.to === 'upright' ? 'P' : 'L'];
    if (old) { const d = Math.max(...l.view.map((v, i) => Math.abs(v - old[i]))); t.viewMoved = Math.round(d * 1000) / 1000; if (d > 0.06) await fault(`turned ${t.to}, ${t.why}: the view is not the one from before, by ${t.viewMoved}`); }
    views[t.to === 'upright' ? 'P' : 'L'] = l.view;
  }
}
/** The next move's touch that sets a piece moving is followed at once by a turn. */
function armMoving(why: string, picture?: string) {
  armed = async () => {
    const from = Date.now();
    for (let i = 0; i < 12; i++) { if (await js<boolean>('() => window.__riddle.getState().busy')) { armed = null; const ms = Date.now() - from; const t = await turnTo(other(held), why, { moving: true, picture }); t.askedAfterMs = ms; return; } await sleep(40); }
  };
}
/** After the nth touch of the next move that leaves the move unfinished, a turn. */
function armHalf(nth: number, why: string) {
  let n = 0; const from = rec.touches.length;
  armed = async () => {
    if (++n < nth) return;
    await sleep(500);
    const s = await now();
    if (s.busy) return; // the move is made already: this level's moves take one touch
    armed = null;
    const t = await turnTo(other(held), why); t.afterTouch = rec.touches.length - from + 1;
  };
}
const TIP = () => js<{ on: boolean; t: number; size: string; box: number[] | null }[]>('() => window.__tip.slice()');

/** One level, turned again and again. It is on the screen already, with its rules card up, as the phone was held when it was opened. */
async function turned(level: LevelCase, taps: PhoneTaps, rules: any, nth: number) {
  const best = level.moves.length, start = rules.key(rules.initialState), from = Date.now(), first = held;
  const say = (s: string) => log(`   ${phase}: ${s} (${Math.round((Date.now() - from) / 1000)} s)`);
  const done = (p: string) => { rec.phases.push(p); };
  views = {};
  phase = 'rules card';
  await wait(`level ${level.id}`, '(id) => !!window.__riddle && window.__riddle.getState().level.id === id && location.hash === "#/level/" + id', 240_000, level.id);
  await wait('the scene', `() => !!(window.__taps && window.__taps.ready()) && !document.querySelector('[role=status][aria-label="Loading level"]') && !!window.__qa.find({ role: 'button', name: "Let's go" })`, 240_000);
  await sleep(2600); // the fly-in is over
  await turnTo(other(held), 'with the rules card up', { picture: '1-rules' });
  if (first === 'P') await turnTo('P', 'with the rules card up, back');
  // A new visit: the tip has not been seen.
  await js(`() => { try { sessionStorage.removeItem('riddle-rotate-tip'); } catch (e) {} window.__tip.length = 0; return true; }`);
  await press(taps, "Let's go", '"Let\'s go!"', `() => !window.__qa.find({ role: 'button', name: "Let's go" })`);
  phase = 'tip';
  const tipTurn = nth % 2 === 1;
  if (await wait('the tip', '() => window.__tip.length > 0', 12_000).then(() => true, () => false)) {
    if (tipTurn) { await turnTo('L', 'with the tip up', { picture: '2-tip' }); }
    else { await sleep(500); await shot(`${rec.play}-2-tip-upright`); }
    if (!(await wait('the tip gone', '() => window.__tip.length > 1', 20_000).then(() => true, () => false))) await fault('the tip to turn the phone is still up after 20 s');
    const land = rec.turns.at(-1)?.landed;
    if (tipTurn) await turnTo('P', 'after the tip');
    const p = await TIP();
    rec.tip = { shownMs: p[1] ? p[1].t - p[0].t : null, turnedMeanwhile: tipTurn, upAtTheTurn: tipTurn ? !!land?.tip : undefined, goneAfterTurnMs: tipTurn && land && p[1] ? p[1].t - land.t : undefined, box: p[0].box, leftAt: p[1]?.size, times: p.filter((q) => q.on).length };
    if (p.filter((q) => q.on).length > 1) await fault(`the tip came ${rec.tip.times} times`);
    if (args.site !== 'base' && rec.tip.upAtTheTurn && rec.tip.goneAfterTurnMs > 1500) await fault(`the tip stayed ${rec.tip.goneAfterTurnMs} ms after the turn`);
  } else { rec.tip = null; await shot(`${rec.play}-2-no-tip`); }
  say(`tip ${JSON.stringify(rec.tip)}; ${JSON.stringify(await js(SAW))}`);
  done(rec.tip ? `tip ${rec.tip.shownMs} ms${tipTurn ? ', turned while it was up' : ''}` : 'no tip');
  await waitCameraStill(taps.page as any, 900, 240_000);
  await waitIdle(taps.page as any, 240_000);
  await must('the level is at its start', { moves: 0, kind: 'playing', key: start, future: 0, hints: 0 });
  phase = 'Rules button';
  rec.buttons = await js<any[]>(BUTTONS);
  for (const b of rec.buttons) if (b.cut > 1) await fault(`the button ${b.name} hangs ${b.cut} points off the page: ${JSON.stringify(b)}`);
  await press(taps, 'Rules', 'Rules', `() => !!window.__qa.find({ role: 'button', name: "Let's go" })`);
  await sleep(900);
  rec.goldOnCard = (await js<any[]>(BUTTONS)).find((b) => /Let.s go/.test(b.name));
  if (!rec.goldOnCard?.gold) await fault(`"Let's go!" has no fill: ${JSON.stringify(rec.goldOnCard)}`);
  await press(taps, "Let's go", '"Let\'s go!" after Rules', `() => !window.__qa.find({ role: 'button', name: "Let's go" })`);
  await must('Rules opened and closed change nothing', { moves: 0, kind: 'playing', key: start, future: 0, hints: 0 });
  await waitIdle(taps.page as any, 240_000);
  done('Rules opened and closed');

  phase = 'loss';
  const lost = lossPath(rules) as any[] | null;
  if (lost && lost.length <= Number(args.loss ?? 4)) {
    await player(level).setup?.(taps);
    for (const m of lost.slice(0, -1)) await move(taps, level, m);
    const last = lost.at(-1), n1 = await now();
    armMoving('in the losing move');
    let kind = await move(taps, level, last); armed = null;
    if (kind !== 'lost') await fault(`the losing move did not lose: ${kind}`);
    await wait('the loss card', DIALOG, 120_000, 'Oh no!'); await sleep(900);
    let l = await look(); if (l.bad.length) await fault(`the loss card after a turn in the losing move: ${l.bad.join('; ')}`);
    await shot(`${rec.play}-3-lost-in-a-turn-${WORD[held]}`);
    await sleep(5000); await shot(`${rec.play}-3b-lost-5s-${WORD[held]}`);
    await press(taps, 'Undo', 'Undo on the loss card', `() => !window.__qa.find({ role: 'heading', name: 'Oh no!' })`);
    await must('Undo on the loss card goes back one move', { kind: 'playing', moves: lost.length - 1, key: n1.key });
    await waitIdle(taps.page as any, 240_000); await sleep(600);
    kind = await move(taps, level, last);
    await wait('the loss card', DIALOG, 120_000, 'Oh no!'); await sleep(900);
    await shot(`${rec.play}-4a-lost-again-${WORD[held]}`);
    await turnTo(other(held), 'with the loss card up', { picture: '4-loss-card' });
    // Restart brings the level's own view back for the way the phone is held just then. A level opened sideways is restarted sideways, so that it is seen from the flatter angle once it stands upright.
    if (first === 'L' && held === 'P') await turnTo('L', 'with the loss card up, back');
    await press(taps, 'Restart', 'Restart on the loss card', `() => !window.__qa.find({ role: 'heading', name: 'Oh no!' })`);
    await must('Restart on the loss card goes to the start', { kind: 'playing', moves: 0, key: start, future: 0 });
    await waitIdle(taps.page as any, 240_000); await waitCameraStill(taps.page as any, 700, 60_000); await sleep(600);
    views = {}; // Restart brings the level's own view back
    done(`lost twice in ${lost.length}: turned in the losing move, then on the loss card`);
  } else { say(lost ? `the shortest loss that I know takes ${lost.length} moves: left out` : 'cannot be lost'); }
  // Played on as it was opened.
  if (held !== first) await turnTo(first, 'before the first move', { picture: '5-before-a-move' });

  phase = 'to the win';
  await player(level).setup?.(taps);
  const way = level.moves as any[], n = way.length;
  const at = (k: number, of: number) => Math.min(n - 1, Math.floor((k * n) / of));
  const pre: Record<number, string[]> = {}, mid: Record<number, string> = {};
  ['rest', 'hint', 'quick', 'reload'].forEach((p, k) => (pre[at(k, 4)] ??= []).push(p));
  ['half 1', 'moving', 'half 2', 'moving'].forEach((p, k) => { let i = Math.min(n - 2, at(k, 4) + (n > 8 ? 1 : 0)); while (mid[i] && i < n - 2) i++; mid[i] ??= p; });
  mid[n - 1] = 'moving';
  for (let i = 0; i < n; i++) {
    for (const p of pre[i] ?? []) {
      phase = `move ${i + 1}, ${p}`;
      if (p === 'rest') await turnTo(other(held), 'before a move', { picture: '6-at-rest' });
      if (p === 'quick') { const s = await now(); await turnTo(other(held), 'a touch at once after it', { quick: true }); await must('right after a turn', { moves: s.moves, key: s.key, kind: 'playing' }); }
      if (p === 'hint') {
        await press(taps, 'Hint', 'Hint', `() => !!document.querySelector('[data-testid=hint-toast]')`);
        rec.hint = await js<string>(`() => document.querySelector('[data-testid=hint-toast]').innerText.replace(/\\s+/g, ' ')`);
        await sleep(700);
        await turnTo(other(held), 'with a hint up', { picture: '7-hint' });
        await must('the hint counts once', { hints: 1, moves: i });
        if (nth % 2) { await press(taps, 'Close', 'the hint\'s "Close"', `() => !document.querySelector('[data-testid=hint-toast]')`); done('turned with a hint up, closed by its cross'); } else done('turned with a hint up, left up for the next move');
      }
      if (p === 'reload') {
        await turnTo(other(held), 'before a reload');
        const s = await now(); await sleep(500);
        (rec.saw ??= []).push(await js(SAW));
        await load(null); views = {};
        await letsGo(taps, level); Object.assign(size, await js('() => ({ width: innerWidth, height: innerHeight })')); await place();
        const b = await must('after a turn and a reload the level stands where it stood', { id: level.id, moves: s.moves, key: s.key, hints: 1, kind: 'playing' });
        if (b.moves !== s.moves) result.lostProgress = true;
        const l = await look(); if (l.bad.length) await fault(`after a reload ${WORD[held]}: ${l.bad.join('; ')}`);
        if ((await TIP()).length) rec.tipAgain = true;
        await player(level).setup?.(taps);
        done(`turned and reloaded at move ${i}`);
      }
    }
    const m = mid[i];
    if (m) phase = `move ${i + 1}, ${m}`;
    if (m === 'moving') armMoving(i === n - 1 ? 'in the winning move' : 'while a piece moves', i === n - 1 ? undefined : '8-after-moving');
    if (m?.startsWith('half')) armHalf(+m.slice(5), 'between two touches of a move');
    await move(taps, level, way[i]);
    armed = null;
    if (i === n - 1) break;
    const s = await now(); if (s.moves !== i + 1) await fault(`${s.moves} moves are made after move ${i + 1}`);
  }
  phase = 'win';
  await wait('the win card', DIALOG, 120_000, 'Solved');
  await sleep(1300);
  const end = await now(), want = starsFor(end.moves, best, end.hints);
  let l = await look(); if (l.bad.length) await fault(`the win card: ${l.bad.join('; ')}`);
  await turnTo(other(held), 'with the win card up', { picture: '9-won' });
  const shown = await js<string>(`() => (document.querySelector('[role=dialog] [aria-label*="of 3 stars"]') || { getAttribute() { return 'none'; } }).getAttribute('aria-label')`);
  if (end.kind !== 'won') await fault(`the win card is up and the level is ${end.kind}`);
  if (!shown.startsWith(`${want} of 3`)) await fault(`the card shows ${shown}, not ${want}`);
  const kept = (await now()).stars[level.id];
  if (kept !== want) { result.lostProgress = true; await fault(`the stars kept are ${kept}, not ${want}`); }
  rec.end = { moves: end.moves, best, hints: end.hints, stars: want };
  rec.won = true;
  say(`WON in ${end.moves} (best ${best}), ${want} stars, card ${WORD[held]}`);
}

/** Opens a level by its card, or finds it opened by "Next level", plays it, and leaves it by the way that the next one needs. */
async function play(level: LevelCase, first: Way, next: { level: LevelCase; first: Way } | undefined, came: 'map' | 'next', nth: number) {
  const name = `L${String(level.number).padStart(2, '0')}${first === 'L' ? '-side' : ''}`, from = Date.now();
  rec = { play: name, level: level.number, id: level.id, title: level.title, first: WORD[first], came, touches: [], turns: [], lost: 0, extra: 0, checks: 0, stuck: [], faults: [], phases: [], tries: [], won: false };
  result.plays.push(rec);
  shift = {}; armed = null;
  log(`===== ${name} ${level.title}, opened ${WORD[first]} by ${came === 'map' ? 'its card on the map' : '"Next level"'}`);
  const rules = await levelRules(level.dir) as any;
  const page = new PageLike(site, touch);
  const taps = new PhoneTaps(page, level, size, async () => { if (held === 'L') return false; await turnTo('L', 'stuck upright'); return true; });
  let left = false;
  for (let n = 1; n <= 3 && !rec.won; n++) {
    try {
      phase = 'map';
      if (came === 'map' && n === 1) {
        await wait('the map', ON_MAP, 120_000); await sleep(600);
        rec.title1 = await js<any>(TITLE); if (nth === 0) await shot(`${rec.play}-0-map-${WORD[held]}`);
        // The map is turned too: there and back, or once.
        await turnTo(other(held), 'on the map', { picture: '0-map' });
        rec.title2 = await js<any>(TITLE);
        if (held !== first) await turnTo(first, 'on the map, back');
        for (const t of [rec.title1, rec.title2]) if (t && (t.over.length || !t.onPage || !t.painted)) await fault(`the name on the map: ${JSON.stringify(t)}`);
        const c = await tapCard(level, { why: 'after a turn on the map', held: WORD[held] });
        if (!c.opened) { await fault(`four touches on the card of level ${level.number} opened nothing`); throw new Fault('the card opens nothing'); }
      } else if (held !== first) {
        await wait('the rules card', `() => !!(window.__taps && window.__taps.ready()) && !document.querySelector('[role=status][aria-label="Loading level"]') && !!window.__qa.find({ role: 'button', name: "Let's go" })`, 240_000);
        await sleep(2600);
        await turnTo(first, 'as the level opens');
      }
      await turned(level, taps, rules, nth);
    } catch (e) {
      armed = null;
      const t = { try: n, phase, held: WORD[held], kind: e instanceof TapFault ? e.kind : e instanceof Stuck ? 'STUCK' : e instanceof Fault ? 'fault' : e instanceof PageGone ? 'page gone' : 'test', why: short(e, 500), last: rec.touches.slice(-2) };
      rec.tries.push(t);
      log(`   TRY ${n} ENDED: ${JSON.stringify(t)}`);
      await shot(`${name}-try-${n}-ended`);
      save();
      if (n === 3) break;
      await js(`() => { localStorage.setItem('riddle-games:level:v1', ''); return true; }`).catch(() => undefined);
      await load(`${site.url}/${QUERY}&again=${n}-${level.number}-${nth}#/level/${level.id}`);
      await place().catch((x) => log(`   ${short(x, 200)}`));
      rec.phases = [];
    }
  }
  try {
    if (rec.won) {
      phase = 'on';
      if (next && next.level.number === level.number + 1) { await press(taps, 'Next level', '"Next level"', '(id) => location.hash === "#/level/" + id', next.level.id); rec.phases.push(`"Next level", ${WORD[held]}`); left = true; } else {
        await press(taps, 'All levels', '"All levels"', ON_MAP); rec.phases.push(`"All levels", ${WORD[held]}`);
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
  rec.seconds = Math.round((Date.now() - from) / 1000);
  const sent = rec.touches.filter((t: any) => t.sent).length, by = (w: string) => rec.turns.filter((t: any) => t.why === w).length, moving = rec.turns.filter((t: any) => /in the (losing|winning) move|while a piece/.test(t.why));
  log(`RESULT ${name}: ${rec.won ? 'WON' : 'NOT WON'}; ${rec.turns.length} turns (${moving.filter((t: any) => t.landedBusy).length} of ${moving.length} landed while a piece moved, ${by('between two touches of a move')} between two touches); ${sent} touches, ${rec.lost} lost, ${rec.faults.length} faults, ${rec.stuck.length} stuck, ${rec.tries.length} tries ended early, ${rec.checks} checks; ${rec.phases.join(' | ')}; hint "${rec.hint}"; end ${JSON.stringify(rec.end)}; errors ${JSON.stringify(rec.errors)}; ${rec.seconds} s`);
  save();
  if (next && !left && !(await js<boolean>(ON_MAP).catch(() => false))) { await load(`${site.url}/${QUERY}&map=${nth}#/`); await wait('the map', ON_MAP, 120_000); }
  return left ? 'next' as const : 'map' as const;
}

try {
  await phone.start();
  log('phone ready');
  const b = await newSite(args.site || 'new');
  await wait('the page', '() => !!document.querySelector("button")', 120_000);
  await phone.turn('PORTRAIT'); await sized('P', 700); await place();
  log(`${JSON.stringify(await js('() => window.__qa.units()'))}; ${b.ua}`);
  rec = { play: 'before', touches: [], turns: [], faults: [], checks: 0 };
  await load(`${site.url}/${QUERY}&visit#/`);
  const f = args.first ?? 'both';
  // 12s: level 12 opened sideways. 12: as --first says; with "both" by turns.
  const list = args.levels.split(',').map((x, i) => ({ level: LEVELS.find((l) => l.number === parseInt(x))!, first: (x.endsWith('s') || f === 'side' ? 'L' : x.endsWith('u') || f === 'up' ? 'P' : i % 2 ? 'L' : 'P') as Way }));
  let came: 'map' | 'next' = 'map';
  for (const [i, p] of list.entries()) {
    if (LIMIT - (Date.now() - T0) < 6 * 60_000) { log(`LEFT OUT for lack of time: levels ${list.slice(i).map((l) => l.level.number)}`); break; }
    came = await play(p.level, p.first, list[i + 1], came, i);
  }
  log(`ALL: ${result.plays.map((p: any) => `${p.play} ${p.won ? 'won' : 'NOT WON'}${p.faults.length ? `, ${p.faults.length} faults` : ''}${p.lost ? `, ${p.lost} touches lost` : ''}${p.tries.length ? `, ${p.tries.length} tries ended early` : ''}`).join(' | ')}`);
  save();
  await phone.end();
} catch (e) { log(`BROKE OFF: ${short(e instanceof Error ? e.stack : e, 1500)}`); save(); process.exitCode ||= 1; }
process.exit();
