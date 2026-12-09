/**
 * TEST ONLY (branch test/undo-sounds-webkit-FKnPZ, never for merging). Does #224 silence a taken-back move's sounds
 * after Undo and Restart in Safari's engine? The Chrome check (task NgoeA) heard it in Chromium; this plays the same
 * cases inside the app's web view (WKWebView) in Apple's simulator, for two builds in turn: "fixed" (claude/first-update
 * at 4402ee9 with #224 merged) and "control" (4402ee9 alone), each with the same listening meter (sound-meter.ts).
 *
 * Parts, each run on a build as the plan says (--undo-plan "app:part[:levels]+..."):
 * - losses: every loss case of e2e/loss-paths.ts (allLossCases) of the levels named, taken back four ways: Undo by
 *   touch at once after the losing move ("early"), 0.8 s after it ("mid"), from the "Oh no!" card ("card"), and
 *   Restart by touch ("restart"). The moves before are made through the debug hook, the losing move too; the
 *   take-back is a real touch through XCTest, so the browser's own event is what the fix reads.
 * - l8: level 8, flask 0 poured into 1 (hook), then the empty flask tipped by a real touch and Undo or Restart
 *   touched 0, 150 or 350 ms after the finger lifted (one chain of touches where the simulator takes one).
 * - wins: a level played to one move short (hook), its last move taken back by an Undo touch and made again, then
 *   the winning move: the fanfare must be heard.
 * - music: level 5 with the music on, its loss taken back "mid" and by Restart: the music must play on.
 *
 * Every case keeps the meter's bursts of sound from 0.08 s after the take-back (the fix's fade is 0.03 s), each with
 * the sounds whose span covers it, and whether each of those was started before the take-back.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { allLossCases, PIECES_GOING_BACK } from '../loss-paths';
import { Taps } from '../taps/harness';
import type { AppiumBackend } from './backends';
import { sleep, type FakePage, type Point } from './fake-page';

const sh = (cmd: string, timeout = 600_000) =>
  new Promise<string>((done, fail) =>
    execFile('/bin/sh', ['-c', cmd], { timeout, maxBuffer: 16 << 20 }, (err, stdout, stderr) => (err ? fail(new Error(`${cmd}: ${err.message} ${String(stderr).slice(0, 400)}`)) : done(String(stdout)))),
  );

const SETTINGS_KEY = 'riddle-games:settings:v1';
const PROGRESS_KEY = 'riddle-games:progress:v1';
const LEVEL_KEY = 'riddle-games:level:v1';
/** Heard from this long after the take-back: the fix fades a cut sound out in 0.03 s. */
const AFTER_S = 0.08;
/** rms, about -50 dBFS: well under the quietest game sound. */
const THRESH = 0.003;
/** Notes of the music, by the function that starts them (music/engine.ts, MusicEngine.source). */
const MUSIC = /(^|<)source\b/;

interface Ctx {
  page: FakePage;
  backend: AppiumBackend;
  /** A local try in Chromium: no installs, the page reloaded instead. */
  local?: boolean;
  log(s: string): void;
  out: string;
  udid: string;
  bundleId: string;
  apps: { name: string; path: string }[];
  plan: string;
  waitIdle(page: FakePage, timeout?: number): Promise<void>;
  waitCameraStill(page: FakePage, quietMs?: number, timeout?: number): Promise<void>;
  makeTaps(level: LevelCase): Taps;
  shot(name: string): Promise<string>;
}

interface Explainer {
  name: string;
  ev: string;
  /** Seconds from the take-back to the moment it was asked for, on the sound clock. */
  asked: number;
  /** Asked for before the take-back (by order of starts, not clock). */
  before: boolean;
  heard: boolean;
}
interface Burst {
  from: number;
  to: number;
  peak: number;
  by: Explainer[];
}

/** In the page: bursts of sound between `from` and `to` on the sound clock, relative to `origin`, each with the sounds that cover it. */
const HEARD = ([from, to, origin, seq, th, music]: [number, number, number, number, number, string]) => {
  const isMusic = new RegExp(music);
  const q = (window as any).__qa;
  const out: any[] = [];
  let cur: any = null;
  for (const [t, r, p] of q.blocks as number[][]) {
    if (t < from || t > to) continue;
    if (r > th) {
      if (cur && t - cur.to < 0.02) {
        cur.to = t + 0.003;
        cur.peak = Math.max(cur.peak, p);
      } else {
        cur = { from: t, to: t + 0.003, peak: p };
        out.push(cur);
      }
    }
  }
  const endOf = (r: any) => {
    let end = r.natural;
    for (const [calledAt, when] of r.stops) if (calledAt < end) end = Math.max(when, calledAt);
    return end;
  };
  for (const b of out) {
    // Every sound that covers it, but of the music's many notes only the last few.
    const all = q.recs.filter((r: any) => r.when <= b.to && endOf(r) >= b.from);
    b.by = [...all.filter((r: any) => !isMusic.test(r.name)).slice(-12), ...all.filter((r: any) => isMusic.test(r.name)).slice(-3)]
      .map((r: any) => ({ name: r.name, ev: r.ev, asked: +(r.clock - origin).toFixed(3), before: r.seq < seq, heard: r.heard }));
    b.from = +(b.from - origin).toFixed(3);
    b.to = +(b.to - origin).toFixed(3);
    b.peak = +b.peak.toFixed(4);
  }
  return out;
};

