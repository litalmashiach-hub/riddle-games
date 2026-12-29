/**
 * TEST ONLY, never for merging (task VxnAV). Level 12 played by touch on a phone held upright, in Mobile Safari with its own bars on a
 * simulated iPhone, for three versions of the website: live (b640272), v10 (dfe62e1) and pr (931fbc1).
 *
 *   tsx e2e/low12/run.ts --browser safari|chromium --sites DIR (with live, v10, pr in it) --out DIR --plays v10,pr,... [--key F --cert F]
 *                        [--caps JSON] [--size 375x549] [--minutes N] [--prefix se]
 * A play is a version, or version@height for the game in a frame of that height (not Safari's own page size).
 * Every coin is touched in its middle first, then at up to six other free spots. After that it counts as stuck.
 */
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { READ_SCENE } from '../taps/harness';
import { PageGone, Site } from './server';
import { ChromiumPhone, SafariPhone, type Phone, type Point } from './phone';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out), shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari', T0 = Date.now(), LIMIT = Number(args.minutes ?? 150) * 60_000, PRE = args.prefix ?? 'se';
const TRIES = Number(args.tries ?? 7);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => { const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(line.slice(0, 1500)); appendFileSync(join(out, `${PRE}-run-log.txt`), line + '\n'); };
const short = (e: unknown, n = 600) => String(e instanceof Error ? e.message : e).slice(0, n);
const result: any = { plays: [] };
const save = () => writeFileSync(join(out, `${PRE}-result.json`), JSON.stringify(result, null, 1));
const EARLY = `${readFileSync(new URL('./page.js', import.meta.url), 'utf8').replaceAll('__FPS__', args.fps ?? '6')};(${READ_SCENE.toString()})();`;
const TLS = args.key ? { key: args.key, cert: args.cert } : null;
const HOST = TLS && SAFARI ? 'play.level-twelve.test' : '127.0.0.1';
/** The solver's shortest win, as in the team's earlier plays (kit/moves12.json). */
const MOVES = [
  { left: [0, 1, 2, 3], right: [4, 5, 6, 7] },
  { left: [0, 1, 2], right: [8, 9, 10] },
  { left: [8], right: [9] },
];
const FAKE = 8;
const slot = (i: number): [number, number, number] => [((i % 6) - 2.5) * 0.8, 0.95, 1.15 + Math.floor(i / 6) * 0.72];
class Stuck extends Error {}

const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log, { width: +args.size.split('x')[0], height: +args.size.split('x')[1] });
let site: Site;
const js = <T>(src: string, arg?: unknown) => site.run<T>(src, arg);
const wait = async (what: string, src: string, ms: number, arg?: unknown) => {
  const from = Date.now();
  for (;;) {
    if (await js<boolean>(src, arg).catch((e) => { if (e instanceof PageGone) throw e; return false; })) return Date.now() - from;
    if (Date.now() - from > ms) throw new Error(`not seen in ${ms / 1000} s: ${what}; the page says ${await js<string>('() => location.href + " " + document.body.innerText.replace(/\\s+/g, " ").slice(0, 200)').catch((e) => short(e, 200))}`);
    await sleep(200);
  }
};
const shot = async (name: string) => { await phone.shot(join(shots, `${PRE}-${name}`)).catch((e) => log(`picture ${name} failed: ${short(e, 200)}`)); };

