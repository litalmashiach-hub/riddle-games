/**
 * TEST ONLY, never for merging (task Qa2sY). A visitor of today's website (main, b640272) in Firefox at a desktop size,
 * with a mouse: they win levels and turn settings off; the launch website (9540113) takes its place at the same address;
 * they come back. What loads, what is kept, and does the new version play?
 *
 *   tsx e2e/firefox/run.ts --browser firefox|chromium --part swap|coins-WxH|coins-old-WxH|levels-N-N-N|loss --old DIR --new DIR --out DIR
 */
import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { PLAYERS } from '../taps/players';
import { TapFault, Taps, type Point, type TapRecord } from '../taps/harness';
import { FakePage, sleep } from './fake-page';
import { PAGE_HOOKS } from './page-hooks';
import { site, type Version } from './site';
import { Chromium, Firefox, type Desktop } from './desktops';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] ?? '']] : a), []));
const out = resolve(args.out);
const shotsDir = join(out, 'shots');
mkdirSync(shotsDir, { recursive: true });
const SIZE = (/(\d+)x(\d+)$/.exec(args.part)?.slice(1).map(Number) ?? [1440, 815]) as [number, number];
const PORT = Number(args.port ?? 8123);
const K = { progress: 'riddle-games:progress:v1', settings: 'riddle-games:settings:v1', level: 'riddle-games:level:v1' };
const SCRIPT: Record<string, Version> = { 'index-7VvDwqaz.js': 'old', 'index-C6XRb_e-.js': 'new' };
const WORKER: Record<string, Version> = { 'riddle-games-da101b2fb0ee': 'old', 'riddle-games-82231549bd96': 'new' };

