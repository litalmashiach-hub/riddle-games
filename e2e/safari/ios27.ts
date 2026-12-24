/**
 * TEST ONLY, never for merging (task EQM4J). Mobile Safari on a simulated iPhone with iOS 27, today's website (b640272, "old")
 * and the new version (3df35a8, "new") side by side at two addresses of this machine.
 *
 *   --part ended : plays in which the Mac ends the network process of the simulator's Safari, and controls in which nothing ends.
 *   --part taps  : touches on the map's level cards, by turns on each website, with every event the page got.
 *
 *   tsx e2e/safari/ios27.ts --part ended|taps|stars|more --browser safari|chromium --old DIR --new DIR --out DIR [--caps JSON] [--minutes N] [--rounds N]
 * Exit 3: Safari could not be driven at all (job.sh then tries another way). In Chromium the channels are closed by hand.
 */
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { LEVELS } from '../levels';
import { PLAYERS } from '../taps/players';
import { TapFault, Taps, type TapRecord } from '../taps/harness';
import { FakePage, sleep } from '../app/fake-page';
import { PAGE_HOOKS } from '../app/page-hooks';
import { site, type Site, type Version } from './site';
import { ChromiumPhone, SafariPhone, type Phone } from './browsers';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out);
const shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
const SAFARI = args.browser === 'safari';
const PORT = Number(args.port ?? 8765);
const FPS = Number(args.fps ?? 6);
const T0 = Date.now();
const LIMIT = Number(args.minutes ?? 150) * 60_000;
const SCRIPT: Record<string, Version> = { 'index-7VvDwqaz.js': 'old', 'index-nYjRvbEB.js': 'new' };
const WORKER: Record<string, Version> = { 'riddle-games-da101b2fb0ee': 'old', 'riddle-games-e5b234fc4271': 'new' };
const K = { progress: 'riddle-games:progress:v1', level: 'riddle-games:level:v1' };
const log = (s: string) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`;
  console.log(line.slice(0, 1500));
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
};
const short = (e: unknown, n = 500) => String(e instanceof Error ? e.message : e).slice(0, n);
const lv = (n: number) => LEVELS.find((l) => l.number === n)!;
const result: { plays: any[]; taps: any[] } = { plays: [], taps: [] };
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));

const sh = (cmd: string, a: string[], ms = 60_000) => new Promise<string>((done) => execFile(cmd, a, { timeout: ms, maxBuffer: 1 << 26 }, (e, o, x) => done(e && !o ? `ERR ${short(x || e, 200)}` : o)));

// ---- the simulator's WebKit processes, seen from the Mac
interface Proc { pid: number; ppid: number; what: string }
/** The WebKit processes of the simulator (their files lie in its runtime, or launchd_sim started them), never the Mac's own. */
const procs = async (full = false): Promise<Proc[]> => {
  const all = (await sh('ps', ['-axww', '-o', 'pid=,ppid=,command='])).split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter((m) => !!m).map((m) => ({ pid: +m![1], ppid: +m![2], cmd: m![3] }));
  const launchd = new Set(all.filter((x) => /launchd_sim/.test(x.cmd)).map((x) => x.pid));
  const mine = all.filter((x) => /com\.apple\.WebKit\.(Networking|WebContent|GPU)|MobileSafari\.app\/MobileSafari/.test(x.cmd) && (/RuntimeRoot|CoreSimulator/.test(x.cmd) || launchd.has(x.ppid)));
  if (full) log(`processes in full: ${mine.map((x) => `${x.pid} (of ${x.ppid}) ${x.cmd.slice(0, 260)}`).join(' || ')}`);
  return mine.map((x) => ({ pid: x.pid, ppid: x.ppid, what: x.cmd.match(/com\.apple\.WebKit\.(\w+)/)?.[1] ?? 'Safari' }));
};
const told = (p: Proc[]) => p.map((x) => `${x.what} ${x.pid}`).join(', ') || 'none';
/** The network process that holds a connection to this run's website: that is the one of the Safari that shows it. */
const connected = async (port: number, nets: Proc[]) => {
  const o = await sh('lsof', ['-nP', '-a', `-iTCP:${port}`, '-sTCP:ESTABLISHED', '-Fp']);
  const pids = new Set(o.split('\n').filter((l) => l.startsWith('p')).map((l) => +l.slice(1)));
  return nets.filter((n) => pids.has(n.pid));
};

class PhoneTaps extends Taps {
  /** A figure whose middle lies under a name label (small screens) is touched where it shows clear of every label, as a person would. */
  override async tapTarget(t: Parameters<Taps['tapTarget']>[0], what: string): Promise<TapRecord> {
    try {
      return await super.tapTarget(t, what);
    } catch (e) {
      if (!(e instanceof TapFault) || e.kind !== 'covered') throw e;
      this.log.pop(); // aimed, not touched
      return this.tapSeen(t, what);
    }
  }
}

async function main() {
  const sites: Record<Version, Site> = { old: await site({ old: resolve(args.old), new: resolve(args.new) }, PORT, true), new: await site({ old: resolve(args.old), new: resolve(args.new) }, PORT + 1, true) };
  sites.new.version = 'new';
  for (const s of Object.values(sites)) s.hooks = true;
  const origin = (v: Version) => sites[v].url.replace('riddle-games/', '');
  const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log, origin('old')) : new ChromiumPhone(join(out, 'profile'), { width: 402, height: 714 }, { width: 874, height: 340 });
  const udid = SAFARI ? JSON.parse(args.caps)['appium:udid'] : '';
  const page = new FakePage(phone);
  const js = <T>(src: string, arg?: unknown) => phone.exec<T>(src, arg);
  const wait = async (src: string, ms: number, arg?: unknown): Promise<number | null> => {
    const from = Date.now();
    for (;;) {
      if (await js<boolean>(src, arg).catch(() => false)) return Date.now() - from;
      if (Date.now() - from > ms) return null;
      await sleep(250);
    }
  };
  const shot = async (name: string) => {
    const png = join(shots, `${name}.png`);
    try {
      await phone.screenshot(png);
      if (process.platform === 'darwin') {
        const jpg = png.replace(/png$/, 'jpg');
        await sh('sips', ['-Z', '1400', '-s', 'format', 'jpeg', '-s', 'formatOptions', '70', png, '--out', jpg]);
        if (existsSync(jpg)) rmSync(png);
      }
    } catch (e) { log(`screenshot ${name} failed: ${short(e, 200)}`); }
  };
  const helpers = async () => {
    if ((await wait('() => document.readyState !== "loading" && !!document.body', 60_000)) === null) throw new Error('the page never loaded');
    if (await js<boolean>('() => typeof window.__appq === "function"')) return;
    if (FPS > 0) await js('(n) => { localStorage.setItem("app-test:fps", String(n)); return true; }', FPS);
    await js(`() => { (${PAGE_HOOKS.toString()})(); return true; }`);
  };
  const which = () => js<string>(`() => { const s = document.querySelector('script[type="module"][src*="index-"]'); return s ? s.getAttribute('src').split('/').pop() : 'no first script'; }`).then((s) => SCRIPT[s] ?? s);
  const go = async (v: Version, hash = '#/') => {
    if (phone instanceof SafariPhone) phone.origin = origin(v);
    await phone.open(sites[v].blank);
    await phone.open(`${sites[v].url}?debug${hash}`);
    await helpers();
    const w = await which();
    if (w !== v) throw new Error(`the ${v} website was asked for and ${w} came`);
  };
  /** Stars and unfinished game put as the play needs them, from the same address's blank page. */
  const start = async (v: Version, solved: number[]) => {
    if (phone instanceof SafariPhone) phone.origin = origin(v);
    await phone.open(sites[v].blank);
    await js('(a) => { localStorage.removeItem(a.level); localStorage.setItem(a.progress, JSON.stringify({ stars: a.stars, firstWin: "2026-12-20" })); return true; }', { ...K, stars: Object.fromEntries(solved.map((n) => [lv(n).id, 2])) });
  };
  const workerSettled = async (v: Version, ms = 60_000) => {
    await js(`() => { window.__sw = null; const look = function () { Promise.all([caches.keys(), navigator.serviceWorker.getRegistration()]).then(function (r) { window.__sw = { caches: r[0], controlled: !!navigator.serviceWorker.controller }; if (!window.__sw.controlled) setTimeout(look, 700); }); }; look(); return true; }`);
    const ok = await wait('() => !!window.__sw && window.__sw.controlled', ms);
    const w = await js<any>('() => window.__sw');
    return { afterMs: ok, controlled: w?.controlled, caches: w?.caches?.map((c: string) => WORKER[c] ?? c) };
  };
  const ON_MAP = `() => { const b = document.querySelector('button[aria-label^="Level 1:"]'); return !!document.querySelector('[aria-label="About and settings"]') && !!b && !b.closest('[inert]'); }`;
  let aimedAt = '';
  const aim = async () => {
    await (phone as any).measure?.();
    const { width, height } = phone.size();
    if (aimedAt === `${width}x${height}`) return;
    log(`aim: ${await phone.aim()}`);
    aimedAt = `${width}x${height}`;
  };
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  const seen = () => js<any>('() => window.__seen()').catch((e) => short(e, 200));
  const messages = () => js<any>('() => window.__chan');

  // ---- channels
  let askNo = 0;
  /** Asks the page's own first channel `times` times: how many answers came. */
  const answers = async (times: number) => {
    let got = 0;
    for (let i = 0; i < times; i++) {
      const n = ++askNo;
      await js('(n) => window.__ask(n)', n);
      if ((await wait('(n) => window.__answered >= n', 700, n)) !== null) got++;
    }
    return got;
  };
  /**
   * Ends the network process of the simulator's Safari, and only that one: a WebKit network process of a simulator that is connected
   * to this website. Says what was ended, and whether the page's channels closed. `away`: Safari is in the background meanwhile.
   */
  async function endNetwork(v: Version, how: 'kill' | 'away'): Promise<any> {
    const port = new URL(sites[v].url).port;
    const rec: any = { how, before: await answers(3), bornBefore: await js('() => window.__born'), at: new Date().toISOString() };
    if (!SAFARI) {
      rec.ended = `(Chromium: ${await js('() => window.__shutPorts()')} ports closed by hand)`;
    } else {
      // The page asks for a small file, so that the process holds a connection to this website; looked for three times.
      let p: Proc[] = [];
      let nets: Proc[] = [];
      let mine: Proc[] = [];
      for (let i = 0; i < 3 && mine.length !== 1; i++) {
        await js('() => { for (let k = 0; k < 3; k++) fetch("/blank.html?" + Date.now() + k, { cache: "no-store" }).catch(function () {}); return true; }');
        await sleep(1500);
        p = await procs();
        nets = p.filter((x) => x.what === 'Networking');
        mine = await connected(+port, nets);
        rec.lookedTimes = i + 1;
      }
      rec.processes = told(p);
      rec.connected = mine.map((m) => m.pid);
      rec.toldBy = 'its connection to this website';
      // Only one network process in the whole simulator: then it is the one that serves its Safari.
      if (mine.length === 0 && nets.length === 1) { mine = nets; rec.toldBy = 'the only network process of the simulator'; }
      if (mine.length !== 1) { rec.ended = null; rec.why = `not told apart: ${mine.length} of ${nets.length} simulator network processes hold a connection to this website`; return rec; }
      if (how === 'away') {
        rec.home = (await sh('xcrun', ['simctl', 'launch', udid, 'com.apple.Preferences'], 90_000)).trim().slice(0, 120);
        await sleep(8000);
      }
      process.kill(mine[0].pid, 'SIGKILL');
      rec.ended = mine[0].pid;
      rec.endedAt = new Date().toISOString();
      await sleep(1500);
      const after = await procs();
      rec.after = told(after);
      rec.gone = !after.some((x) => x.pid === mine[0].pid);
      if (how === 'away') {
        await sleep(6000);
        rec.back = (await sh('xcrun', ['simctl', 'launch', udid, 'com.apple.mobilesafari'], 90_000)).trim().slice(0, 120);
        await sleep(4000);
        await (phone as SafariPhone).toWebview(120_000);
      }
    }
    rec.bornAfter = await js('() => window.__born').catch(() => null);
    rec.reloaded = rec.bornAfter !== rec.bornBefore;
    if (rec.reloaded) await helpers();
    // Not before six questions in a row have stayed without an answer is the play taken up again; at most 40 s.
    for (let i = 0; i < 8 && !rec.reloaded; i++) {
      rec.answersAfter = await answers(6);
      if (rec.answersAfter === 0) break;
    }
    rec.closed = rec.before === 3 && !rec.reloaded && rec.answersAfter === 0;
    await js('() => window.__freshChannel()');
    rec.aNewChannelWorks = (await wait('() => window.__fresh === true', 3000)) !== null;
    rec.messages = await messages();
    return rec;
  }

  // ---- steps of a play
  const events = (from: number) => js<any[]>('(t) => (window.__ev || []).filter((e) => e.t >= t)', from);
  const brief = (ev: any[]) => { const o: string[] = []; for (const e of ev) { const s = `${e.type}${e.on.startsWith('button') ? `[${e.on.slice(7, 20)}]` : `[${e.on}]`}`; if (o.length && o[o.length - 1].startsWith(s)) { const m = o[o.length - 1].match(/ x(\d+)$/); o[o.length - 1] = `${s} x${m ? +m[1] + 1 : 2}`; } else o.push(s); } return o.join(' '); };
  async function touch(name: string | RegExp): Promise<any> {
    const b = button(name);
    await b.waitFor({ state: 'visible', timeout: 40_000 });
    const from = await js<number>('() => Date.now()');
    await b.tap();
    await sleep(700);
    const ev = await events(from);
    return { at: page.lastTap?.at, click: ev.some((e) => e.type === 'click'), events: ev };
  }
  /** Touches a level's card. The card's click sets the address in the same step, so the address says whether the game got it. */
  async function touchCard(n: number, tries = 3): Promise<any[]> {
    const all: any[] = [];
    const name = new RegExp(`^Level ${n}: `);
    const b = await button(name).boundingBox();
    const { width } = phone.size();
    if (!b || b.x < 0 || b.x + b.width > width) await js('(spec) => window.__appScrollTo(spec, 0)', { steps: (button(name) as any).steps });
    await sleep(900);
    for (let k = 1; k <= tries; k++) {
      const box = await button(name).boundingBox();
      const under = box ? await js<string>('(p) => { const e = document.elementFromPoint(p.x, p.y); const b = e && e.closest("button"); return b ? b.getAttribute("aria-label") || b.textContent : e ? e.tagName : "nothing"; }', { x: box.x + box.width / 2, y: box.y + box.height / 2 }) : null;
      const from = await js<number>('() => Date.now()');
      const sent = Date.now();
      await button(name).tap();
      const callMs = Date.now() - sent;
      const ms = await wait('(id) => location.hash === "#/level/" + id', 12_000, lv(n).id);
      const ev = await events(from);
      const rec = { card: n, touch: k, opened: ms !== null, afterMs: ms, callMs, aimed: page.lastTap?.at, box, under, clickCame: ev.some((e) => e.type === 'click'), clickOnCard: ev.some((e) => e.type === 'click' && e.on.startsWith(`button Level ${n}:`)), said: brief(ev), events: ev };
      all.push(rec);
      if (rec.opened) return all;
      log(`NO LEVEL after touch ${k} on card ${n}: ${rec.clickOnCard ? 'THE CARD GOT A CLICK' : rec.clickCame ? 'the page got a click, not on the card' : 'no click reached the page'}; ${JSON.stringify({ ...rec, events: undefined })}`);
      await shot(`no-level-${Date.now() - T0}`);
    }
    return all;
  }
  const RULES = (n: number) => `() => { const g = window.__riddle; const b = Array.from(document.querySelectorAll('button')).find((e) => /Let's go!/.test(e.textContent || '') && !e.closest('[inert]')); if (!g || !b || g.getState().level.id !== ${JSON.stringify(lv(n).id)}) return false; let o = 1; for (let x = b; x; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o > 0.5; }`;
  const SCENE_WORDS = `() => { const e = Array.from(document.querySelectorAll('span,div,p')).find((x) => !x.childElementCount && /Setting the scene/.test(x.textContent || '')); if (!e) return true; const h = e.closest('[aria-hidden]'); return (h && h.getAttribute('aria-hidden') === 'true') || getComputedStyle(e).visibility === 'hidden'; }`;
  /** The rules card is up; the scene is waited for, then "Let's go!" is touched. */
  async function letsGo(play: any, n: number) {
    const ms = await wait(SCENE_WORDS, 60_000);
    play.steps.push(`level ${n}: "Setting the scene" ${ms === null ? 'STAYED for 60 s' : `gone after ${ms} ms`}`);
    await wait('() => !!(window.__taps && window.__taps.ready())', 60_000);
    await sleep(1000);
    await aim();
    for (let k = 1; k <= 3; k++) {
      await touch(/Let's go!/);
      if ((await wait(`() => !document.querySelector('[role=dialog]')`, 15_000)) !== null) { play.steps.push(`level ${n}: rules card closed${k > 1 ? ` at touch ${k}` : ''}`); return true; }
    }
    return false;
  }
  const idle = () => wait('() => { const s = window.__riddle.getState(); return s.status.kind !== "playing" || !s.busy; }', 90_000);
  /** Moves of level 1 from `a` to `b`: by touches on the scene, or through the game's own play() when `hand` is false. */
  async function moves(n: number, a: number, b: number, hand: boolean, play: any) {
    const l = lv(n);
    const taps = new PhoneTaps(page as any, l, page.viewportSize());
    let by = 0;
    if (hand) {
      try {
        await sleep(1500);
        if (a === 0) await PLAYERS[l.id].setup?.(taps);
        for (let i = a; i < b; i++) {
          taps.step = i + 1;
          await PLAYERS[l.id].move(taps, l.moves[i] as any, (await taps.snapshot()).state, i);
          if ((await wait('(n) => window.__riddle.getState().moves.length >= n', 40_000, i + 1)) === null) throw new Error(`no move ${i + 1}; last touch ${taps.lastTouch()}`);
          by++;
          await idle();
        }
      } catch (e) { play.steps.push(`level ${n}: a move by touch failed (${short(e, 300)}); the rest through the test hook; events ${brief((await events(Date.now() - 6000).catch(() => []))).slice(0, 400)}`); play.seesAtFailedMove = await seen(); await shot(`${play.name}-move-failed`); await sleep(6000); play.seesSixSecondsLater = await seen(); }
    }
    for (let i = await js<number>('() => window.__riddle.getState().moves.length'); i < b; i++) {
      await idle();
      await js('(m) => { window.__riddle.getState().play(m); return true; }', l.moves[i]);
      await wait('(n) => window.__riddle.getState().moves.length >= n', 40_000, i + 1);
    }
    await idle();
    play.steps.push(`level ${n}: moves ${a + 1} to ${b}, ${by} by touches`);
  }
  /** Stuck: what is there, what three touches do, and what gets the visitor out. */
  async function stuck(play: any, v: Version, where: string) {
    play.stuck = where;
    play.sees = await seen();
    play.messagesAtEnd = await messages();
    await shot(`${play.name}-stuck`);
    const { width, height } = phone.size();
    for (const [x, y] of [[0.5, 0.5], [0.3, 0.7], [0.8, 0.3]]) { await phone.tap(width * x, height * y); await sleep(1500); }
    await sleep(3000);
    play.seesAfterThreeTouches = await seen();
    try {
      await phone.reload().catch((e) => log(`   reload: ${short(e, 200)}`));
      await helpers();
      const ms = await wait('() => window.__seen().controls.length > 0', 60_000);
      await sleep(3000);
      play.afterReload = { ms, sees: await seen(), stars: await js('(k) => JSON.parse(localStorage.getItem(k) || "null")', K.progress) };
    } catch (e) { play.afterReload = `could not be tried: ${short(e, 300)}`; }
    await shot(`${play.name}-after-reload`);
  }

  /** One play. Level 1 is opened by its card and won, then on by "Next level", or by "All levels" and level 3's card. */
  async function onePlay(v: Version, end: 'none' | 'kill' | 'away', when: 'map' | 'level', then: 'next' | 'levels', round: number) {
    const play: any = { name: `${v}-${end === 'none' ? 'control' : `${end}-${when}`}-${then}-${round}`, version: v, end, when, then, round, steps: [], from: new Date().toISOString() };
    log(`---- ${play.name}`);
    result.plays.push(play);
    const hand = round % 10 !== 3;
    try {
      await start(v, [2, 3, 4]);
      await go(v);
      if ((await wait(ON_MAP, 90_000)) === null) throw new Error('the map never came');
      play.worker = await workerSettled(v);
      await sleep(2500);
      await aim();
      const born = await js('() => window.__born');
      const ending = async () => {
        if (end === 'none') { await sleep(8000); play.ended = { how: 'none', answers: await answers(6), messages: await messages(), processes: SAFARI ? told(await procs()) : '' }; return; }
        play.ended = await endNetwork(v, end);
        log(`   ended: ${JSON.stringify(play.ended)}`);
        await shot(`${play.name}-just-ended`);
      };
      if (when === 'map') await ending();
      if (when === 'map' && play.ended?.reloaded) play.steps.push('SAFARI LOADED THE PAGE AFRESH');
      const t = await touchCard(1);
      play.cardTouches = t.map((x) => ({ ...x, events: undefined }));
      const n1 = await wait(RULES(1), 60_000);
      if (n1 === null) { play.outcome = 'STUCK: level 1 never came'; await stuck(play, v, 'after the touch on level 1\'s card'); return play; }
      play.steps.push(`level 1: rules card after ${n1} ms`);
      if (!(await letsGo(play, 1))) { play.outcome = 'STUCK: the rules card of level 1 stayed'; await stuck(play, v, 'rules card of level 1'); return play; }
      await moves(1, 0, 3, hand, play);
      if (when === 'level') await ending();
      if (when === 'level' && play.ended?.reloaded) {
        play.steps.push('SAFARI LOADED THE PAGE AFRESH');
        await wait('() => !!window.__riddle && window.__riddle.getState().level.id === "wolf-two-sheep"', 60_000);
        play.afterFresh = await seen();
        if (await wait(RULES(1), 5000) !== null) await letsGo(play, 1);
      }
      await moves(1, 3, lv(1).moves.length, hand, play);
      const card = await wait(`() => Array.from(document.querySelectorAll('h1,h2')).some((e) => /Solved!/.test(e.textContent || ''))`, 60_000);
      play.steps.push(`Solved card ${card === null ? 'NEVER' : `after ${card} ms`}`);
      await sleep(3000);
      play.starsAfterWin = await js('(a) => (JSON.parse(localStorage.getItem(a.k) || "{}").stars || {})[a.id]', { k: K.progress, id: lv(1).id });
      await shot(`${play.name}-solved`);
      const next = then === 'next' ? 2 : 3;
      const from = Date.now();
      if (then === 'next') {
        const r = await touch('Next level');
        play.nextTouch = { click: r.click, said: brief(r.events) };
      } else {
        const r = await touch('All levels');
        play.nextTouch = { click: r.click, said: brief(r.events) };
        const m = await wait(ON_MAP, 60_000);
        play.steps.push(`the map ${m === null ? 'NEVER came' : `after ${m} ms`}`);
        if (m === null) { play.outcome = 'STUCK: no map after All levels'; await stuck(play, v, 'after All levels'); return play; }
        await sleep(2000);
        play.cardTouches2 = (await touchCard(3)).map((x) => ({ ...x, events: undefined }));
      }
      const ms = await wait(RULES(next), 60_000);
      if (ms === null) { play.outcome = `STUCK: level ${next} never came`; await stuck(play, v, then === 'next' ? 'after Next level' : 'after another level\'s card'); return play; }
      play.steps.push(`level ${next}: rules card ${Date.now() - from} ms after the first touch`);
      if (!(await letsGo(play, next))) { play.outcome = `STUCK: the rules card of level ${next} stayed`; await stuck(play, v, 'rules card'); return play; }
      if (next === 2) await moves(2, 0, 1, hand, play);
      await sleep(1500);
      play.sees = await seen();
      play.messagesAtEnd = await messages();
      play.samePage = (await js('() => window.__born')) === born;
      await shot(`${play.name}-level-${next}`);
      play.outcome = `went on: level ${next} opened`;
    } catch (e) {
      play.outcome = `NOT FINISHED: ${short(e, 700)}`;
      play.sees = await seen();
      await shot(`${play.name}-not-finished`);
    } finally {
      const con = (await phone.consoleLines().catch(() => [])).filter((l) => !/favicon|THREE\.Clock|deprecated/.test(l));
      if (con.length) appendFileSync(join(out, 'console.txt'), `== ${play.name}\n${con.slice(-40).join('\n')}\n`);
      play.loads = await js('() => window.__loads').catch(() => null);
      play.counts = end === 'none' ? play.ended?.answers === 6 : !!play.ended?.closed;
      play.seconds = Math.round((Date.now() - Date.parse(play.from)) / 1000);
      log(`   ${play.outcome}; counts: ${play.counts}; ${JSON.stringify({ steps: play.steps, atFailedMove: play.seesAtFailedMove, later: play.seesSixSecondsLater, sees: play.sees, afterThree: play.seesAfterThreeTouches, afterReload: play.afterReload, messages: play.messagesAtEnd, samePage: play.samePage, loads: play.loads?.length, s: play.seconds })}`);
      save();
    }
    return play;
  }

  // ---- begin
  try {
    await phone.start();
    log('browser open');
    await phone.turn('LANDSCAPE');
    for (const v of ['old', 'new'] as Version[]) {
      await go(v);
      if ((await wait(ON_MAP, 120_000)) === null) throw new Error(`no map on the ${v} website: ${JSON.stringify(await seen())}`);
      log(`${v}: ${await which()}, ${await js('() => navigator.userAgent')}, setImmediate ${await js('() => typeof window.setImmediate')}, offline worker ${JSON.stringify(await workerSettled(v))}`);
      await sleep(2000);
      await aim();
      await shot(`0-map-${v}`);
    }
    if (SAFARI) log(`processes: ${told(await procs(true))}; connected to the new website: ${JSON.stringify(await connected(PORT + 1, await procs()))}`);
  } catch (e) {
    log(`COULD NOT START: ${short(e, 1500)}`);
    await shot(`could-not-start-${Date.now()}`);
    await phone.end().catch(() => undefined);
    process.exit(3);
  }
  const timeLeft = () => Date.now() - T0 < LIMIT;

  // `more`: the stars play, then the plays of `ended`.
  if (args.part === 'stars' || args.part === 'more') {
    // Asked for by CoVP1: win level 1, two seconds, end the process, win levels 2 and 3, two seconds, close Safari, open the website again: 9 stars?
    for (let r = 1; r <= Number(args.rounds ?? 3) + 1 && timeLeft(); r++) {
      const end = r > Number(args.rounds ?? 3) ? 'none' : 'kill';
      const play: any = { name: `new-stars-${end === 'none' ? 'control' : 'kill'}-${r}`, version: 'new', end, steps: [] };
      log(`---- ${play.name}`);
      result.plays.push(play);
      try {
        await start('new', []);
        await go('new');
        if ((await wait(ON_MAP, 90_000)) === null) throw new Error('the map never came');
        play.worker = await workerSettled('new');
        await sleep(2500);
        await aim();
        play.touches = (await touchCard(1)).map((x) => ({ ...x, events: undefined }));
        for (const n of [1, 2, 3]) {
          if (n > 1) await touch('Next level');
          if ((await wait(RULES(n), 90_000)) === null) throw new Error(`level ${n} never came`);
          if (!(await letsGo(play, n))) throw new Error(`the rules card of level ${n} stayed`);
          await moves(n, 0, lv(n).moves.length, true, play);
          if ((await wait(`() => Array.from(document.querySelectorAll('h1,h2')).some((e) => /Solved!/.test(e.textContent || ''))`, 90_000)) === null) throw new Error(`no Solved card on level ${n}`);
          await sleep(2000);
          if (n === 1) { play.ended = end === 'kill' ? await endNetwork('new', 'kill') : { how: 'none' }; log(`   ended: ${JSON.stringify(play.ended)}`); }
          play.steps.push(`after level ${n} the page has ${JSON.stringify(await js('(k) => JSON.parse(localStorage.getItem(k) || "{}").stars', K.progress))}`);
          await sleep(1500);
        }
        await shot(`${play.name}-solved-3`);
        await phone.quit();
        await phone.comeBack();
        await helpers();
        await go('new');
        await wait(ON_MAP, 90_000);
        await sleep(2000);
        play.storedAfterReopening = await js('(k) => JSON.parse(localStorage.getItem(k) || "{}").stars', K.progress);
        play.map = await js('() => (document.querySelector("[role=img][aria-label*=stars]") || { getAttribute: () => null }).getAttribute("aria-label")');
        await shot(`${play.name}-map-after-reopening`);
        play.outcome = `${Object.keys(play.storedAfterReopening ?? {}).length} of 3 wins there; map: ${play.map}`;
      } catch (e) { play.outcome = `NOT FINISHED: ${short(e, 700)}`; play.sees = await seen(); await shot(`${play.name}-not-finished`); }
      play.counts = end === 'none' || !!play.ended?.closed;
      log(`   ${play.outcome}; counts: ${play.counts}; ${JSON.stringify({ steps: play.steps, stored: play.storedAfterReopening, sees: play.sees })}`);
      save();
    }
  }
  if (args.part === 'ended' || args.part === 'more') {
    const P: ['none' | 'kill' | 'away', 'map' | 'level', 'next' | 'levels', number][] = [];
    for (let r = 1; r <= Number(args.rounds ?? 3); r++) {
      P.push(['kill', 'level', 'next', r], ['kill', 'map', 'next', r]);
      if (r <= 2) P.push(['none', 'level', 'next', r]);
      P.push(['kill', 'level', 'levels', r]);
      if (SAFARI && r <= 2) P.push(['away', 'level', 'next', r]);
      if (r === 1) P.push(['none', 'level', 'levels', r]);
    }
    if (args.only) P.splice(0, P.length, ...P.filter((p) => p.join(' ').startsWith(args.only))); // local tries
    let lost = 0;
    for (const [i, p] of P.entries())
      for (const v of (i % 2 ? ['new', 'old'] : ['old', 'new']) as Version[]) {
        if (!timeLeft()) { log(`time is up: ${v} ${p.join(' ')} not played`); continue; }
        let r = await onePlay(v, ...p);
        // A play that broke off, or in which the channels didn't close, is no answer: it is played once more, as round +10.
        if (r.outcome.startsWith('NOT FINISHED') || !r.counts) r = await onePlay(v, p[0], p[1], p[2], p[3] + 10);
        lost = r.outcome.startsWith('NOT FINISHED') ? lost + 1 : 0;
        if (lost >= 4) { log('four plays in a row broke off: stopped'); save(); process.exit(1); }
      }
    const sum: Record<string, string[]> = {};
    for (const p of result.plays.filter((x) => x.counts && x.when)) (sum[`${p.version} ${p.end} ${p.when} ${p.then}`] ??= []).push(p.outcome);
    log(`SUM of the plays that count: ${JSON.stringify(sum, null, 1)}`);
  } else if (args.part === 'taps') {
    const rounds = Number(args.rounds ?? 48);
    let lost = 0;
    for (let i = 0; i < rounds; i++) {
      for (const v of (i % 2 ? ['new', 'old'] : ['old', 'new']) as Version[]) {
        if (!timeLeft()) { log(`time is up at round ${i + 1}`); break; }
        // Four ways to come to the map, by turns: a visit; back from a level in the same page; a visit after the settings were turned upright and back; a visit, then a card further on.
        const way = ['visit', 'back from a level', 'after settings and turns', 'card further on'][i % 4];
        const n = way === 'card further on' ? 6 + (i % 12) : 1 + (i % 5);
        try {
          await start(v, Array.from({ length: 20 }, (_, k) => k + 1));
          if (way === 'after settings and turns') {
            await go(v, '#/about');
            await sleep(1500);
            await phone.turn('PORTRAIT');
            await sleep(1500);
            await phone.turn('LANDSCAPE');
            await sleep(1500);
          }
          await go(v, way === 'back from a level' ? `#/level/${lv(4).id}` : '#/');
          if (way === 'back from a level') {
            if ((await wait(RULES(4), 90_000)) === null) throw new Error('level 4 never came');
            const p = { steps: [] as string[] };
            await letsGo(p, 4);
            await sleep(1000);
            await touch('Back to levels');
          }
          if ((await wait(ON_MAP, 90_000)) === null) throw new Error('the map never came');
          await sleep(1200);
          await aim();
          const t = await touchCard(n);
          const card = t[t.length - 1].opened ? await wait(RULES(n), 60_000) : null;
          for (const x of t) result.taps.push({ version: v, round: i + 1, way, ...x, levelCameAfterMs: x.opened ? card : null });
          log(`tap ${i + 1} ${v} (${way}, card ${n}): ${t.map((x) => (x.opened ? `opened after ${x.afterMs} ms` : 'MISSED')).join(', then ')}; ${card === null ? 'THE LEVEL DID NOT COME' : `rules card after ${card} ms`}; ${t[t.length - 1].said}`);
          if (card === null) await shot(`level-did-not-come-${i + 1}-${v}`);
          lost = 0;
        } catch (e) {
          log(`tap ${i + 1} ${v} (${way}): no touch made: ${short(e, 600)}; sees ${JSON.stringify(await seen())}`);
          await shot(`broke-off-${i + 1}-${v}`);
          if (++lost >= 5) { log('five in a row broke off: stopped'); save(); process.exit(1); }
        }
        save();
      }
    }
    for (const v of ['old', 'new']) {
      const a = result.taps.filter((x) => x.version === v);
      log(`SUM ${v}: ${JSON.stringify({ touches: a.length, opened: a.filter((x) => x.opened).length, first: a.filter((x) => x.touch === 1).length, firstMissed: a.filter((x) => x.touch === 1 && !x.opened).length, missedNoClick: a.filter((x) => !x.opened && !x.clickCame).length, missedClickElsewhere: a.filter((x) => !x.opened && x.clickCame && !x.clickOnCard).length, CLICK_ON_CARD_NO_LEVEL: a.filter((x) => !x.opened && x.clickOnCard).length, openedButNoRulesCard: a.filter((x) => x.opened && x.levelCameAfterMs === null).length })}`);
    }
  }
  save();
  await phone.end().catch(() => undefined);
  for (const s of Object.values(sites)) s.close();
  process.exit(0);
}

main().catch((e) => { log(`run stopped: ${e?.stack ?? e}`); save(); process.exit(1); });