/** What a burst heard after the take-back is: the taken-back move's (a fault), allowed, or something else to look at. */
function judge(levelId: string, b: Burst, musicOn: boolean, takeBackEvent: string): { kind: 'taken-back' | 'allowed' | 'other' | 'unexplained'; why: string } {
  const back = PIECES_GOING_BACK[levelId];
  // The take-back's own touch may ask for a sound (the Undo button's click): the fix keeps those, as it should.
  const own = (e: Explainer) => !!takeBackEvent && e.ev === takeBackEvent && e.asked >= -0.05 && e.asked <= 0.05;
  const live = b.by.filter((e) => e.heard && !own(e));
  if (!live.length) return { kind: 'unexplained', why: 'no started sound covers it' };
  const ok = (e: Explainer) => (musicOn && MUSIC.test(e.name)) || (!e.before && !!back?.test(e.name)) || (!e.before && /bloom/i.test(e.name));
  const old = live.filter((e) => e.before && !(musicOn && MUSIC.test(e.name)));
  if (old.length) return { kind: 'taken-back', why: old.map((e) => `${e.name}${e.ev ? `[${e.ev}]` : ''}@${e.asked}`).join(', ') };
  if (live.every(ok)) return { kind: 'allowed', why: live.map((e) => e.name).join(', ') };
  return { kind: 'other', why: live.filter((e) => !ok(e)).map((e) => `${e.name}${e.ev ? `[${e.ev}]` : ''}@${e.asked}`).join(', ') };
}

