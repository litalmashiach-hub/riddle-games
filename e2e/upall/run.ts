/**
 * TEST ONLY, never for merging (task WCafr). Whole levels won by touch on a phone held upright, in Mobile Safari with its own bars on a
 * simulated iPhone. The repository's own tap players (e2e/taps/players) say what to touch; every touch is XCTest's, and the page writes
 * down what got it.
 *
 *   tsx e2e/upall/run.ts --browser safari|chromium --sites DIR (with new and live in it) --out DIR --levels 5,9,... [--site new]
 *                        [--key F --cert F --caps JSON] [--size 375x549] [--minutes N] [--prefix se] [--closest N]
 *
 * A piece is touched in its middle first. If something of the page takes that touch, up to six other free spots follow. If none works, the
 * level counts as stuck: the phone is turned sideways, the level goes on, and today's website is played upright on the same level.
 * If the scene gets a touch and nothing or something else happens, the level starts again on a fresh page, that touch aimed elsewhere.
 */
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { READ_SCENE, TapFault, Taps, waitCameraStill, waitIdle, type TapRecord, type Target, type Vec3 } from '../taps/harness';
import { PLAYERS } from '../taps/players';
import { LocatorLike, PageLike } from './pagelike';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone, type Point } from './phone';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', T0 = Date.now(), LIMIT = Number(args.minutes ?? 150) * 60_000, PRE = args.prefix ?? 'se';
const SPOTS = 7, ATTEMPTS = Number(args.attempts ?? 4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-run-log.txt`), line + '\n'); };
const short = (e: unknown, n = 600) => String(e instanceof Error ? e.message : e).slice(0, n);
const r1 = (n: number) => Math.round(n * 10) / 10;
const result: any = { plays: [] };
const save = () => writeFileSync(join(out, `${PRE}-result.json`), JSON.stringify(result));
const EARLY = `${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', args.fps ?? '6')};(${READ_SCENE.toString()})();`;
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const HOST = TLS && SAFARI ? 'play.all-levels.test' : '127.0.0.1';
const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log, { width: +(args.size ?? '375x549').split('x')[0], height: +(args.size ?? '375x549').split('x')[1] });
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

let port = Number(args.port ?? 8765), opened = false;
async function open(where: string, id: string) {
  const last = site;
  site = new Site(resolve(args.sites, where), HOST, port++, TLS, EARLY);
  const url = `${site.url}/?all&debug${args.query ?? ''}#/level/${id}`;
  // The same tab goes on to the next play, so that no row of tabs takes height away.
  if (opened) await last.run('(u) => { setTimeout(() => { location.href = u; }, 60); return true; }', url, 60_000).catch((e) => log(`   ${short(e, 200)}`));
  else await phone.open(url);
  let b = await site.came(0, opened ? 120_000 : 240_000);
  if (!b) { log(`the page did not come; screen ${JSON.stringify(await phone.words().catch(() => []))}`); await phone.open(url); b = await site.came(0, 240_000); }
  if (!b) throw new Error('Safari never showed the page');
  opened = true;
  return b;
}

/** One try of a level on a fresh page. */
async function attempt(level: LevelCase, where: string, sideways: boolean) {
  side = false;
  await phone.turn('PORTRAIT');
  const b = await open(where, level.id);
  await wait(`level ${level.id}`, '(id) => !!window.__riddle && window.__riddle.getState().level.id === id', 240_000, level.id);
  await wait('the scene', `() => !!(window.__taps && window.__taps.ready()) && !document.querySelector('[role=status][aria-label="Loading level"]') && !!window.__qa.find({ role: 'button', name: "Let's go" })`, 240_000);
  await sleep(1000);
  const page = new PageLike(site, touch), sizeNow = () => js<{ width: number; height: number }>('() => ({ width: innerWidth, height: innerHeight })');
  const size = await sizeNow();
  const turn = async () => {
    await phone.turn('LANDSCAPE'); side = true; await sleep(1500); Object.assign(size, await sizeNow()); await waitCameraStill(page as any, 900, 120_000);
    rec.turned = { aim: await aim(), units: await js('() => window.__qa.units()') };
    log(`   turned sideways: ${JSON.stringify(rec.turned)}`); await shot(`${rec.play}-turned`); return true;
  };
  const taps = new PhoneTaps(page, level, size, turn);
  rec.units ??= await js('() => window.__qa.units()');
  // How finely the scene is drawn tells HD from SD: 1.5 against 1.25 on a phone.
  rec.drawn = await js('() => { const c = [...document.querySelectorAll("canvas")].find((q) => window.__qa.shown(q)); return { canvas: c.width + "x" + c.height, perPoint: Math.round((100 * c.width) / c.getBoundingClientRect().width) / 100 }; }');
  rec.aim = await aim();
  log(`   ${rec.aim}${result.plays.length === 1 ? `; ${JSON.stringify(rec.units)}; ${b.ua}` : ''}; drawn ${JSON.stringify(rec.drawn)}`);
  for (let i = 0; i < 4 && (await js<boolean>(`() => !!document.querySelector('[role=dialog]')`)); i++) { await taps.tapButton(page.getByRole('button', { name: "Let's go" }), 'the "Let\'s go!" button'); await page.waitForFunction(() => !(window as any).__qa.find({ role: 'button', name: "Let's go" }), undefined, { timeout: 30_000 }); }
  if (sideways) await turn();
  await waitCameraStill(page as any, 900, 240_000);
  await waitIdle(page as any, 240_000);
  // The turn-your-phone tip stays for some seconds and takes no touches.
  await sleep(5000);
  await shot(`${rec.play}-1-start`);
  const player = PLAYERS[level.id];
  await player.setup?.(taps);
  for (const [i, move] of level.moves.entries()) {
    taps.step = i + 1;
    const before = await taps.snapshot();
    if (before.moves.length !== i) throw new Error(`${before.moves.length} moves were made before move ${i + 1}`);
    await player.move(taps, move as any, before.state, i);
    try { await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 40_000 }); } catch (e) { if (e instanceof PageGone) throw e; throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}; ${taps.lastTouch()}`); }
    const after = await page.evaluate(([prev, want]: any) => { const s = (window as any).__riddle.getState(), r = s.level.rules; return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: r.key(s.history[s.history.length - 1]) === r.key(r.apply(prev, want)) }; }, [before.state, move]);
    if (after.count !== i + 1 || !after.same) throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)}; ${taps.lastTouch()}`);
    rec.movesMade = i + 1;
    // The picture of the busiest moment: half way.
    if (i + 1 === Math.ceil(level.moves.length / 2)) await shot(`${rec.play}-2-half-way`);
    await waitIdle(page as any, 240_000);
  }
  await wait('the win card', `() => !!window.__qa.find({ role: 'heading', name: 'Solved' })`, 120_000);
  await sleep(1200);
  const st = await js<any>(`() => { const s = window.__riddle.getState(); return { kind: s.status.kind, moves: s.moves.length, stars: !!document.querySelector('[aria-label="3 of 3 stars"]'), hints: s.hintsUsed }; }`);
  rec.end = st;
  await shot(`${rec.play}-3-won`);
  if (st.kind !== 'won') throw new Error(`the card shows and the session says ${st.kind}`);
}