// ---- from the page's points to the screen's
let off = { x: 0, y: 0 };
/** Finds where the page lies on the screen: a clear sheet in the page is touched, which presses nothing of the game. */
async function aim(): Promise<string> {
  let said = '';
  for (let n = 1; n <= 6; n++) {
    const win = await phone.screen();
    await js(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); const d = document.createElement('div'); d.id = '__calib'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:transparent'; document.body.appendChild(d); window.__qa.ev.length = 0; return true; }`);
    const pts: Point[] = [[0.3, 0.4], [0.7, 0.62], [0.5, 0.52]].map(([a, b]) => ({ x: Math.round(win.width * a), y: Math.round(win.height * b) }));
    const seen: Point[] = [];
    for (const p of pts) {
      await js('() => { window.__qa.ev.length = 0; return true; }');
      await phone.tap(p);
      let t: Point | null = null;
      for (let i = 0; i < 25 && !t; i++) { await sleep(300); t = await js<Point | null>(`() => { const e = window.__qa.ev.find((q) => q.type === 'touchstart'); return e ? { x: e.x, y: e.y } : null; }`); }
      seen.push(t ?? { x: NaN, y: NaN });
    }
    await sleep(500);
    await js(`() => { document.querySelectorAll('#__calib').forEach((d) => d.remove()); window.__qa.ev.length = 0; return true; }`);
    const dx = pts.map((p, i) => p.x - seen[i].x), dy = pts.map((p, i) => p.y - seen[i].y);
    const err = Math.max(...dx.map((d) => Math.abs(d - dx[0])), ...dy.map((d) => Math.abs(d - dy[0])));
    said = `screen ${win.width}x${win.height}, page ${await js<string>('() => window.__qa.size()')}, the page begins at ${dx[0]},${dy[0]} of the screen; touched ${JSON.stringify(pts)}, the page saw ${JSON.stringify(seen)}; error ${err} pt${n > 1 ? ` (at try ${n})` : ''}`;
    if (err < 2) { off = { x: dx[0], y: dy[0] }; return said; }
    log(`aim, try ${n}: ${said}`);
    await sleep(4000);
  }
  throw new Error(`touches do not land where sent: ${said}`);
}
interface Ev { type: string; t: number; x: number; y: number; on: string }
/** One touch at a point of the page, and what the page got of it. */
async function touch(p: Point, settle = 0): Promise<Ev[]> {
  await js('() => { window.__qa.ev.length = 0; return true; }');
  await phone.tap({ x: p.x + off.x, y: p.y + off.y });
  for (let i = 0; i < 40; i++) { const e = await js<Ev[]>('() => window.__qa.ev.slice()'); if (e.some((q) => q.type === 'touchend' || q.type === 'touchcancel')) break; await sleep(150); }
  await sleep(450 + settle);
  return js<Ev[]>('() => window.__qa.ev.slice()');
}
const brief = (e: Ev[]) => e.filter((q) => ['touchstart', 'touchend', 'touchcancel', 'click'].includes(q.type)).map((q) => `${q.type} ${q.x},${q.y} on ${q.on}`).join('; ') || 'nothing';

