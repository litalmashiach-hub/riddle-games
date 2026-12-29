/**
 * TEST ONLY (task GJWSB). The app on a simulated iPhone Duo, folded and opened while a level is played. The fold is Appium's
 * `mobile: setSimulatedHingeAngle` (0 closed, 180 open), the event that Device Hub's own slider sends. Every move is a real touch.
 *   "look"        both screens and half folded: the size the page gets, its safe borders, pictures of both displays, a touch on each
 *   "turn"        both screens, the phone turned upright and back
 *   "<n>:closed"  level n, begun folded: opened at rest after a third of the moves, folded while a later move still plays,
 *                 opened again while the winning move plays. The run must be whole after each, then the level is won.
 *   "<n>:open"    the same the other way round
 *   "cards"       level 1: the phone folded and opened on the map, the rules card, a hint and the loss card
 *   "reopen:<n>"  level n: folded in the middle, the app ended and opened again on the other screen, the moves back, then won
 *   "quick:<n>"   level n's rules card: the phone opened or folded, and "Let's go!" touched at once or 1 s later, four times.
 *                 A first touch that does nothing is told, not failed: it can fall into the phone's own animation.
 * A failed check sets the exit status to 1.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS, type LevelCase } from '../levels';
import { levelRules, lossPath } from '../loss-paths';
import { PLAYERS } from '../taps/players';
import { TapFault } from '../taps/harness';
import { same, type ReopenCtx } from './reopen-play';
import { sleep } from './fake-page';

type Pose = 'closed' | 'open';
const ANGLE: Record<Pose, number> = { closed: 0, open: 180 };
const other = (p: Pose): Pose => (p === 'open' ? 'closed' : 'open');
const PAGE = `() => {
  const inset = (k) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;height:0;width:env(safe-area-inset-' + k + ',0px)'; document.body.appendChild(d); const v = d.getBoundingClientRect().width; d.remove(); return v; };
  const c = document.querySelector('canvas'); const r = c && c.getBoundingClientRect();
  const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
  return { win: innerWidth + 'x' + innerHeight, screen: screen.width + 'x' + screen.height, dpr: devicePixelRatio, orientation: (screen.orientation || {}).type || String(window.orientation), safe: { top: inset('top'), right: inset('right'), bottom: inset('bottom'), left: inset('left') }, scene: r ? Math.round(r.width) + 'x' + Math.round(r.height) + ' at ' + Math.round(r.left) + ',' + Math.round(r.top) : null, buffer: c ? c.width + 'x' + c.height : null, lost: gl ? gl.isContextLost() : null, visible: document.visibilityState, resizes: window.__duoResizes || [] };
}`;

/** TEST ONLY (VxbAY). Level 12: the room in points between the coins or pans and the panels beside them (as in level-12-one-sided-border.spec.ts). */
const ROOM12 = `() => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 3 && r.height > 3 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]'); };
  const name = (e) => ((e.getAttribute('aria-label') || e.textContent || '').replace(/\\s+/g, ' ').trim() || String(e.className)).slice(0, 24);
  const boxes = Array.from(document.querySelectorAll('.tc-left, .tc-ledger, .tc-status, .tc-controls > div, [data-hud-panel], .glass, button')).filter((e) => seen(e) && !(e.parentElement && e.parentElement.closest('.tc-left'))).map((e) => { const r = e.getBoundingClientRect(); return { n: name(e), l: r.left, r: r.right, t: r.top, b: r.bottom }; });
  const near = (x0, x1, y0, y1) => { let best = null; for (const q of boxes) { if (Math.min(y1, q.b) - Math.max(y0, q.t) <= 1) continue; const gap = Math.round(Math.max(q.l - x1, x0 - q.r) * 10) / 10; if (!best || gap < best.gap) best = { gap, to: q.n, side: q.l + q.r > x0 + x1 ? 'right' : 'left' }; } return best; };
  const coins = window.__taps.targets().filter((t) => t.handlers.includes('onClick') && t.visible && t.drawn).map((t) => ({ at: [Math.round((t.drawn.x0 + t.drawn.x1) / 2), Math.round((t.drawn.y0 + t.drawn.y1) / 2)], ...near(t.drawn.x0, t.drawn.x1, t.drawn.y0, t.drawn.y1) }));
  const pans = [];
  for (const angle of [0, 0.24, -0.24]) for (const side of [-1, 1]) {
    const pts = Array.from({ length: 48 }, (_, i) => { const turn = i * Math.PI / 24; return window.__taps.project([side * 1.9 * Math.cos(angle) + 0.82 * Math.cos(turn), 3.15 + side * 1.9 * Math.sin(angle) - 1.5, -0.7 + 0.82 * Math.sin(turn)]); });
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    pans.push({ pan: (side < 0 ? 'left' : 'right') + (angle ? ', tilted ' + angle : ''), ...near(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)) });
  }
  coins.sort((a, b) => (a.gap ?? 1e9) - (b.gap ?? 1e9)); pans.sort((a, b) => (a.gap ?? 1e9) - (b.gap ?? 1e9));
  return { coins: coins.length, leastCoins: coins.slice(0, 3), leastPans: pans.slice(0, 3), boxes: boxes.map((q) => [q.n, Math.round(q.l), Math.round(q.t), Math.round(q.r), Math.round(q.b)]) };
}`;