async function play(level: LevelCase, where: string) {
  const name = `${where === 'new' ? '' : `${where}-`}L${String(level.number).padStart(2, '0')}`, from = Date.now();
  rec = { play: name, site: where, level: level.number, id: level.id, title: level.title, moves: level.moves.length, touches: [], lost: 0, stuck: [], tries: [], result: '' };
  result.plays.push(rec);
  shift = {};
  log(`===== ${name} ${level.title}, ${level.moves.length} moves`);
  let faults = 0;
  for (let n = 1; ; n++) {
    rec.movesMade = 0;
    const firstTouch = rec.touches.length;
    try {
      const sideways = faults >= ATTEMPTS;
      await attempt(level, where, sideways);
      rec.result = side ? 'WON ONLY AFTER THE TURN SIDEWAYS' : 'WON upright';
      rec.winningTouches = rec.touches.slice(firstTouch).filter((t: any) => t.sent).length;
      break;
    } catch (e) {
      const t = { try: n, step: rec.movesMade + 1, side, kind: e instanceof TapFault ? e.kind : e instanceof Stuck ? 'stuck' : e instanceof PageGone ? 'page gone' : 'test', why: short(e, 500) };
      rec.tries.push(t);
      log(`   TRY ${n} ENDED: ${JSON.stringify(t)}`);
      await shot(`${name}-try-${n}-ended`);
      if (e instanceof Stuck) { rec.result = 'STUCK upright and sideways'; break; }
      if (/never showed the page/.test(t.why)) { rec.result = 'NOT PLAYED: the page never came'; break; }
      if (e instanceof TapFault) {
        const last = rec.touches.filter((q: any) => q.sent && !q.button).at(-1);
        if (last) { last.did = `${last.did}; then ${e.kind}`; const key = `${last.step}|${last.what}`; shift[key] = (shift[key] ?? 0) + 1; }
        if (faults >= ATTEMPTS) { rec.result = `STUCK upright and sideways: ${t.why}`; break; }
        faults++;
        if (faults === ATTEMPTS) { rec.stuck.push({ side: false, step: t.step, why: `${ATTEMPTS} tries ended in a touch that did not do it: ${t.why}` }); log(`   STUCK UPRIGHT after ${ATTEMPTS} tries: ${t.why}`); }
      } else if (n - faults >= 3) { rec.result = `NOT PLAYED TO THE END, for a reason in the test: ${t.why}`; break; }
    }
    save();
  }
  rec.sizes = await js<any>('() => window.__qa.sizes', undefined).catch(() => null);
  rec.errors = await js<any>('() => window.__qa.errors', undefined).catch(() => null);
  rec.seconds = Math.round((Date.now() - from) / 1000);
  const sent = rec.touches.filter((t: any) => t.sent), sc = rec.touches.filter((t: any) => !t.button);
  rec.least = { freePercent: Math.min(...sc.map((t: any) => t.freePercent)), toPage: Math.min(...sc.map((t: any) => t.toPage)), size: Math.min(...sc.map((t: any) => t.size)) };
  log(`RESULT ${name}: ${rec.result}; ${sent.length} touches, ${rec.lost} lost, ${rec.touches.length - sent.length} middles covered, ${rec.tries.length} tries ended early; least free ${JSON.stringify(rec.least)}; end ${JSON.stringify(rec.end)}; sizes ${JSON.stringify(rec.sizes)}; errors ${JSON.stringify(rec.errors)}; ${rec.seconds} s`);
  save();
}