// ---- reading the scene
let ids: string[] = [];
const POS = `(a) => { const all = window.__taps.targets(); return a.ids.map((u, i) => { const t = all.find((q) => q.uuid === u); const s = a.slots[i]; return t ? { w: t.world.map((v) => +v.toFixed(2)).join(), at: Math.hypot(t.world[0] - s[0], t.world[1] - s[1], t.world[2] - s[2]) < 0.45 ? 'T' : t.world[0] < 0 ? 'L' : 'R' } : { w: '', at: '?' }; }); }`;
/** Where each coin is once all lie still: T(able), L(eft pan), R(ight pan). */
async function rest(): Promise<string> {
  let last = '', same = 0;
  for (let i = 0; i < 80; i++) {
    const a = await js<{ w: string; at: string }[]>(POS, { ids, slots: ids.map((_, i) => slot(i)) });
    const w = a.map((q) => q.w).join(';');
    if (w === last && ++same >= 2) return a.map((q) => q.at).join('');
    if (w !== last) same = 0;
    last = w;
    await sleep(200);
  }
  throw new Error('the coins never came to rest');
}
interface Spots { mid: Point; box: any; top: string; free: (Point & { d: number })[]; part: number }
/** A coin's middle, what lies on top there, and the spots that are free: farthest from any point that isn't, first. `part`: how much of its touch area is free. */
const spots = (i: number, empty: boolean) => js<Spots>(`(a) => {
  const T = window.__taps, canvas = document.querySelector('canvas'), t = T.targets().find((q) => q.uuid === a.id), s = a.slot;
  const c = a.empty ? T.project([s[0], 0.834, s[2]]) : t.drawn ? { x: (t.drawn.x0 + t.drawn.x1) / 2, y: (t.drawn.y0 + t.drawn.y1) / 2 } : t.screen;
  const pts = []; let own = 0;
  for (let y = c.y - 34; y <= c.y + 34; y += 2) for (let x = c.x - 34; x <= c.x + 34; x += 2) {
    const h = T.firstHit(x, y), mine = !!h && (a.empty ? Math.hypot(h.world[0] - s[0], h.world[2] - s[2]) < 0.3 : h.uuid === a.id);
    if (mine) own++;
    pts.push({ x, y, ok: mine && x >= 1 && y >= 1 && x < innerWidth - 1 && y < innerHeight - 1 && document.elementFromPoint(x, y) === canvas });
  }
  const no = pts.filter((p) => !p.ok), ok = pts.filter((p) => p.ok);
  for (const p of ok) p.d = Math.min(34, ...no.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
  ok.sort((p, q) => q.d - p.d);
  const free = [];
  for (const apart of [8, 5, 3, 1.5]) for (const p of ok) if (free.length < 6 && free.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > apart)) free.push({ x: p.x, y: p.y, d: Math.round(p.d * 10) / 10 });
  return { mid: { x: c.x, y: c.y }, box: a.empty ? null : t.drawn, top: window.__qa.name(document.elementFromPoint(c.x, c.y)), free, part: own ? Math.round((100 * ok.length) / own) : 0 };
}`, { id: ids[i], slot: slot(i), empty });
const LAYOUT = `() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10); }; const p = document.querySelector('.tc-controls'), l = document.querySelector('.tc-ledger'); return { page: window.__qa.size(), panel: p && r(p.firstElementChild || p), panelSays: p && p.innerText.replace(/\\s+/g, ' ').trim(), ledger: l && r(l), ledgerSays: l && l.innerText.replace(/\\s+/g, ' ').trim(), buttons: p && Array.from(p.querySelectorAll('button')).map((b) => [b.textContent.trim(), r(b), b.disabled]) }; }`;
const cover = async () => { const o: any = {}; for (let i = 0; i < 12; i++) { const s = await spots(i, false); o[i + 1] = { middleUnder: s.top, freePercent: s.part, box: s.box && [s.box.x0, s.box.y0, s.box.x1, s.box.y1].map(Math.round) }; } return o; };

// ---- buttons
const BTN = `(re) => { const b = Array.from(document.querySelectorAll('button')).find((q) => { const r = q.getBoundingClientRect(); return r.width > 3 && !q.closest('[inert]') && getComputedStyle(q).visibility !== 'hidden' && new RegExp(re).test((q.getAttribute('aria-label') || '') + '|' + q.textContent.trim()); }); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, off: b.disabled, top: window.__qa.name(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; }`;
async function press(re: string, done: string, arg?: unknown, ms = 20_000) {
  await wait(`button ${re}`, `(re) => { const b = (${BTN})(re); return !!b && !b.off; }`, 60_000, re);
  for (let k = 1; k <= 3; k++) {
    let b = await js<any>(BTN, re), was = '';
    for (let i = 0; i < 30 && JSON.stringify(b) !== was; i++) { was = JSON.stringify(b); await sleep(250); b = await js<any>(BTN, re); }
    if (!b) { if (await js<boolean>(done, arg)) return; throw new Error(`button ${re} went away`); }
    const got = await touch(b);
    for (const from = Date.now(); Date.now() - from < ms; await sleep(200)) if (await js<boolean>(done, arg)) return;
    log(`TOUCH ${k} ON BUTTON ${re} DID NOTHING: at ${Math.round(b.x)},${Math.round(b.y)}, on top ${b.top}; the page got ${brief(got)}`);
  }
  throw new Error(`three touches on button ${re} did nothing`);
}

let rec: any;
async function cameraStill() {
  let last = '', since = Date.now();
  for (const end = Date.now() + 240_000; Date.now() < end; await sleep(150)) {
    const now = JSON.stringify(await js('() => (window.__taps.camera() || []).map((n) => Math.round(n * 1e4))'));
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= 900) return;
  }
  throw new Error('the camera never came to rest');
}
const idle = () => wait('the end of the move', '() => { const s = window.__riddle.getState(); return s.status.kind !== "playing" || !s.busy; }', 240_000);

