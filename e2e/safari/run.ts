/**
 * TEST ONLY, never for merging (tasks JbzYM, 763LB and 4XceC). A visitor of today's website (main, b640272) in Mobile Safari wins levels by
 * real touches and turns the sound off; the launch website (9540113) then takes its place at the same address; the visitor
 * comes back. What is loaded, what is kept, and does the new version play? Then the same with today's website put back.
 *
 *   tsx e2e/safari/run.ts --browser safari --old DIR --new DIR --out DIR --caps JSON
 *   tsx e2e/safari/run.ts --browser chromium --old DIR --new DIR --out DIR [--small yes: the small iPhone's page]
 */
import { appendFileSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import { TapFault, Taps, type Point, type TapRecord } from '../taps/harness';
import { FakePage, sleep } from '../app/fake-page';
import { PAGE_HOOKS } from '../app/page-hooks';
import { site, type Version } from './site';
import { ChromiumPhone, SafariPhone, type Phone } from './browsers';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out ?? 'out/safari');
const shotsDir = join(out, 'shots');
mkdirSync(shotsDir, { recursive: true });
// Not 4190, as the Chrome runs had it: WebKit refuses to load that port (it is on browsers' list of blocked ports).
const PORT = Number(args.port ?? 8765);
const FPS = Number(args.fps ?? 6);
const K = { progress: 'riddle-games:progress:v1', settings: 'riddle-games:settings:v1', level: 'riddle-games:level:v1' };
const SCRIPT: Record<string, Version> = { 'index-7VvDwqaz.js': 'old', 'index-C6XRb_e-.js': 'new' };
const WORKER: Record<string, Version> = { 'riddle-games-da101b2fb0ee': 'old', 'riddle-games-82231549bd96': 'new' };

const t0 = Date.now();
const log = (s: string) => {
  const line = `${((Date.now() - t0) / 1000).toFixed(1).padStart(7)}s ${s}`;
  console.log(line);
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
};
const result: { steps: Record<string, any>; checks: { what: string; ok: boolean; saw: string }[]; levels: any[]; faults: Record<string, string[]>; crowding: Record<string, any> } = { steps: {}, checks: [], levels: [], faults: {}, crowding: {} };
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
const check = (what: string, ok: boolean, saw: unknown) => {
  const s = typeof saw === 'string' ? saw : JSON.stringify(saw);
  result.checks.push({ what, ok, saw: s });
  log(`${ok ? 'OK  ' : 'FAIL'} ${what}: ${s}`);
  save();
};
const lv = (n: number) => LEVELS.find((l) => l.number === n)!;
const byNumber = (stars: Record<string, number> | undefined) => Object.fromEntries(LEVELS.filter((l) => stars?.[l.id]).map((l) => [l.number, stars![l.id]]));

class PhoneTaps extends Taps {
  constructor(readonly fake: FakePage, level: LevelCase) {
    super(fake as any, level, fake.viewportSize());
  }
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
  override async dragAt(from: Point, to: Point, what: string, o: { steps?: number; stepMs?: number; holdMs?: number } = {}): Promise<TapRecord> {
    const seen = await (this as any).look(from, what);
    const rec: TapRecord = { step: this.step, what, kind: 'drag', at: from, to, ...seen };
    this.log.push(rec);
    await this.fake.backend.drag(from, to, { steps: o.steps ?? 8, stepMs: o.stepMs ?? 40, holdMs: o.holdMs ?? 120 });
    return rec;
  }
}