export async function undoSoundsProbe(c: Ctx) {
  const { page, backend, log } = c;
  const found: any = { started: new Date().toISOString(), plan: c.plan, about: [], parts: [] };
  const file = join(c.out, 'undo-sounds-probe.json');
  const save = () => writeFileSync(file, JSON.stringify(found, null, 1));
  const cases = await allLossCases();
  let installed = '';
  let musicNow: boolean | null = null;
  /** TEST ONLY (8kKF7): frames a second for the part under way (the fifth field of a plan step; 6 as before). */
  let fpsWant = 6;
  let fpsNow = 6;
  const done: Record<string, Set<string>> = {};

  const about = async (when: string) => {
    const a = await page.evaluate(() => (window as any).__qa?.about?.() ?? null).catch((e) => ({ error: String(e).slice(0, 300) }));
    found.about.push({ when, app: installed, ...a });
    log(`undo-sounds: sound engine ${when} (${installed}): ${JSON.stringify(a).slice(0, 900)}`);
    return a as any;
  };

  /** A fresh install of the build, the frame cap and SD of the full plays, all levels open, music as asked. */
  const install = async (app: { name: string; path: string }, music: boolean) => {
    if (c.local) {
      installed = app.name;
      musicNow = null;
      await setMusic(music);
      return;
    }
    await backend.terminate(c.bundleId).catch(() => undefined);
    await sh(`xcrun simctl uninstall ${c.udid} ${c.bundleId}`, 120_000).catch((e) => log(`uninstall: ${e}`));
    await sh(`xcrun simctl install ${c.udid} '${app.path}'`, 300_000);
    await backend.activate(c.bundleId);
    await sleep(5000);
    await backend.toWebview(300_000);
    installed = app.name;
    musicNow = null;
    await setMusic(music);
  };
  const setMusic = async (music: boolean) => {
    if (musicNow === music && fpsNow === fpsWant) return;
    const stars = Object.fromEntries(LEVELS.map((l) => [l.id, 3]));
    await page.evaluate(
      ([sk, pk, lk, s, m, f]) => {
        localStorage.setItem('app-test:fps', String(f));
        let set: any = {};
        try {
          set = JSON.parse(localStorage.getItem(sk) || '{}');
        } catch {
          set = {};
        }
        localStorage.setItem(sk, JSON.stringify({ ...set, quality: 'low', music: m }));
        const now = JSON.parse(localStorage.getItem(pk) ?? '{"stars":{}}');
        localStorage.setItem(pk, JSON.stringify({ ...now, stars: { ...s, ...(now.stars ?? {}) } }));
        localStorage.setItem(lk, '');
        history.replaceState(null, '', location.pathname);
        return true;
      },
      [SETTINGS_KEY, PROGRESS_KEY, LEVEL_KEY, stars, music, fpsWant] as const,
    );
    await backend.exec('() => { setTimeout(() => location.reload(), 50); return true; }');
    await sleep(4000);
    if (!c.local) await backend.toWebview(300_000);
    await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]'), undefined, { timeout: 240_000 });
    await sleep(1500);
    musicNow = music;
    fpsNow = fpsWant;
    lastOpened = '';
  };

  let lastOpened = '';
  /** Opens a level by its address (as the Chrome check did), "Let's go!" by touch, and waits for the scene. */
  const open = async (level: LevelCase) => {
    if (lastOpened === level.id) {
      await page.evaluate(() => { location.hash = '#/'; return true; });
      await sleep(2500);
    }
    await page.evaluate((id) => { location.hash = `#/level/${id}`; return true; }, level.id);
    await page.waitForFunction((id) => (window as any).__riddle?.getState?.().level.id === id, level.id, { timeout: 120_000 });
    lastOpened = level.id;
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await sleep(1200);
    for (let i = 0; i < 3 && (await go.isVisible()); i++) {
      await go.tap();
      await sleep(2500);
    }
    await page.waitForFunction(() => (window as any).__taps?.ready?.() !== false, undefined, { timeout: 120_000 });
    await page.waitForFunction(() => !!(window as any).__qaReady, undefined, { timeout: 30_000 }).catch(() => about('NOT READY 30 s after "Let\'s go!"'));
    await c.waitCameraStill(page).catch((e) => log(`camera: ${String(e).slice(0, 120)}`));
    await c.waitIdle(page);
    // Marks of every move and every take-back of this session, in the page.
    await page.evaluate(() => {
      const store = (window as any).__riddle;
      if (store.__qaWatched) return true;
      store.__qaWatched = true;
      store.subscribe((now: any, was: any) => {
        if (now.moves.length < was.moves.length || now.resetCount !== was.resetCount) (window as any).__qa.mark('takeback', { moves: now.moves.length });
        else if (now.moves.length > was.moves.length) (window as any).__qa.mark('move', { moves: now.moves.length });
      });
      return true;
    });
  };

  const settle = async (quietMs = 1500, most = 20000) => {
    const start = Date.now();
    while (Date.now() - start < most) {
      const q = await page.evaluate((ms) => {
        const qa = (window as any).__qa;
        const now = qa.clock();
        const recent = (qa.blocks as number[][]).filter(([t]) => t > now - ms / 1000);
        return recent.length > 10 && recent.every(([, r]) => r < 0.003);
      }, quietMs);
      if (q) return true;
      await sleep(250);
    }
    return false;
  };
  const playByHook = async (move: unknown) => {
    const n = await page.evaluate((m) => {
      const s = (window as any).__riddle.getState();
      const was = s.moves.length;
      s.play(m);
      return (window as any).__riddle.getState().moves.length > was ? was + 1 : -1;
    }, move);
    if (n < 0) throw new Error(`move ${JSON.stringify(move)} was not taken`);
    await page.waitForFunction((k) => {
      const s = (window as any).__riddle.getState();
      return s.moves.length >= k && (s.status.kind !== 'playing' || !s.busy);
    }, n, { timeout: 60_000 });
  };
  /** The box of a button by its name, as a finger finds it: shown, on top at its middle; the last such one. */
  const buttonBox = (name: string, inCard: boolean) =>
    page.evaluate(
      ([want, card]) => {
        const norm = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
        const all = Array.from(document.querySelectorAll('button')).filter((b) => (norm(b.getAttribute('aria-label')) || norm(b.textContent)) === want);
        const shown = all.filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !(card && b.hasAttribute('aria-label'));
        });
        const onTop = shown.filter((b) => {
          const r = b.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!top && (top === b || b.contains(top));
        });
        // On top at its middle if one is; else the last one shown (a disabled button can read as under its parent).
        const b = onTop[onTop.length - 1] ?? shown[shown.length - 1];
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, disabled: (b as HTMLButtonElement).disabled, onTop: onTop.length > 0 };
      },
      [name, inCard] as const,
    );
  const marksCount = () => page.evaluate(() => (window as any).__qa.marks.length as number);
  const waitMark = async (kind: string, after: number, timeout = 15_000) => {
    await page.waitForFunction(([k, n]) => (window as any).__qa.marks.slice(n).some((m: any) => m.kind === k), [kind, after] as const, { timeout });
    return page.evaluate(([k, n]) => (window as any).__qa.marks.slice(n).filter((m: any) => m.kind === k)[0], [kind, after] as const);
  };
  const heard = (from: number, to: number, origin: number, seq: number) => page.evaluate(HEARD as any, [from, to, origin, seq, THRESH, MUSIC.source]) as Promise<Burst[]>;
  const loudest = (from: number, to: number) =>
    page.evaluate(([a, b]) => Math.max(0, ...((window as any).__qa.blocks as number[][]).filter(([t]) => t >= a && t <= b).map(([, r]) => r)), [from, to] as const);
  const recsSince = (seq: number, origin: number) =>
    page.evaluate(
      ([n, o]) =>
        (window as any).__qa.recs.slice(n).map((r: any) => ({ name: r.name, ev: r.ev, asked: +(r.clock - o).toFixed(3), due: +(r.when - o).toFixed(3), heard: r.heard, freq: r.freq, wave: r.wave, stops: r.stops.map(([a, w]: number[]) => [+(a - o).toFixed(3), +(w - o).toFixed(3)]) })),
      [seq, origin] as const,
    );

  /** The meter checked on this engine: a tone of 0.3 s, 0.1 s from now, must show where it was asked for. */
  const calibrate = async () => {
    const r = await page.evaluate(() => {
      const q = (window as any).__qa;
      const c = q.engines[0] as AudioContext;
      if (!c) return null;
      const now = c.currentTime;
      const o = c.createOscillator();
      const g = c.createGain();
      g.gain.value = 0.05;
      o.connect(g);
      g.connect(c.destination);
      o.start(now + 0.1);
      o.stop(now + 0.4);
      return { now, state: c.state };
    });
    if (!r) return { error: 'no sound engine yet' };
    const wall = Date.now();
    await sleep(2500);
    const clock = await page.evaluate(() => (window as any).__qa.clock() as number);
    const bursts = await heard(r.now, r.now + 2, r.now, 1e9);
    const res = { state: r.state, clockMovedS: +(clock - r.now).toFixed(3), wallS: +((Date.now() - wall) / 1000).toFixed(3), bursts: bursts.map((b) => ({ from: b.from, to: b.to, peak: b.peak })) };
    return res;
  };

  const part = async (appName: string, kind: string, levelSpec: string, reps = 1, fps = 6) => {
    const app = c.apps.find((a) => a.name === appName);
    if (!app) throw new Error(`no build named ${appName}`);
    fpsWant = fps;
    const music = kind === 'music' || kind === 'moonm';
    if (installed !== app.name) await install(app, music);
    else await setMusic(music);
    const p: any = { app: app.name, kind, levels: levelSpec, fps, trials: [], started: new Date().toISOString() };
    found.parts.push(p);
    save();
    const key = `${app.name}:${kind}`;
    done[key] ??= new Set();
    const want = (id: string, n: number) =>
      levelSpec === 'all' || !levelSpec ? true : levelSpec === 'rest' ? !done[key].has(id) : levelSpec.split(',').map(Number).includes(n);

    if (kind === 'losses' || kind === 'music' || kind === 'instant') {
      const list = kind === 'music' ? cases.filter((x) => x.level.number === Number(levelSpec || 5) && !x.kind) : cases.filter((x) => want(x.level.id, x.level.number));
      for (const { level, path, kind: lossKind } of list) {
        const t: any = { level: level.number, id: level.id, loss: lossKind ?? 'loss', results: [] };
        let end = 400;
        p.trials.push(t);
        const t0 = Date.now();
        try {
          await open(level);
          if (!found.calibration?.[app.name]) {
            found.calibration ??= {};
            found.calibration[app.name] = { about: await about('after the first "Let\'s go!" touch'), tone: await calibrate() };
            log(`undo-sounds: meter check on ${app.name}: ${JSON.stringify(found.calibration[app.name].tone)}`);
          }
          const before = path.slice(0, -1);
          /** The level at the moves before the loss (as the Chrome check: by moves when few, else set at once). */
          const setUp = async () => {
            const st = await page.evaluate(() => { const s = (window as any).__riddle.getState(); return { n: s.moves.length as number, kind: s.status.kind as string }; });
            if (st.n === before.length && st.kind === 'playing') return;
            if (st.n !== 0) {
              await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
              await sleep(2000);
              await c.waitIdle(page);
            }
            if (before.length <= 4) for (const m of before) await playByHook(m);
            else
              await page.evaluate((moves) => {
                const store = (window as any).__riddle;
                const rules = store.getState().level.rules;
                const history = [rules.initialState];
                for (const m of moves) history.push(rules.apply(history[history.length - 1], m));
                store.setState({ history, moves, future: [], status: rules.status(history[history.length - 1]), hint: null });
                return true;
              }, before);
          };
          await setUp();
          await settle();
          if (music) {
            // The music must be playing before the loss.
            await page.waitForFunction((re) => (window as any).__qa.recs.some((r: any) => new RegExp(re).test(r.name) && r.heard), MUSIC.source, { timeout: 60_000 }).catch(() => log(`L${level.number}: no music note seen within 60 s`));
          }
          const losing = path[path.length - 1];
          end = await page.evaluate(() => ((window as any).__riddle.getState().level.endDelayMs ?? 400) as number);
          // "instant": the losing move is made in the very touch that takes it back, as the finger comes down on Undo or
          // Restart (pointerdown), and the take-back follows with that touch's click: the loss is taken back within a
          // tenth of a second or so, as fast as a person can, whatever a touch call costs on this Mac.
          const modes = music ? ['mid', 'restart', 'mid', 'restart'] : kind === 'instant' ? Array.from({ length: reps }, () => ['instant', 'instant-restart']).flat() : ['early', 'mid', 'card', 'restart'];
          for (const mode of modes) {
            const r: any = { mode };
            t.results.push(r);
            try {
              await page.evaluate((e) => { (window as any).__riddle.getState().level.endDelayMs = e; return true; }, mode === 'card' ? end : end + 20000);
              await setUp();
              if (!music) await settle();
              else await sleep(1500);
              let box: any = null;
              const instant = mode.startsWith('instant');
              if (mode !== 'card') box = await buttonBox(mode === 'restart' || mode === 'instant-restart' ? 'Restart' : 'Undo', false);
              const m0 = await marksCount();
              let loss: { clock: number; seq: number; kind: string; ev?: string };
              if (instant) {
                await page.evaluate((mv) => {
                  const w = window as any;
                  w.__qaLoss = null;
                  const go = (e: Event) => {
                    if (w.__qaLoss) return;
                    const q = w.__qa;
                    q.mark('loss');
                    const clock = q.clock();
                    const seq = q.recs.length;
                    w.__riddle.getState().play(mv);
                    w.__qaLoss = { clock, seq, kind: w.__riddle.getState().status.kind, ev: e.type };
                    window.removeEventListener('pointerdown', go, true);
                    window.removeEventListener('touchstart', go, true);
                  };
                  window.addEventListener('pointerdown', go, true);
                  window.addEventListener('touchstart', go, true);
                  return true;
                }, losing);
                if (!box) throw new Error('no button to touch');
                await backend.tap(box.x + box.width / 2, box.y + box.height / 2);
                await page.waitForFunction(() => !!(window as any).__qaLoss, undefined, { timeout: 15_000 });
                loss = await page.evaluate(() => (window as any).__qaLoss);
                r.lossEvent = loss.ev;
              } else
                loss = await page.evaluate((mv) => {
                  const q = (window as any).__qa;
                  q.mark('loss');
                  (window as any).__riddle.getState().play(mv);
                  return { clock: q.clock() as number, seq: q.recs.length as number, kind: (window as any).__riddle.getState().status.kind as string };
                }, losing);
              r.lossStatus = loss.kind;
              if (mode === 'card') {
                await page.waitForFunction(() => Array.from(document.querySelectorAll('[role=dialog],[role=alertdialog],dialog')).some((d) => /Oh no!/.test(d.textContent ?? '') && d.getBoundingClientRect().width > 0), undefined, { timeout: 60_000 });
                await sleep(300);
                box = (await buttonBox('Undo', true)) ?? (await buttonBox('Restart', true));
                r.cardButton = box ? 'found' : 'none';
              } else if (mode === 'mid') await sleep(800);
              if (!box) throw new Error(`no ${mode === 'restart' ? 'Restart' : 'Undo'} button to touch`);
              if (!instant) await backend.tap(box.x + box.width / 2, box.y + box.height / 2);
              const tb = await waitMark('takeback', m0);
              if (tb.seq < loss.seq || tb.clock < loss.clock) throw new Error('the take-back came before the loss');
              await sleep(3500);
              r.takeBackAfterLossS = +(tb.clock - loss.clock).toFixed(3);
              r.takeBackEvent = tb.ev;
              r.lossLoudest = +(await loudest(loss.clock, tb.clock)).toFixed(4);
              r.lossSounds = (await recsSince(loss.seq, tb.clock)).filter((x: any) => x.asked < 0.001).map((x: any) => `${x.name}${x.heard ? '' : ' (unheard)'}@${x.asked}`).slice(0, 12);
              const bursts = await heard(tb.clock + AFTER_S, tb.clock + 3.2, tb.clock, tb.seq);
              r.bursts = bursts.map((b) => ({ ...b, judged: judge(level.id, b, music, tb.ev) }));
              r.stray = r.bursts.filter((b: any) => b.judged.kind === 'taken-back').length;
              r.other = r.bursts.filter((b: any) => b.judged.kind === 'other' || b.judged.kind === 'unexplained').length;
              if (music) {
                const after = await recsSince(tb.seq, tb.clock);
                r.musicNotesAfter = after.filter((x: any) => MUSIC.test(x.name)).length;
                r.musicNotesHeardAfter = after.filter((x: any) => MUSIC.test(x.name) && x.heard).length;
                r.loudAfter = +(await loudest(tb.clock + 0.5, tb.clock + 3.2)).toFixed(4);
              }
              r.status = await page.evaluate(() => (window as any).__riddle.getState().status.kind);
              r.movesAfter = await page.evaluate(() => (window as any).__riddle.getState().moves.length);
              log(
                `undo-sounds ${app.name} L${level.number}${lossKind ? ` (${lossKind})` : ''} ${mode}: take-back ${r.takeBackAfterLossS} s after the loss (event ${tb.ev || 'none'}), loss peak ${r.lossLoudest}; after +${AFTER_S}s: ${r.bursts.length} bursts, ${r.stray} of the taken-back move${r.stray ? ` [${r.bursts.filter((b: any) => b.judged.kind === 'taken-back').map((b: any) => `${b.from}-${b.to}s ${b.judged.why}`).join('; ')}]` : ''}, ${r.other} other${r.other ? ` [${r.bursts.filter((b: any) => b.judged.kind !== 'taken-back' && b.judged.kind !== 'allowed').map((b: any) => `${b.from}-${b.to}s ${b.judged.why}`).join('; ')}]` : ''}${music ? `; music notes after: ${r.musicNotesHeardAfter} heard of ${r.musicNotesAfter}, loudest ${r.loudAfter}` : ''}`,
              );
            } catch (e) {
              r.error = String(e instanceof Error ? e.message : e).slice(0, 500);
              log(`undo-sounds ${app.name} L${level.number} ${mode}: ERROR ${r.error}`);
              await page.evaluate(() => { const s = (window as any).__riddle?.getState?.(); if (s && s.moves.length) s.restart(); return true; }).catch(() => undefined);
              await sleep(1500);
            }
            save();
          }
          if (!music) {
            // A new move, once all is settled, is heard.
            await settle();
            const m = before.length ? before[0] : losing;
            const s0 = await page.evaluate(() => ({ clock: (window as any).__qa.clock() as number, seq: (window as any).__qa.recs.length as number }));
            await playByHook(m).catch((e) => (t.newMoveError = String(e).slice(0, 200)));
            await sleep(2500);
            const recs = await recsSince(s0.seq, s0.clock);
            t.newMove = { sounds: recs.map((x: any) => `${x.name}${x.heard ? '' : ' (unheard)'}`).slice(0, 10), heardBursts: (await heard(s0.clock, s0.clock + 5, s0.clock, s0.seq)).length };
          }
          done[key].add(level.id);
          // The level's own end delay back, for whatever plays it next in this sitting (the wins part).
          await page.evaluate((e) => { (window as any).__riddle.getState().level.endDelayMs = e; return true; }, end);
        } catch (e) {
          t.error = String(e instanceof Error ? e.message : e).slice(0, 500);
          log(`undo-sounds ${app.name} L${level.number}: ERROR ${t.error}`);
          await c.shot(`undo-${app.name}-L${String(level.number).padStart(2, '0')}-error`).catch(() => undefined);
        }
        t.seconds = Math.round((Date.now() - t0) / 1000);
        save();
      }
    }

    if (kind === 'l8' || kind === 'l8x') {
      const level = LEVELS.find((l) => l.id === 'three-jugs')!;
      const reps = Number(levelSpec || 2);
      await open(level);
      const taps = c.makeTaps(level);
      for (let rep = 0; rep < reps; rep++)
        for (const action of ['Undo', 'Restart'] as const)
          for (const gapMs of [0, 150, 350]) {
            const t: any = { action, gapMs, rep };
            p.trials.push(t);
            try {
              const n = await page.evaluate(() => (window as any).__riddle.getState().moves.length);
              if (n) {
                await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
                await sleep(2000);
              }
              await c.waitIdle(page);
              await playByHook({ from: 0, to: 1 });
              await c.waitIdle(page);
              await c.waitCameraStill(page).catch(() => undefined);
              await settle();
              const flask = await taps.targetNear([1.95, 0.36, 0], { handler: 'onClick', within: 0.5 });
              if (!flask) throw new Error('no empty flask that listens near [1.95, 0.36, 0]');
              const empty: Point = taps.middleOf(flask);
              const box = await buttonBox(action, false);
              if (!box) throw new Error(`no ${action} button`);
              const m0 = await marksCount();
              const s0 = await page.evaluate(() => ({ clock: (window as any).__qa.clock() as number, seq: (window as any).__qa.recs.length as number }));
              if (kind === 'l8x') {
                // The tip by a real touch; the take-back by the button's own click() from script, `gapMs` after the
                // tip's lift (pointerup, where the scene plans the drop): exact times that one touch call after
                // another can't give on this Mac. The click is no touch: it is the button's click event all the same.
                await page.evaluate(([name, gap]) => {
                  const w = window as any;
                  w.__qaClickAt = null;
                  const go = () => {
                    window.removeEventListener('pointerup', go, true);
                    setTimeout(() => {
                      const b = Array.from(document.querySelectorAll('button')).filter((x) => (x.getAttribute('aria-label') || x.textContent || '').replace(/\s+/g, ' ').trim() === name && x.getBoundingClientRect().width > 0).pop();
                      w.__qaClickAt = w.__qa.clock();
                      b?.click();
                    }, gap);
                  };
                  window.addEventListener('pointerup', go, true);
                  return true;
                }, [action, gapMs] as const);
                await backend.tap(empty.x, empty.y);
                t.how = `real touch on the flask; ${action}.click() by script ${gapMs} ms after its lift`;
              } else t.how = await backend.tapChain([empty, { x: box.x + box.width / 2, y: box.y + box.height / 2 }], [gapMs]);
              const tb = await waitMark('takeback', m0);
              await sleep(3000);
              const marks = await page.evaluate((k) => (window as any).__qa.marks.slice(k), m0);
              t.marks = marks.map((m: any) => `${m.kind}@${(m.clock - tb.clock).toFixed(3)}`);
              t.takeBackEvent = tb.ev;
              t.recs = await recsSince(s0.seq, tb.clock);
              // The tip is no move: it asks for its drop at once, due most of a second later (plip<onTap).
              const asked = t.recs.filter((x: any) => /(^|<)plip\b/.test(x.name) && x.asked <= 0);
              t.tipSeen = asked.length > 0;
              t.tipToTakeBackS = asked.length ? +(-Math.min(...asked.map((x: any) => x.asked))).toFixed(3) : null;
              t.movesAfter = await page.evaluate(() => (window as any).__riddle.getState().moves.length);
              const bursts = await heard(tb.clock + AFTER_S, tb.clock + 2.8, tb.clock, tb.seq);
              t.bursts = bursts.map((b) => ({ ...b, judged: judge(level.id, b, false, tb.ev) }));
              t.stray = t.bursts.filter((b: any) => b.judged.kind === 'taken-back').length;
              t.other = t.bursts.filter((b: any) => b.judged.kind === 'other' || b.judged.kind === 'unexplained').length;
              // The drop the tip planned: asked for at the tip, due later; when it was due, and whether it was cut before then.
              t.drop = t.recs.filter((x: any) => x.asked <= 0 && x.due > 0.05).map((x: any) => ({ name: x.name, due: x.due, heard: x.heard, cutAt: x.stops.length ? Math.min(...x.stops.map((s: number[]) => s[1])) : null }));
              log(
                `undo-sounds ${app.name} L8 tip, ${action} ${gapMs} ms after the lift (rep ${rep + 1}): ${t.tipSeen ? `tip seen, take-back ${t.tipToTakeBackS} s after it` : 'NO tip before the take-back'} (${String(t.how).slice(0, 40)}); planned drop ${JSON.stringify(t.drop)}; after +${AFTER_S}s: ${t.bursts.length} bursts, ${t.stray} of the taken-back move${t.stray ? ` [${t.bursts.filter((b: any) => b.judged.kind === 'taken-back').map((b: any) => `${b.from}-${b.to}s ${b.judged.why}`).join('; ')}]` : ''}, ${t.other} other${t.other ? ` [${t.bursts.filter((b: any) => b.judged.kind !== 'taken-back' && b.judged.kind !== 'allowed').map((b: any) => `${b.from}-${b.to}s ${b.judged.why}`).join('; ')}]` : ''}`,
              );
            } catch (e) {
              t.error = String(e instanceof Error ? e.message : e).slice(0, 500);
              log(`undo-sounds ${app.name} L8 ${action} ${gapMs}: ERROR ${t.error}`);
            }
            save();
          }
    }

    if (kind === 'moon' || kind === 'moonm') {
      // TEST ONLY (8kKF7): Moonbeam Mirrors (17) and Moonbeam Maze (26). The first turn (one that keeps the level
      // going) by the hook, the beam left to settle, then Undo or Restart by a real touch: the beam grows again from
      // the lantern. The crystal's ping (a 2637 Hz sine, moonSfx.ping) must not be heard after Undo (#240), and is
      // meant after Restart, with the flowers' blooms. "moonm": the same with the music on, which must play on.
      const PING = (x: any) => (x.freq === 2637 && x.wave === 'sine') || /(^|<)ping\b/.test(x.name);
      const BLOOM = (x: any) => ([784, 880, 988, 1175].includes(x.freq) && x.wave === 'triangle') || /(^|<)bloom\b/.test(x.name);
      for (const n of (levelSpec || '17,26').split(',').map(Number)) {
        const level = LEVELS.find((l) => l.number === n)!;
        try {
          await open(level);
          if (!found.calibration?.[`${app.name}@${fps}`]) {
            found.calibration ??= {};
            found.calibration[`${app.name}@${fps}`] = { about: await about('after the first "Let\'s go!" touch'), tone: await calibrate() };
            log(`undo-sounds: meter check on ${app.name} at ${fps} fps: ${JSON.stringify(found.calibration[`${app.name}@${fps}`].tone)}`);
          }
          for (let rep = 0; rep < reps; rep++)
            for (const action of ['Undo', 'Restart'] as const) {
              const t: any = { level: n, id: level.id, action, rep, fps, music };
              p.trials.push(t);
              try {
                const k = await page.evaluate(() => (window as any).__riddle.getState().moves.length as number);
                if (k) {
                  await page.evaluate(() => { (window as any).__riddle.getState().restart(); return true; });
                  await sleep(2500);
                }
                await c.waitIdle(page);
                if (!music) await settle();
                else await sleep(2000);
                const first = await page.evaluate(() => {
                  const r = (window as any).__riddle.getState().level.rules;
                  return r.legalMoves(r.initialState).find((m: unknown) => r.status(r.apply(r.initialState, m)).kind === 'playing');
                });
                if (!first) throw new Error('no first turn that keeps the level going');
                t.first = first;
                await playByHook(first);
                await c.waitIdle(page);
                if (!music) t.settled = await settle(1500, 20000);
                else await sleep(4000);
                const box = await buttonBox(action, false);
                if (!box) throw new Error(`no ${action} button`);
                const m0 = await marksCount();
                await backend.tap(box.x + box.width / 2, box.y + box.height / 2);
                const tb = await waitMark('takeback', m0);
                await sleep(3500);
                const own = (x: any) => x.ev === tb.ev && !!tb.ev && x.asked >= -0.05 && x.asked <= 0.05;
                const recs = (await recsSince(Math.max(0, tb.seq - 4), tb.clock)).filter((x: any) => x.asked >= -0.05);
                t.takeBackEvent = tb.ev;
                t.movesAfter = await page.evaluate(() => (window as any).__riddle.getState().moves.length);
                t.status = await page.evaluate(() => (window as any).__riddle.getState().status.kind);
                t.sounds = recs.map((x: any) => `${x.name}${x.freq ? `/${x.freq}${x.wave ? x.wave[0] : ''}` : ''}${x.heard ? '' : ' (unheard)'}@${x.asked}${own(x) ? ' (own)' : ''}`).slice(0, 40);
                const pings = recs.filter((x: any) => x.heard && PING(x) && !own(x));
                t.pings = pings.length;
                t.pingsAt = pings.map((x: any) => x.asked);
                t.blooms = recs.filter((x: any) => x.heard && BLOOM(x) && !own(x)).length;
                t.otherHeard = recs.filter((x: any) => x.heard && !own(x) && !PING(x) && !BLOOM(x)).length;
                const bursts = await heard(tb.clock + AFTER_S, tb.clock + 3.2, tb.clock, tb.seq);
                t.bursts = bursts.map((b) => ({ from: b.from, to: b.to, peak: b.peak }));
                if (music) t.loudAfter = +(await loudest(tb.clock + 0.5, tb.clock + 3.2)).toFixed(4);
                log(
                  `undo-sounds ${app.name} L${n} ${action} of the first turn (${fps} fps${music ? ', music on' : ''}, rep ${rep + 1}): event ${tb.ev || 'none'}, moves after ${t.movesAfter}; pings heard ${t.pings}${t.pings ? ` at ${t.pingsAt.join(',')} s` : ''}, blooms ${t.blooms}, other heard ${t.otherHeard}; ${t.bursts.length} bursts after +${AFTER_S}s${music ? `, loudest after +0.5 s ${t.loudAfter}` : ''}; sounds ${t.sounds.slice(0, 14).join(', ')}`,
                );
              } catch (e) {
                t.error = String(e instanceof Error ? e.message : e).slice(0, 500);
                log(`undo-sounds ${app.name} L${n} ${action}: ERROR ${t.error}`);
                await page.evaluate(() => { const s = (window as any).__riddle?.getState?.(); if (s && s.moves.length) s.restart(); return true; }).catch(() => undefined);
                await sleep(1500);
              }
              save();
            }
        } catch (e) {
          p.trials.push({ level: n, error: String(e instanceof Error ? e.message : e).slice(0, 500) });
          log(`undo-sounds ${app.name} L${n}: ERROR ${String(e).slice(0, 300)}`);
        }
      }
    }

    if (kind === 'wins') {
      for (const n of (levelSpec || '1,5,13').split(',').map(Number)) {
        const level = LEVELS.find((l) => l.number === n)!;
        const t: any = { level: n, id: level.id };
        p.trials.push(t);
        try {
          await open(level);
          const moves = level.moves;
          for (const m of moves.slice(0, -1)) await playByHook(m);
          if (moves.length > 1) {
            const box = await buttonBox('Undo', false);
            if (!box) throw new Error('no Undo button');
            const m0 = await marksCount();
            await backend.tap(box.x + box.width / 2, box.y + box.height / 2);
            await waitMark('takeback', m0);
            await sleep(800);
            await playByHook(moves[moves.length - 2]);
          }
          await settle();
          const s0 = await page.evaluate(() => ({ clock: (window as any).__qa.clock() as number, seq: (window as any).__qa.recs.length as number }));
          await page.evaluate((m) => { (window as any).__riddle.getState().play(m); return true; }, moves[moves.length - 1]);
          await page.waitForFunction(() => (window as any).__riddle.getState().status.kind === 'won', undefined, { timeout: 60_000 });
          await page.waitForFunction(() => Array.from(document.querySelectorAll('h1,h2,h3')).some((h) => /Solved!/.test(h.textContent ?? '') && h.getBoundingClientRect().width > 0), undefined, { timeout: 90_000 }).catch(() => (t.noCard = true));
          await sleep(3000);
          const recs = await recsSince(s0.seq, s0.clock);
          const now = await page.evaluate(() => (window as any).__qa.clock() as number);
          const bursts = await heard(s0.clock, now, s0.clock, s0.seq);
          t.endDelayMs = await page.evaluate(() => (window as any).__riddle.getState().level.endDelayMs);
          t.winSounds = recs.filter((x: any) => /(^|<)win\b/.test(x.name)).map((x: any) => `${x.name}${x.heard ? '' : ' (unheard)'}@${x.asked}`);
          t.winHeard = recs.some((x: any) => /(^|<)win\b/.test(x.name) && x.heard);
          t.burstsWithWin = bursts.filter((b) => b.by.some((e) => /(^|<)win\b/.test(e.name) && e.heard)).map((b) => ({ from: b.from, to: b.to, peak: b.peak }));
          t.allSounds = recs.map((x: any) => `${x.name}${x.heard ? '' : ' (unheard)'}@${x.asked}`).slice(0, 20);
          log(`undo-sounds ${app.name} L${n} win after an Undo: fanfare ${t.winHeard ? 'started heard' : 'NOT heard'}; on the meter ${t.burstsWithWin.length ? JSON.stringify(t.burstsWithWin.slice(0, 3)) : 'nothing'}; sounds ${t.allSounds.slice(0, 8).join(', ')}`);
        } catch (e) {
          t.error = String(e instanceof Error ? e.message : e).slice(0, 500);
          log(`undo-sounds ${app.name} L${n} win: ERROR ${t.error}`);
        }
        save();
      }
    }
    p.ended = new Date().toISOString();
    save();
  };

  for (const step of c.plan.split('+').filter(Boolean)) {
    const [app, kind, levels, reps, fps] = step.split(':');
    const t0 = Date.now();
    try {
      await part(app, kind, levels ?? '', Number(reps || 1), Number(fps || 6));
    } catch (e) {
      log(`undo-sounds part ${step} stopped: ${String(e instanceof Error ? e.stack : e).slice(0, 900)}`);
      found.parts.push({ step, error: String(e).slice(0, 600) });
      // A fresh install for whatever comes next.
      installed = '';
    }
    log(`undo-sounds part ${step}: ${Math.round((Date.now() - t0) / 1000)} s`);
    await about(`after ${step}`);
    save();
  }

  // The count of each part: cases, take-backs, and those where the taken-back move was still heard.
  const sum: any = {};
  for (const p of found.parts.filter((x: any) => x.trials)) {
    const k = `${p.app} ${p.kind}`;
    sum[k] ??= { trials: 0, takeBacks: 0, withTakenBackSound: 0, withOther: 0, errors: 0, levelsWithTakenBackSound: [] as string[] };
    const s = sum[k];
    for (const t of p.trials) {
      s.trials++;
      if (t.error) s.errors++;
      const rs = t.results ?? [t];
      for (const r of rs) {
        if (r.error || r.bursts === undefined) {
          if (r !== t && r.error) s.errors++;
          continue;
        }
        s.takeBacks++;
        if (r.stray) {
          s.withTakenBackSound++;
          s.levelsWithTakenBackSound.push(`${t.level ?? 8}${r.mode ? ' ' + r.mode : ` ${t.action} ${t.gapMs}`}`);
        }
        if (r.other) s.withOther++;
      }
    }
  }
  for (const p of found.parts.filter((x: any) => x.trials && (x.kind === 'moon' || x.kind === 'moonm'))) {
    for (const t of p.trials) {
      if (!t.action) continue;
      const k = `${p.app} ${p.kind} ${p.fps}fps L${t.level} ${t.action}`;
      sum[k] ??= { trials: 0, errors: 0, withPing: 0, pings: 0, withBloom: 0 };
      sum[k].trials++;
      if (t.error) sum[k].errors++;
      else {
        if (t.pings) sum[k].withPing++;
        sum[k].pings += t.pings;
        if (t.blooms) sum[k].withBloom++;
      }
    }
  }
  found.summary = sum;
  found.ended = new Date().toISOString();
  save();
  log(`undo-sounds summary: ${JSON.stringify(sum)}`);
}