/** Which spot of a coin comes next: a spot that did nothing isn't tried again in the same position of the phone. */
let nextTry: Record<string, number> = {};
/** Touches coin i (or its empty place) until it goes to `to`. A wrong coin is put right with "Clear", as a player would, and the caller starts the pans anew. */
async function send(i: number, to: string, empty: boolean): Promise<'ok' | 'cleared'> {
  const key = `${i}${empty ? 'e' : ''}`, what = `coin ${i + 1}${empty ? "'s empty place" : ''}`;
  const tried: any[] = [];
  for (;;) {
    const k = nextTry[key] ?? 0;
    const was = await rest();
    const s = await spots(i, empty);
    const at = k === 0 ? s.mid : s.free[k - 1];
    if (k >= TRIES || !at) throw new Stuck(`${what} after ${k} touches; ${s.free.length} free spots seen, ${s.part}% of it free, its middle under ${s.top}`);
    const got = await touch(at);
    let now = was;
    for (const end = Date.now() + (SAFARI ? 6000 : 3000); Date.now() < end && now === was; ) now = await rest();
    const t = { coin: i + 1, empty, touch: k + 1, spot: k === 0 ? 'middle' : `free spot, ${(at as any).d} pt to its edge`, at: [at.x, at.y].map((v) => Math.round(v * 10) / 10), onTop: k === 0 ? s.top : 'scene', freePercent: s.part, got: brief(got), did: now === was ? 'nothing' : `${was} > ${now}` };
    rec.touches.push(t);
    if (now[i] === to) { if (k) { rec.extra++; log(`   ${what} answered at touch ${k + 1}: ${JSON.stringify(t)}`); } else nextTry[key] = 0; return 'ok'; }
    tried.push(t);
    nextTry[key] = k + 1;
    log(`   touch ${k + 1} on ${what} did not do it: ${JSON.stringify(t)}`);
    if (now !== was) {
      rec.wrong++;
      if (/[LR]/.test(now)) await press('Clear', `(a) => { const all = window.__taps.targets(); return a.ids.every((u, i) => { const t = all.find((q) => q.uuid === u), s = a.slots[i]; return Math.hypot(t.world[0] - s[0], t.world[1] - s[1], t.world[2] - s[2]) < 0.45; }); }`, { ids, slots: ids.map((_, i) => slot(i)) });
      return 'cleared';
    }
  }
}
/** Loads the pans of one weighing. A coin goes to the left pan with one touch and on to the right one with a second. */
async function load(m: { left: number[]; right: number[] }, old: boolean) {
  for (let round = 0; round < 12; round++) {
    let again = false;
    for (const [c, to] of [...m.right.map((c) => [c, 'R'] as const), ...m.left.map((c) => [c, 'L'] as const)]) {
      let now = await rest();
      if (now[c] === to) continue;
      if (now[c] === 'T') { if ((await send(c, 'L', false)) === 'cleared') { again = true; break; } now = await rest(); }
      // Today's website moves a coin on when the coin itself is touched on its pan; the newer ones when its empty place is touched.
      if (to === 'R' && now[c] === 'L') if ((await send(c, 'R', !old)) === 'cleared') { again = true; break; }
    }
    const now = await rest();
    if (!again && [...now].every((q, c) => q === (m.left.includes(c) ? 'L' : m.right.includes(c) ? 'R' : 'T'))) return;
    if (!again) log(`   the pans hold ${now}, not what was meant; once more`);
  }
  throw new Error('the pans never held what was meant');
}