export async function duoPlay(c: Omit<ReopenCtx, 'levels' | 'rounds'>, udid: string, rounds: string[]) {
  const { page, log } = c;
  const app = c.backend as any;
  const mac = typeof app.terminate === 'function' && process.platform === 'darwin';
  const all: any[] = [];
  let pose: Pose = 'closed';
  /** Set by "look": does the hinge really turn? If not, levels are played on the screen the phone has, without folds. */
  let folds = true;
  let firstTaps = 0, missed = 0;
  const keep = () => writeFileSync(join(c.out, 'duo-play.json'), JSON.stringify(all, null, 1));
  const read = () =>
    page.evaluate(() => {
      const r = (window as any).__riddle;
      if (!r) return null;
      const s = r.getState();
      return { level: s.level.id as string, history: s.history, moves: s.moves, future: s.future, status: s.status.kind as string, hints: s.hintsUsed, busy: !!s.busy };
    }) as Promise<any>;
  const run = (v: any) => same({ history: v?.history, moves: v?.moves, hints: v?.hints });
  const look = () => c.backend.exec<any>(PAGE);
  const native = (cmd: string, a: Record<string, unknown> = {}) => app.driver.execute(`mobile: ${cmd}`, a).catch((e: unknown) => `? ${String(e).slice(0, 300)}`);
  /** Both displays, from the Mac: what a person would see on each. */
  const displays = async (name: string) => {
    if (!mac) return;
    for (const d of [1, 3]) {
      const f = join(c.out, 'shots', `${name}-display${d}.png`);
      const err = await new Promise<string>((done) => execFile('xcrun', ['simctl', 'io', udid, 'screenshot', `--display=${d}`, f], { timeout: 60_000 }, (e, _o, se) => done(e ? String(se || e).slice(0, 200) : '')));
      if (err) { log(`DUO ${name}: display ${d}: ${err}`); continue; }
      await new Promise<void>((done) => execFile('sips', ['-Z', '1600', '-s', 'format', 'jpeg', '-s', 'formatOptions', '75', f, '--out', f.replace(/png$/, 'jpg')], { timeout: 60_000 }, () => done()));
    }
  };
  /** Sets the hinge and returns at once: the caller says when to look. */
  const hinge = async (angle: number) => {
    if (mac) {
      await app.driver.execute('mobile: setSimulatedHingeAngle', { angle });
      // The tool sends its touches and takes its pictures on the display it is told: 1 outer, 3 inner. Else it stays on the outer one.
      const display = angle > 90 ? 3 : 1;
      await app.driver.updateSettings({ currentDisplayId: display }).catch((e: unknown) => log(`DUO display ${display} not taken: ${String(e).slice(0, 300)}`));
    } else if (app.page) await app.page.setViewportSize(angle > 90 ? { width: 951, height: 669 } : { width: 678, height: 466 });
    if (!mac && app.page) {
      const cdp = await app.page.context().newCDPSession(app.page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 0, right: 84, bottom: 34 } });
    }
    if (app.vp && !mac) Object.assign(app.vp, angle > 90 ? { width: 951, height: 669 } : { width: 678, height: 466 });
  };
  /** After a fold: the web view's link, the page's size, and where a touch lands now. */
  const settle = async (tag: string) => {
    if (!mac) { await sleep(500); return; }
    await sleep(2500);
    const cal: string = await app.calibrate();
    log(`DUO ${tag}: ${cal}`);
    if (/CALIBRATION/.test(cal)) { await sleep(5000); log(`DUO ${tag}: again: ${await app.calibrate()}`); }
  };
  const watch = () => page.evaluate(() => {
    const w = window as any;
    if (!w.__duoResizes) { w.__duoResizes = []; addEventListener('resize', () => w.__duoResizes.push(`${innerWidth}x${innerHeight}`)); document.addEventListener('visibilitychange', () => w.__duoResizes.push(document.visibilityState)); }
    w.__duoResizes.length = 0;
    return true;
  });
  const alive = async () => {
    await page.evaluate(() => { const w = window as any; w.__bgFrames = 0; const f = () => { w.__bgFrames++; if (w.__bgFrames < 100000) requestAnimationFrame(f); }; requestAnimationFrame(f); return true; });
    await sleep(2000);
    return page.evaluate(() => { const n = (window as any).__bgFrames; (window as any).__bgFrames = 1e9; return { frames: n, errorCard: /didn't draw the 3D scene/.test(document.body.innerText) }; }) as Promise<any>;
  };
  const to = async (p: Pose, tag: string) => { await hinge(ANGLE[p]); pose = p; await settle(tag); };

  const openLevel = async (level: LevelCase, begin = true) => {
    await c.seedAndReload(level);
    if (mac) await settle(`L${level.number} map`);
    const card = page.getByRole('button', { name: new RegExp(`^Level ${level.number}: `) });
    await card.waitFor({ state: 'attached', timeout: 60_000 });
    await page.evaluate((s) => (window as any).__appScrollTo(s, 0), { steps: (card as any).steps });
    await sleep(800);
    await card.tap();
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.waitFor({ state: 'visible', timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 180_000 });
    await sleep(1500);
    if (begin) await start();
  };
  const start = async () => {
    const go = page.getByRole('button', { name: "Let's go!" });
    await go.tap();
    firstTaps++;
    const shut = await go.waitFor({ state: 'hidden', timeout: 8_000 }).then(() => true, () => false);
    if (!shut) {
      missed++;
      await c.shot(`lets-go-missed-${missed}`);
      process.exitCode = 1;
      await go.tap();
      await go.waitFor({ state: 'hidden', timeout: 30_000 });
    }
    log(`DUO "Let's go!" closed at touch ${shut ? 1 : 2} (${pose}); first touches missed so far: ${missed} of ${firstTaps}`);
    await c.waitCameraStill(page);
    await c.waitIdle(page);
  };

  for (const spec of rounds) {
    const res: any = { spec, checks: [], folds: [], state: '' };
    all.push(res);
    const check = (what: string, ok: boolean, detail: unknown = '') => {
      res.checks.push({ what, ok, detail });
      log(`DUO ${spec}: ${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${JSON.stringify(detail)}`}`.slice(0, 2500));
      if (!ok) process.exitCode = 1;
      return ok;
    };
    const mark = `${spec}-${Date.now()}`;
    /** One fold with its checks: the page not loaded anew, the run as it was, the scene drawn at the new size. */
    const fold = async (p: Pose, when: string, before: any) => {
      if (!folds) return;
      await watch();
      const t = Date.now();
      await hinge(ANGLE[p]);
      pose = p;
      await sleep(1200);
      await c.shot(`${spec.replace(':', '-')}-${when}-1s-after`);
      await settle(`${spec} ${when}`);
      const now = await read();
      const v = await look();
      const sc = await alive();
      const f = { when, to: p, tookMs: Date.now() - t, view: v, ...sc };
      res.folds.push(f);
      log(`DUO ${spec} ${when} (${p}): ${JSON.stringify(f)}`);
      check(`${when}: same page`, (await page.evaluate(() => (window as any).__samePage ?? null)) === mark);
      if (before) check(`${when}: the run is whole (${before.moves.length} moves)`, run(now) === run(before), { had: before.moves, has: now?.moves });
      check(`${when}: scene alive and as large as the page`, v.lost === false && !sc.errorCard && sc.frames > 2 && v.scene?.startsWith(v.win), { v, sc });
      await c.waitIdle(page);
      // After a win or a loss the camera drifts for ever.
      if (now?.status === 'playing') await c.waitCameraStill(page);
      await c.shot(`${spec.replace(':', '-')}-${when}`);
      if (mac) await displays(`${spec.replace(':', '-')}-${when}`);
      keep();
    };
    const setMark = () => page.evaluate((m) => { (window as any).__samePage = m; return true; }, mark);
    try {
      if (spec === 'look' || spec === 'turn') {
        await setMark();
        const at = async (name: string) => {
          const v = { name, view: await look(), info: mac ? await native('deviceScreenInfo') : 0, displays: mac ? await native('listDisplays') : 0, angle: mac ? await native('getSimulatedHingeAngle') : 0, crowd: await c.backend.exec<any>('() => window.__appCrowd()') };
          res.folds.push(v);
          log(`DUO look ${name}: ${JSON.stringify({ ...v, crowd: { overlaps: v.crowd.overlaps, outside: v.crowd.outside } }).slice(0, 3000)}`);
          await c.shot(`${spec}-${name}`);
          await displays(`${spec}-${name}`);
          keep();
        };
        if (spec === 'look') await at('as-booted');
        for (const [name, a] of spec === 'look' ? ([['open', 180], ['half', 100], ['closed', 0]] as const) : []) {
          await watch();
          await hinge(a);
          await sleep(4000);
          await at(name);
          if (name === 'open') await settle('look, open');
        }
        if (mac && spec === 'turn') {
          for (const p of ['open', 'closed'] as const) {
            await hinge(ANGLE[p]);
            for (const o of ['PORTRAIT', 'LANDSCAPE'] as const) {
              await sleep(1500);
              await watch();
              const err = await app.setOrientation(o).then(() => '', (e: unknown) => String(e).slice(0, 300));
              if (err) log(`DUO look ${p} turned ${o}: ${err}`);
              await sleep(2500);
              await app.toWebview().catch(() => undefined);
              await at(`${p}-held-${o.toLowerCase()}`);
            }
            // TEST ONLY (VxbAY): held sideways the other way round, each way in turn: on which side is the border then?
            for (const z of [90, 270]) {
              const err = await app.driver.rotateDevice(0, 0, z).then(() => '', (e: unknown) => String(e).slice(0, 300));
              if (err) log(`DUO look ${p} rotated ${z}: ${err}`);
              await sleep(3000);
              await app.toWebview().catch(() => undefined);
              await at(`${p}-rotated-${z}`);
            }
          }
        }
        pose = 'closed';
        if (spec === 'look') {
          const turned = Number(res.folds.find((f: any) => f.name === 'open')?.angle);
          folds = !mac || turned > 150;
          log(`DUO the hinge ${folds ? 'works' : 'does NOT work: levels are played without folds'} (angle read when open: ${turned})`);
        }
        await settle(`${spec}, at the end`);
        check('same page through every fold', (await page.evaluate(() => (window as any).__samePage ?? null)) === mark);
      } else if (spec.startsWith('quick:')) {
        const level = LEVELS.find((l) => l.number === Number(spec.split(':')[1]))!;
        const maps: Partial<Record<Pose, unknown>> = {};
        for (const p of ['open', 'closed'] as const) { await to(p, `quick, ${p}`); maps[p] = app.transform; }
        for (const [k, wait] of [0, 0, 1000, 1000].entries()) {
          await openLevel(level, false);
          await setMark();
          const go = page.getByRole('button', { name: "Let's go!" });
          const b = (await go.boundingBox())!;
          const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          await page.evaluate(() => { (window as any).__appTouches.length = 0; return true; });
          const from = pose, t0 = Date.now();
          await hinge(ANGLE[other(pose)]);
          pose = other(pose);
          if (mac) app.transform = maps[pose];
          const t1 = Date.now();
          await sleep(wait);
          await app.tap(p.x, p.y);
          const t2 = Date.now();
          const shut = await go.waitFor({ state: 'hidden', timeout: 6_000 }).then(() => true, () => false);
          const seen = await page.evaluate(() => (window as any).__appTouches.slice());
          const r = { trial: k + 1, from, to: pose, hingeMs: t1 - t0, waitMs: wait, touchCallMs: t2 - t1 - wait, closedAtTouch1: shut, sent: p, seen };
          res.folds.push(r);
          log(`DUO ${spec} trial ${k + 1}: ${JSON.stringify(r)}`);
          if (!shut) { await go.tap(); check(`trial ${k + 1}: a second touch on "Let's go!" works`, await go.waitFor({ state: 'hidden', timeout: 20_000 }).then(() => true, () => false)); }
          await c.waitCameraStill(page);
          check(`trial ${k + 1}: still in the level, same page`, (await read())?.level === level.id && (await page.evaluate(() => (window as any).__samePage ?? null)) === mark);
          await settle(`${spec}, after trial ${k + 1}`);
          keep();
        }
      } else if (spec === 'cards') {
        const level = LEVELS.find((l) => l.number === 1)!;
        const rules = (await levelRules(level.dir)) as any;
        await openLevel(level, false);
        await setMark();
        const goFits = async (what: string, name: string | RegExp) => {
          const b = await page.getByRole('button', { name }).boundingBox();
          const s = c.backend.size();
          check(`${what}: "${name}" lies on the screen`, !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= s.width && b.y + b.height <= s.height, { b, s });
        };
        await fold(other(pose), 'rules-card', null);
        await goFits('rules card', "Let's go!");
        await start();
        const taps = c.makeTaps(level);
        await PLAYERS[level.id].setup?.(taps);
        await page.getByRole('button', { name: 'Hint' }).tap();
        await sleep(2000);
        await fold(other(pose), 'hint', await read());
        const way = lossPath<any, any>(rules)!;
        for (const [i, m] of way.entries()) {
          const now = await read();
          (taps as any).size = c.backend.size();
          taps.step = i + 1;
          await PLAYERS[level.id].move(taps, m, now.history[now.history.length - 1], i);
          await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, i + 1, { timeout: 40_000 });
          if (i < way.length - 1) await c.waitIdle(page);
        }
        await page.getByRole('heading', { name: 'Oh no!' }).waitFor({ state: 'visible', timeout: 60_000 });
        await sleep(1500);
        await fold(other(pose), 'loss-card', await read());
        const lost = await read();
        await page.getByRole('dialog').getByRole('button', { name: 'Undo' }).tap();
        await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, way.length - 1, { timeout: 30_000 });
        check(`Undo on the loss card after a fold steps back from ${lost.moves.length} moves to ${way.length - 1}`, true);
        await sleep(1500);
        await page.getByRole('button', { name: 'Back to levels' }).tap();
        await page.waitForFunction(() => !!document.querySelector('[aria-label="About and settings"]'), undefined, { timeout: 60_000 });
        await sleep(1500);
        await watch();
        for (const w of ['map-1', 'map-2']) {
          await hinge(ANGLE[other(pose)]);
          pose = other(pose);
          await settle(w);
          await c.shot(`cards-${w}-${pose}`);
          log(`DUO cards ${w} (${pose}): ${JSON.stringify(await look())}`);
        }
      } else {
        const [n, first] = spec.startsWith('reopen:') ? [Number(spec.split(':')[1]), 'closed' as Pose] : [Number(spec.split(':')[0]), spec.split(':')[1] as Pose];
        const reopen = spec.startsWith('reopen:');
        const level = LEVELS.find((l) => l.number === n)!;
        const player = PLAYERS[level.id];
        const N = level.moves.length;
        const one = Math.max(1, Math.floor(N / 3)), two = Math.max(one + 1, Math.floor((2 * N) / 3));
        if (!folds && (first === 'open' || reopen)) throw new Error('left out: the hinge does not work here');
        if (pose !== first) await to(first, `${spec} made ready`);
        await openLevel(level);
        await setMark();
        let taps = c.makeTaps(level);
        await player.setup?.(taps);
        await c.shot(`${spec.replace(':', '-')}-start`);
        res.start = { view: await look(), crowd: await c.backend.exec<any>('() => { const k = window.__appCrowd(); return { overlaps: k.overlaps, outside: k.outside }; }') };
        for (const [i, move] of level.moves.entries()) {
          if (i === one) {
            await fold(other(first), 'fold-1-at-rest', await read());
            (taps as any).size = c.backend.size();
            if (reopen) {
              const left = await read();
              await app.terminate(c.bundleId);
              await sleep(2000);
              await hinge(ANGLE[first]);
              pose = first;
              await sleep(1500);
              await app.activate(c.bundleId);
              await sleep(5000);
              await app.toWebview();
              await page.waitForFunction((id) => (window as any).__riddle?.getState().level.id === id, level.id, { timeout: 120_000 });
              await page.waitForFunction(() => (window as any).__taps?.ready(), undefined, { timeout: 120_000 });
              await sleep(2500);
              await settle(`${spec} opened again`);
              check('ended, folded and opened again: every move back', run(await read()) === run(left), { had: left.moves, has: (await read())?.moves });
              const go = page.getByRole('button', { name: "Let's go!" });
              if (await go.isVisible()) await start();
              await c.waitCameraStill(page);
              await setMark();
              taps = c.makeTaps(level);
              if (n !== 12) await player.setup?.(taps);
            }
          }
          const now = await read();
          if (now.moves.length !== i) throw new Error(`${now.moves.length} moves before step ${i + 1}`);
          taps.step = i + 1;
          if (n === 12) {
            const room = await c.backend.exec<any>(ROOM12).catch((e: unknown) => ({ error: String(e).slice(0, 300) }));
            (res.room ??= []).push({ before: i + 1, pose, ...room });
            log(`DUO ${spec} room before move ${i + 1} (${pose}): coins ${JSON.stringify(room.leastCoins ?? room)}, pans ${JSON.stringify(room.leastPans)}`);
          }
          await player.move(taps, move, now.history[now.history.length - 1], i);
          await page.waitForFunction((k) => (window as any).__riddle.getState().moves.length === k, i + 1, { timeout: 40_000 });
          const after = await read();
          if (same(after.moves[i]) !== same(move)) throw new TapFault('wrong-move', i + 1, `aimed at ${JSON.stringify(move)}, played ${JSON.stringify(after.moves[i])}`);
          if (i + 1 === two && two < N && !reopen) {
            res.movingAtFold2 = after.busy;
            await fold(first, 'fold-2-in-a-move', after);
            (taps as any).size = c.backend.size();
          }
          if (i + 1 === N && !reopen) {
            res.movingAtFold3 = after.busy;
            if (folds) {
              await hinge(ANGLE[other(first)]);
              pose = other(first);
            }
          } else if (i + 1 < N) await c.waitIdle(page);
        }
        await page.getByRole('heading', { name: 'Solved!' }).waitFor({ state: 'visible', timeout: 120_000 });
        await settle(`${spec} on the win card`);
        const end = await read();
        const stars = await page.evaluate((x) => JSON.parse(localStorage.getItem('riddle-games:progress:v1') ?? '{}').stars?.[x] ?? null, level.id);
        check(`won by touches ${folds ? 'on both screens' : 'with no fold'}, ${end.moves.length} moves, stars ${stars}`, end.status === 'won' && end.moves.length === N && Number(stars) === 3, { status: end.status, stars });
        await c.shot(`${spec.replace(':', '-')}-won`);
        res.touches = taps.log.length;
      }
      const faults: any = await page.evaluate(() => ({ ...(window as any).__appFaults }));
      check('no page or console errors', !(faults.pageErrors?.length || faults.consoleErrors?.length), faults);
      res.state = res.checks.every((x: any) => x.ok) ? 'passed' : 'FAILED';
    } catch (e) {
      res.state = `STOPPED: ${String(e instanceof Error ? e.message : e).slice(0, 700)}`;
      if (spec === 'look' && /hinge/i.test(res.state)) { folds = false; log('DUO the hinge does NOT work: levels are played without folds'); }
      process.exitCode = 1;
      await c.shot(`${spec.replace(':', '-')}-stopped`);
      await displays(`${spec.replace(':', '-')}-stopped`).catch(() => undefined);
    }
    log(`DUO ${spec}: ${res.state}`);
    keep();
  }
}
