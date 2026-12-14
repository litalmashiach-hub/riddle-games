/**
 * TEST ONLY. Plays every level inside the built app, by real touches placed where the scene draws
 * each thing at that moment (the real-tap players of e2e/taps). Where a level has a known tap fault
 * (e2e/taps/known-tap-faults.ts), or a new one turns up, the rest of the level is played through the
 * game's debug hook, and the report says so.
 *
 *   tsx e2e/app/run.ts --backend appium --device iphone-large --levels 1-30 --out out/iphone-large
 *   tsx e2e/app/run.ts --backend chromium --device local-852 --size 852x393 --levels 1-3 --out out/local
 */
import { appendFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { KNOWN_TAP_FAULTS } from '../taps/known-tap-faults';
import { PLAYERS, BROKEN_PLAYERS } from '../taps/players';
import { TapFault, Taps, READ_SCENE, type Point, type TapRecord } from '../taps/harness';
import { AppiumBackend, ChromiumBackend, serve } from './backends';
import { FakePage, sleep, type Backend } from './fake-page';
import { extras } from './extras';
import { ipadExtras } from './ipad-extras';
import { tapTrials, TRIAL_LEVELS } from './tap-trials';
import { cardPlay } from './card-play';
import { levelRules } from '../loss-paths';
import { Resizer } from './resize';
import { closeReopen } from './close-reopen';
import { pageKill } from './page-kill';

void READ_SCENE;
const PROGRESS_KEY = 'riddle-games:progress:v1';

const args = Object.fromEntries(
  process.argv.slice(2).reduce<[string, string][]>((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : acc), []),
);
const device = args.device ?? 'device';
const out = resolve(args.out ?? `out/${device}`);
const shots = join(out, 'shots');
mkdirSync(shots, { recursive: true });
(globalThis as any).__outDir = out;
// "1-30", or a list in play order such as "27-30,26".
const LEVEL_ORDER = (args.levels === 'none' ? '' : (args.levels ?? '1-35')).split(',').filter(Boolean).flatMap((part: string) => {
  const [a, b] = part.split('-').map(Number);
  return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
});
const LEVEL_BUDGET_MS = Number(args['level-minutes'] ?? 25) * 60_000;
const bundleId = args['bundle-id'] ?? 'com.example.riddlegames';

const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(7)}s`;
export function log(s: string) {
  const line = `${stamp()} ${s}`;
  console.log(line);
  appendFileSync(join(out, 'run-log.txt'), line + '\n');
}

/**
 * Memory of the simulator's drawing process (SimRenderServer) and of the app's own processes, read
 * from the Mac's `top` every 10 s while a level runs, in MB (top's MEM column: the process's own
 * memory, compressed included). `where` says which level and which part of it.
 */
const toMB = (v: string) => {
  const m = /^([\d.]+)([BKMG])/.exec(v);
  if (!m) return null;
  return Math.round(Number(m[1]) * ({ B: 1 / 1048576, K: 1 / 1024, M: 1, G: 1024 } as Record<string, number>)[m[2]]);
};
const mem = { where: 'start', timer: undefined as NodeJS.Timeout | undefined, busy: false };
function memSample(): Promise<Record<string, number> | null> {
  if (process.platform !== 'darwin') return Promise.resolve(null);
  return new Promise((done) => {
    // `top` gives each process's memory with its compressed part; `ps` gives the full name (top cuts it at 16 letters).
    execFile('/bin/sh', ['-c', 'ps -axo pid=,comm= ; echo ====; top -l 1 -stats pid,mem,cmprs'], { timeout: 90_000, maxBuffer: 8 << 20 }, (err, stdout) => {
      if (err && !stdout) return done(null);
      const [names, tops] = String(stdout).split('====');
      const nameOf: Record<string, string> = {};
      for (const line of (names ?? '').split('\n')) {
        const m = /^\s*(\d+)\s+(.+)$/.exec(line);
        if (m) nameOf[m[1]] = m[2].split('/').pop() ?? m[2];
      }
      const got: Record<string, number> = {};
      for (const line of (tops ?? '').split('\n')) {
        const m = /^\s*(\d+)\*?\s+(\d[\d.]*[BKMG])[+-]?\s+(\d[\d.]*[BKMG])/.exec(line);
        if (!m) continue;
        const name = nameOf[m[1]] ?? '';
        const key = /SimRenderServer/.test(name) ? 'draw' : /WebKit\.GPU/.test(name) ? 'gpu' : /WebKit\.WebContent/.test(name) ? 'web' : name === 'App' ? 'app' : /^SimMetalHost/.test(name) ? 'metalHost' : '';
        if (!key) continue;
        got[key] = (got[key] ?? 0) + (toMB(m[2]) ?? 0);
        if (key === 'draw') got.drawCompressed = (got.drawCompressed ?? 0) + (toMB(m[3]) ?? 0);
      }
      done(got);
    });
  });
}
function memStart() {
  mem.timer = setInterval(async () => {
    if (mem.busy) return;
    mem.busy = true;
    const got = await memSample();
    mem.busy = false;
    if (got) appendFileSync(join(out, 'memory.jsonl'), JSON.stringify({ s: Math.round((Date.now() - t0) / 1000), where: mem.where, ...got }) + '\n');
  }, 10_000);
}

/** The real-tap harness, with its one Chromium-only part (drags by CDP) sent to the backend instead. */
class AppTaps extends Taps {
  constructor(
    readonly fake: FakePage,
    level: LevelCase,
  ) {
    super(fake as any, level, fake.viewportSize());
  }
  override async dragAt(from: Point, to: Point, what: string, opts: { steps?: number; stepMs?: number; holdMs?: number } = {}): Promise<TapRecord> {
    const seen = await (this as any).look(from, what);
    const rec: TapRecord = { step: this.step, what, kind: 'drag', at: from, to, ...seen };
    this.log.push(rec);
    if (seen.onTop !== 'CANVAS') throw new TapFault('covered', this.step, `${what} lies under ${seen.onTop}`);
    await this.fake.backend.drag(from, to, { steps: opts.steps ?? 8, stepMs: opts.stepMs ?? 40, holdMs: opts.holdMs ?? 120 });
    return rec;
  }
}

interface LevelResult {
  level: number;
  id: string;
  title: string;
  device: string;
  size: string;
  quality: string | null;
  openedBy: string;
  /** "won by taps", "won, finished by the debug hook after a known tap fault", ... */
  state: string;
  wonByTaps: boolean;
  won: boolean;
  finishedByHook: boolean;
  movesByTaps: number;
  moves: number;
  touches: number;
  stars: number | null;
  savedStars: number | null;
  fault: null | { kind: string; step: number; detail: string; known: boolean; knownReason?: string };
  error: string | null;
  seconds: { open: number | null; rulesCard: number | null; drawn: number | null; play: number | null; total: number };
  pageErrors: string[];
  consoleErrors: string[];
  outsideRequests: string[];
  shots: string[];
  log: TapRecord[];
}

const nn = (n: number) => String(n).padStart(2, '0');

async function backendFor(): Promise<{ backend: Backend; reload(): Promise<void>; relaunch(): Promise<void>; launchWith?(argv: string[]): Promise<void>; end(): Promise<void>; calibration: string }> {
  if (args.backend === 'chromium') {
    const [w, h] = (args.size ?? '852x393').split('x').map(Number);
    const srv = await serve(resolve(args.dist ?? join(import.meta.dirname, '..', '..', 'apps', 'web', 'dist-app')));
    const b = new ChromiumBackend(srv.url, { width: w, height: h });
    await b.start();
    return {
      backend: b,
      reload: async () => {
        await b.page.goto(srv.url);
      },
      relaunch: async () => {
        await b.page.goto(srv.url);
      },
      end: async () => {
        await b.end();
        srv.close();
      },
      calibration: 'Chromium: page points are touch points',
    };
  }
  const caps = JSON.parse(args.caps ?? '{}');
  const b = new AppiumBackend(caps, log);
  log(`starting the Appium session: ${JSON.stringify(caps)}`);
  await b.start();
  log(`web view found: ${b.webview}, ${b.size().width} by ${b.size().height}`);
  if (args.orientation) {
    await b.setOrientation(args.orientation as 'PORTRAIT' | 'LANDSCAPE');
    log(`turned ${args.orientation}: ${b.size().width} by ${b.size().height}`);
  }
  const calibration = await b.calibrate();
  log(`calibration: ${calibration}`);
  return {
    backend: b,
    reload: async () => {
      await b.exec('() => { setTimeout(() => location.reload(), 50); return true; }');
      await sleep(4000);
      await b.toWebview();
    },
    relaunch: async () => {
      await b.terminate(bundleId).catch((e) => log(`terminate: ${e}`));
      await sleep(2000);
      await b.activate(bundleId);
      await sleep(5000);
      await b.toWebview();
    },
    launchWith: async (argv: string[]) => {
      await b.terminate(bundleId).catch((e) => log(`terminate: ${e}`));
      await sleep(2000);
      await b.launch(bundleId, argv);
      await sleep(5000);
      await b.toWebview();
    },
    end: () => b.end(),
    calibration,
  };
}

async function main() {
  const levels = LEVEL_ORDER.map((n: number) => LEVELS.find((l) => l.number === n)).filter((l): l is LevelCase => !!l);
  log(`device ${device}; levels ${args.levels ?? '1-35'} (${levels.length}); players missing: ${LEVELS.filter((l) => !PLAYERS[l.id]).map((l) => l.id).join(', ') || 'none'}; broken players: ${BROKEN_PLAYERS.length}`);
  memStart();
  const run = await backendFor();
  const { backend } = run;
  const page = new FakePage(backend);
  if (args.quality === 'low' || args.quality === 'high') {
    // The player's own HD/SD switch, set before play: a hosted Mac has no real graphics chip, and HD there crawls.
    await backend.exec(`(q) => { const k = 'riddle-games:settings:v1'; let s = {}; try { s = JSON.parse(localStorage.getItem(k) || '{}'); } catch {} s.quality = q; localStorage.setItem(k, JSON.stringify(s)); return true; }`, args.quality);
    await run.reload();
    log(`graphics quality set to ${args.quality === 'low' ? 'SD' : 'HD'} by the player's setting`);
  }
  if (Number(args.fps) > 0) {
    // TEST ONLY: at most N frames a second (see page-hooks.ts), so the simulator's drawing process on a Mac with no graphics chip can keep up.
    await backend.exec(`(n) => { localStorage.setItem('app-test:fps', String(n)); return true; }`, Number(args.fps));
    await run.reload();
    log(`frames capped at ${args.fps} a second by the test (page says ${await backend.exec('() => window.__appFpsCap || 0')})`);
  }
  let size = backend.size();
  const results: LevelResult[] = [];
  // TEST ONLY (test/xcode27-5jgt1): window resizing. --windowed turns on iPadOS's "Windowed Apps" first;
  // --resize-plan "1:full,2:700x500" sets the window before a level opens; --mid-resize "2:600x700" resizes
  // after the given level's second move and checks that the level kept its moves; --resize-looks "WxH+WxH" looks
  // at the level map at each size before play.
  const parseSizes = (v: string | undefined) =>
    Object.fromEntries(String(v ?? '').split(',').filter(Boolean).map((x) => { const [l, sz] = x.split(':'); return [Number(l), sz]; }));
  const resizePlan: Record<number, string> = parseSizes(args['resize-plan']);
  const midResize: Record<number, string> = parseSizes(args['mid-resize']);
  let resizer: Resizer | null = null;
  let fullSize: { width: number; height: number } | null = null;
  const resizeFacts: Record<string, unknown>[] = [];
  const saveResize = () => writeFileSync(join(out, 'resize-results.json'), JSON.stringify(resizeFacts, null, 1));
  const toSize = async (spec: string, name: string) => {
    if (!resizer) throw new Error('no resizer');
    const [w, h] = spec === 'full' ? [fullSize!.width + 400, fullSize!.height + 400] : spec.split('x').map(Number);
    const r = await resizer.resizeTo(w, h, name);
    size = backend.size();
    resizeFacts.push({ name, spec, ...r, size });
    saveResize();
    return r;
  };

  writeFileSync(join(out, 'device.json'), JSON.stringify({ device, size, calibration: run.calibration, args }, null, 1));

  const shot = async (name: string) => {
    let file = `${device}-${name}.png`;
    try {
      await backend.screenshot(join(shots, file));
      if (process.platform === 'darwin') {
        // TEST ONLY: a JPEG keeps the results branch small.
        const jpg = file.replace(/\.png$/, '.jpg');
        await new Promise<void>((done) => execFile('sips', ['-Z', String(Number(args['shot-size'] ?? 1600)), '-s', 'format', 'jpeg', '-s', 'formatOptions', '72', join(shots, file), '--out', join(shots, jpg)], { timeout: 60_000 }, () => done()));
        if (existsSync(join(shots, jpg))) {
          rmSync(join(shots, file));
          file = jpg;
        }
      }
      return file;
    } catch (e) {
      log(`screenshot ${name} failed: ${e}`);
      return '';
    }
  };
  (globalThis as any).__shot = shot;

  // Waits for the level map (after a launch or a reload).
  const waitMap = async (timeout = 120_000) => {
    await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]'), undefined, { timeout });
  };

  /** Seeds stars for every level before `level`, then reloads, so the map has it open. */
  const seedAndReload = async (level: LevelCase) => {
    const stars = Object.fromEntries(LEVELS.filter((l) => l.number < level.number).map((l) => [l.id, 3]));
    await page.evaluate(
      ([key, s]) => {
        const now = JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}');
        const merged = { ...now, stars: { ...s, ...(now.stars ?? {}) } };
        localStorage.setItem(key, JSON.stringify(merged));
        // TEST ONLY: no kept unfinished level, so that the reload opens the map (App.tsx firstLevel).
        // TEST ONLY (MLamb): written empty, as the game clears it (levelSave.ts), not removed: the app's own copy
        // (backup.ts) puts a removed entry back at start, and the app then reopens that unfinished level.
        localStorage.setItem('riddle-games:level:v1', '');
        history.replaceState(null, '', location.pathname);
        return true;
      },
      [PROGRESS_KEY, stars] as const,
    );
    await run.reload();
    await waitMap();
  };

  if ((args.windowed || args['resize-plan'] || args['mid-resize'] || args['resize-looks']) && backend instanceof AppiumBackend) {
    resizer = new Resizer(backend, log, out, String(args.udid), bundleId);
    resizer.keepScreenTransform();
    fullSize = backend.size();
    try {
      await waitMap();
      await resizer.look('00-full-start');
      if (args.windowed) {
        const how = await resizer.windowed(args.windowed === 'stage' ? 'Stage Manager' : 'Windowed Apps');
        await waitMap().catch(() => undefined);
        const rr = await resizer.rects();
        const cal = await resizer.calibrateWindow(rr.window ?? rr.app);
        size = backend.size();
        log(`windowed mode on (${how}); page now ${size.width}x${size.height}; calibration ${cal}`);
        await resizer.look('01-windowed-start');
      }
      for (const [i, spec] of String(args['resize-looks'] ?? '').split('+').filter((x) => x && x !== '-').entries()) {
        try {
          await toSize(spec, `map-${spec}`);
          await sleep(1500);
          await resizer.look(`02-map-${i}-${spec}`);
        } catch (e) {
          log(`resize look ${spec} failed: ${String(e).slice(0, 400)}`);
        }
      }
    } catch (e) {
      log(`resize setup failed: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`);
    }
  }
  let onWinCardOf = 0;
  /** The number of the level played just before, for a levels list that jumps. */
  let lastPlayed = 0;
  /** True when the map is showing because the run went back to it by a touch on "Back to levels". */
  let onMap = false;
  const crowd: Record<string, unknown> = {};
  const look = async (level: number, moment: string) => {
    const name = `L${nn(level)}-${moment}`;
    const file = await shot(name);
    try {
      const c = await backend.exec<any>('() => window.__appCrowd()');
      crowd[name] = c;
      if (c.overlaps.length || c.outside.length) log(`${name}: crowding: ${JSON.stringify({ overlaps: c.overlaps, outside: c.outside }).slice(0, 1500)}`);
    } catch (e) {
      crowd[name] = { error: String(e).slice(0, 300) };
    }
    writeFileSync(join(out, 'crowding.json'), JSON.stringify(crowd, null, 1));
    return file;
  };

  const cards = cardPlay({ page, backend, log, look, makeTaps: (level) => new AppTaps(page, level), waitIdle, waitCameraStill });
  // TEST ONLY (LLgHd, iPadOS 27): with --mid-check, in the middle of each level's first play the app goes to the
  // background for 6 s and comes back, then is closed and opened again (close-reopen.ts, from B5B8R); the moves,
  // stars and settings must all come back, and the level is then played on by taps. After each level, back on the
  // map, the app is closed and opened again once more: the stars must be kept. Music is turned off by touches at
  // the start, so that a lost setting shows.
  let current: LevelResult | null = null;
  const drainFaults = async () => {
    const f = await page.evaluate(() => {
      const a = (window as any).__appFaults;
      const copy = { pageErrors: [...a.pageErrors], consoleErrors: [...a.consoleErrors], outsideRequests: [...a.outsideRequests] };
      a.pageErrors.length = 0;
      a.consoleErrors.length = 0;
      a.outsideRequests.length = 0;
      return copy;
    });
    if (current) {
      current.pageErrors.push(...f.pageErrors);
      current.consoleErrors.push(...f.consoleErrors);
      current.outsideRequests.push(...f.outsideRequests);
    } else if (f.pageErrors.length + f.consoleErrors.length + f.outsideRequests.length) log(`faults outside a level: ${JSON.stringify(f).slice(0, 1500)}`);
  };
  const cr = args['mid-check'] ? closeReopen({ page, backend, log, relaunch: run.relaunch, waitMap, drainFaults, look }) : null;
  // TEST ONLY (YHsV8): --kill-check. The page's process is ended instead of the app being closed: mid-level in the
  // foreground (a) and with the app in the background (b), right after the winning move (c), and on the map (d).
  const pk = args['kill-check'] && backend instanceof AppiumBackend ? pageKill({ backend, udid: String(args.udid), bundleId, out, shots, device, log }) : null;
  let killTag = 'kill';
  const crFg = pk ? closeReopen({ page, backend, log, relaunch: async () => { await pk.kill('fg', killTag); }, waitMap, drainFaults, look }) : null;
  const crBg = pk ? closeReopen({ page, backend, log, relaunch: async () => { await pk.kill('bg', killTag); }, waitMap, drainFaults, look }) : null;
  let settingsWant: string | null = null;
  const closeLog: Record<string, unknown> = { levels: {} };
  const saveCloseLog = () => writeFileSync(join(out, 'close-reopen.json'), JSON.stringify(closeLog, null, 1));
  if (cr) {
    try {
      const m = await cr.musicOffByTouch();
      settingsWant = m.settings;
      closeLog.musicOff = m;
    } catch (e) {
      log(`close-reopen: Music off by touch failed: ${String(e).slice(0, 400)}`);
      closeLog.musicOffError = String(e).slice(0, 400);
    }
    saveCloseLog();
  }
  // TEST ONLY (JzjaS, iOS 26): --open-probe N. N times: the map comes back (after a close and reopen, a reload, or
  // "Back to levels"), then after a short wait a real touch on an open level's card; did the level open, and what did
  // the page see of the touch. A touch that opens nothing is touched again once. Results in open-probe.json.
  if (args['open-probe']) {
    const N = Number(args['open-probe']);
    const probe: any[] = [];
    const save = () => writeFileSync(join(out, 'open-probe.json'), JSON.stringify(probe, null, 1));
    try {
      await seedAndReload(LEVELS[13]);
    } catch (e) {
      log(`open probe: seeding failed: ${String(e).slice(0, 300)}`);
    }
    const waits = [500, 2500, 8000];
    const modes = ['close and reopen', 'reload', 'back to levels'];
    const opened = async (ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const st = await page.evaluate(() => ({
          go: !!Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0),
          session: (window as any).__riddle?.getState().level.id ?? null,
          hash: location.hash,
        })).catch(() => ({ go: false, session: null, hash: '?' }));
        if (st.go || st.session || /level/.test(st.hash)) return st;
        await sleep(300);
      }
      return null;
    };
    const seenSince = (since: number) => page.evaluate((t) => ((window as any).__appEvents ?? []).filter((e: any) => e.t >= t - 300).map((e: any) => `${e.type}@${e.t - t}ms ${e.on} (${e.x},${e.y})${e.prevented ? ' prevented' : ''}`), since).catch((e) => [`unread: ${String(e).slice(0, 120)}`]);
    let lostN = 0;
    for (let i = 0; i < N; i++) {
      const mode = modes[i % 3];
      const wait = waits[Math.floor(i / 3) % 3];
      // Every other round of nine takes a card already on the screen (no scroll), as when level 16 opened nothing.
      const onScreen = Math.floor(i / 9) % 2 === 1;
      let lv = LEVELS[i % 13];
      const rec: any = { i: i + 1, at: new Date().toISOString(), mode, waitMs: wait, level: lv.number, pick: onScreen ? 'a card on the screen' : 'the next card in turn' };
      probe.push(rec);
      try {
        const t1 = Date.now();
        if (mode === 'close and reopen') {
          log(`open probe #${i + 1}: closing and reopening the app now`);
          await run.relaunch();
          await waitMap(240_000);
        } else if (mode === 'reload') {
          await run.reload();
          await waitMap();
        } else {
          await waitMap();
        }
        rec.mapMs = Date.now() - t1;
        if (onScreen) {
          await sleep(600);
          for (const l of LEVELS.slice(0, 13)) {
            const b = await page.getByRole('button', { name: new RegExp(`^Level ${l.number}: `) }).boundingBox().catch(() => null);
            if (b && b.x >= 0 && b.y >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height + 2) { lv = l; break; }
          }
          rec.level = lv.number;
        }
        const card = page.getByRole('button', { name: new RegExp(`^Level ${lv.number}: `) });
        await card.waitFor({ state: 'attached', timeout: 30_000 });
        const box = await card.boundingBox();
        const inView = !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;
        rec.scrolled = !inView;
        if (!inView) {
          await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
          await sleep(1500);
        }
        await sleep(wait);
        const tap = Date.now();
        await card.tap();
        let st = await opened(20_000);
        rec.events = await seenSince(tap);
        if (st) {
          rec.opened = 'first touch';
          rec.openMs = Date.now() - tap;
        } else {
          lostN++;
          rec.shot = await shot(`probe-${String(i + 1).padStart(2, '0')}-L${nn(lv.number)}-touch-opened-nothing`);
          log(`open probe #${i + 1}: LOST TAP? L${nn(lv.number)} card, ${mode}, touched ${wait} ms after the map; nothing opened in 20 s; the page saw: ${JSON.stringify(rec.events).slice(0, 1200)}`);
          const t2 = Date.now();
          await card.tap();
          st = await opened(20_000);
          rec.events2 = await seenSince(t2);
          rec.opened = st ? 'second touch' : 'never';
        }
        log(`open probe #${i + 1}: L${nn(lv.number)} (${mode}, ${rec.scrolled ? 'scrolled, ' : ''}touch ${wait} ms after the map): opened by the ${rec.opened}${rec.openMs ? ` in ${rec.openMs} ms` : ''}; page events ${rec.events.length}`);
        save();
        if (st) {
          // Back to the map by touches: "Let's go!" on the rules card, then the level's own "Back to levels".
          const go = page.getByRole('button', { name: "Let's go!" });
          await go.waitFor({ state: 'visible', timeout: 120_000 });
          await sleep(1200);
          await go.tap();
          await go.waitFor({ state: 'hidden', timeout: 30_000 }).catch(async () => { await go.tap(); await go.waitFor({ state: 'hidden', timeout: 30_000 }); });
          const back = page.getByRole('button', { name: 'Back to levels' });
          await back.waitFor({ state: 'visible', timeout: 60_000 });
          await sleep(1200);
          await back.tap();
          await waitMap(60_000);
          await sleep(800);
        } else {
          await run.relaunch();
          await waitMap(240_000);
        }
      } catch (e) {
        rec.error = String(e).slice(0, 400);
        log(`open probe #${i + 1} failed: ${rec.error}`);
        save();
        try {
          await run.relaunch();
          await waitMap(240_000);
        } catch (e2) {
          log(`open probe: relaunch failed: ${String(e2).slice(0, 300)}`);
        }
      }
    }
    log(`open probe done: ${probe.filter((p) => p.opened === 'first touch').length} of ${probe.length} opened by the first touch, ${lostN} opened nothing, ${probe.filter((p) => p.error).length} probe errors`);
    save();
  }
  /** "Let's go!" by touch on a rules card that is up or coming (after a reopen); then the scene ready. */
  const goByTouch = async (level: LevelCase, why: string) => {
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await sleep(1500);
    let n = 0;
    for (n = 1; n <= 3; n++) {
      await go.tap();
      try {
        await go.waitFor({ state: 'hidden', timeout: 30_000 });
        break;
      } catch {
        log(`L${nn(level.number)}: rules card still up 30 s after touch ${n} on "Let's go!" (${why})`);
      }
    }
    if (n > 3) throw new Error(`the rules card stayed up after three touches on "Let's go!" (${why})`);
    await page.waitForFunction(() => (window as any).__taps.ready(), undefined, { timeout: 60_000 });
    await waitCameraStill(page);
    await waitIdle(page);
    return n;
  };
  const midStepOf = (level: LevelCase) => (level.moves.length >= 2 ? Math.floor((level.moves.length - 1) / 2) : -1);
  /** Background, then close and reopen, after `made` moves by taps; then "Let's go!" by touch, and the player set up again. */
  const midCheck = async (level: LevelCase, made: number, taps: AppTaps, r: LevelResult) => {
    const res: Record<string, any> = { made, faults: [] as string[] };
    const st = () => page.evaluate(() => { const s = (window as any).__riddle.getState(); return { level: s.level?.id ?? null, moves: s.moves.map((m: unknown) => JSON.stringify(m)), kind: s.status.kind }; });
    if (backend instanceof AppiumBackend) {
      await sleep(1500);
      const b0 = await st();
      const s0 = await look(level.number, 'mid-before-background');
      const tb = Date.now();
      await backend.background(6);
      await sleep(1500);
      await backend.toWebview();
      await sleep(3500);
      const b1 = await st();
      const seen = await page.evaluate(() => ({
        ready: !!(window as any).__taps?.ready(),
        cantDraw: /didn't draw the 3D scene/.test(document.body.innerText),
        rulesCard: Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0),
        lost: (() => {
          const cv = document.querySelector('canvas') as HTMLCanvasElement | null;
          const gl = (cv?.getContext('webgl2') || cv?.getContext('webgl')) as WebGLRenderingContext | null;
          return gl ? gl.isContextLost() : 'no context';
        })(),
      }));
      const s1 = await look(level.number, 'mid-after-background');
      const kept = JSON.stringify(b0) === JSON.stringify(b1);
      if (!kept) res.faults.push(`background: moves before ${JSON.stringify(b0)}, after ${JSON.stringify(b1)}`);
      if (!seen.ready || seen.cantDraw || seen.lost === true) res.faults.push(`background: scene after the return ${JSON.stringify(seen)}`);
      if (seen.rulesCard) res.faults.push('background: the rules card came up again after the return');
      res.background = { before: b0.moves.length, after: b1.moves.length, kept, seconds: (Date.now() - tb) / 1000, ...seen, shots: [s0, s1] };
      log(`L${nn(level.number)}: back from the background after ${made} moves: ${b1.moves.length} moves, ${kept ? 'KEPT' : 'CHANGED'}; ${JSON.stringify(seen)}`);
    }
    const m = await cr!.midLevel(level.id, made, settingsWant);
    res.close = m;
    res.faults.push(...m.faults.map((f: string) => `close: ${f}`));
    r.shots.push(await look(level.number, 'reopened-rules-card'));
    const touches = await goByTouch(level, 'level reopened after the close');
    res.letsGoTouches = touches;
    const afterGo = await st();
    res.afterGo = { moves: afterGo.moves.length, kind: afterGo.kind, level: afterGo.level };
    if (afterGo.moves.length !== made || afterGo.level !== level.id) res.faults.push(`after "Let's go!" the level stood at ${JSON.stringify(res.afterGo)}`);
    if (touches > 1) res.faults.push(`"Let's go!" after the reopen closed only at touch ${touches}`);
    r.shots.push(await look(level.number, 'reopened-mid-level'));
    log(`L${nn(level.number)}: mid-level check done: ${res.faults.length ? 'FAULT ' + res.faults.join(' | ') : 'all came back'}; playing on from move ${made + 1} by taps`);
    await PLAYERS[level.id]?.setup?.(taps);
    (closeLog.levels as any)[level.number] = { ...((closeLog.levels as any)[level.number] ?? {}), mid: res };
    saveCloseLog();
    return res;
  };
  /**
   * TEST ONLY (C2zzr): --sound-away. Right after the touches of a move (its sound starting), the app goes to the
   * background for 5 s and comes back by itself, with Music on. The move must land, the level must take the next tap,
   * and the music and the sound engine are read before and after. At the winning move too: the win card and its
   * stars must still come.
   */
  const soundState = () =>
    page
      .evaluate(() => {
        const w = window as any;
        const s = w.__riddle?.getState?.();
        const m = w.__music;
        let settings = null;
        try { settings = JSON.parse(localStorage.getItem('riddle-games:settings:v1') || '{}'); } catch {}
        return { moves: s?.moves?.length ?? null, kind: s?.status?.kind ?? null, busy: s?.busy ?? null, music: m ? { playing: m.playing, ticking: m.ticking, engine: m.musicEngine?.ctx?.state ?? null } : null, visible: document.visibilityState, sound: settings?.sound ?? null, musicOn: settings?.music ?? null };
      })
      .catch((e: unknown) => ({ error: String(e).slice(0, 200) }));
  const soundAwayLog: any[] = [];
  const soundAway = async (level: LevelCase, i: number, when: string) => {
    const rec: Record<string, any> = { level: level.number, move: i + 1, when, faults: [] as string[] };
    soundAwayLog.push(rec);
    try {
      rec.before = await soundState();
      const t = Date.now();
      if (backend instanceof AppiumBackend) await backend.background(5);
      await sleep(1500);
      if (backend instanceof AppiumBackend) await backend.toWebview();
      rec.awaySeconds = (Date.now() - t) / 1000;
      rec.backAt1s = await soundState();
      await sleep(4000);
      rec.backAt5s = await soundState();
      const a = rec.backAt5s as any;
      if (a.moves !== null && a.moves < i + 1) rec.faults.push(`the move did not land: ${a.moves} moves after the return, wanted ${i + 1}`);
      if (a.busy === true) rec.faults.push('the level was still busy 5 s after the return');
      if (when === 'mid' && a.kind !== 'playing') rec.faults.push(`level is ${a.kind} after the return`);
      log(`L${nn(level.number)}: sound-away (${when}, move ${i + 1}): before ${JSON.stringify(rec.before)}; 1 s after ${JSON.stringify(rec.backAt1s)}; 5 s after ${JSON.stringify(rec.backAt5s)}${rec.faults.length ? '; FAULT: ' + rec.faults.join(' | ') : '; all well'}`);
      rec.shot = await look(level.number, `sound-away-${when}-back`);
    } catch (e) {
      rec.error = String(e instanceof Error ? e.message : e).slice(0, 600);
      log(`L${nn(level.number)}: sound-away (${when}) stopped: ${rec.error}`);
    }
    writeFileSync(join(out, 'sound-away.json'), JSON.stringify(soundAwayLog, null, 1));
  };
  /** TEST ONLY (YHsV8): after `made` moves by taps, (a) the page process ended in the foreground, then (b) with the app in the background. */
  const killMid = async (level: LevelCase, made: number, taps: AppTaps, r: LevelResult) => {
    const res: Record<string, any> = { made, faults: [] as string[] };
    const st = () => page.evaluate(() => { const s = (window as any).__riddle.getState(); return { level: s.level?.id ?? null, moves: s.moves.length, kind: s.status.kind }; });
    for (const [key, crX, label] of [['a', crFg!, 'foreground'], ['b', crBg!, 'background']] as const) {
      killTag = `L${nn(level.number)}-${key}-mid-${label}`;
      const part: Record<string, any> = {};
      try {
        const m = await crX.midLevel(level.id, made, settingsWant);
        part.check = m;
        part.kill = pk!.last();
        if (part.kill?.verdict && !part.kill.verdict.startsWith('came back by itself')) res.faults.push(`${key} (${label}), the reload itself: ${part.kill.verdict}`);
        res.faults.push(...m.faults.map((f: string) => `${key} (${label}), after the tool's restart: ${f}`));
        r.shots.push(await look(level.number, `${key}-mid-${label}-back`));
        const touches = await goByTouch(level, `level back after the page process ended (${label})`);
        const afterGo = await st();
        part.afterGo = { touches, ...afterGo };
        if (afterGo.moves !== made || afterGo.level !== level.id || afterGo.kind !== 'playing') res.faults.push(`${key} (${label}): after "Let's go!" the level stood at ${JSON.stringify(afterGo)}`);
        if (touches > 1) res.faults.push(`${key} (${label}): "Let's go!" closed only at touch ${touches}`);
      } catch (e) {
        part.error = String(e instanceof Error ? e.message : e).slice(0, 600);
        part.kill = pk!.last();
        res.faults.push(`${key} (${label}): the check stopped: ${part.error}`);
        log(`L${nn(level.number)}: ${key} (${label}) stopped: ${part.error}`);
        r.shots.push(await shot(`L${nn(level.number)}-${key}-error`));
        res[key] = part;
        throw e;
      }
      res[key] = part;
      log(`L${nn(level.number)}: page kill ${key} (${label}) after ${made} moves: ${part.check.faults.length || res.faults.length ? 'FAULT ' + res.faults.join(' | ') : 'all came back'}`);
    }
    await PLAYERS[level.id]?.setup?.(taps);
    (closeLog.levels as any)[level.number] = { ...((closeLog.levels as any)[level.number] ?? {}), killMid: res };
    saveCloseLog();
    return res;
  };
  /** Back on the map by touches: "Let's go!" if a rules card is up, then "Back to levels"; else a close and reopen. */
  const toMapByTouch = async (level: LevelCase) => {
    try {
      const on = await page.evaluate(() => ({ map: !!document.querySelector('[aria-label="About and settings"]') && !location.hash.startsWith('#/level/'), go: Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0) }));
      if (on.map) return 'already on the map';
      if (on.go) await goByTouch(level, 'on the way back to the map');
      await page.getByRole('button', { name: 'Back to levels' }).tap();
      await waitMap(60_000);
      await sleep(1200);
      return 'by touches';
    } catch (e) {
      log(`L${nn(level.number)}: back to the map by touches failed (${String(e).slice(0, 200)}); closing and reopening`);
      await run.relaunch();
      await waitMap();
      return 'by a close and reopen';
    }
  };
  /** TEST ONLY (YHsV8): (c) the page process ended at once after the winning move, then (d) on the map. */
  const killAfterWin = async (level: LevelCase, wonAt: number, r: LevelResult) => {
    const res: Record<string, any> = { faults: [] as string[] };
    killTag = `L${nn(level.number)}-c-after-win`;
    const k = await pk!.kill('fg', killTag);
    res.msAfterWinningMove = (k.killedAt ?? Date.parse(k.at)) - wonAt;
    if (k.verdict && !k.verdict.startsWith('came back by itself')) res.faults.push(`c (after the win), the reload itself: ${k.verdict}`);
    res.kill = k;
    await page.waitForFunction(
      () => !!document.querySelector('[aria-label="About and settings"]') || Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0),
      undefined,
      { timeout: 240_000 },
    );
    await sleep(2500);
    const after = await crFg!.snap(level.number);
    res.after = after;
    res.screen = after.map ? 'the map' : after.session ? `${after.hash}, ${after.session.level} at ${after.session.moves} moves (${after.session.status})` : after.hash;
    const stars = after.local.stars?.[level.id] ?? null;
    if (stars !== 3) res.faults.push(`${level.id} has ${stars} stars saved after the kill, not 3`);
    if (after.copy && (after.copy.stars?.[level.id] ?? null) !== 3) res.faults.push(`the app's copy has ${after.copy.stars?.[level.id] ?? null} stars for ${level.id}`);
    if (after.local.save !== null && after.local.save !== 'cleared') res.faults.push(`a level is still saved: ${JSON.stringify(after.local.save)}`);
    if (after.session && after.session.moves > 0) res.faults.push(`the level came back with ${after.session.moves} moves (${after.session.status})`);
    if (settingsWant !== null && JSON.stringify(JSON.parse(after.local.settings ?? '{}').music ?? null) !== JSON.stringify(JSON.parse(settingsWant).music ?? null)) res.faults.push(`music setting came back as ${after.local.settings}`);
    r.shots.push(await look(level.number, 'c-after-win-back'));
    log(`L${nn(level.number)}: page kill c (${res.msAfterWinningMove} ms after the winning move): back on ${res.screen}; ${crFg!.short(after)}${res.faults.length ? '; FAULT: ' + res.faults.join(' | ') : '; all kept'}`);
    res.toMap = await toMapByTouch(level);
    killTag = `L${nn(level.number)}-d-map`;
    try {
      const d = await crFg!.afterWin(level.id, level.number, 'on the map, page process ended', settingsWant, 0);
      res.map = { ...d, kill: pk!.last() };
      const kv = pk!.last()?.verdict;
      if (kv && !kv.startsWith('came back by itself')) res.faults.push(`d (map), the reload itself: ${kv}`);
      res.faults.push(...d.faults.map((f: string) => `d (map): ${f}`));
    } catch (e) {
      res.map = { error: String(e instanceof Error ? e.message : e).slice(0, 600), kill: pk!.last() };
      res.faults.push(`d (map): the check stopped: ${res.map.error}`);
    }
    r.shots.push(await look(level.number, 'd-map-back'));
    (closeLog.levels as any)[level.number] = { ...((closeLog.levels as any)[level.number] ?? {}), killWin: res };
    saveCloseLog();
    return res;
  };
  const FRAMES = '() => { if (!window.__fc) { window.__fc = 1; const f = () => { window.__fc++; requestAnimationFrame(f); }; requestAnimationFrame(f); } return { c: window.__fc, t: performance.now() }; }';
  for (const level of levels) {
    if (args['relaunch-each'] && level !== levels[0]) {
      // A fresh app for each level, so one level's slowness can't carry into the next.
      try {
        await run.relaunch();
        await waitMap();
        onWinCardOf = 0;
        log(`L${nn(level.number)}: fresh app`);
      } catch (e) {
        log(`fresh app failed: ${e}`);
      }
    }
    if (resizer && resizePlan[level.number]) {
      try {
        await toSize(resizePlan[level.number], `before-L${nn(level.number)}-${resizePlan[level.number]}`);
        await sleep(1500);
        await resizer.look(`L${nn(level.number)}-0-before-open-${resizePlan[level.number]}`);
      } catch (e) {
        log(`resize before L${nn(level.number)} failed: ${String(e).slice(0, 400)}`);
      }
    }
    const started = Date.now();
    mem.where = `L${nn(level.number)} opening`;
    let f0: { c: number; t: number } | null = null;
    const r: LevelResult = {
      level: level.number, id: level.id, title: level.title, device, size: `${size.width}x${size.height}`, quality: null, openedBy: '', state: '', wonByTaps: false, won: false, finishedByHook: false,
      movesByTaps: 0, moves: level.moves.length, touches: 0, stars: null, savedStars: null, fault: null, error: null,
      seconds: { open: null, rulesCard: null, drawn: null, play: null, total: 0 }, pageErrors: [], consoleErrors: [], outsideRequests: [], shots: [], log: [],
    };
    const taps = new AppTaps(page, level);
    current = r;
    let budget: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        (async () => {
          // Open the level: by the win card's "Next level" when the last level was just won, else from the map.
          const next = page.getByRole('button', { name: 'Next level' });
          let openTap = Date.now();
          // TEST ONLY (JzjaS): what the first touch was on, so that a touch that opens nothing can be told and made again.
          let touchAgain: () => Promise<void> = async () => { await next.tap(); };
          if (onWinCardOf === level.number - 1 && (await next.isVisible())) {
            openTap = Date.now();
            await next.tap();
            r.openedBy = '"Next level" on the win card';
          } else {
            // A levels list that jumps (5, then 12) must seed the stars for the levels between, or the card is still locked.
            if (!onMap || lastPlayed !== level.number - 1) await seedAndReload(level);
            else await waitMap();
            onMap = false;
            // The card's spoken name now ends with its state (", not solved yet", ", 3 of 3 stars").
            const card = page.getByRole('button', { name: new RegExp(`^Level ${level.number}: `) });
            await card.waitFor({ state: 'attached', timeout: 30_000 });
            const box = await card.boundingBox();
            const inView = box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;
            if (!inView) await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
            await sleep(600);
            // LLgHd: on the iPad Pro 13 the first card after a reload was still 40 pt above the screen once
            // scrolled (the map was still laying out): measure again and scroll again, as a finger would.
            for (let k = 0; !inView && k < 4; k++) {
              const b2 = await card.boundingBox();
              if (b2 && b2.y >= 0 && b2.y + b2.height <= size.height && b2.x >= 0 && b2.x + b2.width <= size.width) break;
              await sleep(1200);
              await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
              await sleep(800);
            }
            openTap = Date.now();
            touchAgain = async () => { await card.tap(); };
            await card.tap();
            r.openedBy = inView ? 'its card on the level map' : 'its card on the level map (scrolled into view by the run)';
          }
          log(`L${nn(level.number)} ${level.id}: opened by ${r.openedBy}`);
          f0 = await backend.exec<{ c: number; t: number }>(FRAMES).catch(() => null);
          // The loading mark, once, if it can be caught.
          let sawMark = false;
          const OPEN_MS = Number(args['open-seconds'] ?? 180) * 1000;
          const end = Date.now() + OPEN_MS;
          for (;;) {
            const st = await page.evaluate(() => ({
              mark: !!Array.from(document.querySelectorAll('[role=status][aria-label="Loading level"]')).find((e) => e.getBoundingClientRect().width > 0),
              rules: !!Array.from(document.querySelectorAll('h1,h2,h3')).find((h) => /Let's go/.test(h.closest('div')?.parentElement?.textContent ?? '')),
              go: !!Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === "Let's go!" && b.getBoundingClientRect().width > 0),
              ready: !!(window as any).__taps?.ready(),
              session: (window as any).__riddle?.getState().level.id ?? null,
            }));
            if (st.mark && !sawMark) {
              sawMark = true;
              r.shots.push(await shot(`L${nn(level.number)}-loading-mark`));
            }
            // TEST ONLY (JzjaS, iOS 26): two map cards opened nothing in 180 s. If nothing at all shows 20 s after the
            // touch, log what the page saw of it (every pointer, touch and click event since), and touch again once,
            // as a player would; the level then plays on. Both touches are counted in the result.
            if (!(r as any).openLost && !st.mark && !st.go && !st.session && Date.now() - openTap > 20_000) {
              const seen = await page.evaluate((since) => ({ hash: location.hash, events: ((window as any).__appEvents ?? []).filter((e: any) => e.t >= since - 300).map((e: any) => `${e.type}@${e.t - since}ms ${e.on} (${e.x},${e.y})${e.prevented ? ' prevented' : ''}`), down: ((window as any).__appTouches ?? []).filter((e: any) => e.t >= since - 300).length }), openTap).catch((e) => ({ error: String(e).slice(0, 200) }));
              const lost: any = { afterMs: Date.now() - openTap, seen };
              (r as any).openLost = lost;
              r.shots.push(await shot(`L${nn(level.number)}-first-touch-opened-nothing`));
              log(`L${nn(level.number)}: LOST TAP? the first touch (${r.openedBy}) opened nothing in 20 s; the page saw: ${JSON.stringify(seen).slice(0, 1500)}`);
              const again = Date.now();
              await touchAgain();
              lost.secondAt = again - openTap;
              await sleep(1500);
              const seen2 = await page.evaluate((since) => ({ hash: location.hash, events: ((window as any).__appEvents ?? []).filter((e: any) => e.t >= since - 300).map((e: any) => `${e.type}@${e.t - since}ms ${e.on} (${e.x},${e.y})`) }), again).catch((e) => ({ error: String(e).slice(0, 200) }));
              lost.seen2 = seen2;
              log(`L${nn(level.number)}: touched it a second time; the page saw: ${JSON.stringify(seen2).slice(0, 1000)}`);
            }
            if (st.go && r.seconds.rulesCard === null) r.seconds.rulesCard = (Date.now() - openTap) / 1000;
            if (st.ready && !st.mark && st.session === level.id && r.seconds.drawn === null) r.seconds.drawn = (Date.now() - openTap) / 1000;
            if (r.seconds.rulesCard !== null && r.seconds.drawn !== null) break;
            if (Date.now() > end) throw new Error(`the level did not open within ${OPEN_MS / 1000} s (rules card ${r.seconds.rulesCard ?? 'never'}, scene ${r.seconds.drawn ?? 'never'}; loading mark seen: ${sawMark})`);
            await sleep(300);
          }
          r.seconds.open = Math.max(r.seconds.rulesCard ?? 0, r.seconds.drawn ?? 0);
          r.quality = await page.evaluate(() => { const q = document.querySelector('[role=switch][aria-label="HD graphics"]'); return q ? `HD ${q.getAttribute('aria-checked') === 'true' ? 'on' : 'off'}` : null; });
          await sleep(1500);
          r.shots.push(await look(level.number, 'rules-card'));
          // "Let's go!" by a real touch. If it lies off the screen, that is a finding, and the run scrolls it into view.
          const go = page.getByRole('button', { name: "Let's go!" });
          const gb = await go.boundingBox();
          if (gb && (gb.y + gb.height / 2 > size.height || gb.x + gb.width / 2 > size.width)) {
            r.error = `"Let's go!" lies off the screen (${Math.round(gb.x)}, ${Math.round(gb.y)}, ${Math.round(gb.width)} by ${Math.round(gb.height)}); scrolled into view by the run`;
            await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (go as any).steps });
            await sleep(500);
          }
          // What the page says of the button and of each touch on it: where it is, what lies on top at its
          // middle, and whether the page saw the touch. A touch that gets no answer in CARD_MS is made again
          // (at most three), and each one is written down: a card that needs a second touch is a finding.
          const CARD_MS = Number(args['card-seconds'] ?? 30) * 1000;
          const GO_LOOK = `() => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.textContent || '').trim() === "Let's go!"); if (!b) return { there: false, touches: (window.__appTouches || []).slice(-3) }; const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { there: true, box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], screen: [innerWidth, innerHeight], onTop: top ? top.tagName + (top === b || b.contains(top) ? ' (the button)' : ' (NOT the button: ' + String(top.className).slice(0, 60) + ')') : 'nothing', disabled: b.disabled, touches: (window.__appTouches || []).slice(-3), now: Date.now() }; }`;
          let closed = false;
          for (let n = 1; n <= 3 && !closed; n++) {
            log(`L${nn(level.number)}: before touch ${n} on "Let's go!": ${JSON.stringify(await backend.exec(GO_LOOK).catch((e) => String(e)))}`);
            const tapAt = Date.now();
            await go.tap();
            log(`L${nn(level.number)}: touch ${n} on "Let's go!" sent (${Date.now() - tapAt} ms)`);
            try {
              await go.waitFor({ state: 'hidden', timeout: CARD_MS });
              closed = true;
              log(`L${nn(level.number)}: rules card closed ${((Date.now() - tapAt) / 1000).toFixed(1)} s after touch ${n}`);
              if (n > 1) r.error = `the rules card closed only at touch ${n} on "Let's go!"`;
            } catch {
              log(`L${nn(level.number)}: rules card still up ${CARD_MS / 1000} s after touch ${n}: ${JSON.stringify(await backend.exec(GO_LOOK).catch((e) => String(e)))}`);
              r.shots.push(await shot(`L${nn(level.number)}-card-still-up-${n}`));
            }
          }
          if (!closed) throw new Error(`timed out waiting for button "Let's go!" to be hidden, after three touches`);
          await page.waitForFunction(() => (window as any).__taps.ready(), undefined, { timeout: 60_000 });
          await waitCameraStill(page);
          await waitIdle(page);
          const playStart = Date.now();
          mem.where = `L${nn(level.number)} playing`;
          r.shots.push(await look(level.number, 'start'));
          if (args['card-play']) {
            // TEST ONLY (branch test/final-head-app-Xbrtx): the loss card's Undo and Restart, by touches, before the win.
            mem.where = `L${nn(level.number)} loss card`;
            try {
              (r as any).lossRound = await cards.lossRound(level, await levelRules(level.dir));
            } catch (e) {
              (r as any).lossRoundError = String(e instanceof Error ? e.stack : e).slice(0, 900);
              log(`L${nn(level.number)}: loss round stopped: ${(r as any).lossRoundError}`);
              r.shots.push(await shot(`L${nn(level.number)}-loss-round-error`));
            }
            if (args.probe5 && level.id === 'bridge-and-torch') {
              try {
                (r as any).probe5 = await cards.probe5(level, await levelRules(level.dir), Number(args.probe5));
              } catch (e) {
                log(`L05 probe stopped: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`);
              }
            }
            const left = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length, kind: s.status.kind, busy: !!s.busy }; });
            if (left.moves !== 0 || left.kind !== 'playing') {
              await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
              log(`L${nn(level.number)}: after the loss round the level stood at ${JSON.stringify(left)}; started over through the debug hook (TEST ONLY)`);
              await sleep(2500);
            }
            await waitIdle(page);
            await waitCameraStill(page);
            await sleep(800);
          }

          // TEST ONLY (QA's look at pull request 201): two quick touches on one lily pad of level 14 must be two moves.
          // Tried before the play; the level is then started over through the debug hook (this trial only).
          if (level.id === 'firefly-lanterns' && args['quick-taps']) {
            for (const how of ['two taps in a row', 'double tap'] as const) {
              try {
                const cell = (level.moves[0] as { cell: number }).cell;
                const { padPos } = await import('../../levels/14-firefly-lanterns/src/layout');
                const t = await taps.targetNear(padPos(cell), { handler: 'onClick', within: 0.5 });
                if (!t) throw new Error('no pad found');
                const p = taps.middleOf(t);
                await page.evaluate(() => { const k = (window as any).__lookClicks; k.seq.length = 0; k.clicks.length = 0; });
                const t1 = Date.now();
                if (how === 'double tap' && (backend as any).doubleTap) await (backend as any).doubleTap(p.x, p.y);
                else { await backend.tap(p.x, p.y); await backend.tap(p.x, p.y); }
                const sent = Date.now() - t1;
                await sleep(6000);
                await waitIdle(page);
                const got = await page.evaluate(() => { const s = (window as any).__riddle.getState(); const k = (window as any).__lookClicks; return { moves: s.moves, seq: k.seq.join(' '), clicks: k.clicks }; });
                log(`L14 quick taps (${how}, sent in ${sent} ms) on pad ${cell}: ${got.moves.length} moves ${JSON.stringify(got.moves)}; events: ${got.seq}; clicks: ${JSON.stringify(got.clicks)}`);
                ((r as any).quickTaps ??= []).push({ how, sentMs: sent, cell, ...got });
              } catch (e) {
                log(`L14 quick taps (${how}) failed: ${String(e).slice(0, 300)}`);
              }
              await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
              await sleep(2500);
              await waitIdle(page);
            }
            log(`L14 after the quick-tap trial and restart: ${JSON.stringify(await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length, kind: s.status.kind, busy: s.busy }; }))}`);
          }
          await page.evaluate(() => { const k = (window as any).__lookClicks; if (k) { k.seq.length = 0; k.clicks.length = 0; } return true; }).catch(() => undefined);
          const player = PLAYERS[level.id];
          let fault: TapFault | null = null;
          try {
            if (!player) throw new TapFault('no-response', 1, 'no real-tap player for this level');
            await player.setup?.(taps);
            for (const [i, move] of level.moves.entries()) {
              taps.step = i + 1;
              if (resizer && midResize[level.number] && i === 2) {
                const st = () => page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.map((m: unknown) => JSON.stringify(m)), kind: s.status.kind, level: s.level.id }; });
                const s0 = await st();
                await resizer.look(`L${nn(level.number)}-1-mid-before`);
                const rr = await toSize(midResize[level.number], `mid-L${nn(level.number)}-${midResize[level.number]}`).catch((e) => ({ error: String(e).slice(0, 300) }));
                await sleep(2000);
                await waitCameraStill(page).catch(() => undefined);
                (taps as any).size = backend.size();
                const s1 = await st();
                const kept = JSON.stringify(s0) === JSON.stringify(s1);
                await resizer.look(`L${nn(level.number)}-2-mid-after`, { before: s0, after: s1, kept });
                log(`L${nn(level.number)}: resized mid-level after ${s0.moves.length} moves: ${JSON.stringify(rr).slice(0, 300)}; level state ${kept ? 'KEPT' : 'CHANGED'}: before ${JSON.stringify(s0)}, after ${JSON.stringify(s1)}`);
                resizeFacts.push({ name: `mid-L${nn(level.number)}`, kept, before: s0, after: s1 });
                saveResize();
              }
              const before = await taps.snapshot();
              if (before.moves.length !== i) throw new TapFault('wrong-move', i + 1, `${before.moves.length} moves made before step ${i + 1}`);
              await player.move(taps, move, before.state, i);
              if (args['sound-away'] && (i === midStepOf(level) || i === level.moves.length - 1)) await soundAway(level, i, i === level.moves.length - 1 ? 'winning' : 'mid');
              try {
                await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 });
              } catch {
                throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}. Last touch: ${taps.lastTouch()}`);
              }
              if (pk && i === level.moves.length - 1) {
                // TEST ONLY (YHsV8): the winning move has landed: the page process is ended at once (c), then on the map (d).
                const wonAt = Date.now();
                r.movesByTaps = i + 1;
                const kw = await killAfterWin(level, wonAt, r);
                (r as any).killWin = kw;
                r.won = true;
                r.wonByTaps = true;
                r.savedStars = kw.after?.local?.stars?.[level.id] ?? null;
                r.seconds.play = (Date.now() - playStart) / 1000;
                onMap = true;
                onWinCardOf = 0;
                return;
              }
              const after = await page.evaluate(
                ([prev, want]) => {
                  const s = (window as any).__riddle.getState();
                  const ru = s.level.rules;
                  return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: ru.key(s.history[s.history.length - 1]) === ru.key(ru.apply(prev, want)) };
                },
                [before.state, move] as const,
              );
              if (after.count !== i + 1 || !after.same) throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)}. Last touch: ${taps.lastTouch()}`);
              r.movesByTaps = i + 1;
              if (i === Math.floor(level.moves.length / 2)) {
                await sleep(800);
                r.shots.push(await look(level.number, 'in-play'));
              }
              await waitIdle(page);
              if (cr && i === midStepOf(level)) (r as any).midCheck = pk ? await killMid(level, i + 1, taps, r) : await midCheck(level, i + 1, taps, r);
            }
          } catch (e) {
            if (!(e instanceof TapFault)) throw e;
            fault = e;
          }
          // TEST ONLY (QA's look at pull request 201): what the scene's clicks of this play were, and whether the game stopped each.
          try {
            await sleep(4000);
            const lkc = await page.evaluate(() => { const k = (window as any).__lookClicks; return { seq: k.seq.join(' '), clicks: k.clicks.slice() }; });
            (r as any).sceneClicks = lkc;
            const cl: any[] = lkc.clicks;
            const count = (f: (c: any) => boolean) => cl.filter(f).length;
            const uniq = (f: (c: any) => unknown) => JSON.stringify(Array.from(new Set(cl.map(f))));
            log(`L${nn(level.number)}: scene clicks ${cl.length}: stopped ${count((c) => c.stopped === true)}, let through ${count((c) => c.stopped === false)}, unread ${count((c) => c.stopped === null)}; carrying a lifted touch's own number ${count((c) => c.own)}; kinds ${uniq((c) => c.ctor + '/' + c.ptype)}; detail values ${uniq((c) => c.detail)}; came after the lift: latest ${Math.max(-1, ...cl.map((c) => c.cameMs ?? -1))} ms, over 1000 ms ${count((c) => (c.cameMs ?? 0) > 1000)}; stamped over 1000 ms after the lift ${count((c) => (c.stampedMs ?? 0) > 1000)}`);
            log(`L${nn(level.number)}: let through: ${JSON.stringify(cl.filter((c) => c.stopped !== true)).slice(0, 1500)}`);
            log(`L${nn(level.number)}: scene events: ${lkc.seq.slice(0, 6000)}`);
          } catch (e) {
            log(`L${nn(level.number)}: could not read the scene's clicks: ${String(e).slice(0, 300)}`);
          }
          if (fault) {
            const known = (KNOWN_TAP_FAULTS[level.id] ?? []).find((k) => k.steps.includes(fault!.step) && k.kind === fault!.kind);
            const anyKnown = (KNOWN_TAP_FAULTS[level.id] ?? [])[0];
            r.fault = { kind: fault.kind, step: fault.step, detail: fault.detail, known: !!known, knownReason: (known ?? anyKnown)?.reason };
            log(`L${nn(level.number)}: tap fault at step ${fault.step} (${fault.kind}, ${known ? 'known' : 'NEW'}): ${fault.detail}`);
            log(`L${nn(level.number)}: page events before the fault: ${JSON.stringify(await page.evaluate(() => (window as any).__appEvents?.slice(-40) ?? null).catch((x: unknown) => String(x)))}`);
            r.shots.push(await shot(`L${nn(level.number)}-fault-step-${fault.step}`));
            await finishByHook(page, level);
            r.finishedByHook = true;
          }
          await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
          r.seconds.play = (Date.now() - playStart) / 1000;
          mem.where = `L${nn(level.number)} won, win card showing`;
          await sleep(2500);
          r.shots.push(await look(level.number, 'win-card'));
          if (resizer) await resizer.look(`L${nn(level.number)}-3-win-card`).catch(() => undefined);
          (r as any).winCardText = await page.evaluate(() => (document.querySelector('[role=dialog]') as HTMLElement | null)?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 600) ?? null);
          const end2 = await page.evaluate((key) => {
            const s = (window as any).__riddle.getState();
            const label = Array.from(document.querySelectorAll('[aria-label$="of 3 stars"]')).map((e) => e.getAttribute('aria-label'));
            return { kind: s.status.kind, moves: s.moves.length, hints: s.hintsUsed, labels: label, saved: JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}').stars };
          }, PROGRESS_KEY);
          r.won = end2.kind === 'won';
          r.wonByTaps = r.won && !r.finishedByHook && r.movesByTaps === level.moves.length;
          const shown = end2.labels.map((l: string) => Number(l?.split(' ')[0])).filter((n: number) => !Number.isNaN(n));
          r.stars = shown.length ? Math.max(...shown) : null;
          r.savedStars = end2.saved?.[level.id] ?? null;
          onWinCardOf = level.number;
          if (args['card-play']) {
            // TEST ONLY (branch test/final-head-app-Xbrtx): "Play again" by a touch, then the level won again by taps; the win card stays up for "Next level".
            mem.where = `L${nn(level.number)} play again`;
            try {
              (r as any).againRound = await cards.againRound(level);
              if ((r as any).againRound.replay?.fault) onWinCardOf = 0;
            } catch (e) {
              (r as any).againRoundError = String(e instanceof Error ? e.stack : e).slice(0, 900);
              log(`L${nn(level.number)}: play-again round stopped: ${(r as any).againRoundError}`);
              r.shots.push(await shot(`L${nn(level.number)}-play-again-error`));
              onWinCardOf = 0;
            }
          }
          const wantTrials = !!args['tap-trials'] && TRIAL_LEVELS.includes(level.id);
          if (args['hint-look'] !== 'false' || wantTrials) {
            // The hint, looked at once in each level: "Play again" by a touch (the win and its stars are kept), then
            // "Hint" by a touch, then a picture of the hint's words and ring. Then back to the map by a touch.
            try {
              await page.getByRole('button', { name: 'Play again' }).tap();
              await page.waitForFunction(() => { const s = (window as any).__riddle.getState(); return s.status.kind === 'playing' && s.moves.length === 0 && !s.busy; }, undefined, { timeout: 30_000 });
              await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'hidden', timeout: 15_000 });
              await waitCameraStill(page);
              await sleep(1000);
              if (wantTrials) {
                // TEST ONLY (final app play): the tap trials of this level, after its win (the stars are kept), before the hint.
                mem.where = `L${nn(level.number)} tap trials`;
                try {
                  (r as any).tapTrials = await tapTrials({ page, backend, log, shot, waitIdle, waitCameraStill }, level, new AppTaps(page, level));
                } catch (e) {
                  (r as any).tapTrialsError = String(e instanceof Error ? e.stack : e).slice(0, 900);
                  log(`L${nn(level.number)}: tap trials stopped: ${(r as any).tapTrialsError}`);
                  r.shots.push(await shot(`L${nn(level.number)}-tap-trials-error`));
                }
                // The level as it starts, for the hint's picture: checked, and put right through the debug hook if a trial left it otherwise (said in the log).
                await waitIdle(page).catch(() => undefined);
                const left = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length, kind: s.status.kind, busy: !!s.busy }; });
                if (left.moves !== 0 || left.kind !== 'playing' || (r as any).tapTrialsError) {
                  await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
                  log(`L${nn(level.number)}: after the tap trials the level stood at ${JSON.stringify(left)}; started over through the debug hook (TEST ONLY)`);
                  await sleep(2500);
                }
                await waitIdle(page);
                await waitCameraStill(page);
                await sleep(800);
              }
              if (args['hint-look'] === 'false') throw new Error('no hint look asked for');
              await page.getByRole('button', { name: 'Hint' }).tap();
              await page.waitForFunction(() => (window as any).__riddle.getState().hintsUsed > 0, undefined, { timeout: 15_000 });
              await sleep(1800);
              r.shots.push(await look(level.number, 'hint'));
              (r as any).hint = await page.evaluate(() => {
                const s = (window as any).__riddle.getState();
                const st = Array.from(document.querySelectorAll('[role=status]')).map((e) => (e as HTMLElement).innerText?.trim()).filter(Boolean);
                return { hintsUsed: s.hintsUsed, statusLines: st.slice(0, 6) };
              });
              const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}').stars, PROGRESS_KEY);
              (r as any).savedStarsAfterHint = saved?.[level.id] ?? null;
              await page.getByRole('button', { name: 'Back to levels' }).tap();
              await waitMap(60_000);
              onMap = true;
              onWinCardOf = 0;
              await sleep(1200);
              if (level.number === levels[levels.length - 1].number || level.number % 7 === 0) r.shots.push(await look(level.number, 'map-after'));
              if (cr && r.wonByTaps) {
                // TEST ONLY (LLgHd): the stars over a close and reopen, from the map, after this level's win.
                const res = await cr.afterWin(level.id, level.number, 'on the map after the win, Play again and the hint look', settingsWant, 0);
                (r as any).closeOnMap = res;
                (closeLog.levels as any)[level.number] = { ...((closeLog.levels as any)[level.number] ?? {}), map: res };
                saveCloseLog();
                await waitMap(60_000);
                onMap = true;
              }
            } catch (e) {
              (r as any).hintLookError = String(e instanceof Error ? e.message : e).slice(0, 400);
              log(`L${nn(level.number)}: hint look failed: ${(r as any).hintLookError}`);
              r.shots.push(await shot(`L${nn(level.number)}-hint-look-error`));
              onMap = false;
              onWinCardOf = 0;
            }
          }
          // Sit still on the win card (the scene goes on drawing behind it), so that the memory series shows whether it climbs at rest.
          const sit = Number(args['sit-seconds'] ?? 0);
          if (sit > 0) await sleep(sit * 1000);
        })(),
        new Promise((_, no) => {
          budget = setTimeout(() => no(new Error(`level budget of ${LEVEL_BUDGET_MS / 60000} min ran out`)), LEVEL_BUDGET_MS);
        }),
      ]);
    } catch (e) {
      r.error = (r.error ? r.error + '; ' : '') + String(e instanceof Error ? e.message : e).slice(0, 800);
      const dog = join(out, 'watchdog.txt');
      if (existsSync(dog) && statSync(dog).mtimeMs >= started) r.error += '; the memory watchdog stopped the app while this level ran (the Mac was swapping hard)';
      log(`L${nn(level.number)}: ERROR ${r.error}`);
      r.shots.push(await shot(`L${nn(level.number)}-error`));
      onWinCardOf = 0;
      try {
        await run.relaunch();
        await waitMap();
        log('app relaunched after the error');
      } catch (e2) {
        log(`relaunch failed: ${e2}`);
      }
    } finally {
      clearTimeout(budget);
    }
    mem.where = `after L${nn(level.number)}`;
    lastPlayed = level.number;
    r.touches = taps.log.length;
    r.log = taps.log;
    r.seconds.total = (Date.now() - started) / 1000;
    try {
      const f = await page.evaluate(() => {
        const a = (window as any).__appFaults;
        const copy = { pageErrors: [...a.pageErrors], consoleErrors: [...a.consoleErrors], outsideRequests: [...a.outsideRequests] };
        a.pageErrors.length = 0;
        a.consoleErrors.length = 0;
        a.outsideRequests.length = 0;
        return copy;
      });
      Object.assign(r, f);
      const f1 = await backend.exec<{ c: number; t: number }>(FRAMES);
      if (f0 && f1.c >= f0.c) (r as any).fps = Math.round(((f1.c - f0.c) / ((f1.t - f0.t) / 1000)) * 10) / 10;
    } catch (e) {
      log(`could not read the page's faults: ${e}`);
    }
    r.state = r.wonByTaps
      ? 'won by taps'
      : r.won && r.fault
        ? `won, finished by the debug hook after a ${r.fault.known ? 'known' : 'NEW'} tap fault at step ${r.fault.step} (${r.fault.kind})`
        : r.won
          ? 'won'
          : `not won${r.error ? `: ${r.error.slice(0, 200)}` : ''}`;
    log(`L${nn(level.number)} ${level.id}: ${r.state}; stars ${r.stars} (saved ${r.savedStars}); open ${r.seconds.open}s, play ${r.seconds.play}s, total ${r.seconds.total}s; page errors ${r.pageErrors.length}, console errors ${r.consoleErrors.length}; frames per second ${(r as any).fps ?? '?'}`);
    results.push(r);
    writeFileSync(join(out, `level-${nn(level.number)}-${level.id}.json`), JSON.stringify(r, null, 1));
    writeFileSync(join(out, 'results.json'), JSON.stringify(results.map(({ log: _l, ...rest }) => rest), null, 1));
  }

  if (args['ipad-extras']) {
    // TEST ONLY: the iPad play's own looks (the ending and Endless Jugs, a loss, the HD switch, the largest text, a newcomer's level 1).
    const lookX = async (name: string) => {
      const file = await shot(name);
      try {
        const c = await backend.exec<any>('() => window.__appCrowd()');
        crowd[name] = c;
        if (c.overlaps.length || c.outside.length) log(`${name}: crowding: ${JSON.stringify({ overlaps: c.overlaps, outside: c.outside }).slice(0, 1500)}`);
      } catch (e) {
        crowd[name] = { error: String(e).slice(0, 300) };
      }
      writeFileSync(join(out, 'crowding.json'), JSON.stringify(crowd, null, 1));
      return file;
    };
    try {
      await ipadExtras({ page, backend, run, device, out, shot, look: lookX, log, waitMap, makeTaps: (level) => new AppTaps(page, level), waitIdle, waitCameraStill, udid: args.udid, only: args['only-extras'] ? String(args['only-extras']).split('+') : undefined, largeLevels: args['large-levels'] ? String(args['large-levels']).split('+').map(Number) : undefined });
    } catch (e) {
      log(`ipad-extras stopped: ${e}`);
    }
  }
  if (args.extras) {
    try {
      await extras({ page, backend, run, device, out, shot, log, bundleId, waitMap });
    } catch (e) {
      log(`extras stopped: ${e}`);
    }
  }
  if (cr && results.length) {
    try {
      closeLog.lastLook = await cr.finalSettingsLook(settingsWant);
    } catch (e) {
      log(`close-reopen last look failed: ${String(e).slice(0, 400)}`);
      closeLog.lastLookError = String(e).slice(0, 400);
    }
    saveCloseLog();
  }
  if (backend instanceof AppiumBackend) {
    const t = backend.execTimes.sort((a, b) => a - b);
    log(`script calls: ${t.length}, median ${t[Math.floor(t.length / 2)]} ms, 90th ${t[Math.floor(t.length * 0.9)]} ms`);
  }
  await run.end();
  clearInterval(mem.timer);
  const won = results.filter((r) => r.won).length;
  log(`done: ${won} of ${results.length} levels won, ${results.filter((r) => r.wonByTaps).length} by taps alone`);
}