/** When a coin can't be picked up: what took the touch. Three checks beside the readings. */
async function proof(name: string, old: boolean, why: string) {
  const c = rec.touches.at(-1).coin - 1, empty = rec.touches.at(-1).empty;
  const p: any = { why, layout: await js(LAYOUT), coins: await cover() };
  // Where the touches of this coin went, drawn on the page for the picture only; it takes no touches.
  await js(`(a) => { const d = document.createElement('div'); d.id = '__marks'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none'; d.innerHTML = a.map((p, i) => '<div style="position:absolute;left:' + (p[0] - 5) + 'px;top:' + (p[1] - 5) + 'px;width:10px;height:10px;border-radius:9px;border:2px solid #f0f;box-sizing:border-box"></div>').join(''); document.body.appendChild(d); return true; }`, rec.touches.filter((t: any) => t.coin === c + 1 && t.empty === empty).slice(-TRIES).map((t: any) => t.at));
  await sleep(700);
  await shot(`${name}-stuck-touches-marked`);
  await js(`() => { document.querySelectorAll('#__marks').forEach((d) => d.remove()); return true; }`);
  const was = await rest();
  const s = await spots(c, empty);
  // 1. The same touch once more: what got it?
  const a = await touch(s.mid, 1500);
  p.again = { at: s.mid, onTop: s.top, got: brief(a), did: (await rest()) === was ? 'nothing' : `${was} > ${await rest()}` };
  // 2. A coin of the back row, aimed at in the same way: does it answer?
  const b = [0, 1, 2, 3, 4, 5].find((i) => was[i] === 'T')!;
  const t0 = await rest(), sb = await spots(b, false), gb = await touch(sb.mid, 1500), t1 = await rest();
  p.backRow = { coin: b + 1, at: sb.mid, onTop: sb.top, got: brief(gb), did: t0 === t1 ? 'nothing' : `${t0} > ${t1}` };
  // 3. The panel lets touches through, for this check alone, and the first touch is made once more on the same spot.
  await js(`() => { const s = document.createElement('style'); s.id = '__through'; s.textContent = '.tc-controls, .tc-controls * { pointer-events: none !important }'; document.head.appendChild(s); return true; }`);
  const t2 = await rest(), s3 = await spots(c, empty), g3 = await touch(s3.mid, 1500), t3 = await rest();
  p.panelLetsThrough = { at: s3.mid, onTop: s3.top, got: brief(g3), did: t2 === t3 ? 'nothing' : `${t2} > ${t3}`, coinMoved: t2[c] !== t3[c] };
  await js(`() => { document.querySelectorAll('#__through').forEach((d) => d.remove()); return true; }`);
  if (/[LR]/.test(t3)) await clear();
  rec.proof = p;
  log(`   PROOF ${JSON.stringify({ again: p.again, backRow: p.backRow, panelLetsThrough: p.panelLetsThrough })}`);
  log(`   LAYOUT ${JSON.stringify(p.layout)}`);
  log(`   COINS ${JSON.stringify(p.coins)}`);
  save();
}
const clear = () => press('Clear', `(a) => { const all = window.__taps.targets(); return a.ids.every((u, i) => { const t = all.find((q) => q.uuid === u), s = a.slots[i]; return Math.hypot(t.world[0] - s[0], t.world[1] - s[1], t.world[2] - s[2]) < 0.45; }); }`, { ids, slots: ids.map((_, i) => slot(i)) });

let port = Number(args.port ?? 8765), opened = false;
async function open(version: string, height: number | null) {
  const last = site;
  site = new Site(resolve(args.sites, version), HOST, port++, TLS, EARLY);
  const url = height ? `${site.url}/frame?h=${height}` : `${site.url}/?all&debug#/level/twelve-coins`;
  // The same tab goes on to the next version, so that no row of tabs takes height away.
  if (opened) await last.run('(u) => { setTimeout(() => { (window.top || window).location.href = u; }, 60); return true; }', url).catch((e) => log(`   ${short(e, 200)}`));
  else await phone.open(url);
  let b = await site.came(0, 240_000);
  if (!b) { log(`the page did not come; asked ${JSON.stringify(site.asked.slice(0, 5))}; screen ${JSON.stringify(await phone.words())}`); await shot(`no-page-${version}`); await phone.open(url); b = await site.came(0, 240_000); }
  if (!b) throw new Error('Safari never showed the page');
  opened = true;
  return b;
}