try {
  await phone.start();
  log('phone ready');
  const where = args.site || 'new';
  for (const n of args.levels.split(',').map(Number)) {
    const level = LEVELS.find((l) => l.number === n);
    if (!level) { log(`no level ${n}`); continue; }
    if (LIMIT - (Date.now() - T0) < 6 * 60_000) { log(`LEFT OUT for lack of time: level ${n}`); continue; }
    await play(level, where);
    // Today's website has levels 1 to 30. Its level 12 words the pans in another way, which this player can't read; it was won in Safari before (VxnAV).
    if (where === 'new' && rec.stuck.length && n <= 30 && n !== 12) await play(level, 'live');
  }
  const near = result.plays.filter((p: any) => p.site === 'new' && p.least).sort((a: any, b: any) => (b.stuck.length - a.stuck.length) || (b.lost + b.tries.length - a.lost - a.tries.length) || a.least.freePercent - b.least.freePercent || a.least.toPage - b.least.toPage).slice(0, Number(args.closest ?? 4)).map((p: any) => p.level);
  writeFileSync(join(out, `${PRE}-closest.txt`), near.join(','));
  log(`ALL: ${result.plays.map((p: any) => `${p.play}: ${p.result}`).join(' | ')}; closest to trouble ${near}`);
  await phone.end();
} catch (e) { log(`BROKE OFF: ${short(e instanceof Error ? e.stack : e, 1500)}`); save(); process.exitCode ||= 1; }
process.exit();
