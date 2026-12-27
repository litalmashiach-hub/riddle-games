/**
 * TEST ONLY (task FJMjf). Is the first touch on "Let's go!" lost around the message "This level can't be shown"?
 *
 *   tsx e2e/app/lost-tap.ts --world simulator --build as-it-is --label mini-as-it-is --out out/x --caps ... --bundle-id ... --udid ... --plan "back:20+other:20/helper:12+page-gone:12"
 *   tsx e2e/app/lost-tap.ts --world chromium --dist apps/web/dist-app --size 667x375 --build as-it-is --label try --out out/try --plan "back:2"
 *
 * Each trial: a level with two moves made, its scene drawn, its rules card up; something happens; ONE touch on "Let's go!";
 * then all that the page wrote down of it goes to trials.jsonl. If the card is still there, a second touch, as a player would.
 * Nothing is judged here: lost-tap-count.py does that, from the raw lines, and can do it again later.
 *
 *   ORDINARY, nothing forced
 *     back         Home Screen for a while, back, touched at once
 *     other        another app in front for a while, back, touched at once
 *     loading      the page opened at the unfinished level and left at once, before its scene is drawn; away 35 to 50 s
 *   FORCED
 *     away-ended   as "back", and WebKit's graphics process ended once meanwhile, as iOS may do to free memory
 *     helper       that process ended with the card up, its successor frozen for 3.5 to 4.5 s and ended; touched meanwhile or after
 *   FORCED, the second way: the page itself drops the picture (WEBGL_lose_context). Needs no process to be ended.
 *     away-page    dropped as the page is hidden, given back 0 to 3 s after the return
 *     page-before  dropped, the page stands still for 4 s, touched meanwhile: before the message is there
 *     page-comes   touched around the moment the message comes, the page running freely
 *     page-gone    touched around the moment the message goes
 *   CONTROL, nothing forced: is an early touch after a return lost where no rules card and no message exist?
 *     map          the level map in front, another app for 5 to 10 s, back, one touch at once on "About and settings"
 *   THE MESSAGE'S OWN BUTTONS, pressed by a finger once the message takes touches
 *     press-again  the graphics process ended, the new one frozen for 3.5 s and ended too; what the system then gives back is
 *     press-exit   dropped again by the page, so that the message stays; then a finger on "Try again", or on "All levels"
 *   IN THE MIDDLE OF A LEVEL
 *     mid-comes    no rules card; the page drops the picture; touched where "All levels" will lie, around the moment it comes
 * If no graphics process is found, "helper" and "away-ended" are played as "page-before" and "away-page", and say so.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS } from '../levels';
import { sleep } from './fake-page';
import { APPS, chromium, gtk, simulator, type Json, type World } from './lost-tap-worlds';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((all, a, i, v) => (a.startsWith('--') ? [...all, [a.slice(2), v[i + 1]?.startsWith('--') ? 'true' : (v[i + 1] ?? 'true')]] : all), []));
const out = resolve(args.out ?? 'out/lost-tap');
mkdirSync(join(out, 'shots'), { recursive: true });
const T0 = Date.now();
const log = (s: string) => { const line = `${((Date.now() - T0) / 1000).toFixed(1).padStart(7)}s ${s}`; console.log(line); appendFileSync(join(out, 'run-log.txt'), line + '\n'); };
const LIMIT = T0 + Number(args.minutes ?? 150) * 60_000;
/** Quick to draw on a hosted Mac (4 to 11 s, WE986's run), and "All levels" lies over 60 % of the button on a sideways iPhone SE. Level 3 is the one the fault was found in. */
const IDS = (args.levels ?? '20,24,3,22').split(',').map((n) => LEVELS.find((l) => l.number === Number(n))!);
const AWAY = args['away-seconds'] ? String(args['away-seconds']).split(',').map(Number) : [5, 20, 60, 10, 30, 5, 15, 40];
const KILLS = ['helper', 'away-ended'];
const INSTEAD: Record<string, string> = { helper: 'page-before', 'away-ended': 'away-page' };
/** A picture is lost this long before the game says so (CONTEXT_LOST_GRACE_MS). */
const GRACE = 2500;