async function play(spec: string, nth: number) {
  const [version, h] = spec.split('@'), height = h ? Number(h) : null, old = version === 'live', name = `${spec.replace('@', '-frame-')}${nth > 1 ? `-${nth}` : ''}`;
  rec = { play: name, version, frameHeight: height, touches: [], extra: 0, wrong: 0, stuck: [], result: '' };
  result.plays.push(rec);
  nextTry = {};
  const from = Date.now();
  log(`===== ${name}`);
  try {
    await phone.turn('PORTRAIT');
    const b = await open(version, height);
    rec.born = b;
    await wait('level 12', '() => !!window.__riddle && window.__riddle.getState().level.id === "twelve-coins"', 240_000);
    rec.units = await js('() => window.__qa.units()');
    log(`page sizes: ${JSON.stringify(rec.units)}; ${b.ua}`);
    await wait('the scene', `() => !!(window.__taps && window.__taps.ready()) && !document.querySelector('[role=status][aria-label="Loading level"]') && !!(${BTN})("Let's go")`, 240_000);
    await sleep(1500);
    rec.aim = [await aim()];
    log(`aim: ${rec.aim[0]}`);
    await shot(`${name}-0-rules-card`);
    for (let i = 0; i < 4 && (await js<boolean>(`() => !!document.querySelector('[role=dialog]')`)); i++) await press("Let's go", `() => !(${BTN})("Let's go")`);
    await cameraStill(); await idle();
    // The turn-your-phone tip stays for 4.5 seconds and takes no touches.
    await sleep(5500);
    ids = await js<string[]>(`(s) => s.map((p) => window.__taps.targets().filter((t) => t.handlers.includes('onClick')).map((t) => [Math.hypot(t.world[0] - p[0], t.world[1] - p[1], t.world[2] - p[2]), t.uuid]).sort((a, b) => a[0] - b[0])[0][1])`, Array.from({ length: 12 }, (_, i) => slot(i)));
    if (new Set(ids).size !== 12 || (await rest()) !== 'T'.repeat(12)) throw new Error(`the twelve coins were not told apart: ${await rest()}`);
    rec.start = { layout: await js(LAYOUT), coins: await cover() };
    log(`before the first touch: ${JSON.stringify(rec.start)}`);
    await shot(`${name}-1-before-first-coin`);
    let side = false;
    for (let m = 0; m < 4; m++) {
      for (;;) {
        try {
          if (m < 3) {
            await load(MOVES[m], old);
            if (m === 0) { rec.loaded = { layout: await js(LAYOUT) }; log(`first weighing loaded: ${JSON.stringify(rec.loaded)}`); await shot(`${name}-2-first-weighing-loaded${side ? '-sideways' : ''}`); }
            await press('Weigh(?!ing)', '(n) => window.__riddle.getState().moves.length === n', m + 1, 40_000);
          } else {
            await press('Name the fake', `() => /Tap the coin/.test(document.querySelector('.tc-controls').textContent)`);
            for (let k = 0; ; k++) {
              await rest();
              const s = await spots(FAKE, false), at = k === 0 ? s.mid : s.free[k - 1];
              if (k >= TRIES || !at) throw new Stuck(`naming coin ${FAKE + 1} after ${k} touches`);
              const got = await touch(at, 800), says = await js<string>(`() => document.querySelector('.tc-controls').innerText.split('\\n')[0]`);
              rec.touches.push({ coin: FAKE + 1, naming: true, touch: k + 1, at: [at.x, at.y].map(Math.round), onTop: s.top, freePercent: s.part, got: brief(got), did: says });
              if (says.includes(`Coin ${FAKE + 1} is`)) { if (k) rec.extra++; break; }
              if (!/Tap the coin/.test(says)) throw new Error(`naming took another coin: ${says}`);
            }
            await press('Lighter', '() => window.__riddle.getState().moves.length === 4');
          }
          break;
        } catch (e) {
          if (!(e instanceof Stuck)) throw e;
          log(`STUCK ${side ? 'sideways' : 'upright'}, in ${m < 3 ? `weighing ${m + 1}` : 'the naming'}: ${e.message}`);
          rec.stuck.push({ side, move: m + 1, why: e.message, pans: await rest() });
          await shot(`${name}-stuck${side ? '-sideways' : ''}`);
          save();
          if (side || height) throw e;
          if (m < 3) await proof(name, old, e.message);
          // As a player would: the phone is turned sideways, and the level goes on.
          const was = await rest();
          await phone.turn('LANDSCAPE');
          side = true; nextTry = {};
          await sleep(1500); await cameraStill();
          const s = await aim();
          rec.aim.push(s);
          rec.turned = { pansBefore: was, pansAfter: await rest(), units: await js('() => window.__qa.units()'), layout: await js(LAYOUT) };
          log(`turned sideways: ${s}; ${JSON.stringify(rec.turned)}`);
          await shot(`${name}-turned`);
        }
      }
      await idle(); await sleep(1200);
      // The coins fly back after a weighing.
      if (m < 2) for (let i = 0; i < 40 && (await rest()) !== 'T'.repeat(12); i++) await sleep(300);
    }
    await wait('the win card', `() => Array.from(document.querySelectorAll('h2')).some((q) => q.textContent.includes('Solved'))`, 120_000);
    await sleep(1500);
    const st = await js<any>('() => { const s = window.__riddle.getState(); return { status: s.status, moves: s.moves }; }');
    rec.result = `${st.status.kind === 'won' ? 'WON' : 'NOT WON'} by touch${side ? ', only after the phone was turned sideways' : height ? ` in a frame ${height} high` : ' upright'}`;
    rec.moves = st.moves;
    await shot(`${name}-3-won`);
    if (!side && !height) {
      // Does the page grow when a finger is drawn over it, as Safari does with pages that scroll?
      const w = await phone.screen(), was = await js<string>('() => window.__qa.size()');
      await phone.drag({ x: w.width / 2, y: w.height * 0.72 }, { x: w.width / 2, y: w.height * 0.25 }); await sleep(1500);
      const up = await js<string>('() => window.__qa.size()');
      await phone.drag({ x: w.width / 2, y: w.height * 0.25 }, { x: w.width / 2, y: w.height * 0.72 }); await sleep(1500);
      rec.drawn = { before: was, fingerUp: up, fingerDown: await js<string>('() => window.__qa.size()') };
      log(`finger drawn up and down after the win: ${JSON.stringify(rec.drawn)}`);
    }
  } catch (e) {
    rec.result = e instanceof Stuck ? `STUCK ${rec.stuck.length > 1 ? 'sideways as well' : ''} by touch` : `BROKE OFF, says nothing about the game: ${short(e, 400)}`;
    if (!(e instanceof Stuck)) { await shot(`${name}-broke-off`); log(`the screen's own words: ${JSON.stringify(await phone.words().catch(() => []))}`); }
  }
  rec.sizes = await js<any>('() => window.__qa.sizes').catch(() => null);
  rec.errors = await js<any>('() => window.__qa.errors').catch(() => null);
  rec.seconds = Math.round((Date.now() - from) / 1000);
  log(`RESULT ${name}: ${rec.result}; ${rec.touches.length} touches on coins, ${rec.extra} coins needed more than one, ${rec.wrong} wrong coins; every size of the page: ${JSON.stringify(rec.sizes)}; errors ${JSON.stringify(rec.errors)}; ${rec.seconds} s`);
  save();
}

try {
  await phone.start();
  log('phone ready');
  const count: Record<string, number> = {};
  let ownHeight = 0;
  for (const spec of args.plays.split(',')) {
    if (LIMIT - (Date.now() - T0) < 9 * 60_000) { log(`LEFT OUT for lack of time: ${spec}`); continue; }
    const h = Number(spec.split('@')[1] ?? 0);
    if (h && ownHeight && (h > ownHeight || ownHeight - h < 5)) { log(`left out: ${spec}, as Safari's own page is ${ownHeight} high`); continue; }
    await play(spec, (count[spec] = (count[spec] ?? 0) + 1));
    if (!rec.frameHeight) ownHeight ||= rec.units ? Number(rec.units.inner.split('x')[1]) : 0;
    if (/Safari never showed/.test(rec.result)) { process.exitCode = 3; break; }
  }
  log(`ALL: ${result.plays.map((p: any) => `${p.play}: ${p.result}`).join(' | ')}`);
  await phone.end();
} catch (e) { log(`BROKE OFF: ${short(e instanceof Error ? e.stack : e, 1500)}`); save(); process.exitCode ||= 1; }
process.exit();
