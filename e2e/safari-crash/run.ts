/**
 * TEST ONLY, never for merging (task 8E69T). Does the new version of the game (3df35a8) crash Safari's page on iOS 27 more often
 * than today's website (b640272)?
 *
 *   music : the new version as it is.   quiet : the new version, its Music switch off (Sound on).   old : today's website.
 *
 * One group has Safari's process for itself: 10 visits, then Safari is ended. The order of the groups turns from set to set.
 * One visit: the map, a touch on level 1's card, a touch on "Let's go!" (from here on every group has a sound engine), and then
 *   short : the player leaves about a second later;   moves : after three moves;   win : after the whole level, in the fanfare.
 * Moves go through the game's own play(). Leaving opens an empty page of the same website. Safari keeps the last two pages for its
 * Back button and throws older ones away; two more empty pages at the end of ten visits make it throw the last one away too.
 *
 *   node e2e/safari-crash/run.ts --browser safari|chromium --sites DIR --out DIR [--caps JSON] [--minutes N] [--sets N] [--turn N] [--fps N]
 *     [--visits N] [--groups music,old] [--attach yes] [--mixed yes]   (with the test tool's debugger linked to the tab, as in the test before)
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, copyFileSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { PageGone, Site } from './server.ts';
import { ChromiumPhone, SafariPhone, type Phone } from './phone.ts';

const args: Record<string, string> = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out);
for (const d of ['shots', 'crashes']) mkdirSync(join(out, d), { recursive: true });
const SAFARI = args.browser === 'safari';
const T0 = Date.now();
const LIMIT = Number(args.minutes ?? 200) * 60_000;
const ATTACH = args.attach === 'yes';
const GROUPS = (args.groups ?? 'music,quiet,old').split(',');
const VISITS = Number(args.visits ?? 10);
const REPORTS = args.reports ?? join(homedir(), 'Library/Logs/DiagnosticReports');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = () => new Date().toISOString();
const log = (s: string) => { const l = `${iso().slice(11, 19)} ${((Date.now() - T0) / 1000).toFixed(0).padStart(5)}s ${s}`; console.log(l.slice(0, 1200)); appendFileSync(join(out, 'run-log.txt'), l + '\n'); };
const put = (file: string, o: any) => appendFileSync(join(out, file), JSON.stringify(o) + '\n');
const short = (e: unknown, n = 300) => String(e instanceof Error ? e.message : e).slice(0, n);

type Group = 'music' | 'quiet' | 'old';
const MIXED = args.mixed === 'yes';
const TURNS: Group[][] = [['music', 'old', 'quiet'], ['old', 'quiet', 'music'], ['quiet', 'music', 'old'], ['old', 'music', 'quiet'], ['music', 'quiet', 'old'], ['quiet', 'old', 'music']];
const KINDS = MIXED ? ['card', 'moves', 'card', 'short', 'win'] : ['short', 'moves', 'short', 'moves', 'win'];
const MOVES = ['wolf', null, 'sheepA', 'wolf', 'sheepB', null, 'wolf'].map((passenger) => ({ passenger }));
const LEVEL1 = 'wolf-two-sheep';
const LEVEL3 = 'two-jugs';
const STARS = { [LEVEL3]: 2, 'wolf-goat-cabbage': 2, 'tower-of-hanoi': 3 };

// ---- the Mac's own crash reports: the one and only count of crashes
const seenReports = new Set<string>(existsSync(REPORTS) ? readdirSync(REPORTS) : []);
const unread: Record<string, number> = {};
let crashes = 0;
/** Page crash reports that nobody has taken account of yet. */
let fresh: any[] = [];
function reports(where: any): any[] {
  if (!existsSync(REPORTS)) return [];
  const found: any[] = [];
  for (const f of readdirSync(REPORTS)) {
    if (seenReports.has(f) || !/\.ips$/.test(f) || f.startsWith('.')) continue;
    seenReports.add(f);
    const from = join(REPORTS, f);
    const rec: any = { file: f, at: iso(), during: where };
    try {
      const s = readFileSync(from, 'utf8');
      const d = JSON.parse(s.slice(s.indexOf('\n') + 1));
      const frames = (d.threads?.[d.faultingThread]?.frames ?? []).map((x: any) => x.symbol).filter(Boolean);
      const all = frames.join(' ');
      Object.assign(rec, { process: d.procName, parent: d.parentProc, pid: d.pid, started: d.procLaunch, crashed: d.captureTime, kind: /handleDeferredDerefs|BaseAudioContext/.test(all) ? 'SOUND' : /FTL::compile/.test(all) ? 'COMPILER' : 'OTHER', thread: d.threads?.[d.faultingThread]?.name ?? 0, frames: frames.slice(0, 14).map((x: string) => x.slice(0, 90)) });
    } catch (e) {
      // Perhaps still being written: looked at again, twice.
      unread[f] = (unread[f] ?? 0) + 1;
      if (unread[f] < 3) { seenReports.delete(f); continue; }
      rec.unread = short(e);
    }
    // Moved, not copied: macOS stops writing reports of a program that has too many lying there.
    if (/WebContent|WebKit|MobileSafari/.test(f)) { try { renameSync(from, join(out, 'crashes', f)); } catch { copyFileSync(from, join(out, 'crashes', f)); } }
    if (/WebContent/.test(f)) { crashes++; fresh.push(rec); }
    put('crashes.jsonl', rec);
    log(`REPORT ${f}: ${rec.kind ?? rec.unread} pid ${rec.pid} crashed ${rec.crashed}; ${(rec.frames ?? []).slice(0, 4).join(' < ')}`);
    found.push(rec);
  }
  return found;
}
/** After something odd: waits until a report is written (it takes the Mac up to a minute or so). */
async function awaitReport(where: any, ms = 100_000) {
  const from = Date.now();
  for (;;) {
    reports(where);
    if (fresh.length) return fresh.splice(0);
    if (Date.now() - from > ms) return [];
    await sleep(3000);
  }
}