let w: World;
let level = IDS[0];
let n = 0;
let pageId = '';
let lastKill = 0;
let noHelper = '';
/** From sending a touch to the page's finger-down, learned from the trials so far; per kind of touch. */
const lags: Record<string, number[]> = { tap: [], finger: [] };
const lag = (how: string) => { const a = lags[how].slice(-9).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : args.world === 'simulator' ? 490 : 10; };
/** Where each level's button lies, and where the message's "All levels" lies over it. */
const places: Record<string, { go: number[]; all?: number[] }> = {};

const where = () => w.exec<Json>('() => window.__lt.where()');
const until = async (what: string, ok: (s: Json) => boolean, ms: number) => {
  const end = Date.now() + ms;
  for (;;) {
    // One look that fails (a page just starting, a link just cut) is no reason to stop.
    const s: Json = await where().catch((e) => ({ failed: String(e).slice(0, 200) }));
    if (!s.failed && ok(s)) return s;
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for ${what}: ${JSON.stringify(s)}`);
    await sleep(250);
  }
};
const calm = (s: Json) => s.card === 'up' && s.drawn && !s.msg && !s.dead && !s.lost && !s.hidden;

/** The level afresh, by its address, with two moves made by the game's debug hook. Its rules card is up, its scene drawn. */
async function open(l: (typeof IDS)[number]) {
  level = l;
  await w.exec("() => { location.hash = '#/'; return true; }");
  await until('the map', (s) => s.map && !s.rules, 60_000);
  await w.exec('(id) => { location.hash = "#/level/" + id; return true; }', l.id);
  // On a slow Mac the first drawing can outlast the game's 30 s: then its message comes and goes here, before any trial.
  await until(`level ${l.number}'s card and scene`, calm, 240_000);
  for (let i = 0; i < Math.min(2, l.moves.length - 1); i++) {
    await w.exec('(m) => { window.__riddle.getState().play(m); return true; }', l.moves[i]);
    const end = Date.now() + 60_000;
    while (!(await w.exec<boolean>('(k) => { const s = window.__riddle.getState(); return s.moves.length === k && !s.busy; }', i + 1))) { if (Date.now() > end) throw new Error('a move by the hook was not taken'); await sleep(200); }
  }
  await until('the saved moves', (s) => s.saved > 0, 20_000);
}

/** Ready for a trial: the card up over a drawn scene, everything at rest. Says whether the card is the one of a fresh opening. */
async function ready(l: (typeof IDS)[number]): Promise<'opened' | 'card shown again'> {
  let s = await where();
  if (s.id !== pageId || s.hash !== `#/level/${l.id}` || !s.moves || !s.saved) { await open(l); pageId = (await where()).id; await sleep(1200); await note(); return 'opened'; }
  if (s.card !== 'up') {
    await until('the card gone', (x) => x.card === 'none' && !x.msg, 60_000);
    await w.exec("() => { document.querySelector('button[aria-label=\"Rules\"]').click(); return true; }");
  }
  await until('the card up again', calm, 90_000);
  await sleep(1200); // it slides in on a spring
  await note();
  return 'card shown again';
}
const note = async () => { const s = await where(); places[level.id] = { ...places[level.id], go: s.go }; if (s.over?.all) places[level.id].all = s.over.all; };

/** The point to touch: where "All levels" would lie over "Let's go!", else the button's middle (iPads: they never meet). */
function aim(id: string): { x: number; y: number; why: string } {
  const { go, all } = places[id];
  if (all) {
    const x0 = Math.max(go[0], all[0]), x1 = Math.min(go[0] + go[2], all[0] + all[2]), y0 = Math.max(go[1], all[1]), y1 = Math.min(go[1] + go[3], all[1] + all[3]);
    // Points in turn over the shared part, 6 points clear of its edges.
    if (x1 - x0 > 20 && y1 - y0 > 14) return { x: Math.round(x0 + 6 + (x1 - x0 - 12) * [0.5, 0.2, 0.8][n % 3]), y: Math.round(y0 + 6 + (y1 - y0 - 12) * [0.5, 0.8, 0.2][n % 3]), why: 'where "All levels" lies over it' };
  }
  return { x: Math.round(go[0] + go[2] * [0.5, 0.3, 0.7][n % 3]), y: Math.round(go[1] + go[3] / 2), why: 'on its middle line' };
}

/** Before the counted trials: where the message's buttons lie in each level. The page is then started anew, so nothing of it is left. */
async function measure() {
  for (const l of IDS) {
    try {
      await open(l);
      await note();
      const k = await w.exec<Json>('() => window.__lt.force({ in: 0, loseFor: 4500 })');
      if (!k.pictures) throw new Error('no picture to drop');
      const s = await until('the message', (x) => x.msg && x.over?.all, 40_000);
      places[l.id].all = s.over.all;
      if (l === IDS[0]) await w.picture(`${args.label}-message-over-card`);
      await until('the picture back', calm, 90_000);
      log(`level ${l.number}: ${JSON.stringify(places[l.id])}; touches go to ${JSON.stringify(aim(l.id))}`);
    } catch (e) { log(`level ${l.number}: the message could not be measured: ${String(e).slice(0, 300)}`); await fresh(); }
  }
  await fresh();
}
async function fresh() {
  for (let k = 1; ; k++) {
    try { return await startAnew(); }
    catch (e) { log(`the app did not start anew, try ${k} of 3: ${String(e).slice(0, 300)}`); if (k === 3) throw e; await sleep(5000); }
  }
}
async function startAnew() {
  // Stars in every level; no unfinished level, in both of the app's stores.
  const seed = (stars: Json) => { const P = 'riddle-games:progress:v1', L = 'riddle-games:level:v1', text = JSON.stringify({ ...JSON.parse(localStorage.getItem(P) ?? '{}'), stars }); localStorage.setItem(P, text); localStorage.setItem(L, ''); const p = (window as any).Capacitor?.Plugins?.Preferences; if (p) { p.set({ key: P, value: text }); p.set({ key: L, value: '' }); } history.replaceState(null, '', location.pathname); return true; };
  await w.exec(`${seed}`, Object.fromEntries(LEVELS.map((l) => [l.id, 3]))).catch((e) => log(`seeding: ${String(e).slice(0, 200)}`));
  await sleep(1500);
  await w.restart();
  await until('the map after a start', (s) => s.map || s.rules, 180_000);
  pageId = '';
}

async function trial(kase: string, i: number) {
  const l = IDS[Math.floor(n / 5) % IDS.length]; // five trials a level, then the next, opened afresh
  if (KILLS.includes(kase)) { const wait = lastKill + 40_000 - Date.now(); if (wait > 0) await sleep(wait); }
  const start = await ready(l);
  const at = aim(l.id);
  const how: 'tap' | 'finger' = i % 2 ? 'finger' : 'tap';
  const hold = [60, 90, 200, 60][i % 4];
  const rec: Json = { n: ++n, build: args.build, label: args.label, kase, i, level: l.number, start, at, how, hold: how === 'finger' ? hold : null, load: w.load(), pageBefore: pageId, movesBefore: (await where()).saved, box: places[l.id] };
  const t0 = (rec.t0 = await w.exec<number>('() => Date.now()'));
  const send = async (when?: number) => {
    // `when`: the moment the finger should be down, on the page's clock.
    if (when) await sleep(when - lag(how) - Date.now());
    rec.sent = Date.now();
    await w.touch(at.x, at.y, how, hold);
    rec.touchCallMs = Date.now() - rec.sent;
  };
  const away = async (app: string, seconds: number, meanwhile?: () => Promise<void>) => {
    rec.away = { app, seconds };
    rec.leaveSent = Date.now();
    await w.leave(app);
    rec.left = Date.now();
    await meanwhile?.();
    await sleep(rec.leaveSent + seconds * 1000 - Date.now());
    rec.backHow = i % 4 < 2 ? 'activate' : 'launch';
    rec.backSent = Date.now();
    await w.back(rec.backHow);
    rec.backDone = Date.now();
    await send();
    await w.find();
  };
  const seconds = AWAY[i % AWAY.length];

  if (kase === 'back') await away('home', seconds);
  else if (kase === 'other') await away(APPS[i % APPS.length], seconds);
  else if (kase === 'loading') {
    // The page is loaded anew with the unfinished level saved, as after a start of the app, and left before the scene is drawn.
    rec.leaveAfterMs = [600, 1200, 2000][i % 3];
    await w.exec('() => { setTimeout(() => location.reload(), 30); return true; }');
    await sleep(rec.leaveAfterMs);
    await away('home', args['loading-seconds'] ? Number(args['loading-seconds']) : [35, 50, 40][i % 3]);
  } else if (kase === 'away-ended') {
    await away('home', Math.max(12, seconds), async () => { await sleep(4000); rec.helper = await w.helper('end'); lastKill = Date.now(); });
  } else if (kase === 'away-page') {
    rec.plan = await w.exec('(p) => window.__lt.force(p)', { when: 'hidden', giveBackAfterShown: [0, 500, 1500, 3000][i % 4] });
    await away('home', Math.max(6, Math.min(20, seconds)));
  } else if (kase === 'helper') {
    const holdMs = 3500 + (i % 3) * 500;
    lastKill = Date.now();
    const ending = w.helper('end-hold-end', String(holdMs));
    // Half of the touches while the page waits for the new process, half around the message.
    await send(lastKill + (i % 2 ? holdMs + [300, 900, 1600, 2400][(i >> 1) % 4] : [900, 1700, 2500, 3300][(i >> 1) % 4]));
    rec.helper = await ending;
    lastKill = Date.now();
  } else if (kase.startsWith('page-')) {
    const stand = kase === 'page-before', first = 400 + lag(how);
    const force = stand ? { in: first, loseFor: 4600, standFor: 4000 } : { in: first, loseFor: kase === 'page-gone' ? 4500 : 6000 };
    rec.plan = await w.exec<Json>('(p) => window.__lt.force(p)', force);
    const dropped = rec.plan.at;
    if (stand) await send(dropped + 500 + (i % 6) * 550);
    else if (kase === 'page-comes') await send(dropped + GRACE + [250, 0, 400, 150, 550, 100, 300, -100][i % 8]);
    else await send(dropped + 4500 + [200, 350, 500, 700, 1000, 1400, 80][i % 7]);
  } else throw new Error(`no such case: ${kase}`);

  // What came of it. The page may stand still for long; nothing is touched again before it has heard the first finger and rested.
  const end = Date.now() + 60_000;
  let s: Json = {}, quiet = 0;
  for (;;) {
    s = await w.exec<Json>('(t) => window.__lt.since(t)', t0);
    const lifted = s.ev.some((e: Json) => /^(touchend|touchcancel|pointercancel|click)$/.test(e.type));
    if (s.card !== 'up' && s.card !== undefined && s.hash.startsWith('#/level/') && lifted) break;
    if (!s.hash.startsWith('#/level/')) break;
    if (!quiet || s.msg || s.dead || !lifted) quiet = Date.now();
    // Heard, nothing in the way any more, and still nothing after 8 s: it did nothing.
    if (Date.now() - quiet > 8000 || Date.now() > end || (!lifted && Date.now() - rec.sent > 25_000)) break;
    await sleep(300);
  }
  await sleep(700);
  s = await w.exec<Json>('(t) => window.__lt.since(t)', t0);
  rec.log = s;
  const f = s.ev.find((e: Json) => e.type === 'pointerdown' || e.type === 'touchstart');
  if (f && f.late < 300 && !s.still.length) lags[how].push(f.at - rec.sent);
  if (s.card === 'up' && s.hash.startsWith('#/level/')) {
    if (s.msg) { rec.picture = await w.picture(`${args.label}-${rec.n}-${kase}-message`); await w.exec("() => { for (const b of document.querySelectorAll('[role=alertdialog] button')) if (b.textContent.trim() === 'Try again') b.click(); return true; }"); rec.triedAgain = true; }
    await until('a card to touch again', calm, 120_000);
    await sleep(500);
    const t1 = Date.now();
    await w.touch(at.x, at.y, 'tap', 60);
    const over = Date.now() + 15_000;
    while (Date.now() < over && (await where()).card === 'up') await sleep(300);
    rec.second = { sent: t1, worked: (await where()).card !== 'up' };
  }
  rec.after = await where();
  return rec;
}

/** A finger on the message's own buttons, after a real end of the graphics process. Then the game has to go on. */
async function pressTrial(kase: string, i: number) {
  const wait = lastKill + 40_000 - Date.now();
  if (wait > 0) await sleep(wait);
  const l = IDS[Math.floor(i / 2) % IDS.length];
  const start = await ready(l);
  const again = kase === 'press-again', how: 'tap' | 'finger' = i % 2 ? 'finger' : 'tap';
  const rec: Json = { n: ++n, build: args.build, label: args.label, kase, i, level: l.number, start, how, load: w.load(), movesBefore: (await where()).saved, pageBefore: pageId };
  const t0 = (rec.t0 = await w.exec<number>('() => Date.now()'));
  rec.held = await w.exec('() => window.__lt.hold(true)');
  lastKill = Date.now();
  rec.helper = await w.helper('end-hold-end', '3500');
  lastKill = Date.now();
  if (rec.helper.error) throw new Error(`no process ended: ${rec.helper.error}`);
  try { rec.before = await until('the message to take touches', (s) => s.msg && s.guard === 'takes touches', 40_000); }
  catch (e) { rec.neverWoke = String(e).slice(0, 700); rec.log = await w.exec<Json>('(t) => window.__lt.since(t)', t0); rec.picture = await w.picture(`${args.label}-${rec.n}-${kase}-never-woke`); await w.exec('() => window.__lt.hold(false)'); return rec; }
  await sleep(1000);
  await w.exec('() => window.__lt.hold(false)');
  const s = await where();
  rec.picture = await w.picture(`${args.label}-${rec.n}-${kase}-before`);
  const b: number[] = again ? s.again : s.all;
  const at = (rec.at = { x: Math.round(b[0] + b[2] * [0.5, 0.25, 0.75][i % 3]), y: Math.round(b[1] + b[3] / 2) });
  const good = (x: Json) => (again ? x.card === 'up' && x.drawn && !x.msg && !x.dead && !x.lost && x.hash === `#/level/${l.id}` : x.hash === '#/' && !x.msg);
  const press = async () => { const sent = Date.now(); await w.touch(at.x, at.y, how, 90); try { const x = await until(kase, good, 45_000); return { sent, worked: true, after: x, ms: Date.now() - sent }; } catch (e) { return { sent, worked: false, why: String(e).slice(0, 700) }; } };
  rec.sent = Date.now();
  rec.press = await press();
  if (!rec.press.worked) { rec.pictureAfter = await w.picture(`${args.label}-${rec.n}-${kase}-after`); rec.second = await press(); }
  rec.log = await w.exec<Json>('(t) => window.__lt.since(t)', t0);
  if (again && (rec.press.worked || rec.second?.worked)) {
    // The level is back with its moves, and its card can be closed.
    await sleep(1200);
    const { go } = await where();
    await w.touch(Math.round(go[0] + go[2] / 2), Math.round(go[1] + go[3] / 2), 'tap', 60);
    rec.goOn = await until('the card closed', (x) => x.card !== 'up', 15_000).then((x) => ({ worked: true, moves: x.moves, hash: x.hash }), () => ({ worked: false }));
  }
  rec.after = await where();
  return rec;
}

/** No rules card: the message covers the whole screen, so a touch meant for the level can meet its "All levels". */
async function midTrial(i: number) {
  const l = IDS[Math.floor(i / 4) % IDS.length];
  await ready(l);
  await w.exec(`() => { for (const b of document.querySelectorAll('button')) if (b.textContent.trim() === "Let's go!") b.click(); return true; }`);
  await until('the card gone', (x) => x.card === 'none', 30_000);
  await sleep(1000);
  const all = places[l.id].all!, how: 'tap' | 'finger' = i % 2 ? 'finger' : 'tap';
  const at = { x: Math.round(all[0] + all[2] / 2), y: Math.round(all[1] + all[3] / 2) };
  const rec: Json = { n: ++n, build: args.build, label: args.label, kase: 'mid-comes', i, level: l.number, how, at, load: w.load(), movesBefore: (await where()).saved };
  rec.t0 = await w.exec<number>('() => Date.now()');
  const plan = await w.exec<Json>('(p) => window.__lt.force(p)', { in: 400 + lag(how), loseFor: 6000 });
  await sleep(plan.at + GRACE + [250, 0, 400, 150, 300, 50, 500, 200][i % 8] - lag(how) - Date.now());
  rec.sent = Date.now();
  await w.touch(at.x, at.y, how, 60);
  await until('the message gone', (x) => !x.msg && !x.lost, 60_000);
  await sleep(1500);
  rec.log = await w.exec<Json>('(t) => window.__lt.since(t)', rec.t0);
  rec.after = await where();
  return rec;
}

/** The control: the map has no rules card, no scene and no message. The same return and the same early touch, on its settings button. */
async function mapTrial(i: number) {
  const button = `() => { const b = document.querySelector('[aria-label="About and settings"]'); const r = b && b.getBoundingClientRect(); return r && [r.x, r.y, r.width, r.height]; }`;
  await w.exec("() => { location.hash = '#/'; return true; }");
  await until('the map', (s) => s.map && !s.rules && s.hash === '#/', 60_000);
  await sleep(1500);
  const go = await w.exec<number[]>(button);
  const at = { x: Math.round(go[0] + go[2] / 2), y: Math.round(go[1] + go[3] / 2), why: 'the middle of "About and settings"' };
  const how: 'tap' | 'finger' = i % 2 ? 'finger' : 'tap', seconds = [5, 10][i % 2];
  const rec: Json = { n: ++n, build: args.build, label: args.label, kase: 'map', i, at, how, hold: how === 'finger' ? 90 : null, load: w.load(), box: { go }, away: { app: APPS[i % APPS.length], seconds } };
  rec.t0 = await w.exec<number>('() => Date.now()');
  rec.leaveSent = Date.now();
  await w.leave(rec.away.app);
  await sleep(rec.leaveSent + seconds * 1000 - Date.now());
  rec.backSent = Date.now();
  await w.back(i % 4 < 2 ? 'activate' : 'launch');
  rec.sent = Date.now();
  await w.touch(at.x, at.y, how, 90);
  await w.find();
  await sleep(3000);
  rec.log = await w.exec<Json>('(t) => window.__lt.since(t)', rec.t0);
  rec.worked = rec.log.hash !== '#/';
  if (!rec.worked) {
    await w.touch(at.x, at.y, 'tap', 60);
    await sleep(3000);
    rec.second = { worked: (await where()).hash !== '#/' };
  }
  return rec;
}

async function main() {
  log(`${args.label}: build ${args.build}, world ${args.world}, plan ${args.plan}`);
  w = args.world === 'simulator'
    ? await simulator({ caps: JSON.parse(args.caps), bundleId: args['bundle-id'], udid: args.udid, orientation: args.orientation, out, log })
    : await (args.world === 'gtk' ? gtk : chromium)({ dist: resolve(args.dist), size: args.size ?? '667x375', out, log });
  const build = await w.exec<string>('() => window.__lt.where().build');
  if (build !== args.build) throw new Error(`the app here is the ${build} build, not ${args.build}`);
  if (Number(args.fps) > 0) await w.exec("(k) => { localStorage.setItem('app-test:fps', String(k)); return true; }", Number(args.fps));
  await fresh();
  const has = await w.helper('list');
  log(`processes: ${JSON.stringify(has)}; frames capped at ${await w.exec('() => window.__appFpsCap || 0')}`);
  writeFileSync(join(out, 'about.json'), JSON.stringify({ args, build, processes: has, screen: (await where()).screen, agent: await w.exec('() => navigator.userAgent') }, null, 1));
  // A hosted Mac is swamped for its first minutes; the trials that count want it as calm as it gets.
  const calmBy = Date.now() + Number(args['settle-minutes'] ?? 0) * 60_000;
  while (Date.now() < calmBy && w.load() > 40) await sleep(10_000);
  log(`load ${w.load()} as the trials begin`);
  if (!/^map:\d+$/.test(args.plan)) await measure();

  let bad = 0;
  // "a:3+b:2/c:4": a and b in turn until both are done, then c.
  for (const [p, part] of String(args.plan).split('/').entries()) {
    // The app is started anew between the parts, so that ordinary use never follows forced trials in the same app.
    if (p) await fresh();
    const left = part.split('+').map((x) => { const [kase, k] = x.split(':'); return { kase, k: Number(k), i: 0, first: n }; });
    while (left.some((x) => x.i < x.k)) {
      for (const x of left) {
        if (x.i >= x.k) continue;
        if (Date.now() > LIMIT) { log(`time is up; not done: ${left.map((y) => `${y.kase} ${y.k - y.i}`).join(', ')} and later parts`); return; }
        const i = x.i++;
        let kase = x.kase;
        const why = noHelper && INSTEAD[kase] ? noHelper : '';
        if (why) kase = INSTEAD[kase];
        try {
          if (kase.startsWith('press-') || kase === 'mid-comes') {
            const r = kase === 'mid-comes' ? await midTrial(i) : await pressTrial(kase, i);
            appendFileSync(join(out, 'trials.jsonl'), JSON.stringify(r) + '\n');
            const e = r.log.ev.find((q: Json) => q.type === 'pointerdown' && q.at >= r.sent - 50);
            log(`#${r.n} ${kase} level ${r.level}: ${kase === 'mid-comes' ? (r.after.hash === '#/' ? 'THE LEVEL WAS LEFT' : 'the level stayed') : r.neverWoke ? 'THE MESSAGE NEVER TOOK TOUCHES' : r.press.worked ? `worked in ${r.press.ms} ms` : `DID NOTHING; second touch ${r.second.worked ? 'worked' : 'did nothing'}`}; under the finger ${e ? e.top : 'nothing seen'}${r.goOn ? `; then the card ${r.goOn.worked ? 'closed' : 'DID NOT CLOSE'}, moves ${r.goOn.moves}` : ''}; load ${r.load}`);
            bad = 0;
            continue;
          }
          if (kase === 'map') {
            const r = await mapTrial(i);
            appendFileSync(join(out, 'trials.jsonl'), JSON.stringify(r) + '\n');
            log(`#${r.n} map: ${r.worked ? 'the page opened' : `nothing opened; second touch ${r.second.worked ? 'worked' : 'did nothing'}`}`);
            bad = 0;
            continue;
          }
          const r = await trial(kase, i);
          if (why) r.instead = { of: x.kase, why };
          if (r.helper?.error) { noHelper ||= r.helper.error; log(`NO HELPER PROCESS TO END (${r.helper.error}): from now on the page drops the picture itself`); }
          appendFileSync(join(out, 'trials.jsonl'), JSON.stringify(r) + '\n');
          const e = r.log.ev.find((q: Json) => q.type === 'click') ?? r.log.ev.find((q: Json) => q.type === 'pointerdown');
          log(`#${r.n} ${kase} level ${r.level}: ${r.second ? `the card stayed; second touch ${r.second.worked ? 'worked' : 'did nothing'}` : r.log.hash.startsWith('#/level/') ? 'the card closed' : 'THE LEVEL WAS LEFT'}; under the finger ${e ? `${e.top}${e.goInert ? ' (button dead)' : ''}${e.title ? ' (message there)' : ''}` : 'nothing seen'}; message ${r.log.msgs.filter((m: any) => m[1] >= r.t0).map((m: any) => `${m[0]}@${m[1] - r.t0}`).join(' ') || 'never'}; load ${r.load}`);
          bad = 0;
        } catch (e) {
          appendFileSync(join(out, 'trials.jsonl'), JSON.stringify({ n, build: args.build, label: args.label, kase, i, level: level.number, stopped: String(e instanceof Error ? e.message : e).slice(0, 600) }) + '\n');
          log(`#${n} ${kase}: STOPPED ${String(e instanceof Error ? e.message : e).slice(0, 500)}`);
          await w.picture(`${args.label}-${n}-stopped`).catch(() => '');
          if (++bad >= 5) throw new Error('five trials stopped one after another');
          await fresh();
        }
      }
    }
  }
}

main().then(() => 0, (e) => { log(`run stopped: ${e?.stack ?? e}`); return 1; }).then(async (code) => {
  await Promise.race([w?.end().catch(() => undefined), sleep(30_000)]);
  log(`done, exit ${code}`);
  process.exit(code);
});