/** Plays the rest of the level through the debug hook, from where the taps left it. */
async function finishByHook(page: FakePage, level: LevelCase) {
  const prefix = await page.evaluate((plan) => {
    const s = (window as any).__riddle.getState();
    const made = s.moves.map((m: unknown) => JSON.stringify(m));
    const ok = made.every((m: string, i: number) => m === JSON.stringify(plan[i]));
    return ok ? made.length : -1;
  }, level.moves);
  let from = prefix;
  if (from < 0) {
    await waitIdle(page);
    await page.evaluate(() => (window as any).__riddle.getState().restart());
    from = 0;
  }
  for (let i = from; i < level.moves.length; i++) {
    await waitIdle(page);
    await page.evaluate((m) => (window as any).__riddle.getState().play(m), level.moves[i]);
    await page.waitForFunction((n) => (window as any).__riddle.getState().moves.length >= n, i + 1, { timeout: 30_000 });
  }
}

export async function waitIdle(page: FakePage, timeout = 90_000) {
  await page.waitForFunction(() => {
    const s = (window as any).__riddle.getState();
    return s.status.kind !== 'playing' || !s.busy;
  }, undefined, { timeout });
}

export async function waitCameraStill(page: FakePage, quietMs = 800, timeout = 60_000) {
  const end = Date.now() + timeout;
  let last = '';
  let since = Date.now();
  while (Date.now() < end) {
    const now = JSON.stringify(await page.evaluate(() => (window as any).__taps.camera()?.map((n: number) => Math.round(n * 1e4))));
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) return;
    await sleep(150);
  }
  throw new Error('the camera never came to rest');
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    log(`run stopped: ${e?.stack ?? e}`);
    // The memory sampler's timer and the driver's session would keep the process, and its hosted Mac, for hours.
    process.exit(1);
  },
);