async function main() {
  const fps = Number(args.fps ?? 6);
  const port = Number(args.port ?? 8765);
  const sites = { old: new Site(join(resolve(args.sites), 'old'), port, fps), new: new Site(join(resolve(args.sites), 'new'), port + 1, fps) };
  const siteOf = (g: Group) => (g === 'old' ? sites.old : sites.new);
  const phone: Phone = SAFARI ? new SafariPhone(JSON.parse(args.caps), log) : new ChromiumPhone(join(out, 'profile'), log);
  let where: any = 'start';
  let off = { x: 0, y: -64 };
  if (!SAFARI) off = { x: 0, y: 0 };
  for (const x of Object.values(sites)) x.crashed = () => { reports(where); return fresh.length > 0; };
  let started = false;
  let noReturn = 0;

  // The link of the debugger was never tried on a Mac before this run. If it fails three times, the run goes on without one and says so.
  let linkFailed = 0;
  let linked = false;
  let nav: ((url: string) => void) | undefined;
  async function link(address: string) {
    linked = false; nav = undefined;
    if (!ATTACH || !phone.attach || !phone.viaDebugger || linkFailed >= 3) return;
    try { await phone.attach(address); linked = true; nav = (url) => phone.viaDebugger!(url); } catch (e) {
      linkFailed++;
      log(`   NO DEBUGGER LINK (${linkFailed} of 3): ${short(e)}${linkFailed === 3 ? '; from here on without one' : ''}`);
      await phone.start().catch((x) => log(`new session: ${short(x)}`));
      throw new Error('no debugger link');
    }
  }

  /** A new Safari process that shows this website's blank page, held sideways, and where a touch lands on it. */
  async function newSafari(site: Site) {
    await phone.quit();
    const both = Object.values(sites);
    for (const x of both) x.tab = null;
    const mark = `${site.blank}?f=${Date.now()}`;
    // Safari brings back its last tab, which shows an empty page of this test; from there the tab goes to this website's empty page.
    const counts = both.map((x) => x.borns.length);
    await phone.launch();
    let back: Site | undefined;
    for (const end = Date.now() + (!started || noReturn > 1 ? 8_000 : 40_000); !back && Date.now() < end; await sleep(100)) back = both.find((x, i) => x.borns.length > counts[i]);
    if (started) noReturn = back ? 0 : noReturn + 1;
    started = true;
    let count = site.borns.length;
    if (back) {
      if (!back.page.href.startsWith(back.blank)) log(`   Safari came back with ${back.page.href}`);
      await back.run('() => true', null, 60_000, mark).catch((e) => log(`   from the tab that came back: ${short(e)}`));
      await site.came(count, mark, 40_000).catch((e) => { log(`   ${short(e)}`); back = undefined; });
    }
    for (let i = 1; !back; i++) {
      count = site.borns.length;
      await phone.open(mark);
      try { await site.came(count, mark, 90_000); break; } catch (e) { log(`   Safari's start, try ${i}: ${short(e)}`); if (i >= 4) throw e; await phone.quit(); }
    }
    site.tab = site.borns.find((x) => x.href === mark)!.tab!;
    await sleep(1000);
    const size = await site.run<any>('() => ({ w: innerWidth, h: innerHeight })');
    if (size.w < size.h) await phone.sideways();
    for (let i = 1; ; i++) {
      const at = { x: 437, y: 220 };
      await site.run('() => { __qa.touches.length = 0; }');
      await phone.tap(at.x, at.y);
      const t = await site.run<any>('async () => { await __qa.until(() => __qa.touches.length, 5000); return { t: __qa.touches[0], w: innerWidth, h: innerHeight }; }');
      if (t.t && t.w > t.h) { off = { x: t.t.x - at.x, y: t.t.y - at.y }; await link(mark); return { ...off, w: t.w, h: t.h }; }
      log(`   the touch on the blank page, try ${i}: ${JSON.stringify(t)}`);
      if (i >= 6) throw new Error('touches do not reach the page');
      await sleep(2500);
    }
  }
  const setUp = `(a) => { localStorage.removeItem('riddle-games:level:v1'); localStorage.setItem('riddle-games:progress:v1', JSON.stringify({ stars: a.stars, firstWin: '2026-12-20' })); if (a.music === null) localStorage.removeItem('riddle-games:settings:v1'); else localStorage.setItem('riddle-games:settings:v1', JSON.stringify({ quality: 'low', sound: true, music: a.music })); return true; }`;
  const MAP = `() => { const b = document.querySelector('button[aria-label^="Level 1:"]'); return !!document.querySelector('[aria-label="About and settings"]') && !!b && !b.closest('[inert]'); }`;
  /** Where a button's middle is once it has stood still for a moment. */
  const spot = (find: string) => `async () => { const f = () => { const b = (${find})(); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }; let was = null; const ok = await __qa.until(() => { const p = f(); const same = p && was && Math.abs(p.x - was.x) + Math.abs(p.y - was.y) < 1; was = p; return same; }, 30000); return ok === null ? null : was; }`;
  const CARD = `() => { const b = document.querySelector('button[aria-label^="Level 1:"]'); const r = b.getBoundingClientRect(); if (r.x < 0 || r.right > innerWidth) b.scrollIntoView({ inline: 'center', block: 'nearest' }); return b; }`;
  const GO = `() => { const b = Array.from(document.querySelectorAll('button')).find((e) => /Let's go!/.test(e.textContent || '') && !e.closest('[inert]')); if (!b || !window.__riddle) return null; let o = 1; for (let x = b; x; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o > 0.9 ? b : null; }`;
  async function touch(site: Site, find: string, until: string, what: string) {
    for (let i = 1; ; i++) {
      const p = await site.run<any>(spot(find), null, 70_000);
      if (!p) throw new Error(`${what} never stood there`);
      await site.run('() => { __qa.touches.length = 0; }');
      await phone.tap(p.x - off.x, p.y - off.y);
      const r = await site.run<any>(`async () => ({ ms: await __qa.until(${until}, 20000), t: __qa.touches[0] || null })`, null, 60_000);
      if (r.ms !== null) return i;
      log(`   touch ${i} on ${what} at ${Math.round(p.x)},${Math.round(p.y)} did nothing; the page saw ${JSON.stringify(r.t)}`);
      if (i >= 3) throw new Error(`three touches on ${what} did nothing`);
    }
  }
  /** What the page does by itself after "Let's go!", up to the moment of leaving; its last act is to say what was sounding. */
  const PLAY = `async (a) => { const g = window.__riddle; const n0 = __qa.starts; let ok = true;
    for (const m of a.moves) { const n = g.getState().moves.length; if ((await __qa.until(() => g.getState().status.kind === 'playing' && !g.getState().busy, 40000)) === null) { ok = 'busy at move ' + (n + 1); break; } g.getState().play(m); if ((await __qa.until(() => g.getState().moves.length > n, 20000)) === null) { ok = 'no move ' + (n + 1); break; } }
    if (a.win && ok === true) { if ((await __qa.until(() => g.getState().status.kind === 'won', 40000)) === null) ok = 'not won'; else await __qa.until(() => { const b = Array.from(document.querySelectorAll('button')).find((e) => /Next level/.test(e.textContent || '')); return !!b; }, 40000); }
    await __qa.sleep(a.stay);
    return { ok, made: g.getState().moves.length, status: g.getState().status.kind, before: n0, sound: __qa.sound(), errors: __qa.errors.slice(0, 5) }; }`;

  async function oneVisit(g: Group, kind: string, rec: any, to: Site = siteOf(g)) {
    const site = siteOf(g);
    const c0 = Date.now();
    await site.run(setUp, { stars: STARS, music: g === 'old' ? null : g === 'music' });
    await site.leave(`${site.url}?debug#/`, undefined, null, 60_000, nav);
    if (!(await site.run<any>(`() => __qa.until(${MAP}, 60000)`, null, 90_000))) { if ((await site.run<any>(`() => (${MAP})()`)) !== true) throw new Error('the map never came'); }
    const script = await site.run<string>(`() => (document.querySelector('script[type="module"][src*="index-"]') || { getAttribute: () => 'none' }).getAttribute('src').split('/').pop()`);
    if (script !== (g === 'old' ? 'index-7VvDwqaz.js' : 'index-nYjRvbEB.js')) throw new Error(`${g}: the wrong website came (${script})`);
    rec.mapMs = Date.now() - c0;
    rec.cardTouches = await touch(site, CARD, `() => location.hash === '#/level/${LEVEL1}'`, "level 1's card");
    await site.run(`() => __qa.until(() => (${GO})(), 60000)`, null, 90_000);
    if (kind !== 'card') rec.goTouches = await touch(site, GO, `() => !document.querySelector('[role=dialog]')`, '"Let\'s go!"');
    if (where.shoot) await phone.shot(join(out, 'shots', `${where.set}-${g}-${kind}`));
    const a = kind === 'card' ? { moves: [], stay: 300 } : kind === 'short' ? { moves: [], stay: 1000 } : kind === 'moves' ? { moves: MOVES.slice(0, 3), stay: 600 } : { moves: MOVES, win: true, stay: 400 };
    rec.id = site.page.id;
    const l = await site.leave(`${to.blank}?${Date.now()}`, PLAY, a, 200_000, nav, to);
    rec.play = l.v;
    if (to !== site) { rec.how = l.page.how; rec.ms = Date.now() - c0; await sleep(700); return; }
    rec.kept = l.page.left?.kept ?? null;
    rec.atLeaving = l.page.left?.sound ?? null;
    rec.how = l.page.how;
    // The page process ended just as the page was left: Safari loads the empty page once more by itself, and nothing else shows it.
    if (l.page.left === null || l.page.how !== 'navigate') throw new Error(`the empty page came in an odd way (${l.page.how}, ${l.page.left ? 'told' : 'not told'} of the page before)`);
    if (kind === 'win' && l.v.ok === true) {
      const p = await site.run<any>(`() => JSON.parse(localStorage.getItem('riddle-games:progress:v1') || 'null')`);
      rec.stars = p?.stars;
      if (!(p?.stars?.[LEVEL1] > 0) || Object.entries(STARS).some(([k, v]) => p?.stars?.[k] !== v)) { rec.STAR_LOST = true; log(`!!!! STARS after the win: ${JSON.stringify(p)}`); }
    }
    rec.ms = Date.now() - c0;
    await sleep(700);
  }

  /** Ten visits of one group in one Safari process. */
  async function block(set: number, g: Group) {
    const site = siteOf(g);
    const rec: any = { set, group: g, from: iso(), visits: 0, engines: 0, thrown: 0, odd: [] as string[] };
    where = { set, group: g };
    log(`---- set ${set}, ${g}`);
    const lost = async (e: unknown, v?: any) => {
      const said = short(e);
      rec.odd.push(said);
      log(`   ODD at visit ${rec.visits + 1} (${v?.kind ?? 'between'}): ${e instanceof PageGone ? 'PAGE GONE ' : ''}${said}`);
      await phone.shot(join(out, 'shots', `odd-${set}-${g}-${rec.visits + 1}`));
      const r = await awaitReport(where);
      if (!r.length) log('   no crash report came for it');
      rec.crashed = r.map((x) => `${x.kind} ${x.crashed}`);
      return r.length;
    };
    // Pages with a sound engine now in Safari's Back cache, oldest first, as WebKit keeps them: two, the oldest thrown away first.
    const cache: string[] = [];
    const keep = (p: string) => { cache.push(p); while (cache.length > 2) if (cache.shift() === 'game') rec.thrown++; };
    try {
      rec.touchOffset = await newSafari(site);
    } catch (e) { await lost(e); rec.to = iso(); put('blocks.jsonl', rec); return rec; }
    for (let i = 0; i < VISITS; i++) {
      const kind = KINDS[(i + set) % KINDS.length];
      const v: any = { set, group: g, visit: i + 1, kind, at: iso() };
      where = { set, group: g, visit: i + 1, kind, shoot: set === 0 && i === 0 };
      try {
        keep('blank');
        await oneVisit(g, kind, v);
        const engine = (v.atLeaving?.starts ?? 0) > 0;
        rec.visits++;
        if (engine) rec.engines++;
        v.engine = engine;
        if (v.kept === true) keep(engine ? 'game' : 'silent game');
        put('visits.jsonl', v);
        log(`   ${i + 1} ${kind}: ${Math.round(v.ms / 1000)} s, kept ${v.kept}, ${v.play.ok === true ? '' : `PLAY ${v.play.ok}, `}${JSON.stringify(v.atLeaving)}${v.play.errors.length ? ` errors ${JSON.stringify(v.play.errors)}` : ''}`);
        reports(where);
        if (fresh.length) { rec.crashed = fresh.splice(0).map((x) => `${x.kind} ${x.crashed}`); break; }
      } catch (e) {
        v.broke = short(e);
        put('visits.jsonl', v);
        if (v.kept === true) keep('game');
        await lost(e, v);
        break;
      }
    }
    if (!rec.odd.length && !rec.crashed) {
      try {
        for (let i = 0; i < 2; i++) { await site.leave(`${site.blank}?end${i}`, undefined, null, 60_000, nav); keep('blank'); await sleep(700); }
        await sleep(1500);
        await site.run('() => true', null, 40_000);
      } catch (e) { await lost(e); }
    }
    reports(where);
    if (fresh.length) (rec.crashed ??= []).push(...fresh.splice(0).map((x) => `${x.kind} ${x.crashed}`));
    if (site.strays.length) rec.strays = site.strays.splice(0);
    rec.to = iso();
    put('blocks.jsonl', rec);
    return rec;
  }

  /**
   * Both websites by turns in one Safari process, as in the test of the morning: new, today's, today's, new, and so on. Which page
   * Safari throws away follows from its keeping two (proveCache). Every page thrown away is written down with its time.
   */
  async function mixed(set: number) {
    const rec: any = { set, group: 'mixed', from: iso(), visits: 0, thrown: { music: 0, old: 0 }, odd: [] as string[] };
    log(`---- set ${set}, both websites by turns`);
    const order: Group[] = Array.from({ length: VISITS }, (_, i) => (['music', 'old', 'old', 'music'] as Group[])[(i + 2 * (set % 2)) % 4]);
    const cache: any[] = [];
    const keep = (p: any) => { cache.push({ ...p, left: iso() }); while (cache.length > 2) { const d = cache.shift(); if (d.group) { rec.thrown[d.group]++; put('thrown.jsonl', { at: iso(), leaving: p.group ?? 'blank', ...d, set }); } } };
    let v: any = null;
    try {
      where = { set, group: 'mixed' };
      rec.touchOffset = await newSafari(siteOf(order[0]));
      rec.linked = linked;
      for (const x of Object.values(sites)) x.tab = null;
      for (let i = 0; i < VISITS; i++) {
        const g = order[i];
        const next = order[i + 1] ?? (g === 'old' ? 'music' : 'old');
        v = { set, group: g, visit: i + 1, kind: KINDS[(i + (i >> 2) + set) % KINDS.length], at: iso() };
        where = { set, mixed: true, group: g, visit: i + 1, kind: v.kind };
        keep({});
        await oneVisit(g, v.kind, v, siteOf(next));
        rec.visits++;
        const was = v.play?.sound;
        keep({ group: g, id: v.id, kind: v.kind, visit: i + 1, starts: was?.starts });
        put('visits.jsonl', v);
        log(`   ${i + 1} ${g} ${v.kind}: ${Math.round(v.ms / 1000)} s, ${v.play.ok === true ? '' : `PLAY ${v.play.ok}, `}${JSON.stringify(was)}`);
        v = null;
        reports(where);
        if (fresh.length) break;
      }
      if (!fresh.length) {
        const last = siteOf(order[VISITS - 1] === 'old' ? 'music' : 'old');
        const other = last === sites.old ? sites.new : sites.old;
        await last.leave(`${other.blank}?end1`, undefined, null, 60_000, nav, other); keep({});
        await sleep(700);
        await other.leave(`${other.blank}?end2`, undefined, null, 60_000, nav); keep({});
        await sleep(1500);
        await other.run('() => true', null, 40_000);
      }
    } catch (e) {
      const said = short(e);
      rec.odd.push(said);
      if (v) { v.broke = said; put('visits.jsonl', v); }
      log(`   ODD at visit ${rec.visits + 1}: ${said}`);
      await phone.shot(join(out, 'shots', `odd-${set}-mixed-${rec.visits + 1}`));
      if (!(await awaitReport(where).then((r) => { rec.crashed = r.map((x) => `${x.kind} ${x.crashed}`); return r.length; }))) log('   no crash report came for it');
    }
    reports(where);
    if (fresh.length) (rec.crashed ??= []).push(...fresh.splice(0).map((x) => `${x.kind} ${x.crashed}`));
    rec.cacheAtEnd = cache;
    rec.kept = [...Object.values(sites)].flatMap((x) => { const a = [...x.leftPages.values()]; x.leftPages.clear(); return a.map((l) => [l.id, l.kept, l.sound?.starts, l.sound?.state]); });
    rec.to = iso();
    put('mixed.jsonl', rec);
    return rec;
  }

  /** Once: does Safari keep a page for Back, and is the one before the last two gone? Shows that "thrown away" is counted rightly. */
  async function proveCache() {
    const site = sites.new;
    try {
      await newSafari(site);
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) { ids.push(site.page.id); await site.leave(`${site.blank}?p${i}`); await sleep(500); }
      const found: any[] = [];
      for (let back = 1; back <= 4; back++) {
        const count = site.borns.length;
        await site.run('() => { setTimeout(() => history.back(), 150); }');
        const end = Date.now() + 20_000;
        while (site.borns.length === count && Date.now() < end) await sleep(100);
        const b = site.page;
        found.push({ back, fromCache: b.back, same: b.id === ids[4 - back] });
        await sleep(500);
      }
      log(`the Back cache, four pages left behind: ${JSON.stringify(found)}`);
      put('cache.jsonl', found);
    } catch (e) { fresh = []; log(`the Back cache could not be tried: ${short(e)}`); }
  }

  await phone.start();
  log('phone ready');
  await proveCache();
  // First visits install each website's offline copy, a heavy moment: they are made before the count begins.
  for (const g of (['old', 'music'] as Group[]).filter((x) => GROUPS.includes(x))) {
    where = { warm: g, set: 'warm', shoot: true };
    for (let i = 1; i <= 5; i++) {
      try { await newSafari(siteOf(g)); const v: any = {}; await oneVisit(g, 'moves', v); log(`warm-up ${g}: ${JSON.stringify(v).slice(0, 700)} ${siteOf(g).page.ua}, debugger ${linked}`); await sleep(15_000); break; } catch (e) { fresh = []; log(`warm-up ${g}, try ${i}: ${short(e)}`); await phone.shot(join(out, 'shots', `warm-${g}-${i}`)); if (i === 5) { log('Safari could not be driven'); process.exit(3); } }
    }
  }
  reports('warm-up');
  fresh = [];
  const sum: Record<string, any> = {};
  let bad = 0;
  const turn = Number(args.turn ?? 0);
  for (let set = 0; set < Number(args.sets ?? 99) && Date.now() - T0 < LIMIT; set++) {
    if (MIXED) {
      const r = await mixed(set + turn);
      const s = (sum.mixed ??= { visits: 0, music: 0, old: 0, setsWithCrash: 0, odd: 0 });
      s.visits += r.visits; s.music += r.thrown.music; s.old += r.thrown.old; s.odd += r.odd.length; if (r.crashed?.length) s.setsWithCrash++;
      bad = r.visits === 0 ? bad + 1 : 0;
      if (r.linked && r.visits === 0 && !r.crashed?.length && ++linkFailed === 3) log('   three sets with a link and no visit: from here on without a debugger');
      if (r.odd.length || r.crashed?.length) await phone.start().catch((e) => log(`new session: ${short(e)}`));
      if (bad >= 6) { log('six sets without a visit: stopped'); process.exit(1); }
    } else for (const g of TURNS[(set + turn) % TURNS.length].filter((x) => GROUPS.includes(x))) {
      if (Date.now() - T0 > LIMIT) break;
      const r = await block(set, g);
      const s = (sum[g] ??= { visits: 0, engines: 0, thrown: 0, blocksWithCrash: 0, odd: 0 });
      s.visits += r.visits; s.engines += r.engines; s.thrown += r.thrown; s.odd += r.odd.length; if (r.crashed?.length) s.blocksWithCrash++;
      bad = r.visits === 0 ? bad + 1 : 0;
      if (bad === 2 || (r.odd.length && (ATTACH || !r.crashed?.length))) await phone.start().catch((e) => log(`new session: ${short(e)}`));
      if (bad >= 6) { log('six blocks without a visit: stopped'); process.exit(1); }
    }
    log(`SUM after set ${set}: ${JSON.stringify(sum)}, page crash reports ${crashes}`);
  }
  await sleep(SAFARI ? 60_000 : 0);
  reports('end');
  log(`END ${JSON.stringify(sum)}, page crash reports ${crashes}`);
  await phone.end();
  for (const s of Object.values(sites)) s.close();
  process.exit(0);
}
main().catch((e) => { log(`run stopped: ${e?.stack ?? e}`); process.exit(1); });
