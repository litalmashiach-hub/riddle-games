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
import { closeReopen } from './close-reopen';
import { winCloseProbe } from './win-close-probe';
import { undoSoundsProbe } from './undo-sounds-probe';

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
  const size = backend.size();
  const results: LevelResult[] = [];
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

  // TEST ONLY (B5B8R): closing the app and opening it again mid-level and right after each win (close-reopen.ts).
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
  const cr = args['close-reopen'] ? closeReopen({ page, backend, log, relaunch: run.relaunch, waitMap, drainFaults, look }) : null;
  let settingsWant: string | null = null;
  const closeLog: Record<string, unknown> = {};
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

  /** "Let's go!" by touch on a rules card that is up or coming (after a reopen, or a level opened again); then the scene ready. */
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

  /** Opens a level from the map by a touch on its card (scrolled into view by the run if it lies off the screen). */
  const openFromMap = async (level: LevelCase) => {
    await waitMap();
    const card = page.getByRole('button', { name: new RegExp(`^Level ${level.number}: `) });
    await card.waitFor({ state: 'attached', timeout: 30_000 });
    const box = await card.boundingBox();
    const inView = box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;
    if (!inView) await page.evaluate((spec) => (window as any).__appScrollTo(spec, 0), { steps: (card as any).steps });
    await sleep(600);
    await card.tap();
    return inView ? 'its card on the level map' : 'its card on the level map (scrolled into view by the run)';
  };

  /**
   * The level's moves by real touches, from where it stands. With `closes`, the app is closed and opened again
   * once mid-level, and, if `closeAtWinningMove`, at once after the winning move (in the celebration).
   */
  const playMoves = async (level: LevelCase, taps: AppTaps, r: LevelResult | null, closes: { mid: boolean; atWin: boolean }) => {
    const player = PLAYERS[level.id];
    const n = level.moves.length;
    const midStep = n >= 2 ? Math.floor((n - 1) / 2) : -1;
    let made = 0;
    let closedAtWin = false;
    let winAt = 0;
    let wonAtMove = false;
    try {
      if (!player) throw new TapFault('no-response', 1, 'no real-tap player for this level');
      await player.setup?.(taps);
      const start = (await taps.snapshot()).moves.length;
      for (let i = start; i < n; i++) {
        const move = level.moves[i];
        taps.step = i + 1;
        const before = await taps.snapshot();
        if (before.moves.length !== i) throw new TapFault('wrong-move', i + 1, `${before.moves.length} moves made before step ${i + 1}`);
        await player.move(taps, move, before.state, i);
        try {
          await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length >= k, i + 1, { timeout: 30_000 });
        } catch {
          throw new TapFault('no-move', i + 1, `no move followed the touches for ${JSON.stringify(move)}. Last touch: ${taps.lastTouch()}`);
        }
        if (i === n - 1) winAt = Date.now();
        const after = await page.evaluate(
          ([prev, want]) => {
            const s = (window as any).__riddle.getState();
            const ru = s.level.rules;
            return { count: s.moves.length, played: s.moves[s.moves.length - 1], same: ru.key(s.history[s.history.length - 1]) === ru.key(ru.apply(prev, want)), kind: s.status.kind };
          },
          [before.state, move] as const,
        );
        if (after.count !== i + 1 || !after.same) throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, the game played ${JSON.stringify(after.played)}. Last touch: ${taps.lastTouch()}`);
        made = i + 1;
        if (r) r.movesByTaps = made;
        if (i === n - 1) {
          wonAtMove = after.kind === 'won';
          if (closes.atWin && cr && wonAtMove) {
            const seen = await page.evaluate(() => ({ solvedCard: !!Array.from(document.querySelectorAll('h1,h2,h3')).find((h) => /Solved!/.test(h.textContent ?? '') && h.getBoundingClientRect().width > 0) }));
            const res = await cr.afterWin(level.id, level.number, `at the winning move, in the celebration${seen.solvedCard ? ' (the "Solved!" card was already up)' : ', before the "Solved!" card'}`, settingsWant, Date.now() - winAt, true);
            (res as any).solvedCardUpAtClose = seen.solvedCard;
            closedAtWin = true;
            if (r) (r as any).closeAfterWin = res;
            break;
          }
        }
        if (r && i === Math.floor(n / 2)) {
          await sleep(800);
          r.shots.push(await look(level.number, 'in-play'));
        }
        await waitIdle(page);
        if (closes.mid && cr && i === midStep) {
          const res = await cr.midLevel(level.id, i + 1, settingsWant);
          const touches = await goByTouch(level, 'level reopened after the close');
          (res as any).letsGoTouches = touches;
          (res as any).afterGo = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { level: s.level.id, moves: s.moves.length, kind: s.status.kind }; });
          if ((res as any).afterGo.moves !== i + 1) res.faults.push(`after "Let's go!" the level stood at ${(res as any).afterGo.moves} moves`);
          log(`L${nn(level.number)}: reopened mid-level, "Let's go!" closed at touch ${touches}; playing on from move ${i + 2} by taps`);
          if (r) (r as any).closeMidLevel = res;
          r?.shots.push(await look(level.number, 'reopened-mid-level'));
          await player.setup?.(taps);
        }
      }
      return { fault: null as TapFault | null, made, closedAtWin, winAt, wonAtMove };
    } catch (e) {
      if (!(e instanceof TapFault)) throw e;
      return { fault: e, made, closedAtWin, winAt, wonAtMove };
    }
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
            openTap = Date.now();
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
          // TEST ONLY (B5B8R): with close-reopen, the app is closed and opened again mid-level, and right after the win:
          // at the winning move itself on odd levels (in the celebration), on the "Solved!" card on even ones.
          const first = await playMoves(level, taps, r, { mid: !!cr, atWin: !!cr && level.number % 2 === 1 });
          const fault = first.fault;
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
          (r as any).wonAtMove = first.wonAtMove;
          const readEnd = () => page.evaluate((key) => {
            const s = (window as any).__riddle.getState();
            const label = Array.from(document.querySelectorAll('[aria-label$="of 3 stars"]')).map((e) => e.getAttribute('aria-label'));
            return { kind: s.status.kind, moves: s.moves.length, hints: s.hintsUsed, labels: label, saved: JSON.parse(localStorage.getItem(key) ?? '{"stars":{}}').stars };
          }, PROGRESS_KEY);
          const starsShown = (labels: (string | null)[]) => { const v = labels.map((l) => Number(l?.split(' ')[0])).filter((x: number) => !Number.isNaN(x)); return v.length ? Math.max(...v) : null; };
          if (!first.closedAtWin) {
            await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
            r.seconds.play = (Date.now() - playStart) / 1000;
            mem.where = `L${nn(level.number)} won, win card showing`;
            await sleep(2500);
            r.shots.push(await look(level.number, 'win-card'));
            (r as any).winCardText = await page.evaluate(() => (document.querySelector('[role=dialog]') as HTMLElement | null)?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 600) ?? null);
            const end2 = await readEnd();
            r.won = end2.kind === 'won';
            r.wonByTaps = r.won && !r.finishedByHook && r.movesByTaps === level.moves.length;
            r.stars = starsShown(end2.labels);
            r.savedStars = end2.saved?.[level.id] ?? null;
            if (cr && !r.finishedByHook) {
              mem.where = `L${nn(level.number)} closed on the win card`;
              (r as any).closeAfterWin = await cr.afterWin(level.id, level.number, 'on the "Solved!" card', settingsWant, Date.now() - first.winAt);
            }
          } else {
            r.seconds.play = (Date.now() - playStart) / 1000;
            const cw = (r as any).closeAfterWin;
            r.won = first.wonAtMove;
            r.wonByTaps = r.won && !r.finishedByHook && r.movesByTaps === level.moves.length;
            r.savedStars = cw?.after?.local?.stars?.[level.id] ?? null;
          }
          if (cr && (r as any).closeAfterWin) {
            // The level opened again from the map by a touch on its card, and won again by taps: the win card then stays up for "Next level".
            mem.where = `L${nn(level.number)} opened again from the map`;
            onWinCardOf = 0;
            try {
              r.shots.push(await look(level.number, 'map-after-close'));
              const openedBy = await openFromMap(level);
              const goTouches = await goByTouch(level, 'level opened again from the map');
              await page.evaluate(() => { const k = (window as any).__lookClicks; if (k) { k.seq.length = 0; k.clicks.length = 0; } return true; }).catch(() => undefined);
              const at = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { moves: s.moves.length, kind: s.status.kind }; });
              const again = await playMoves(level, new AppTaps(page, level), null, { mid: false, atWin: false });
              if (again.fault) {
                log(`L${nn(level.number)}: replay from the map: tap fault at step ${again.fault.step} (${again.fault.kind}): ${again.fault.detail}`);
                r.shots.push(await shot(`L${nn(level.number)}-replay-fault-step-${again.fault.step}`));
                await finishByHook(page, level);
              }
              await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 90_000 });
              await sleep(2500);
              r.shots.push(await look(level.number, 'win-card-replay'));
              const end3 = await readEnd();
              (r as any).replayFromMap = { openedBy, goTouches, startedAt: at, made: again.made, of: level.moves.length, fault: again.fault ? { kind: again.fault.kind, step: again.fault.step, detail: again.fault.detail } : null, wonByTaps: !again.fault && again.made === level.moves.length && end3.kind === 'won', kind: end3.kind, stars: starsShown(end3.labels), saved: end3.saved?.[level.id] ?? null };
              log(`L${nn(level.number)}: opened again from the map (${openedBy}), "Let's go!" at touch ${goTouches}, started at ${JSON.stringify(at)}; ${(r as any).replayFromMap.wonByTaps ? 'won again by taps' : 'NOT won again by taps alone'}; stars ${(r as any).replayFromMap.stars} (saved ${(r as any).replayFromMap.saved})`);
              if (r.stars === null) r.stars = (r as any).replayFromMap.stars;
              r.savedStars = (r as any).replayFromMap.saved;
              onWinCardOf = level.number;
            } catch (e) {
              (r as any).replayError = String(e instanceof Error ? e.stack : e).slice(0, 900);
              log(`L${nn(level.number)}: replay from the map stopped: ${(r as any).replayError}`);
              r.shots.push(await shot(`L${nn(level.number)}-replay-error`));
            }
            closeLog[`L${nn(level.number)}`] = { mid: (r as any).closeMidLevel ?? null, win: (r as any).closeAfterWin ?? null, replay: (r as any).replayFromMap ?? (r as any).replayError ?? null };
            saveCloseLog();
          } else {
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
      r.pageErrors.push(...f.pageErrors);
      r.consoleErrors.push(...f.consoleErrors);
      r.outsideRequests.push(...f.outsideRequests);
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
  current = null;
  if (args['win-close-probe'] && backend instanceof AppiumBackend) {
    // TEST ONLY (B5B8R): the close just after a winning move, on fresh installs of two builds (win-close-probe.ts).
    const root = join(import.meta.dirname, '..', '..');
    const apps = String(args['probe-apps'] ?? 'merged=build/ios/Build/Products/Release-iphonesimulator/App.app+launch=build/ios-launch/App.app')
      .split('+')
      .map((x) => { const [name, path] = x.split('='); return { name, path: resolve(root, path) }; });
    const delays = String(args.delays ?? '0+150+400+1000+3000').split('+').map(Number);
    // TEST ONLY (AhX7Q): "app/kind/delay+..." with kind first, later or replay.
    const kinds = { first: 'first win', later: 'later win', replay: 'replay' } as const;
    const trials = args['probe-trials']
      ? String(args['probe-trials']).split('+').map((x) => { const [app, kind, delay] = x.split('/'); return { app, kind: kinds[kind as keyof typeof kinds], delay: Number(delay) }; })
      : undefined;
    try {
      await winCloseProbe({ page, backend, log, out, udid: args.udid, bundleId, apps, delays, trials, waitIdle, waitMap, look });
    } catch (e) {
      log(`win-close probe stopped: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`);
    }
  }
  if (args['undo-plan']) {
    // TEST ONLY (FKnPZ): what is heard after Undo and Restart, in two builds (undo-sounds-probe.ts).
    const root = join(import.meta.dirname, '..', '..');
    const apps = String(args['probe-apps'] ?? 'fixed=build/ios/Build/Products/Release-iphonesimulator/App.app+control=build/ios-launch/App.app')
      .split('+')
      .map((x) => { const [name, path] = x.split('='); return { name, path: resolve(root, path) }; });
    try {
      await undoSoundsProbe({ page, backend: backend as AppiumBackend, local: !(backend instanceof AppiumBackend), log, out, udid: args.udid, bundleId, apps, plan: String(args['undo-plan']), waitIdle, waitCameraStill, makeTaps: (level) => new AppTaps(page, level), shot });
    } catch (e) {
      log(`undo-sounds probe stopped: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`);
    }
  }
  if (cr) {
    try {
      closeLog.lastLook = await cr.finalSettingsLook(settingsWant);
    } catch (e) {
      log(`close-reopen last look failed: ${String(e).slice(0, 400)}`);
      closeLog.lastLookError = String(e).slice(0, 400);
    }
    const all = results as any[];
    const mid = all.filter((r) => r.closeMidLevel);
    const win = all.filter((r) => r.closeAfterWin);
    const rep = all.filter((r) => r.replayFromMap);
    const winAtMove = win.filter((r) => /at the winning move/.test(r.closeAfterWin.when));
    closeLog.summary = {
      midLevel: { closed: mid.length, allCameBack: mid.filter((r) => r.closeMidLevel.faults.length === 0).length },
      afterWin: { closed: win.length, atWinningMove: winAtMove.length, solvedCardAlreadyUp: winAtMove.filter((r) => r.closeAfterWin.solvedCardUpAtClose).length, allCameBack: win.filter((r) => r.closeAfterWin.faults.length === 0).length },
      replayFromMap: { played: rep.length, wonByTaps: rep.filter((r) => r.replayFromMap.wonByTaps).length },
      faults: all.flatMap((r) => [...(r.closeMidLevel?.faults ?? []).map((f: string) => `L${r.level} mid: ${f}`), ...(r.closeAfterWin?.faults ?? []).map((f: string) => `L${r.level} win: ${f}`)]),
    };
    saveCloseLog();
    log(`close-reopen summary: ${JSON.stringify(closeLog.summary).slice(0, 3000)}`);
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