async function main() {
  const web = await site({ old: resolve(args.old), new: resolve(args.new) }, PORT);
  const phone: Phone = args.browser === 'safari'
    ? new SafariPhone(JSON.parse(args.caps), log, `http://127.0.0.1:${PORT}/`)
    : new ChromiumPhone(join(out, 'profile'), args.small ? { width: 375, height: 549 } : { width: 402, height: 714 }, args.small ? { width: 667, height: 311 } : { width: 874, height: 340 });
  const page = new FakePage(phone);
  const js = <T>(src: string, arg?: unknown) => phone.exec<T>(src, arg);

  /** Puts the look-up helpers on the page after it loaded (they read, and cap the frames for a Mac with no graphics chip). */
  const helpers = async () => {
    await page.waitForFunction(() => document.readyState !== 'loading' && !!document.body, undefined, { timeout: 60_000 });
    if (await js<boolean>('() => typeof window.__appq === "function"')) return;
    if (FPS > 0) await js('(n) => { localStorage.setItem("app-test:fps", String(n)); return true; }', FPS);
    await js(`() => { (${PAGE_HOOKS.toString()})(); return true; }`);
  };
  const shot = async (name: string) => {
    const png = join(shotsDir, `${name}.png`);
    try {
      await phone.screenshot(png);
      if (process.platform === 'darwin') {
        const jpg = png.replace(/png$/, 'jpg');
        await new Promise<void>((d) => execFile('sips', ['-Z', '1600', '-s', 'format', 'jpeg', '-s', 'formatOptions', '75', png, '--out', jpg], { timeout: 60_000 }, () => d()));
        if (existsSync(jpg)) rmSync(png);
      }
    } catch (e) {
      log(`screenshot ${name} failed: ${String(e).slice(0, 200)}`);
    }
  };
  let aimedAt = '';
  const aim = async () => {
    await phone.measure?.();
    const { width, height } = phone.size();
    const key = `${width}x${height}`;
    if (aimedAt === key) return;
    log(`aim: ${await phone.aim()}`);
    aimedAt = key;
  };
  const picture = async (name: string) => {
    await shot(name);
    const c = await js<any>('() => window.__appCrowd()').catch((e) => ({ error: String(e).slice(0, 200) }));
    result.crowding[name] = c;
    if (c.overlaps?.length || c.outside?.length) log(`${name}: crowding ${JSON.stringify({ screen: c.screen, overlaps: c.overlaps, outside: c.outside }).slice(0, 1200)}`);
  };
  /** The screen as it stands, held upright and then sideways again. */
  const bothWays = async (name: string) => {
    await picture(`${name}-sideways`);
    await phone.turn('PORTRAIT');
    await sleep(1500);
    await picture(`${name}-upright`);
    await phone.turn('LANDSCAPE');
    await sleep(1500);
  };

  const which = () => js<string>(`() => { const s = document.querySelector('script[type="module"][src*="index-"]'); return s ? s.getAttribute('src').split('/').pop() : 'no first script'; }`).then((s) => SCRIPT[s] ?? s);
  const worker = async () => {
    // Asked in two steps: the page's answer to a promise is left on the page and read afterwards.
    await js(`() => { window.__sw = null; if (!('serviceWorker' in navigator)) { window.__sw = { none: true }; return true; } Promise.all([caches.keys(), navigator.serviceWorker.getRegistration()]).then(function (r) { window.__sw = { caches: r[0], controlled: !!navigator.serviceWorker.controller, active: r[1] && r[1].active ? r[1].active.state : null, waiting: !!(r[1] && r[1].waiting) }; }, function (e) { window.__sw = { error: String(e) }; }); return true; }`);
    for (let i = 0; i < 25; i++) {
      const w = await js<any>('() => window.__sw');
      if (w) return { ...w, caches: w.caches?.map((c: string) => WORKER[c] ?? c).sort() };
      await sleep(200);
    }
    return { error: 'no answer' };
  };
  const settled = async (v: Version, ms = 90_000) => {
    const from = Date.now();
    let w: any;
    do {
      w = await worker().catch((e) => ({ error: String(e).slice(0, 200) }));
      if (w.controlled && w.caches?.join() === v) return { ...w, afterMs: Date.now() - from };
      await sleep(1000);
    } while (Date.now() - from < ms);
    return { ...w, notSettledAfterMs: ms };
  };
  const store = () => js<any>('(k) => ({ progress: JSON.parse(localStorage.getItem(k.progress) || "null"), settings: JSON.parse(localStorage.getItem(k.settings) || "null"), level: localStorage.getItem(k.level) })', K);
  const onMap = (timeout = 90_000) => page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') && !!document.querySelector('button[aria-label^="Level 1:"]'), undefined, { timeout });
  const mapNow = () => js<any>(`() => ({ total: (document.querySelector('[role=img][aria-label*="stars"]') || { getAttribute: () => null }).getAttribute('aria-label'), sound: (document.querySelector('button[aria-label="Sound"]') || { getAttribute: () => null }).getAttribute('aria-pressed'), cards: Array.from(document.querySelectorAll('button[aria-label^="Level "]')).map((e) => e.getAttribute('aria-label')) })`);
  const served = () => web.log.splice(0);
  const note = async (name: string, extra: Record<string, unknown> = {}) => {
    const st = await store();
    const s = { page: await which(), setImmediate: await js<string>('() => typeof window.setImmediate'), stars: byNumber(st.progress?.stars), settings: st.settings, level: st.level, worker: await worker(), served: served(), errors: await errors(name), ...extra };
    result.steps[name] = s;
    log(`${name}: ${JSON.stringify({ ...s, map: (extra.map as any)?.total, served: s.served.length > 8 ? `${s.served.length} answers, first ${s.served.slice(0, 4).join('; ')}` : s.served })}`);
    save();
    return s;
  };
  const errors = async (where: string) => {
    const e = await js<string[]>('() => { const f = window.__appFaults || {}; const all = [].concat(window.__earlyErrors || [], f.pageErrors || [], f.consoleErrors || [], (f.outsideRequests || []).map((u) => "outside request " + u)); if (window.__earlyErrors) window.__earlyErrors.length = 0; for (const k in f) f[k].length = 0; return all; }').catch(() => []);
    const c = (await phone.consoleLines()).filter((l) => l && !/^\s*$/.test(l));
    const all = [...e, ...c.map((l) => `console log: ${l}`)];
    if (all.length) result.faults[where] = [...(result.faults[where] ?? []), ...all].slice(0, 60);
    return all.slice(0, 12);
  };
  /** Opens the address afresh (past a blank page, so that a changed # alone is a new visit too). `play` adds ?debug and the scene reader. */
  const visit = async (o: { play?: boolean; hash?: string; low?: boolean } = {}) => {
    web.hooks = !!o.play;
    await phone.open(web.blank);
    await phone.open(`${web.url}${o.play ? `?debug${o.low ? '&quality=low' : ''}` : ''}${o.hash ?? ''}`);
    await helpers();
  };
  const levelNow = () => js<any>('() => { const g = window.__riddle; if (!g) return null; const s = g.getState(); return { id: s.level.id, moves: s.moves.length, kind: s.status.kind }; }');

  async function closeRules() {
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 120_000 });
    await sleep(1500);
    await aim();
    for (let n = 1; n <= 3; n++) {
      await go.tap();
      try {
        await go.waitFor({ state: 'hidden', timeout: 30_000 });
        if (n > 1) log(`the rules card closed only at touch ${n}`);
        return;
      } catch {
        log(`rules card still up 30 s after touch ${n}`);
      }
    }
    throw new Error('the rules card would not close');
  }
  const idle = () => page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.status.kind !== 'playing' || !s.busy; }, undefined, { timeout: 120_000 });
  async function cameraStill(quiet = 800, timeout = 90_000) {
    let last = '';
    let since = Date.now();
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(150)) {
      const now = JSON.stringify(await page.evaluate(() => (window as any).__taps.camera()?.map((n: number) => Math.round(n * 1e4))));
      if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= quiet) return;
    }
    throw new Error('the camera never came to rest');
  }
  async function touchCard(n: number) {
    const card = page.getByRole('button', { name: new RegExp(`^Level ${n}: `) });
    const b = await card.boundingBox();
    const { width } = phone.size();
    if (!b || b.x < 0 || b.x + b.width > width) await js('(spec) => window.__appScrollTo(spec, 0)', { steps: (card as any).steps });
    await sleep(900);
    // The card's click sets the address first of all (App.tsx), so the address says whether the game got the touch. A
    // touch that opened nothing is written down with every event the page got of it, and the card is touched again.
    for (let k = 1; k <= 3; k++) {
      const from = await js<number>('() => Date.now()');
      await card.tap();
      const at = phone.size();
      for (let i = 0; i < 40; i++) {
        if (await js<boolean>('(id) => location.hash === "#/level/" + id', lv(n).id)) {
          touchTally.push({ version: web.version, level: n, touch: k, opened: true });
          return;
        }
        await sleep(300);
      }
      const events = await js<any[]>('(t) => (window.__appEvents || []).filter((e) => e.t >= t)', from);
      const rec = { version: web.version, level: n, touch: k, opened: false, aimed: page.lastTap, screen: at, box: await card.boundingBox(), clickCame: events.some((e) => e.type === 'click'), events };
      touchTally.push(rec);
      log(`NO LEVEL after touch ${k} on the card of level ${n} (${rec.clickCame ? 'the page GOT a click' : 'no click reached the page'}): ${JSON.stringify(rec)}`);
      await shot(`no-level-after-touch-${n}-${web.version}-${touchTally.length}`);
    }
    throw new Error(`three touches on the card of level ${n} opened nothing`);
  }
  const touchTally: any[] = [];
  (result as any).cardTouches = touchTally;
  /** Opens a level from the map by a touch on its card, or by its address, and closes the rules card by a touch. */
  async function openLevel(n: number, how: 'card' | 'address' | 'stay' = 'card', pictures = '') {
    const l = lv(n);
    if (how === 'address') await visit({ play: true, hash: `#/level/${l.id}` });
    else {
      if (how === 'card') await visit({ play: true });
      await onMap();
      await sleep(1200);
      await aim();
      await touchCard(n);
    }
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 });
    if (pictures) {
      await page.getByRole('button', { name: "Let's go!" }).waitFor({ state: 'visible', timeout: 180_000 });
      await sleep(2500);
      await bothWays(`${pictures}-rules-card`);
    }
    await closeRules();
    await cameraStill();
    await idle();
    if (pictures) {
      await bothWays(`${pictures}-in-play`);
      await cameraStill();
      await idle();
    }
    return l;
  }
  /**
   * On from a win card in the same page, by a touch on "Next level", or on "All levels" and then the level's card. This is
   * where the fault that #387 mends left a blank screen. If it fails it is written down, and the level opens in a new visit.
   */
  async function goOn(n: number, by: 'Next level' | 'All levels') {
    const l = lv(n);
    const what = by === 'Next level' ? `"Next level" opens level ${n} in the same page` : `"All levels", then its card, opens level ${n} in the same page`;
    try {
      await js('() => { window.__samePage = true; return true; }');
      await aim();
      const from = Date.now();
      await page.getByRole('button', { name: by }).tap();
      if (by === 'All levels') await openLevel(n, 'stay');
      else {
        await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 });
        await page.getByRole('button', { name: "Let's go!" }).waitFor({ state: 'visible', timeout: 180_000 });
        const cardMs = Date.now() - from;
        await sleep(2500);
        await picture(`on-to-level-${n}-rules-card`);
        await closeRules();
        await cameraStill();
        await idle();
        log(`level ${n}: rules card up ${cardMs} ms after the touch`);
      }
      await picture(`on-to-level-${n}-in-play`);
      const samePage = await js<boolean>('() => window.__samePage === true');
      check(what, samePage && (await levelNow())?.id === l.id, { samePage, now: await levelNow(), setImmediate: await js<string>('() => typeof window.setImmediate') });
    } catch (e) {
      await shot(`fault-on-to-level-${n}`);
      check(what, false, `${String(e instanceof Error ? e.message : e).slice(0, 500)}; page: ${JSON.stringify(await js<any>('() => ({ href: location.href, text: (document.body.innerText || "").replace(/\\s+/g, " ").slice(0, 300) })').catch((x) => String(x).slice(0, 200)))}`);
      await openLevel(n);
    }
    return l;
  }
  /** Plays moves by real touches from where the level stands. A fault of the touch run is written down and the rest goes through the debug hook. */
  async function play(l: LevelCase, upTo = l.moves.length) {
    const taps = new PhoneTaps(page, l);
    const player = PLAYERS[l.id];
    let byTaps = 0;
    let fault: string | null = null;
    const from = (await taps.snapshot()).moves.length;
    try {
      await player.setup?.(taps);
      for (let i = from; i < upTo; i++) {
        taps.step = i + 1;
        const before = await taps.snapshot();
        await player.move(taps, l.moves[i] as any, before.state, i);
        try {
          await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 40_000 });
        } catch {
          throw new TapFault('no-move', i + 1, `no move followed. Last touch: ${taps.lastTouch()}`);
        }
        const same = await page.evaluate(([prev, want]) => { const s = (window as any).__riddle.getState(); const r = s.level.rules; return r.key(s.history[s.history.length - 1]) === r.key(r.apply(prev, want)); }, [before.state, l.moves[i]] as const);
        if (!same) throw new TapFault('wrong-move', i + 1, `not the move aimed at. Last touch: ${taps.lastTouch()}`);
        byTaps++;
        await idle();
      }
    } catch (e) {
      fault = String(e instanceof Error ? e.message : e).slice(0, 700);
      log(`L${l.number}: the touch run stopped: ${fault}; page events ${JSON.stringify(await js<any>('() => (window.__appEvents || []).slice(-12)').catch(() => null))}`);
      await shot(`fault-L${l.number}-${web.version}`);
      for (let i = (await taps.snapshot()).moves.length; i < upTo; i++) {
        await idle();
        await js('(m) => { window.__riddle.getState().play(m); return true; }', l.moves[i]);
        await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 60_000 });
      }
      await idle();
    }
    return { from, byTaps, of: upTo - from, touches: taps.log.length, fault };
  }
  async function win(n: number, o: { pictures?: string; opened?: boolean; hint?: boolean } = {}) {
    const from = Date.now();
    const l = o.opened ? lv(n) : await openLevel(n, 'card', o.pictures);
    if (o.hint) {
      await page.getByRole('button', { name: /hint/i }).first().tap();
      await page.waitForFunction(() => (window as any).__riddle.getState().hintsUsed > 0, undefined, { timeout: 20_000 });
      await sleep(1500);
      const x = page.getByRole('button', { name: 'Close', exact: true });
      if (await x.isVisible()) await x.tap();
      await sleep(1200);
    }
    const p = await play(l);
    await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 120_000 });
    await sleep(2500);
    if (o.pictures) await bothWays(`${o.pictures}-win-card`);
    const st = await store();
    const r = { version: web.version, page: await which(), level: n, id: l.id, ...p, savedStars: st.progress?.stars?.[l.id] ?? null, seconds: Math.round((Date.now() - from) / 1000), errors: await errors(`L${n} on ${web.version}`) };
    result.levels.push(r);
    check(`level ${n} won on the ${web.version} website${p.fault ? ' (NOT all by touches)' : ' by touches'}, star saved`, !!r.savedStars && r.page === web.version, r);
    return r;
  }
  /** `tries`: a part that can be gone through again from its start (a win twice is harmless) gets a second go, logged as such. */
  const part = async (name: string, fn: () => Promise<void>, tries = 1): Promise<boolean> => {
    log(`===== ${name}`);
    try {
      await fn();
      return true;
    } catch (e) {
      if (tries > 1) {
        log(`STOPPED ${name}, to be gone through once more: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`);
        await shot(`first-go-stopped-${name.replace(/\W+/g, '-').slice(0, 40)}`);
        await phone.quit(); // a tip of Safari's own, shown on its first visits, is gone once Safari was closed and opened
        await phone.comeBack();
        return part(name, fn, tries - 1);
      }
      check(`${name} ran to its end`, false, String(e instanceof Error ? e.stack : e).slice(0, 900));
      await shot(`stopped-${name.replace(/\W+/g, '-').slice(0, 40)}`);
      log(`page events: ${JSON.stringify(await js<any>('() => (window.__appEvents || []).slice(-24)').catch(() => null))}`);
      log(`page then: ${JSON.stringify(await js<any>('() => ({ href: location.href, text: (document.body.innerText || "").replace(/\\s+/g, " ").slice(0, 300) })').catch((x) => String(x).slice(0, 200)))}`);
      return false;
    }
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  try {
    await phone.start();
  } catch (e) {
    await shot('no-page-at-start');
    log(`asked of the server: ${JSON.stringify(web.log)}`);
    throw e;
  }
  log('browser open');
  let kept: Record<string, number> = {};

  await part("1 today's website", async () => {
    await visit();
    await onMap();
    await sleep(2500);
    await picture('1-old-map-first-visit-upright');
    await phone.turn('LANDSCAPE');
    await sleep(1500);
    check("the first visit shows today's website", (await which()) === 'old', await which());
    log(`offline worker on today's website: ${JSON.stringify(await settled('old'))}`);
    await win(1);
    await win(2, { hint: true });
    await win(3);
    await visit();
    await onMap();
    await sleep(1500);
    await aim();
    await page.getByRole('button', { name: 'Sound' }).first().tap();
    await sleep(1200);
    await picture('1-old-map-sound-off-sideways');
    const m = await mapNow();
    // HD graphics on, by its switch: a phone starts with it off, so this is a choice of the player's own.
    await visit({ hash: '#/about' });
    await page.getByRole('switch').first().waitFor({ state: 'visible', timeout: 60_000 });
    await sleep(1500);
    await aim();
    await page.getByRole('switch', { name: 'HD graphics' }).tap();
    await sleep(1200);
    const s = await note('1 old, at the end', { map: m });
    check("on today's website HD graphics is on", s.settings?.quality === 'high', s.settings);
    kept = s.stars;
    check("today's website holds stars on levels 1 to 3 and the sound is off", Object.keys(s.stars).length === 3 && m.sound === 'false' && s.settings?.sound === false, { stars: s.stars, sound: m.sound, settings: s.settings });
    check("today's offline worker serves this visit", s.worker.controlled && same(s.worker.caches, ['old']), s.worker);
    // And a level left half finished: level 4 after 3 of its 15 moves. Drawn without HD for these slow machines, by the address alone.
    await visit({ play: true, low: true });
    await onMap();
    await sleep(1200);
    await aim();
    const l = await openLevel(4, 'stay');
    const p = await play(l, 3);
    await sleep(1500);
    await picture('1-old-level-4-half-finished');
    const half = await levelNow();
    check("level 4 stands half finished on today's website", half?.id === l.id && half?.moves === 3, { half, touches: p, kept: (await store()).level });
    await sleep(3000);
  }, 2);

  await part('2 the launch version goes live and the visitor comes back', async () => {
    await phone.quit();
    web.version = 'new';
    served();
    web.hooks = true; // the tab comes back in the middle of level 4 and is played on
    await phone.comeBack();
    await page.waitForFunction(() => document.readyState === 'complete', undefined, { timeout: 60_000 }).catch(() => undefined);
    await shot('2-new-back-as-safari-restores-it');
    await helpers();
    await sleep(6000);
    // The tab was left in the middle of level 4.
    const first = await note('2 Safari reopened, its tab as it came back', { level4: await levelNow(), text: await js<string>('() => document.body.innerText.replace(/\\s+/g, " ").slice(0, 160)') });
    log(`the tab that Safari brought back shows: ${first.page}; level 4, half finished before: ${JSON.stringify((first as any).level4)}`);
    await picture('2-the-tab-left-in-level-4');
    check('the tab that was left in level 4 opens whole, on level 4 or on the map', !!(first as any).level4 || /Level 1|RIDDLE|Riddle/i.test((first as any).text), { page: first.page, level4: (first as any).level4, text: (first as any).text });
    // On from there by its own button, as a player would: "Let's go!", then the level can be played from where it stands.
    if ((first as any).level4) {
      await closeRules();
      await cameraStill();
      await idle();
      const at = (await levelNow())?.moves ?? 0;
      const p = await play(lv(4), at + 2);
      check('level 4 can be played on in that tab', (await levelNow())?.moves === at + 2 && !p.fault, { page: first.page, from: at, p, stars: byNumber((await store()).progress?.stars) });
    }
    await visit({ hash: '#/' });
    await onMap();
    await sleep(1500);
    const m = await mapNow();
    const s = await note('2 new, first visit', { map: m });
    check('the launch version loads on coming back', s.page === 'new', { restoredTab: first.page, now: s.page });
    check('the blank-screen fix is in the page (setImmediate is there, and was not on the old website)', s.setImmediate === 'function' && result.steps['1 old, at the end']?.setImmediate === 'undefined', { now: s.setImmediate, before: result.steps['1 old, at the end']?.setImmediate });
    check('the stars are still there', same(s.stars, kept) && Object.keys(kept).length > 0, { before: kept, now: s.stars, map: m.total, cards: m.cards.slice(0, 5) });
    check('the sound is still off and HD graphics still on', m.sound === 'false' && s.settings?.sound === false && s.settings?.quality === 'high', { button: m.sound, settings: s.settings });
    await bothWays('2-new-map');
    const w = await settled('new');
    check("the new offline worker takes over and the old one's files go", !w.notSettledAfterMs, w);
  });

  await part('3 a second visit, then one with no network', async () => {
    served(); // what the new offline worker fetched while it settled is not this visit's
    await visit();
    await onMap();
    await sleep(1000);
    let s = await note('3 new, second visit', { map: await mapNow() });
    const net = (s.served as string[]).filter((x) => /assets\//.test(x));
    check('the second visit is the launch version, its files from the offline copy', s.page === 'new' && s.worker.controlled && net.length === 0, { page: s.page, worker: s.worker, fromTheServer: s.served });
    check('stars kept on the second visit', same(s.stars, kept) && Object.keys(kept).length > 0, s.stars);
    await phone.quit();
    web.down = true;
    await phone.comeBack();
    await helpers();
    await onMap();
    await sleep(1500);
    s = await note('3 new, no network', { map: await mapNow() });
    await picture('3-new-offline-map');
    check('with no network the offline copy opens, launch version, stars there', s.page === 'new' && same(s.stars, kept) && Object.keys(kept).length > 0, { page: s.page, stars: s.stars });
    await aim();
    await touchCard(4);
    await page.getByRole('button', { name: "Let's go!" }).waitFor({ state: 'visible', timeout: 120_000 });
    await sleep(4000);
    await picture('3-new-offline-level-4');
    check('with no network a level never opened before opens', true, await js('() => (document.querySelector("[role=dialog]") || document.body).innerText.replace(/\\s+/g, " ").slice(0, 160)'));
  });
  web.down = false;

  await part('4 settings, a win and an unfinished level on the launch version', async () => {
    await visit({ hash: '#/about' });
    await page.getByRole('switch').first().waitFor({ state: 'visible', timeout: 60_000 });
    await sleep(1500);
    const sw = await js<any>('() => Array.from(document.querySelectorAll("[role=switch]")).map((e) => [e.getAttribute("aria-label"), e.getAttribute("aria-checked")])');
    check('settings: Sound off as left', sw.some(([a, b]: string[]) => /sound/i.test(a) && b === 'false'), sw);
    check('settings: HD graphics on as left', sw.some(([a, b]: string[]) => /HD/.test(a) && b === 'true'), sw);
    await bothWays('4-new-settings');
    // HD off again by its switch: these machines have no graphics chip.
    await aim();
    await page.getByRole('switch', { name: 'HD graphics' }).tap();
    await sleep(1000);
    const st = await store();
    check('HD graphics turned off by its switch, the sound left as it was', st.settings?.quality === 'low' && st.settings?.sound === false, st.settings);
    await win(4, { pictures: '4-new-level-4' });
    check('level 4, half finished on the old website, was played whole from its start', result.levels.at(-1)?.level === 4 && result.levels.at(-1)?.from === 0, { from: result.levels.at(-1)?.from });
    const l = await goOn(5, 'All levels');
    const p = await play(l, 2);
    await sleep(2500);
    const before = await levelNow();
    log(`level 5 left after ${JSON.stringify(before)} (${JSON.stringify(p)})`);
    await picture('4-new-level-5-before-reload');
    await phone.reload();
    await helpers();
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 });
    await sleep(3500);
    let now = await levelNow();
    check('an unfinished level comes back after a reload', now?.id === l.id && now?.moves === 2 && before?.moves === 2, { before, now });
    await picture('4-new-level-5-after-reload');
    await phone.quit();
    await phone.comeBack();
    await helpers();
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 });
    await sleep(3000);
    now = await levelNow();
    check('and after Safari was closed and opened', now?.moves === 2, now);
    const go = page.getByRole('button', { name: "Let's go!" });
    if (await go.isVisible()) await closeRules();
    await aim();
    await cameraStill();
    await win(5, { opened: true });
    kept = (await note('4 new, after levels 4 and 5')).stars;
    check('stars on levels 1 to 5', Object.keys(kept).length === 5, kept);
  });

  await part('5 the five new levels', async () => {
    // Put in place by the run: stars on levels 6 to 30, beside the five won by touches, so that level 31 is open.
    await visit();
    await js(`(a) => { const p = JSON.parse(localStorage.getItem(a.k) || '{"stars":{}}'); a.ids.forEach((id) => { if (!p.stars[id]) p.stars[id] = 3; }); localStorage.setItem(a.k, JSON.stringify(p)); return true; }`, { k: K.progress, ids: LEVELS.filter((l) => l.number < 31).map((l) => l.id) });
    await win(31, { pictures: '5-new-level-31' });
    await goOn(32, 'Next level');
    await win(32, { opened: true });
    await goOn(33, 'Next level');
    await win(33, { opened: true });
    const l = await goOn(34, 'Next level');
    await play(l, 3);
    await sleep(2500);
    await visit({ play: true });
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 }).catch(() => undefined);
    await sleep(3000);
    const now = await levelNow();
    check('level 34, unfinished, comes back when the plain address is opened', now?.id === l.id && now?.moves === 3, now);
    await bothWays('5-new-level-34-came-back');
    await visit({ hash: '#/' });
    await onMap();
    await sleep(1500);
    await js('() => { const e = document.querySelector(\'button[aria-label^="Level 33:"]\'); if (e) e.scrollIntoView({ block: "center", inline: "center" }); return true; }');
    await sleep(1000);
    await bothWays('5-new-map-end');
    const s = await note('5 new, at the end', { map: await mapNow() });
    kept = s.stars;
    check('stars on levels 1 to 33', Object.keys(kept).length === 33, { total: s.map.total });
  });

  await part("6 today's website put back", async () => {
    await phone.quit();
    web.version = 'old';
    web.hooks = false;
    served();
    await phone.comeBack();
    await helpers();
    const first = await note('6 Safari reopened after the undo');
    log(`the tab that Safari brought back shows: ${first.page}`);
    await visit({ hash: '#/' });
    await onMap();
    await sleep(1500);
    let s = await note('6 old again, first visit', { map: await mapNow() });
    check("after the undo today's website loads and every star is stored", s.page === 'old' && same(s.stars, kept), { restoredTab: first.page, page: s.page, total: s.map.total, stored: Object.keys(s.stars).length });
    await bothWays('6-old-map-after-undo');
    const w = await settled('old');
    check('its offline worker is back', !w.notSettledAfterMs, w);
    await win(1);
    s = await note('6 old again, after a win');
    check('stars on 31 to 33 outlast a win on the old website', same(Object.keys(s.stars), Object.keys(kept)), Object.keys(s.stars).length);
    web.version = 'new';
    await phone.quit();
    await phone.comeBack();
    await visit({ hash: '#/' });
    await onMap();
    await sleep(1500);
    s = await note('6 new again', { map: await mapNow() });
    check('the launch version put back once more: every star there', s.page === 'new' && same(Object.keys(s.stars), Object.keys(kept)), { page: s.page, total: s.map.total });
  });

  await part('7 back within ten minutes, page cache as GitHub Pages sets it', async () => {
    // Now: new is live. Today's website is served and visited with max-age=600, then the launch version goes live at once.
    web.version = 'old';
    web.maxAge = 600;
    await sleep(2500);
    await visit();
    await onMap();
    log(`today's website, kept for 600 s: ${await which()}; ${JSON.stringify(await settled('old'))}`);
    await visit();
    web.version = 'new';
    served();
    const seen: any[] = [];
    for (let i = 1; i <= 3; i++) {
      await visit();
      await onMap();
      await sleep(4000);
      const s = await note(`7 visit ${i} within ten minutes`, { map: await mapNow() });
      seen.push([s.page, s.map.total, s.worker.caches]);
      check(`visit ${i} within ten minutes opens whole, stars stored`, (s.page === 'old' || s.page === 'new') && Object.keys(s.stars).length === 33, seen[seen.length - 1]);
    }
    await picture('7-within-ten-minutes-last-visit');
  });

  const sum = (v: Version) => { const a = touchTally.filter((x) => x.version === v); return { touches: a.length, opened: a.filter((x) => x.opened).length, lostBeforeThePage: a.filter((x) => !x.opened && !x.clickCame).length, clickButNoLevel: a.filter((x) => !x.opened && x.clickCame).length }; };
  check('no click on a card that reached the page went unanswered', touchTally.every((x) => x.opened || !x.clickCame), { old: sum('old'), new: sum('new') });

  await phone.end().catch(() => undefined);
  web.close();
  const bad = result.checks.filter((c) => !c.ok);
  log(`done: ${result.checks.length - bad.length} of ${result.checks.length} checks ok${bad.length ? `; not ok: ${bad.map((b) => b.what).join(' | ')}` : ''}`);
  log(`page faults: ${JSON.stringify(result.faults).slice(0, 3000)}`);
  save();
  process.exit(bad.length ? 1 : 0);
}

main().catch((e) => {
  log(`run stopped: ${e?.stack ?? e}`);
  save();
  process.exit(1);
});