const t0 = Date.now();
const log = (s: string) => {
  const line = `${((Date.now() - t0) / 1000).toFixed(1).padStart(7)}s ${s}`;
  console.log(line);
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
};
const result: any = { browser: '', machine: null, steps: {}, checks: [], levels: [], speed: {}, faults: {} };
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1));
const check = (what: string, ok: boolean, saw: unknown) => {
  const s = typeof saw === 'string' ? saw : JSON.stringify(saw);
  result.checks.push({ what, ok, saw: s });
  log(`${ok ? 'OK  ' : 'FAIL'} ${what}: ${s}`);
  save();
};
const lv = (n: number) => LEVELS.find((l) => l.number === n)!;
const byNumber = (stars: Record<string, number> | undefined) => Object.fromEntries(LEVELS.filter((l) => stars?.[l.id]).map((l) => [l.number, stars![l.id]]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** On level 12: how far the coins' lowest edge stands above the panel with the buttons where that lies below them, before each click on the scene. */
let watchCoins = false;
let patient = false;
const coinRoom = { least: Infinity, n: 0 };
class MouseTaps extends Taps {
  override async tapAt(...at: Parameters<Taps['tapAt']>) {
    if (watchCoins) {
      const room = await this.fake.evaluate(() => {
        const b = document.querySelector('.tc-controls > div')?.getBoundingClientRect();
        if (!b) return null;
        const coins = (window as any).__taps.targets().filter((t: any) => t.handlers.includes('onClick') && t.visible && t.drawn);
        // The room between a coin's box and the panel's, whichever way they stand apart; below 0 where they overlap.
        return Math.min(...coins.map((t: any) => Math.max(b.top - t.drawn.y1, b.left - t.drawn.x1, t.drawn.y0 - b.bottom, t.drawn.x0 - b.right)));
      });
      if (room !== null) { coinRoom.least = Math.min(coinRoom.least, Math.round(room * 10) / 10); coinRoom.n++; }
    }
    return super.tapAt(...at);
  }
  constructor(readonly fake: FakePage, level: LevelCase) { super(fake as any, level, fake.viewportSize()); }
  override async dragAt(from: Point, to: Point, what: string, o: { steps?: number; stepMs?: number; holdMs?: number } = {}): Promise<TapRecord> {
    const seen = await (this as any).look(from, what);
    const rec: TapRecord = { step: this.step, what, kind: 'drag', at: from, to, ...seen };
    this.log.push(rec);
    await this.fake.backend.drag(from, to, { steps: o.steps ?? 8, stepMs: o.stepMs ?? 40, holdMs: o.holdMs ?? 120 });
    return rec;
  }
}

async function main() {
  let web = await site({ old: resolve(args.old), new: resolve(args.new) }, PORT);
  const profile = resolve(args.profile);
  const pc: Desktop = args.browser === 'firefox'
    ? new Firefox({ profile, out, geckodriver: args.geckodriver, binary: args.binary || undefined, log, width: SIZE[0], height: SIZE[1] + 85 })
    : (mkdirSync(profile, { recursive: true }), new Chromium(profile, { width: SIZE[0], height: SIZE[1] }));
  const page = new FakePage(pc);
  const js = <T>(src: string, arg?: unknown) => pc.exec<T>(src, arg);

  const helpers = async () => {
    await page.waitForFunction(() => document.readyState !== 'loading' && !!document.body, undefined, { timeout: 60_000 });
    if (await js<boolean>('() => typeof window.__appq === "function"')) return;
    await js(`() => { (${PAGE_HOOKS.toString()})(); return true; }`);
  };
  const jpg = (png: string) => new Promise<void>((d) => execFile('convert', [png, '-quality', '82', png.replace(/png$/, 'jpg')], { timeout: 60_000 }, () => d()));
  const shot = async (name: string) => {
    const f = join(shotsDir, `${name}.png`);
    try { await pc.screenshot(f); await jpg(f); } catch (e) { log(`screenshot ${name} failed: ${String(e).slice(0, 200)}`); }
  };
  /** The whole screen of the machine, with Firefox's own bars and any question it asks. */
  const screen = async (name: string) => {
    if (args.browser !== 'firefox') return;
    const f = join(shotsDir, `${name}.png`);
    await new Promise<void>((d) => execFile('import', ['-window', 'root', f], { timeout: 60_000 }, (e) => { if (e) log(`screen ${name}: ${String(e).slice(0, 160)}`); d(); }));
    await jpg(f);
  };
  const which = () => js<string>(`() => { const s = document.querySelector('script[type="module"][src*="index-"]'); return s ? s.getAttribute('src').split('/').pop() : 'no first script'; }`).then((s) => SCRIPT[s] ?? s);
  const worker = async () => {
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
  const onMap = () => page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]') && !!document.querySelector('button[aria-label^="Level 1:"]'), undefined, { timeout: 90_000 });
  const mapNow = () => js<any>(`() => ({ total: (document.querySelector('[role=img][aria-label*="stars"]') || { getAttribute: () => null }).getAttribute('aria-label'), sound: (document.querySelector('button[aria-label="Sound"]') || { getAttribute: () => null }).getAttribute('aria-pressed'), cards: Array.from(document.querySelectorAll('button[aria-label^="Level "]')).map((e) => e.getAttribute('aria-label')) })`);
  const errors = async (where: string) => {
    const e = await js<string[]>('() => { const f = window.__appFaults || {}; const all = [].concat(window.__earlyErrors || [], f.pageErrors || [], f.consoleErrors || [], (f.outsideRequests || []).map((u) => "outside request " + u)); if (window.__earlyErrors) window.__earlyErrors.length = 0; for (const k in f) f[k].length = 0; return all; }').catch(() => []);
    const all = [...e, ...pc.consoleLines().map((l) => `console: ${l}`)];
    if (all.length) result.faults[where] = [...(result.faults[where] ?? []), ...all].slice(0, 60);
    return all.slice(0, 12);
  };
  const note = async (name: string, extra: Record<string, unknown> = {}) => {
    const st = await store();
    const served = web.log.splice(0);
    const s = { page: await which(), stars: byNumber(st.progress?.stars), settings: st.settings, level: st.level, worker: await worker(), served, errors: await errors(name), ...extra };
    result.steps[name] = s;
    log(`${name}: ${JSON.stringify({ ...s, map: (extra.map as any)?.total, served: served.length > 6 ? `${served.length} answers, first ${served.slice(0, 3).join('; ')}` : served })}`);
    save();
    return s;
  };
  /** Opens the address afresh. `play` adds ?debug and the scene reader (site.ts); a plain visit gets the page as built. */
  const visit = async (o: { play?: boolean; hash?: string } = {}) => {
    web.hooks = !!o.play;
    await pc.open(web.blank);
    await pc.open(`${web.url}${o.play ? '?debug' : ''}${o.hash ?? ''}`);
    await helpers();
  };
  const levelNow = () => js<any>('() => { const g = window.__riddle; if (!g) return null; const s = g.getState(); return { id: s.level.id, moves: s.moves.length, kind: s.status.kind, hints: s.hintsUsed, state: JSON.stringify(s.history[s.history.length - 1]) }; }');
  /** Frames the page draws in a second, over 4 s, and which graphics driver draws them. */
  const speed = async (name: string) => {
    await js('() => { window.__fps = null; let n = 0; const from = performance.now(); const step = () => { n++; const t = performance.now() - from; if (t > 4000) window.__fps = Math.round(n / t * 10000) / 10; else requestAnimationFrame(step); }; requestAnimationFrame(step); return true; }');
    await page.waitForFunction(() => (window as any).__fps !== null, undefined, { timeout: 60_000, polling: 1000 }).catch(() => undefined);
    result.speed[name] = await js('() => { const c = document.querySelector("canvas"); return { framesPerSecond: window.__fps, canvas: c && [c.width, c.height], lost: c && c.getContext("webgl2") ? c.getContext("webgl2").isContextLost() : null }; }');
    log(`speed, ${name}: ${JSON.stringify(result.speed[name])}`);
  };
  async function closeRules() {
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 120_000 });
    await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 120_000 });
    await sleep(1000);
    for (let n = 1; n <= 3; n++) {
      await go.tap();
      try { await go.waitFor({ state: 'hidden', timeout: 20_000 }); if (n > 1) log(`the rules card closed only at click ${n}`); return; } catch { log(`rules card still up 20 s after click ${n}`); }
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
  /** Opens a level from the map by a click on its card, and closes the rules card by a click. */
  async function openLevel(n: number, name = '') {
    const l = lv(n);
    await visit({ play: true, hash: '#/' });
    await onMap();
    await sleep(1000);
    await js(`(s) => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center', inline: 'center' }); return true; }`, `button[aria-label^="Level ${n}: "]`);
    await sleep(900);
    await page.getByRole('button', { name: new RegExp(`^Level ${n}: `) }).tap();
    await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 });
    if (name) { await page.getByRole('button', { name: "Let's go!" }).waitFor({ state: 'visible', timeout: 120_000 }); await sleep(1500); await shot(`${name}-rules-card`); }
    await closeRules();
    await cameraStill();
    await idle();
    if (name) { await sleep(500); await shot(`${name}-in-play`); }
    return l;
  }
  /** Plays moves by real mouse clicks from where the level stands. If a click fails, that is written down and the rest goes through the debug hook. */
  async function play(l: LevelCase, upTo = l.moves.length) {
    const taps = new MouseTaps(page, l);
    const player = PLAYERS[l.id];
    let byMouse = 0;
    const waits: string[] = [];
    let fault: string | null = null;
    const from = (await taps.snapshot()).moves.length;
    try {
      await player.setup?.(taps);
      for (let i = from; i < upTo; i++) {
        taps.step = i + 1;
        const before = await taps.snapshot();
        // A person waits for a slow picture. The player gives an arrow 10 s to grow: with `patient` it may look again, as often as is written down here.
        for (let again = 1; ; again++) {
          try { await player.move(taps, l.moves[i] as any, before.state, i); break; } catch (e) {
            if (!patient || again > 6 || !(e instanceof TapFault) || e.kind !== 'no-response' || (await taps.snapshot()).moves.length !== i) throw e;
            waits.push(`step ${i + 1}, wait ${again}: ${String(e.message).slice(0, 120)}`);
          }
        }
        try { await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 }); } catch { throw new TapFault('no-move', i + 1, `no move followed. Last click: ${taps.lastTouch()}`); }
        const right = await page.evaluate(([prev, want]) => { const s = (window as any).__riddle.getState(); const r = s.level.rules; return r.key(s.history[s.history.length - 1]) === r.key(r.apply(prev, want)); }, [before.state, l.moves[i]] as const);
        if (!right) throw new TapFault('wrong-move', i + 1, `not the move aimed at. Last click: ${taps.lastTouch()}`);
        byMouse++;
        await idle();
      }
    } catch (e) {
      fault = String(e instanceof Error ? e.message : e).slice(0, 700);
      log(`L${l.number}: the mouse run stopped: ${fault}; page events ${JSON.stringify(await js<any>('() => (window.__appEvents || []).slice(-8)').catch(() => null))}`);
      await shot(`fault-L${l.number}-${web.version}`);
      for (let i = (await taps.snapshot()).moves.length; i < upTo; i++) {
        await idle();
        await js('(m) => { window.__riddle.getState().play(m); return true; }', l.moves[i]);
        await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 60_000 });
      }
      await idle();
    }
    return { from, byMouse, of: upTo - from, clicks: taps.log.length, fault, waits };
  }
  async function win(n: number, o: { name?: string; opened?: boolean } = {}) {
    const from = Date.now();
    const l = o.opened ? lv(n) : await openLevel(n, o.name);
    const p = await play(l);
    await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 120_000 });
    await sleep(2500);
    if (o.name) await shot(`${o.name}-win-card`);
    const st = await store();
    const r = { version: web.version, page: await which(), level: n, id: l.id, ...p, savedStars: st.progress?.stars?.[l.id] ?? null, seconds: Math.round((Date.now() - from) / 1000), errors: await errors(`L${n} on ${web.version}`) };
    result.levels.push(r);
    check(`level ${n} won on the ${web.version} website${p.fault ? ' (NOT all by the mouse)' : ' by the mouse'}, star saved`, !!r.savedStars && r.page === web.version, r);
  }
  const part = async (name: string, fn: () => Promise<void>) => {
    log(`===== ${name}`);
    try { await fn(); } catch (e) {
      check(`${name} ran to its end`, false, String(e instanceof Error ? e.stack : e).slice(0, 900));
      await shot(`stopped-${name.replace(/\W+/g, '-').slice(0, 40)}`);
      await screen(`stopped-screen-${name.replace(/\W+/g, '-').slice(0, 40)}`);
      log(`page then: ${JSON.stringify(await js<any>('() => ({ href: location.href, text: (document.body.innerText || "").replace(/\\s+/g, " ").slice(0, 300) })').catch((x) => String(x).slice(0, 200)))}`);
    }
  };
  /** Flips a switch on the settings page with the mouse, if it does not stand so already. */
  const setSwitch = async (label: string, on: boolean) => {
    await visit({ hash: '#/about' });
    const sw = page.getByRole('switch', { name: label });
    await sw.waitFor({ state: 'visible', timeout: 60_000 });
    await sleep(800);
    const is = () => js<string>('(l) => { const e = Array.from(document.querySelectorAll("[role=switch]")).find((x) => x.getAttribute("aria-label") === l); return e ? e.getAttribute("aria-checked") : "none"; }', label);
    if ((await is()) !== String(on)) { await sw.tap(); await sleep(700); }
    return is();
  };
  /** Stars on levels 1 to n are put in storage by the run, so that the level under test is open on the map. */
  const seed = async (n: number) => {
    await visit();
    await onMap();
    await js(`(a) => { localStorage.setItem(a.k, JSON.stringify({ stars: Object.fromEntries(a.ids.map((id) => [id, 1])), guidesSeen: [] })); return true; }`, { k: K.progress, ids: LEVELS.filter((l) => l.number <= n).map((l) => l.id) });
  };
  const switches = () => js<any>('() => Object.fromEntries(Array.from(document.querySelectorAll("[role=switch]")).map((e) => [e.getAttribute("aria-label"), e.getAttribute("aria-checked")]))');

  await pc.start();
  result.browser = pc.about;
  log(pc.about);

  // The machine itself, before any page of the game: can this browser draw in 3D here at all, and with what?
  await pc.open(web.blank);
  result.machine = await js<any>(`() => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; document.body.appendChild(c);
    let why = ''; c.addEventListener('webglcontextcreationerror', (e) => { why = e.statusMessage; });
    const g = c.getContext('webgl2', { preserveDrawingBuffer: true });
    if (!g) return { webgl2: false, why, webgl1: !!document.createElement('canvas').getContext('webgl') };
    const d = g.getExtension('WEBGL_debug_renderer_info');
    g.clearColor(0.2, 0.7, 0.3, 1); g.clear(g.COLOR_BUFFER_BIT);
    const px = new Uint8Array(4); g.readPixels(5, 5, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
    return { webgl2: true, renderer: g.getParameter(g.RENDERER), unmasked: d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : null, version: g.getParameter(g.VERSION), pixel: Array.from(px), userAgent: navigator.userAgent, floatTargets: !!g.getExtension('EXT_color_buffer_float') };
  }`);
  log(`this machine without the game: ${JSON.stringify(result.machine)}`);
  await shot('0-machine-webgl-sheet');
  save();
  if (!result.machine.webgl2) log('NO WebGL 2 in this browser on this machine: the scenes below cannot draw, whatever the game does');

  let kept: Record<string, number> = {};
  if (args.part === 'swap') {
    await part("1 today's website", async () => {
      await visit();
      await onMap();
      await sleep(2500);
      check("the first visit shows today's website", (await which()) === 'old', await which());
      await shot('1-old-map-first-visit');
      await screen('1-old-map-whole-screen');
      log(`offline worker on today's website: ${JSON.stringify(await settled('old'))}`);
      log(`HD graphics off: ${await setSwitch('HD graphics', false)}; Sound off: ${await setSwitch('Sound', false)}`);
      await win(1, { name: '1-old-level-1' });
      await win(2);
      await visit();
      await onMap();
      await sleep(1500);
      const m = await mapNow();
      const s = await note('1 old, at the end', { map: m });
      kept = s.stars;
      await shot('1-old-map-at-the-end');
      check("today's website holds stars on levels 1 and 2, Sound and HD graphics off", Object.keys(kept).length === 2 && m.sound === 'false' && s.settings?.sound === false && s.settings?.quality === 'low', { stars: kept, sound: m.sound, settings: s.settings });
      check("today's offline worker serves this visit", s.worker.controlled && same(s.worker.caches, ['old']), s.worker);
    });
    await part('2 the launch version goes live and the visitor comes back', async () => {
      await pc.quit();
      web.version = 'new';
      web.log.splice(0);
      await pc.start();
      await visit();
      await onMap();
      await sleep(1500);
      const m = await mapNow();
      const s = await note('2 new, first visit', { map: m });
      await shot('2-new-map-first-visit');
      await screen('2-new-map-whole-screen');
      check('the launch version loads on the first visit after the swap', s.page === 'new', s.page);
      check('the stars are still there', same(s.stars, kept) && Object.keys(kept).length > 0, { before: kept, now: s.stars, map: m.total, cards: m.cards.slice(0, 4) });
      check('Sound is still off on the map', m.sound === 'false', { button: m.sound, settings: s.settings });
      const w = await settled('new');
      check("the new offline worker takes over and the old one's files go", !w.notSettledAfterMs, w);
      await visit({ hash: '#/about' });
      await page.getByRole('switch').first().waitFor({ state: 'visible', timeout: 60_000 });
      await sleep(1000);
      const sw = await switches();
      await shot('2-new-settings');
      check('settings page: Sound and HD graphics off as left', sw.Sound === 'false' && sw['HD graphics'] === 'false', sw);
    });
    await part('3 a later visit, then one with no network', async () => {
      await pc.quit();
      await pc.start();
      web.log.splice(0);
      await visit();
      await onMap();
      await sleep(1000);
      let s = await note('3 new, later visit', { map: await mapNow() });
      const net = (s.served as string[]).filter((x) => /assets\//.test(x));
      check('a later visit is the launch version, its files from the offline copy, stars kept', s.page === 'new' && s.worker.controlled && net.length === 0 && same(s.stars, kept), { page: s.page, worker: s.worker, stars: s.stars, fromTheServer: s.served });
      web.hooks = false;
      web.down = true;
      await pc.open(`${web.url}`).catch((e) => log(`offline open: ${String(e).slice(0, 200)}`));
      await helpers();
      await onMap();
      await sleep(1500);
      s = await note('3 new, no network', { map: await mapNow() });
      await shot('3-new-no-network-map');
      check('with no network the offline copy opens, launch version, stars there', s.page === 'new' && same(s.stars, kept), { page: s.page, stars: s.stars });
      await page.getByRole('button', { name: /^Level 3: / }).tap();
      await page.getByRole('button', { name: "Let's go!" }).waitFor({ state: 'visible', timeout: 120_000 });
      await sleep(6000);
      await shot('3-new-no-network-level-3');
      check('with no network a level never opened before opens', true, await js('() => (document.querySelector("[role=dialog]") || document.body).innerText.replace(/\\s+/g, " ").slice(0, 160)'));
    });
    web.down = false;
    await part('4 wins, Undo, Hint, Restart and an unfinished level', async () => {
      await win(3, { name: '4-new-level-3' });
      await win(4, { name: '4-new-level-4' });
      const l = await openLevel(5, '4-new-level-5');
      const start = await levelNow();
      await play(l, 1);
      const one = await levelNow();
      await page.getByRole('button', { name: 'Undo' }).tap();
      await sleep(1500); await idle();
      const undone = await levelNow();
      check('Undo takes the move back', one.moves === 1 && undone.moves === 0 && undone.state === start.state, { one: one.moves, undone: undone.moves });
      await page.getByRole('button', { name: 'Hint' }).tap();
      await sleep(2000);
      const hinted = await levelNow();
      const words = await js<string>(`() => (document.querySelector('[data-testid="hint-toast"]') || { innerText: '' }).innerText`);
      await shot('4-new-level-5-hint');
      check('Hint gives a hint', hinted.hints === 1 && words.length > 4, { hints: hinted.hints, words });
      await play(l, 2);
      await page.getByRole('button', { name: 'Restart' }).tap();
      await sleep(1500); await idle();
      const again = await levelNow();
      check('Restart puts the level back to its start', again.moves === 0 && again.state === start.state, { moves: again.moves });
      await play(l, 2);
      await sleep(2000);
      const left = await levelNow();
      await shot('4-new-level-5-before-reload');
      await pc.reload();
      await helpers();
      await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 120_000 });
      await sleep(4000);
      let now = await levelNow();
      await shot('4-new-level-5-after-reload');
      check('an unfinished level comes back after a reload', left.moves === 2 && now.moves === 2 && now.state === left.state, { left: left.moves, now: now.moves });
      await pc.quit();
      await pc.start();
      await visit({ play: true });
      await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, l.id, { timeout: 60_000 }).catch(() => undefined);
      await sleep(3000);
      now = await levelNow();
      check('and after Firefox was closed and opened at the plain address', now?.moves === 2, now);
      if (await page.getByRole('button', { name: "Let's go!" }).isVisible()) await closeRules();
      await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 60_000 });
      await cameraStill(); await idle();
      await win(5, { opened: true });
      await visit({ hash: '#/' });
      await onMap();
      await sleep(1500);
      const s = await note('4 new, at the end', { map: await mapNow() });
      kept = s.stars;
      await shot('4-new-map-at-the-end');
      check('stars on levels 1 to 5', Object.keys(kept).length === 5, kept);
    });
    await part('5 back within ten minutes, page cache as GitHub Pages sets it', async () => {
      web.version = 'old';
      web.maxAge = 600;
      await sleep(2500);
      for (let i = 0; i < 2; i++) { await visit({ hash: '#/' }); await onMap(); await sleep(3000); }
      log(`today's website put back for this part: ${await which()}; ${JSON.stringify(await settled('old', 40_000))}`);
      web.version = 'new';
      web.log.splice(0);
      for (let i = 1; i <= 3; i++) {
        await visit({ hash: '#/' });
        await onMap();
        await sleep(4000);
        const s = await note(`5 visit ${i} within ten minutes`, { map: await mapNow() });
        check(`visit ${i} within ten minutes opens whole, every star there`, (s.page === 'old' || s.page === 'new') && Object.keys(s.stars).length === 5, [s.page, s.map.total, s.worker.caches]);
      }
    });
  } else if (args.part.startsWith('coins-')) {
    const v: Version = args.part.includes('old') ? 'old' : 'new';
    web.version = v;
    await part(`6 level 12 on the ${v} website in a page of ${SIZE.join(' by ')}`, async () => {
      await seed(11);
      const big = SIZE[0] >= 1400;
      // A usual desktop size as the visitor gets it, HD graphics on; the smaller windows with it off, for the slow machine.
      if (!big) log(`HD graphics off: ${await setSwitch('HD graphics', false)}`);
      const name = `6-${v}-level-12-${SIZE.join('x')}`;
      await openLevel(12, name);
      const inner = await js<any>('() => ({ w: innerWidth, h: innerHeight, outer: [outerWidth, outerHeight], ratio: devicePixelRatio })');
      check('the page has the size asked for', inner.w === SIZE[0] && Math.abs(inner.h - SIZE[1]) <= 3, inner);
      await speed(`level 12, ${SIZE.join(' by ')}, HD ${big ? 'on' : 'off'}`);
      if (v === 'new') {
        // One weighing, Undo, and the same again: the coins are back on the table, and the ledger is empty.
        const start = await levelNow();
        await play(lv(12), 1);
        const one = await levelNow();
        await shot(`${name}-after-weighing-1`);
        await page.getByRole('button', { name: 'Undo' }).tap();
        await sleep(2500); await idle();
        const undone = await levelNow();
        check('level 12: Undo takes the weighing back', one.moves === 1 && undone.moves === 0 && undone.state === start.state, { one: one.moves, undone: undone.moves });
      }
      watchCoins = true;
      await win(12, { name, opened: true });
      watchCoins = false;
      check('no coin lay under the panel with the buttons at any click', coinRoom.least > 0, { leastRoomInPixels: coinRoom.least, clicksMeasured: coinRoom.n, smallerThanZeroMeansCovered: true });
    });
  } else if (args.part.startsWith('levels-')) {
    web.version = 'new';
    const list = args.part.slice(7).split('-').map(Number);
    await part('7 levels never played in Firefox, HD graphics off', async () => {
      await seed(35);
      check('HD graphics turned off by the mouse', (await setSwitch('HD graphics', false)) === 'false', await switches());
    });
    for (const n of list) await part(`7 level ${n}`, async () => { await win(n, { name: `7-new-level-${n}` }); });
  } else if (args.part.startsWith('again-')) {
    // Level 24 stopped at step 5 in the first run: how fast are the pictures there, and does it go on if one waits? On both versions.
    const [, v, ...list] = args.part.split('-');
    web.version = v as Version;
    patient = true;
    await part(`10 on the ${v} website, HD graphics off`, async () => { await seed(35); log(`HD graphics off: ${await setSwitch('HD graphics', false)}`); });
    for (const [i, n] of list.map(Number).entries()) await part(`10 level ${n}, ${i + 1}`, async () => {
      const name = `10-${v}-level-${n}-${i + 1}`;
      await openLevel(n, name);
      await speed(`${name}, before`);
      await win(n, { name, opened: true });
    });
  } else if (args.part === 'loss') {
    web.version = 'new';
    await part('8 the loss card, level 1', async () => {
      await seed(3);
      check('HD graphics turned off by the mouse', (await setSwitch('HD graphics', false)) === 'false', await switches());
      const l = await openLevel(1);
      const start = await levelNow();
      // The farmer takes a sheep over: the wolf is left alone with the other one.
      const bad = { ...l, moves: [{ passenger: 'sheepA' }] } as LevelCase;
      const p = await play(bad);
      await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 60_000 });
      await sleep(2000);
      await shot('8-new-level-1-loss-card');
      const lost = await levelNow();
      const buttons = await js<string[]>('() => Array.from(document.querySelectorAll("[role=dialog] button")).map((b) => b.innerText.trim())');
      check('a losing move by mouse brings the loss card', lost.kind === 'lost' && !p.fault, { kind: lost.kind, buttons, fault: p.fault });
      await page.getByRole('button', { name: buttons.find((b) => /undo|back/i.test(b)) ?? buttons[0] }).tap();
      await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'hidden', timeout: 30_000 });
      await sleep(1500); await idle();
      const back = await levelNow();
      check('its first button takes the move back', back.kind === 'playing' && back.moves === 0 && back.state === start.state, { kind: back.kind, moves: back.moves });
      await shot('8-new-level-1-after-the-loss-card');
      await cameraStill();
      await win(1, { opened: true });
    });
    await part("9 the card \"This level can't be shown\", forced", async () => {
      // Forced: the page's own 3D context is taken away by the browser's test extension. Two moves are made first.
      const l = await openLevel(2);
      await play(l, 2);
      await js('() => { const c = document.querySelector("canvas"); window.__lose = c.getContext("webgl2").getExtension("WEBGL_lose_context"); window.__lose.loseContext(); return true; }');
      await page.getByRole('button', { name: 'Try again' }).waitFor({ state: 'visible', timeout: 30_000 });
      await sleep(2500);
      await shot('9-new-cannot-be-shown');
      await page.getByRole('button', { name: 'Try again' }).tap();
      await page.getByRole('button', { name: 'Try again' }).waitFor({ state: 'hidden', timeout: 30_000 });
      await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 120_000 });
      await sleep(3000); await cameraStill(); await idle();
      const again = await levelNow();
      await shot('9-new-after-try-again');
      check('"Try again" brings the scene back with the moves', again.moves === 2, { moves: again.moves });
      await win(2, { opened: true });
    });
  } else throw new Error(`no part ${args.part}`);

  await pc.quit().catch(() => undefined);
  (pc as any).stop?.();
  web.close();
  const bad = result.checks.filter((c: any) => !c.ok);
  log(`done: ${result.checks.length - bad.length} of ${result.checks.length} checks ok${bad.length ? `; not ok: ${bad.map((b: any) => b.what).join(' | ')}` : ''}`);
  log(`page faults: ${JSON.stringify(result.faults).slice(0, 3000)}`);
  save();
  process.exit(bad.length ? 1 : 0);
}

main().catch((e) => { log(`run stopped: ${e?.stack ?? e}`); save(); process.exit(1); });
